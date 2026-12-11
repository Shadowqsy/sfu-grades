import { randomUUID } from 'node:crypto';
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import type {
  AnyGrade,
  ComponentDefinition,
  ComponentScore,
  CutoffTable,
  SubItemScore,
  Visibility,
} from '../shared/types';
import {
  LETTER_GRADE_ORDER,
  SPECIAL_GRADES,
  sanitizeRoomForViewer,
} from '../shared/sfuGrading';
import {
  CanvasSyncError,
  getCanvasStatus,
  readCanvasGradeBreakdown,
  runCanvasScraperScript,
} from './canvasSync';
import { pullCanvasGradesWithToken } from './canvasTokenSync';
import {
  DuplicateRoomCodeError,
  GradeDatabase,
  createDb,
  type UpdateCourseInput,
  type UpsertEnrollmentInput,
} from './db';

const VALID_GRADES = new Set<string>([...LETTER_GRADE_ORDER, ...SPECIAL_GRADES]);
const VALID_VISIBILITIES = new Set<string>([
  'components',
  'final_only',
  'private',
]);
const VALID_MODES = new Set<string>(['components', 'direct_grade']);

class HttpValidationError extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = 'HttpValidationError';
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireBodyObject(body: unknown): Record<string, unknown> {
  if (!isPlainObject(body)) {
    throw new HttpValidationError('Request body must be a JSON object');
  }
  return body;
}

function requireNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new HttpValidationError(`${fieldName} is required`);
  }
  return value.trim();
}

function parseOptionalNonEmptyString(
  value: unknown,
  fieldName: string,
): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string' || !value.trim()) {
    throw new HttpValidationError(`${fieldName} must be a non-empty string`);
  }
  return value.trim();
}

function parseCutoffTable(value: unknown): CutoffTable {
  if (!isPlainObject(value)) {
    throw new HttpValidationError('customCutoffs must be an object');
  }
  const result = {} as CutoffTable;
  for (const grade of LETTER_GRADE_ORDER) {
    const raw = value[grade];
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      throw new HttpValidationError(
        `customCutoffs.${grade} must be a finite number`,
      );
    }
    result[grade] = raw;
  }
  return result;
}

function parseComponents(value: unknown): ComponentDefinition[] {
  if (!Array.isArray(value)) {
    throw new HttpValidationError('components must be an array');
  }

  return value.map((item, idx) => {
    if (!isPlainObject(item)) {
      throw new HttpValidationError(`components[${idx}] must be an object`);
    }
    const name = requireNonEmptyString(item.name, `components[${idx}].name`);
    if (
      typeof item.weight !== 'number' ||
      !Number.isFinite(item.weight) ||
      item.weight < 0
    ) {
      throw new HttpValidationError(
        `components[${idx}].weight must be a non-negative finite number`,
      );
    }

    const id =
      item.id !== undefined
        ? requireNonEmptyString(item.id, `components[${idx}].id`)
        : randomUUID();

    const parsed: ComponentDefinition = {
      id,
      name,
      weight: item.weight,
    };

    if (item.dropLowest !== undefined) {
      if (
        typeof item.dropLowest !== 'number' ||
        !Number.isFinite(item.dropLowest) ||
        item.dropLowest < 0
      ) {
        throw new HttpValidationError(
          `components[${idx}].dropLowest must be a non-negative finite number`,
        );
      }
      parsed.dropLowest = Math.floor(item.dropLowest);
    }

    return parsed;
  });
}

function parseSubItem(item: unknown, labelPrefix: string): SubItemScore {
  if (!isPlainObject(item)) {
    throw new HttpValidationError(`${labelPrefix} must be an object`);
  }
  const id =
    item.id !== undefined
      ? requireNonEmptyString(item.id, `${labelPrefix}.id`)
      : randomUUID();
  const label =
    typeof item.label === 'string'
      ? item.label
      : requireNonEmptyString(item.label, `${labelPrefix}.label`);
  if (typeof item.earned !== 'number' || !Number.isFinite(item.earned)) {
    throw new HttpValidationError(
      `${labelPrefix}.earned must be a finite number`,
    );
  }
  if (typeof item.total !== 'number' || !Number.isFinite(item.total)) {
    throw new HttpValidationError(
      `${labelPrefix}.total must be a finite number`,
    );
  }
  return { id, label, earned: item.earned, total: item.total };
}

function parseScores(
  value: unknown,
): Record<string, ComponentScore | null> {
  if (!isPlainObject(value)) {
    throw new HttpValidationError('scores must be an object');
  }

  const result: Record<string, ComponentScore | null> = {};
  for (const [componentId, rawScore] of Object.entries(value)) {
    if (rawScore === null) {
      result[componentId] = null;
      continue;
    }
    if (!isPlainObject(rawScore)) {
      throw new HttpValidationError(
        `scores.${componentId} must be null or an object`,
      );
    }
    if ('items' in rawScore) {
      if (!Array.isArray(rawScore.items)) {
        throw new HttpValidationError(
          `scores.${componentId}.items must be an array`,
        );
      }
      result[componentId] = {
        items: rawScore.items.map((sub, idx) =>
          parseSubItem(sub, `scores.${componentId}.items[${idx}]`),
        ),
      };
      continue;
    }
    if (
      typeof rawScore.earned !== 'number' ||
      !Number.isFinite(rawScore.earned) ||
      typeof rawScore.total !== 'number' ||
      !Number.isFinite(rawScore.total)
    ) {
      throw new HttpValidationError(
        `scores.${componentId} must have finite earned and total numbers`,
      );
    }
    result[componentId] = {
      earned: rawScore.earned,
      total: rawScore.total,
    };
  }
  return result;
}

function parseCourseFields(
  body: Record<string, unknown>,
  requireCoreFields: boolean,
): UpdateCourseInput {
  const input: UpdateCourseInput = {};

  if (requireCoreFields || body.code !== undefined) {
    input.code = requireNonEmptyString(body.code, 'code');
  }
  if (requireCoreFields || body.title !== undefined) {
    input.title = requireNonEmptyString(body.title, 'title');
  }
  if (body.term !== undefined) {
    if (typeof body.term !== 'string') {
      throw new HttpValidationError('term must be a string');
    }
    input.term = body.term.trim();
  }
  if (body.units !== undefined) {
    if (
      typeof body.units !== 'number' ||
      !Number.isFinite(body.units) ||
      body.units <= 0
    ) {
      throw new HttpValidationError('units must be a positive finite number');
    }
    input.units = body.units;
  }
  if (body.cutoffPreset !== undefined) {
    input.cutoffPreset = requireNonEmptyString(
      body.cutoffPreset,
      'cutoffPreset',
    );
  }
  if (body.customCutoffs !== undefined) {
    input.customCutoffs = parseCutoffTable(body.customCutoffs);
  }
  if (body.components !== undefined) {
    input.components = parseComponents(body.components);
  }

  return input;
}

export interface AppInstance {
  app: Express;
  db: GradeDatabase;
}

/**
 * Creates the Express application and initializes the SQLite database.
 * Separated from `listen()` so tests can mount it directly with Supertest.
 */
export function createApp(dbPath = './sfu-grades.db'): AppInstance {
  const db = createDb(dbPath);
  const app = express();

  app.use(express.json());

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, mode: 'server' });
  });

  app.get('/api/canvas/status', (_req: Request, res: Response) => {
    res.json(getCanvasStatus());
  });

  app.post('/api/canvas/pull', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body =
        req.body && typeof req.body === 'object'
          ? (req.body as Record<string, unknown>)
          : {};
      const refresh = body.refresh === true;
      if (refresh) {
        await runCanvasScraperScript();
      }
      const data = readCanvasGradeBreakdown(undefined, refresh);
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/canvas/token-pull',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body =
          req.body && typeof req.body === 'object'
            ? (req.body as Record<string, unknown>)
            : {};
        const token = typeof body.token === 'string' ? body.token : '';
        const data = await pullCanvasGradesWithToken(token);
        res.json(data);
      } catch (err) {
        next(err);
      }
    },
  );

  app.post('/api/rooms', (req: Request, res: Response) => {
    const body = requireBodyObject(req.body);
    const name = requireNonEmptyString(body.name, 'name');
    const code = parseOptionalNonEmptyString(body.code, 'code');
    if (code && /[\s/]/.test(code)) {
      throw new HttpValidationError(
        'code cannot contain whitespace or slashes',
      );
    }

    try {
      const room = db.createRoom({ name, code });
      res.status(201).json({
        room,
        members: [],
        courses: [],
        enrollments: [],
      });
    } catch (err) {
      if (err instanceof DuplicateRoomCodeError) {
        res.status(409).json({ error: err.message });
        return;
      }
      throw err;
    }
  });

  app.get('/api/rooms/:code', (req: Request, res: Response) => {
    const snapshot = db.getRoomSnapshotByCode(String(req.params.code));
    if (!snapshot) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }

    const viewerId =
      typeof req.query.viewerId === 'string' && req.query.viewerId.trim()
        ? req.query.viewerId.trim()
        : null;

    if (viewerId) {
      res.json(sanitizeRoomForViewer(snapshot, viewerId));
      return;
    }

    res.json(snapshot);
  });

  app.post('/api/rooms/:code/members', (req: Request, res: Response) => {
    const room = db.getRoomByCode(String(req.params.code));
    if (!room) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }

    const body = requireBodyObject(req.body);
    const displayName = requireNonEmptyString(body.displayName, 'displayName');
    const color = parseOptionalNonEmptyString(body.color, 'color');

    const member = db.addMember(room.id, { displayName, color });
    res.status(201).json(member);
  });

  app.post('/api/rooms/:code/courses', (req: Request, res: Response) => {
    const room = db.getRoomByCode(String(req.params.code));
    if (!room) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }

    const body = requireBodyObject(req.body);
    const parsed = parseCourseFields(body, true);
    const course = db.createCourse(room.id, {
      code: parsed.code!,
      title: parsed.title!,
      term: parsed.term,
      units: parsed.units,
      cutoffPreset: parsed.cutoffPreset,
      customCutoffs: parsed.customCutoffs,
      components: parsed.components,
    });
    res.status(201).json(course);
  });

  app.put(
    '/api/rooms/:code/courses/:courseId',
    (req: Request, res: Response) => {
      const room = db.getRoomByCode(String(req.params.code));
      if (!room) {
        res.status(404).json({ error: 'Room not found' });
        return;
      }

      const body = requireBodyObject(req.body);
      const parsed = parseCourseFields(body, false);
      const updated = db.updateCourse(
        room.id,
        String(req.params.courseId),
        parsed,
      );
      if (!updated) {
        res.status(404).json({ error: 'Course not found' });
        return;
      }

      res.json(updated);
    },
  );

  app.delete(
    '/api/rooms/:code/courses/:courseId',
    (req: Request, res: Response) => {
      const room = db.getRoomByCode(String(req.params.code));
      if (!room) {
        res.status(404).json({ error: 'Room not found' });
        return;
      }

      const courseId = String(req.params.courseId);
      const deleted = db.deleteCourse(room.id, courseId);
      if (!deleted) {
        res.status(404).json({ error: 'Course not found' });
        return;
      }

      res.json({ ok: true, deletedId: courseId });
    },
  );

  app.put('/api/rooms/:code/enrollments', (req: Request, res: Response) => {
    const room = db.getRoomByCode(String(req.params.code));
    if (!room) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }

    const body = requireBodyObject(req.body);
    const memberId = requireNonEmptyString(body.memberId, 'memberId');
    const courseTemplateId = requireNonEmptyString(
      body.courseTemplateId,
      'courseTemplateId',
    );

    const member = db.getMemberById(memberId);
    if (!member || member.roomId !== room.id) {
      res.status(404).json({ error: 'Member not found in room' });
      return;
    }

    const course = db.getCourseById(courseTemplateId);
    if (!course || course.roomId !== room.id) {
      res.status(404).json({ error: 'Course not found in room' });
      return;
    }

    const input: UpsertEnrollmentInput = {
      memberId,
      courseTemplateId,
    };

    if (body.mode !== undefined) {
      if (typeof body.mode !== 'string' || !VALID_MODES.has(body.mode)) {
        throw new HttpValidationError(
          'mode must be "components" or "direct_grade"',
        );
      }
      input.mode = body.mode as 'components' | 'direct_grade';
    }

    if (body.visibility !== undefined) {
      if (
        typeof body.visibility !== 'string' ||
        !VALID_VISIBILITIES.has(body.visibility)
      ) {
        throw new HttpValidationError(
          'visibility must be "components", "final_only", or "private"',
        );
      }
      input.visibility = body.visibility as Visibility;
    }

    if (body.directGrade !== undefined) {
      if (body.directGrade === null) {
        input.directGrade = null;
      } else if (
        typeof body.directGrade !== 'string' ||
        !VALID_GRADES.has(body.directGrade)
      ) {
        throw new HttpValidationError('directGrade is not a valid SFU grade');
      } else {
        input.directGrade = body.directGrade as AnyGrade;
      }
    }

    if (body.directPercentage !== undefined) {
      if (body.directPercentage === null) {
        input.directPercentage = null;
      } else if (
        typeof body.directPercentage !== 'number' ||
        !Number.isFinite(body.directPercentage)
      ) {
        throw new HttpValidationError(
          'directPercentage must be a finite number or null',
        );
      } else {
        input.directPercentage = body.directPercentage;
      }
    }

    if (body.scores !== undefined) {
      input.scores = parseScores(body.scores);
    }

    const enrollment = db.upsertEnrollment(input);
    res.json(enrollment);
  });

  app.delete(
    '/api/rooms/:code/enrollments/:enrollmentId',
    (req: Request, res: Response) => {
      const room = db.getRoomByCode(String(req.params.code));
      if (!room) {
        res.status(404).json({ error: 'Room not found' });
        return;
      }

      const enrollmentId = String(req.params.enrollmentId);
      const deleted = db.deleteEnrollment(room.id, enrollmentId);
      if (!deleted) {
        res.status(404).json({ error: 'Enrollment not found' });
        return;
      }

      res.json({ ok: true, deletedId: enrollmentId });
    },
  );

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof CanvasSyncError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    if (err instanceof HttpValidationError) {
      res.status(400).json({ error: err.message });
      return;
    }
    if (
      err instanceof SyntaxError &&
      'status' in err &&
      (err as { status?: number }).status === 400
    ) {
      res.status(400).json({ error: 'Invalid JSON payload' });
      return;
    }
    res.status(500).json({ error: 'Internal server error' });
  });

  return { app, db };
}

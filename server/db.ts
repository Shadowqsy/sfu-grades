import { randomInt, randomUUID } from 'node:crypto';
import { DatabaseSync, type SQLOutputValue } from 'node:sqlite';
import type {
  AnyGrade,
  ComponentDefinition,
  ComponentScore,
  CourseTemplate,
  CutoffTable,
  Enrollment,
  Member,
  Room,
  RoomSnapshot,
  Visibility,
} from '../shared/types';
import { getPresetCutoffs } from '../shared/sfuGrading';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const DEFAULT_MEMBER_COLORS = [
  '#CC0633',
  '#2563EB',
  '#059669',
  '#D97706',
  '#7C3AED',
  '#0891B2',
  '#DB2777',
  '#4F46E5',
];

export class DuplicateRoomCodeError extends Error {
  constructor(code: string) {
    super(`Room code "${code}" already exists`);
    this.name = 'DuplicateRoomCodeError';
  }
}

export interface CreateRoomInput {
  name: string;
  code?: string;
}

export interface CreateMemberInput {
  displayName: string;
  color?: string;
}

export interface CreateCourseInput {
  code: string;
  title: string;
  term?: string;
  units?: number;
  cutoffPreset?: string;
  customCutoffs?: CutoffTable;
  components?: ComponentDefinition[];
}

export interface UpdateCourseInput {
  code?: string;
  title?: string;
  term?: string;
  units?: number;
  cutoffPreset?: string;
  customCutoffs?: CutoffTable;
  components?: ComponentDefinition[];
}

export interface UpsertEnrollmentInput {
  memberId: string;
  courseTemplateId: string;
  mode?: 'components' | 'direct_grade';
  directGrade?: AnyGrade | null;
  directPercentage?: number | null;
  scores?: Record<string, ComponentScore | null>;
  visibility?: Visibility;
}

type DbRow = Record<string, SQLOutputValue>;

export function normalizeRoomCode(code: string): string {
  return code.trim().toUpperCase();
}

function rowToRoom(row: DbRow): Room {
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    createdAt: String(row.created_at),
  };
}

function rowToMember(row: DbRow): Member {
  return {
    id: String(row.id),
    roomId: String(row.room_id),
    displayName: String(row.display_name),
    color: String(row.color),
    createdAt: String(row.created_at),
  };
}

function rowToCourse(row: DbRow): CourseTemplate {
  return {
    id: String(row.id),
    roomId: String(row.room_id),
    code: String(row.code),
    title: String(row.title),
    term: String(row.term),
    units: Number(row.units),
    cutoffPreset: String(row.cutoff_preset),
    customCutoffs: JSON.parse(String(row.custom_cutoffs)) as CutoffTable,
    components: JSON.parse(String(row.components)) as ComponentDefinition[],
    createdAt: String(row.created_at),
  };
}

function rowToEnrollment(row: DbRow): Enrollment {
  const enrollment: Enrollment = {
    id: String(row.id),
    memberId: String(row.member_id),
    courseTemplateId: String(row.course_template_id),
    mode: String(row.mode) as 'components' | 'direct_grade',
    scores: JSON.parse(String(row.scores)) as Record<
      string,
      ComponentScore | null
    >,
    visibility: String(row.visibility) as Visibility,
    updatedAt: String(row.updated_at),
  };

  if (row.direct_grade !== null && row.direct_grade !== undefined) {
    enrollment.directGrade = String(row.direct_grade) as AnyGrade;
  }
  if (
    row.direct_percentage !== null &&
    row.direct_percentage !== undefined
  ) {
    enrollment.directPercentage = Number(row.direct_percentage);
  }

  return enrollment;
}

export class GradeDatabase {
  readonly sqlite: DatabaseSync;

  constructor(dbPath = './sfu-grades.db') {
    this.sqlite = new DatabaseSync(dbPath);
    this.initSchema(dbPath);
  }

  private initSchema(dbPath: string): void {
    this.sqlite.exec('PRAGMA foreign_keys = ON;');
    if (dbPath !== ':memory:') {
      this.sqlite.exec('PRAGMA journal_mode = WAL;');
    }

    this.sqlite.exec(`
      CREATE TABLE IF NOT EXISTS rooms (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS members (
        id TEXT PRIMARY KEY,
        room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        display_name TEXT NOT NULL,
        color TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_members_room_id ON members(room_id);

      CREATE TABLE IF NOT EXISTS course_templates (
        id TEXT PRIMARY KEY,
        room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        code TEXT NOT NULL,
        title TEXT NOT NULL,
        term TEXT NOT NULL,
        units REAL NOT NULL,
        cutoff_preset TEXT NOT NULL,
        custom_cutoffs TEXT NOT NULL,
        components TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_course_templates_room_id ON course_templates(room_id);

      CREATE TABLE IF NOT EXISTS enrollments (
        id TEXT PRIMARY KEY,
        member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
        course_template_id TEXT NOT NULL REFERENCES course_templates(id) ON DELETE CASCADE,
        mode TEXT NOT NULL,
        direct_grade TEXT,
        direct_percentage REAL,
        scores TEXT NOT NULL,
        visibility TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(member_id, course_template_id)
      );

      CREATE INDEX IF NOT EXISTS idx_enrollments_member_id ON enrollments(member_id);
      CREATE INDEX IF NOT EXISTS idx_enrollments_course_template_id ON enrollments(course_template_id);
    `);
  }

  close(): void {
    this.sqlite.close();
  }

  generateUniqueRoomCode(): string {
    for (let attempt = 0; attempt < 32; attempt++) {
      let suffix = '';
      for (let i = 0; i < 4; i++) {
        suffix += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
      }
      const candidate = `SFU-${suffix}`;
      if (!this.getRoomByCode(candidate)) {
        return candidate;
      }
    }
    return `SFU-${randomUUID().slice(0, 6).toUpperCase()}`;
  }

  createRoom(input: CreateRoomInput): Room {
    const code = input.code
      ? normalizeRoomCode(input.code)
      : this.generateUniqueRoomCode();

    if (this.getRoomByCode(code)) {
      throw new DuplicateRoomCodeError(code);
    }

    const room: Room = {
      id: randomUUID(),
      code,
      name: input.name.trim(),
      createdAt: new Date().toISOString(),
    };

    try {
      this.sqlite
        .prepare(
          'INSERT INTO rooms (id, code, name, created_at) VALUES (?, ?, ?, ?)',
        )
        .run(room.id, room.code, room.name, room.createdAt);
    } catch (err) {
      if (
        err instanceof Error &&
        err.message.toLowerCase().includes('unique')
      ) {
        throw new DuplicateRoomCodeError(code);
      }
      throw err;
    }

    return room;
  }

  getRoomByCode(code: string): Room | null {
    const normalized = normalizeRoomCode(code);
    const row = this.sqlite
      .prepare('SELECT id, code, name, created_at FROM rooms WHERE code = ?')
      .get(normalized);
    return row ? rowToRoom(row) : null;
  }

  getRoomSnapshotByCode(code: string): RoomSnapshot | null {
    const room = this.getRoomByCode(code);
    if (!room) {
      return null;
    }

    return {
      room,
      members: this.listMembers(room.id),
      courses: this.listCourses(room.id),
      enrollments: this.listEnrollmentsByRoom(room.id),
    };
  }

  listMembers(roomId: string): Member[] {
    const rows = this.sqlite
      .prepare(
        'SELECT id, room_id, display_name, color, created_at FROM members WHERE room_id = ? ORDER BY created_at ASC, id ASC',
      )
      .all(roomId);
    return rows.map(rowToMember);
  }

  getMemberById(memberId: string): Member | null {
    const row = this.sqlite
      .prepare(
        'SELECT id, room_id, display_name, color, created_at FROM members WHERE id = ?',
      )
      .get(memberId);
    return row ? rowToMember(row) : null;
  }

  addMember(roomId: string, input: CreateMemberInput): Member {
    const existingCount = this.listMembers(roomId).length;
    const color =
      input.color && input.color.trim()
        ? input.color.trim()
        : DEFAULT_MEMBER_COLORS[existingCount % DEFAULT_MEMBER_COLORS.length];

    const member: Member = {
      id: randomUUID(),
      roomId,
      displayName: input.displayName.trim(),
      color,
      createdAt: new Date().toISOString(),
    };

    this.sqlite
      .prepare(
        'INSERT INTO members (id, room_id, display_name, color, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(
        member.id,
        member.roomId,
        member.displayName,
        member.color,
        member.createdAt,
      );

    return member;
  }

  listCourses(roomId: string): CourseTemplate[] {
    const rows = this.sqlite
      .prepare(
        `SELECT id, room_id, code, title, term, units, cutoff_preset, custom_cutoffs, components, created_at
         FROM course_templates
         WHERE room_id = ?
         ORDER BY created_at ASC, id ASC`,
      )
      .all(roomId);
    return rows.map(rowToCourse);
  }

  getCourseById(courseId: string): CourseTemplate | null {
    const row = this.sqlite
      .prepare(
        `SELECT id, room_id, code, title, term, units, cutoff_preset, custom_cutoffs, components, created_at
         FROM course_templates
         WHERE id = ?`,
      )
      .get(courseId);
    return row ? rowToCourse(row) : null;
  }

  createCourse(roomId: string, input: CreateCourseInput): CourseTemplate {
    const cutoffPreset = input.cutoffPreset?.trim() || 'standard';
    const customCutoffs =
      input.customCutoffs ?? getPresetCutoffs(cutoffPreset);

    const course: CourseTemplate = {
      id: randomUUID(),
      roomId,
      code: input.code.trim(),
      title: input.title.trim(),
      term: input.term?.trim() ?? '',
      units: input.units ?? 3,
      cutoffPreset,
      customCutoffs,
      components: input.components ?? [],
      createdAt: new Date().toISOString(),
    };

    this.sqlite
      .prepare(
        `INSERT INTO course_templates
         (id, room_id, code, title, term, units, cutoff_preset, custom_cutoffs, components, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        course.id,
        course.roomId,
        course.code,
        course.title,
        course.term,
        course.units,
        course.cutoffPreset,
        JSON.stringify(course.customCutoffs),
        JSON.stringify(course.components),
        course.createdAt,
      );

    return course;
  }

  updateCourse(
    roomId: string,
    courseId: string,
    input: UpdateCourseInput,
  ): CourseTemplate | null {
    const existing = this.getCourseById(courseId);
    if (!existing || existing.roomId !== roomId) {
      return null;
    }

    const cutoffPreset =
      input.cutoffPreset !== undefined
        ? input.cutoffPreset.trim() || 'standard'
        : existing.cutoffPreset;

    const customCutoffs =
      input.customCutoffs !== undefined
        ? input.customCutoffs
        : input.cutoffPreset !== undefined &&
            cutoffPreset !== existing.cutoffPreset
          ? getPresetCutoffs(cutoffPreset)
          : existing.customCutoffs;

    const updated: CourseTemplate = {
      ...existing,
      code: input.code !== undefined ? input.code.trim() : existing.code,
      title: input.title !== undefined ? input.title.trim() : existing.title,
      term: input.term !== undefined ? input.term.trim() : existing.term,
      units: input.units !== undefined ? input.units : existing.units,
      cutoffPreset,
      customCutoffs,
      components:
        input.components !== undefined ? input.components : existing.components,
    };

    this.sqlite
      .prepare(
        `UPDATE course_templates
         SET code = ?, title = ?, term = ?, units = ?, cutoff_preset = ?, custom_cutoffs = ?, components = ?
         WHERE id = ? AND room_id = ?`,
      )
      .run(
        updated.code,
        updated.title,
        updated.term,
        updated.units,
        updated.cutoffPreset,
        JSON.stringify(updated.customCutoffs),
        JSON.stringify(updated.components),
        updated.id,
        roomId,
      );

    return updated;
  }

  deleteCourse(roomId: string, courseId: string): boolean {
    const result = this.sqlite
      .prepare('DELETE FROM course_templates WHERE id = ? AND room_id = ?')
      .run(courseId, roomId);
    return Number(result.changes) > 0;
  }

  listEnrollmentsByRoom(roomId: string): Enrollment[] {
    const rows = this.sqlite
      .prepare(
        `SELECT e.id, e.member_id, e.course_template_id, e.mode, e.direct_grade, e.direct_percentage, e.scores, e.visibility, e.updated_at
         FROM enrollments e
         INNER JOIN course_templates c ON c.id = e.course_template_id
         WHERE c.room_id = ?
         ORDER BY e.updated_at ASC, e.id ASC`,
      )
      .all(roomId);
    return rows.map(rowToEnrollment);
  }

  getEnrollmentById(enrollmentId: string): Enrollment | null {
    const row = this.sqlite
      .prepare(
        `SELECT id, member_id, course_template_id, mode, direct_grade, direct_percentage, scores, visibility, updated_at
         FROM enrollments
         WHERE id = ?`,
      )
      .get(enrollmentId);
    return row ? rowToEnrollment(row) : null;
  }

  getEnrollmentByMemberAndCourse(
    memberId: string,
    courseTemplateId: string,
  ): Enrollment | null {
    const row = this.sqlite
      .prepare(
        `SELECT id, member_id, course_template_id, mode, direct_grade, direct_percentage, scores, visibility, updated_at
         FROM enrollments
         WHERE member_id = ? AND course_template_id = ?`,
      )
      .get(memberId, courseTemplateId);
    return row ? rowToEnrollment(row) : null;
  }

  upsertEnrollment(input: UpsertEnrollmentInput): Enrollment {
    const existing = this.getEnrollmentByMemberAndCourse(
      input.memberId,
      input.courseTemplateId,
    );
    const updatedAt = new Date().toISOString();

    const mode = input.mode ?? existing?.mode ?? 'components';
    const visibility = input.visibility ?? existing?.visibility ?? 'components';
    const scores = input.scores ?? existing?.scores ?? {};

    const directGrade =
      input.directGrade === null
        ? undefined
        : input.directGrade !== undefined
          ? input.directGrade
          : existing?.directGrade;

    const directPercentage =
      input.directPercentage === null
        ? undefined
        : input.directPercentage !== undefined
          ? input.directPercentage
          : existing?.directPercentage;

    if (existing) {
      this.sqlite
        .prepare(
          `UPDATE enrollments
           SET mode = ?, direct_grade = ?, direct_percentage = ?, scores = ?, visibility = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          mode,
          directGrade ?? null,
          directPercentage ?? null,
          JSON.stringify(scores),
          visibility,
          updatedAt,
          existing.id,
        );

      const updated: Enrollment = {
        id: existing.id,
        memberId: existing.memberId,
        courseTemplateId: existing.courseTemplateId,
        mode,
        scores,
        visibility,
        updatedAt,
      };
      if (directGrade !== undefined) {
        updated.directGrade = directGrade;
      }
      if (directPercentage !== undefined) {
        updated.directPercentage = directPercentage;
      }
      return updated;
    }

    const created: Enrollment = {
      id: randomUUID(),
      memberId: input.memberId,
      courseTemplateId: input.courseTemplateId,
      mode,
      scores,
      visibility,
      updatedAt,
    };
    if (directGrade !== undefined) {
      created.directGrade = directGrade;
    }
    if (directPercentage !== undefined) {
      created.directPercentage = directPercentage;
    }

    this.sqlite
      .prepare(
        `INSERT INTO enrollments
         (id, member_id, course_template_id, mode, direct_grade, direct_percentage, scores, visibility, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        created.id,
        created.memberId,
        created.courseTemplateId,
        created.mode,
        directGrade ?? null,
        directPercentage ?? null,
        JSON.stringify(created.scores),
        created.visibility,
        created.updatedAt,
      );

    return created;
  }

  deleteEnrollment(roomId: string, enrollmentId: string): boolean {
    const result = this.sqlite
      .prepare(
        `DELETE FROM enrollments
         WHERE id = ?
           AND course_template_id IN (SELECT id FROM course_templates WHERE room_id = ?)`,
      )
      .run(enrollmentId, roomId);
    return Number(result.changes) > 0;
  }
}

export function createDb(dbPath = './sfu-grades.db'): GradeDatabase {
  return new GradeDatabase(dbPath);
}

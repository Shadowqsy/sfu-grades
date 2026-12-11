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
} from '../../shared/types';
import {
  CUTOFF_PRESETS,
  getPresetCutoffs,
  sanitizeRoomForViewer,
} from '../../shared/sfuGrading';

export const LOCAL_STORAGE_KEY = 'sfu_grades_local_v1';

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

export interface CreateRoomParams {
  name: string;
  code?: string;
}

export interface AddMemberParams {
  displayName: string;
  color?: string;
}

export interface CreateCourseParams {
  code: string;
  title: string;
  term?: string;
  units?: number;
  cutoffPreset?: string;
  customCutoffs?: CutoffTable;
  components?: ComponentDefinition[];
}

export interface UpdateCourseParams {
  code?: string;
  title?: string;
  term?: string;
  units?: number;
  cutoffPreset?: string;
  customCutoffs?: CutoffTable;
  components?: ComponentDefinition[];
}

export interface UpsertEnrollmentParams {
  memberId: string;
  courseTemplateId: string;
  mode?: 'components' | 'direct_grade';
  directGrade?: AnyGrade | null;
  directPercentage?: number | null;
  scores?: Record<string, ComponentScore | null>;
  visibility?: Visibility;
}

export interface GradeStore {
  readonly mode: 'local' | 'server';
  createRoom(params: CreateRoomParams): Promise<RoomSnapshot>;
  getRoom(code: string, viewerId?: string): Promise<RoomSnapshot | null>;
  addMember(roomCode: string, params: AddMemberParams): Promise<Member>;
  createCourse(
    roomCode: string,
    params: CreateCourseParams,
  ): Promise<CourseTemplate>;
  updateCourse(
    roomCode: string,
    courseId: string,
    params: UpdateCourseParams,
  ): Promise<CourseTemplate>;
  deleteCourse(roomCode: string, courseId: string): Promise<void>;
  upsertEnrollment(
    roomCode: string,
    params: UpsertEnrollmentParams,
  ): Promise<Enrollment>;
  deleteEnrollment(roomCode: string, enrollmentId: string): Promise<void>;
}

export class StoreError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'StoreError';
    this.status = status;
  }
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

interface LocalStorageEnvelope {
  version: 1;
  rooms: Record<string, RoomSnapshot>;
}

function createId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeRoomCode(code: string): string {
  return code.trim().toUpperCase();
}

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function resolveDefaultStorage(): StorageLike {
  try {
    if (
      typeof globalThis.localStorage !== 'undefined' &&
      globalThis.localStorage !== null
    ) {
      return globalThis.localStorage;
    }
  } catch {
    // Ignore security errors in restricted environments
  }
  return createMemoryStorage();
}

function cloneSnapshot(snapshot: RoomSnapshot): RoomSnapshot {
  return JSON.parse(JSON.stringify(snapshot)) as RoomSnapshot;
}

/**
 * Generates a realistic SFU sample RoomSnapshot with 4 courses (`CMPT 225`,
 * `MATH 152`, `STAT 270`, `CMPT 125`) and 3 friends (`Alex`, `Maya`, `Jordan`)
 * covering components, drop-lowest sub-items, direct grades, and all visibility modes.
 */
export function createSampleRoomSnapshot(roomCode = 'SFU-DEMO'): RoomSnapshot {
  const normalizedCode = normalizeRoomCode(roomCode) || 'SFU-DEMO';
  const roomId = `sample-room-${normalizedCode.toLowerCase()}`;
  const createdAt = '2026-09-02T16:00:00.000Z';

  const room: Room = {
    id: roomId,
    code: normalizedCode,
    name: 'SFU Burnaby Study Squad',
    createdAt,
  };

  const alexId = 'sample-member-alex';
  const mayaId = 'sample-member-maya';
  const jordanId = 'sample-member-jordan';

  const members: Member[] = [
    {
      id: alexId,
      roomId,
      displayName: 'Alex',
      color: '#CC0633',
      createdAt: '2026-09-02T16:05:00.000Z',
    },
    {
      id: mayaId,
      roomId,
      displayName: 'Maya',
      color: '#2563EB',
      createdAt: '2026-09-02T16:10:00.000Z',
    },
    {
      id: jordanId,
      roomId,
      displayName: 'Jordan',
      color: '#059669',
      createdAt: '2026-09-02T16:15:00.000Z',
    },
  ];

  const cmpt225Id = 'sample-course-cmpt225';
  const math152Id = 'sample-course-math152';
  const stat270Id = 'sample-course-stat270';
  const cmpt125Id = 'sample-course-cmpt125';

  const courses: CourseTemplate[] = [
    {
      id: cmpt225Id,
      roomId,
      code: 'CMPT 225',
      title: 'Data Structures & Programming',
      term: 'Fall 2026',
      units: 3,
      cutoffPreset: 'fas',
      customCutoffs: { ...CUTOFF_PRESETS.fas.cutoffs },
      components: [
        { id: 'cmpt225-labs', name: 'Labs', weight: 15, dropLowest: 1 },
        { id: 'cmpt225-assign', name: 'Assignments', weight: 25 },
        { id: 'cmpt225-midterm', name: 'Midterm', weight: 25 },
        { id: 'cmpt225-final', name: 'Final Exam', weight: 35 },
      ],
      createdAt: '2026-09-03T10:00:00.000Z',
    },
    {
      id: math152Id,
      roomId,
      code: 'MATH 152',
      title: 'Calculus II',
      term: 'Fall 2026',
      units: 3,
      cutoffPreset: 'standard',
      customCutoffs: { ...CUTOFF_PRESETS.standard.cutoffs },
      components: [
        { id: 'math152-quizzes', name: 'Quizzes', weight: 15, dropLowest: 1 },
        { id: 'math152-mt1', name: 'Midterm 1', weight: 20 },
        { id: 'math152-mt2', name: 'Midterm 2', weight: 20 },
        { id: 'math152-final', name: 'Final Exam', weight: 45 },
      ],
      createdAt: '2026-09-03T10:05:00.000Z',
    },
    {
      id: stat270Id,
      roomId,
      code: 'STAT 270',
      title: 'Introduction to Probability & Statistics',
      term: 'Fall 2026',
      units: 3,
      cutoffPreset: 'standard',
      customCutoffs: { ...CUTOFF_PRESETS.standard.cutoffs },
      components: [
        { id: 'stat270-assign', name: 'Assignments', weight: 20 },
        { id: 'stat270-midterm', name: 'Midterm', weight: 30 },
        { id: 'stat270-final', name: 'Final Exam', weight: 50 },
      ],
      createdAt: '2026-09-03T10:10:00.000Z',
    },
    {
      id: cmpt125Id,
      roomId,
      code: 'CMPT 125',
      title: 'Intro to Computing Science & Programming II',
      term: 'Summer 2026',
      units: 3,
      cutoffPreset: 'fas',
      customCutoffs: { ...CUTOFF_PRESETS.fas.cutoffs },
      components: [
        { id: 'cmpt125-labs', name: 'Labs', weight: 10 },
        { id: 'cmpt125-assign', name: 'Assignments', weight: 30 },
        { id: 'cmpt125-midterm', name: 'Midterm', weight: 20 },
        { id: 'cmpt125-final', name: 'Final Exam', weight: 40 },
      ],
      createdAt: '2026-05-05T10:00:00.000Z',
    },
  ];

  const enrollments: Enrollment[] = [
    // Alex — Fall 2026 & Summer 2026
    {
      id: 'sample-enr-alex-cmpt225',
      memberId: alexId,
      courseTemplateId: cmpt225Id,
      mode: 'components',
      scores: {
        'cmpt225-labs': {
          items: [
            { id: 'l1', label: 'Lab 1', earned: 9, total: 10 },
            { id: 'l2', label: 'Lab 2', earned: 6, total: 10 },
            { id: 'l3', label: 'Lab 3', earned: 10, total: 10 },
            { id: 'l4', label: 'Lab 4', earned: 9.5, total: 10 },
          ],
        },
        'cmpt225-assign': {
          items: [
            { id: 'a1', label: 'A1', earned: 44, total: 50 },
            { id: 'a2', label: 'A2', earned: 46, total: 50 },
            { id: 'a3', label: 'A3', earned: 43, total: 50 },
          ],
        },
        'cmpt225-midterm': { earned: 51, total: 60 },
        'cmpt225-final': null,
      },
      visibility: 'components',
      updatedAt: '2026-11-15T18:00:00.000Z',
    },
    {
      id: 'sample-enr-alex-math152',
      memberId: alexId,
      courseTemplateId: math152Id,
      mode: 'components',
      scores: {
        'math152-quizzes': {
          items: [
            { id: 'q1', label: 'Quiz 1', earned: 8, total: 10 },
            { id: 'q2', label: 'Quiz 2', earned: 9, total: 10 },
            { id: 'q3', label: 'Quiz 3', earned: 5, total: 10 },
            { id: 'q4', label: 'Quiz 4', earned: 9.5, total: 10 },
          ],
        },
        'math152-mt1': { earned: 39, total: 50 },
        'math152-mt2': { earned: 42, total: 50 },
        'math152-final': null,
      },
      visibility: 'components',
      updatedAt: '2026-11-16T18:00:00.000Z',
    },
    {
      id: 'sample-enr-alex-stat270',
      memberId: alexId,
      courseTemplateId: stat270Id,
      mode: 'components',
      scores: {
        'stat270-assign': { earned: 35, total: 40 },
        'stat270-midterm': { earned: 38, total: 50 },
        'stat270-final': null,
      },
      visibility: 'final_only',
      updatedAt: '2026-11-17T18:00:00.000Z',
    },
    {
      id: 'sample-enr-alex-cmpt125',
      memberId: alexId,
      courseTemplateId: cmpt125Id,
      mode: 'components',
      scores: {
        'cmpt125-labs': { earned: 92, total: 100 },
        'cmpt125-assign': { earned: 89, total: 100 },
        'cmpt125-midterm': { earned: 84, total: 100 },
        'cmpt125-final': { earned: 88, total: 100 },
      },
      visibility: 'components',
      updatedAt: '2026-08-20T18:00:00.000Z',
    },

    // Maya — Fall 2026 & Summer 2026
    {
      id: 'sample-enr-maya-cmpt225',
      memberId: mayaId,
      courseTemplateId: cmpt225Id,
      mode: 'components',
      scores: {
        'cmpt225-labs': {
          items: [
            { id: 'l1', label: 'Lab 1', earned: 10, total: 10 },
            { id: 'l2', label: 'Lab 2', earned: 9, total: 10 },
            { id: 'l3', label: 'Lab 3', earned: 9.5, total: 10 },
            { id: 'l4', label: 'Lab 4', earned: 10, total: 10 },
          ],
        },
        'cmpt225-assign': {
          items: [
            { id: 'a1', label: 'A1', earned: 48, total: 50 },
            { id: 'a2', label: 'A2', earned: 47, total: 50 },
            { id: 'a3', label: 'A3', earned: 49, total: 50 },
          ],
        },
        'cmpt225-midterm': { earned: 55, total: 60 },
        'cmpt225-final': null,
      },
      visibility: 'components',
      updatedAt: '2026-11-16T12:00:00.000Z',
    },
    {
      id: 'sample-enr-maya-math152',
      memberId: mayaId,
      courseTemplateId: math152Id,
      mode: 'components',
      scores: {
        'math152-quizzes': { earned: 27, total: 30 },
        'math152-mt1': { earned: 44, total: 50 },
        'math152-mt2': { earned: 46, total: 50 },
        'math152-final': null,
      },
      visibility: 'final_only',
      updatedAt: '2026-11-16T14:00:00.000Z',
    },
    {
      id: 'sample-enr-maya-stat270',
      memberId: mayaId,
      courseTemplateId: stat270Id,
      mode: 'components',
      scores: {
        'stat270-assign': { earned: 38, total: 40 },
        'stat270-midterm': { earned: 43, total: 50 },
        'stat270-final': null,
      },
      visibility: 'components',
      updatedAt: '2026-11-17T12:00:00.000Z',
    },
    {
      id: 'sample-enr-maya-cmpt125',
      memberId: mayaId,
      courseTemplateId: cmpt125Id,
      mode: 'direct_grade',
      directGrade: 'A+',
      directPercentage: 93,
      scores: {},
      visibility: 'components',
      updatedAt: '2026-08-21T12:00:00.000Z',
    },

    // Jordan — Fall 2026 & Summer 2026
    {
      id: 'sample-enr-jordan-cmpt225',
      memberId: jordanId,
      courseTemplateId: cmpt225Id,
      mode: 'components',
      scores: {
        'cmpt225-labs': { earned: 26, total: 30 },
        'cmpt225-assign': { earned: 120, total: 150 },
        'cmpt225-midterm': { earned: 45, total: 60 },
        'cmpt225-final': null,
      },
      visibility: 'final_only',
      updatedAt: '2026-11-15T20:00:00.000Z',
    },
    {
      id: 'sample-enr-jordan-math152',
      memberId: jordanId,
      courseTemplateId: math152Id,
      mode: 'components',
      scores: {
        'math152-quizzes': { earned: 22, total: 30 },
        'math152-mt1': { earned: 34, total: 50 },
        'math152-mt2': { earned: 36, total: 50 },
        'math152-final': null,
      },
      visibility: 'private',
      updatedAt: '2026-11-16T20:00:00.000Z',
    },
    {
      id: 'sample-enr-jordan-stat270',
      memberId: jordanId,
      courseTemplateId: stat270Id,
      mode: 'components',
      scores: {
        'stat270-assign': { earned: 34, total: 40 },
        'stat270-midterm': { earned: 41, total: 50 },
        'stat270-final': null,
      },
      visibility: 'components',
      updatedAt: '2026-11-17T20:00:00.000Z',
    },
    {
      id: 'sample-enr-jordan-cmpt125',
      memberId: jordanId,
      courseTemplateId: cmpt125Id,
      mode: 'direct_grade',
      directGrade: 'B+',
      directPercentage: 78,
      scores: {},
      visibility: 'components',
      updatedAt: '2026-08-22T12:00:00.000Z',
    },
  ];

  return {
    room,
    members,
    courses,
    enrollments,
  };
}

/**
 * Local-first GradeStore backed by browser `localStorage` (`sfu_grades_local_v1`).
 * Requires zero backend server and supports privacy-preserving share links.
 */
export class LocalGradeStore implements GradeStore {
  readonly mode = 'local' as const;
  private readonly storage: StorageLike;
  private readonly storageKey: string;

  constructor(
    storage: StorageLike = resolveDefaultStorage(),
    storageKey = LOCAL_STORAGE_KEY,
  ) {
    this.storage = storage;
    this.storageKey = storageKey;
  }

  private readAll(): Record<string, RoomSnapshot> {
    const raw = this.storage.getItem(this.storageKey);
    if (!raw) {
      return {};
    }
    try {
      const parsed = JSON.parse(raw) as Partial<LocalStorageEnvelope>;
      if (parsed && typeof parsed.rooms === 'object' && parsed.rooms !== null) {
        return parsed.rooms;
      }
      return {};
    } catch {
      return {};
    }
  }

  private writeAll(rooms: Record<string, RoomSnapshot>): void {
    const envelope: LocalStorageEnvelope = {
      version: 1,
      rooms,
    };
    this.storage.setItem(this.storageKey, JSON.stringify(envelope));
  }

  private generateUniqueRoomCode(rooms: Record<string, RoomSnapshot>): string {
    for (let attempt = 0; attempt < 32; attempt++) {
      let suffix = '';
      for (let i = 0; i < 4; i++) {
        const idx = Math.floor(Math.random() * ROOM_CODE_ALPHABET.length);
        suffix += ROOM_CODE_ALPHABET[idx];
      }
      const candidate = `SFU-${suffix}`;
      if (!rooms[candidate]) {
        return candidate;
      }
    }
    return `SFU-${createId().slice(0, 6).toUpperCase()}`;
  }

  private requireRoom(
    rooms: Record<string, RoomSnapshot>,
    roomCode: string,
  ): RoomSnapshot {
    const normalized = normalizeRoomCode(roomCode);
    const snapshot = rooms[normalized];
    if (!snapshot) {
      throw new StoreError('Room not found', 404);
    }
    return snapshot;
  }

  listRooms(): RoomSnapshot[] {
    const rooms = this.readAll();
    return Object.values(rooms).map(cloneSnapshot);
  }

  saveSnapshot(snapshot: RoomSnapshot): RoomSnapshot {
    const rooms = this.readAll();
    const normalizedCode = normalizeRoomCode(snapshot.room.code);
    const stored = cloneSnapshot({
      ...snapshot,
      room: {
        ...snapshot.room,
        code: normalizedCode,
      },
    });
    rooms[normalizedCode] = stored;
    this.writeAll(rooms);
    return cloneSnapshot(stored);
  }

  deleteRoom(roomCode: string): void {
    const rooms = this.readAll();
    const normalized = normalizeRoomCode(roomCode);
    if (rooms[normalized]) {
      delete rooms[normalized];
      this.writeAll(rooms);
    }
  }

  seedSampleRoom(roomCode = 'SFU-DEMO'): RoomSnapshot {
    const sample = createSampleRoomSnapshot(roomCode);
    return this.saveSnapshot(sample);
  }

  async createDefaultLocalRoom(
    memberName = 'Me',
    roomName = 'My SFU Grades',
  ): Promise<RoomSnapshot> {
    const snapshot = await this.createRoom({ name: roomName });
    const trimmedMember = memberName.trim();
    if (trimmedMember) {
      const member = await this.addMember(snapshot.room.code, {
        displayName: trimmedMember,
      });
      return {
        ...snapshot,
        members: [member],
      };
    }
    return snapshot;
  }

  async createRoom(params: CreateRoomParams): Promise<RoomSnapshot> {
    const name = params.name.trim();
    if (!name) {
      throw new StoreError('name is required', 400);
    }

    const rooms = this.readAll();
    let code: string;
    if (params.code !== undefined) {
      const trimmed = params.code.trim();
      if (!trimmed) {
        throw new StoreError('code must be a non-empty string', 400);
      }
      if (/[\s/]/.test(trimmed)) {
        throw new StoreError('code cannot contain whitespace or slashes', 400);
      }
      code = normalizeRoomCode(trimmed);
      if (rooms[code]) {
        throw new StoreError(`Room code "${code}" already exists`, 409);
      }
    } else {
      code = this.generateUniqueRoomCode(rooms);
    }

    const snapshot: RoomSnapshot = {
      room: {
        id: createId(),
        code,
        name,
        createdAt: new Date().toISOString(),
      },
      members: [],
      courses: [],
      enrollments: [],
    };

    rooms[code] = snapshot;
    this.writeAll(rooms);
    return cloneSnapshot(snapshot);
  }

  async getRoom(code: string, viewerId?: string): Promise<RoomSnapshot | null> {
    const rooms = this.readAll();
    const normalized = normalizeRoomCode(code);
    const snapshot = rooms[normalized];
    if (!snapshot) {
      return null;
    }

    const copy = cloneSnapshot(snapshot);
    const trimmedViewer = viewerId?.trim();
    if (trimmedViewer) {
      return sanitizeRoomForViewer(copy, trimmedViewer);
    }
    return copy;
  }

  async addMember(roomCode: string, params: AddMemberParams): Promise<Member> {
    const displayName = params.displayName.trim();
    if (!displayName) {
      throw new StoreError('displayName is required', 400);
    }

    const rooms = this.readAll();
    const snapshot = this.requireRoom(rooms, roomCode);
    const color =
      params.color && params.color.trim()
        ? params.color.trim()
        : DEFAULT_MEMBER_COLORS[
            snapshot.members.length % DEFAULT_MEMBER_COLORS.length
          ];

    const member: Member = {
      id: createId(),
      roomId: snapshot.room.id,
      displayName,
      color,
      createdAt: new Date().toISOString(),
    };

    snapshot.members.push(member);
    this.writeAll(rooms);
    return { ...member };
  }

  async createCourse(
    roomCode: string,
    params: CreateCourseParams,
  ): Promise<CourseTemplate> {
    const code = params.code.trim();
    const title = params.title.trim();
    if (!code) {
      throw new StoreError('code is required', 400);
    }
    if (!title) {
      throw new StoreError('title is required', 400);
    }

    const rooms = this.readAll();
    const snapshot = this.requireRoom(rooms, roomCode);

    const cutoffPreset = params.cutoffPreset?.trim() || 'standard';
    const customCutoffs = params.customCutoffs
      ? { ...params.customCutoffs }
      : getPresetCutoffs(cutoffPreset);
    const components: ComponentDefinition[] = (params.components ?? []).map(
      (comp) => ({
        ...comp,
        id: comp.id || createId(),
      }),
    );

    const course: CourseTemplate = {
      id: createId(),
      roomId: snapshot.room.id,
      code,
      title,
      term: params.term?.trim() ?? '',
      units: params.units ?? 3,
      cutoffPreset,
      customCutoffs,
      components,
      createdAt: new Date().toISOString(),
    };

    snapshot.courses.push(course);
    this.writeAll(rooms);
    return cloneSnapshot({ ...snapshot, courses: [course] }).courses[0];
  }

  async updateCourse(
    roomCode: string,
    courseId: string,
    params: UpdateCourseParams,
  ): Promise<CourseTemplate> {
    const rooms = this.readAll();
    const snapshot = this.requireRoom(rooms, roomCode);

    const idx = snapshot.courses.findIndex((c) => c.id === courseId);
    if (idx === -1) {
      throw new StoreError('Course not found', 404);
    }

    const existing = snapshot.courses[idx];
    const cutoffPreset =
      params.cutoffPreset !== undefined
        ? params.cutoffPreset.trim() || 'standard'
        : existing.cutoffPreset;

    const customCutoffs =
      params.customCutoffs !== undefined
        ? { ...params.customCutoffs }
        : params.cutoffPreset !== undefined &&
            cutoffPreset !== existing.cutoffPreset
          ? getPresetCutoffs(cutoffPreset)
          : { ...existing.customCutoffs };

    const updated: CourseTemplate = {
      ...existing,
      code: params.code !== undefined ? params.code.trim() : existing.code,
      title: params.title !== undefined ? params.title.trim() : existing.title,
      term: params.term !== undefined ? params.term.trim() : existing.term,
      units: params.units !== undefined ? params.units : existing.units,
      cutoffPreset,
      customCutoffs,
      components:
        params.components !== undefined
          ? params.components.map((c) => ({ ...c, id: c.id || createId() }))
          : existing.components.map((c) => ({ ...c })),
    };

    snapshot.courses[idx] = updated;
    this.writeAll(rooms);
    return cloneSnapshot({ ...snapshot, courses: [updated] }).courses[0];
  }

  async deleteCourse(roomCode: string, courseId: string): Promise<void> {
    const rooms = this.readAll();
    const snapshot = this.requireRoom(rooms, roomCode);

    const before = snapshot.courses.length;
    snapshot.courses = snapshot.courses.filter((c) => c.id !== courseId);
    if (snapshot.courses.length === before) {
      throw new StoreError('Course not found', 404);
    }

    snapshot.enrollments = snapshot.enrollments.filter(
      (e) => e.courseTemplateId !== courseId,
    );
    this.writeAll(rooms);
  }

  async upsertEnrollment(
    roomCode: string,
    params: UpsertEnrollmentParams,
  ): Promise<Enrollment> {
    const rooms = this.readAll();
    const snapshot = this.requireRoom(rooms, roomCode);

    const memberExists = snapshot.members.some((m) => m.id === params.memberId);
    if (!memberExists) {
      throw new StoreError('Member not found in room', 404);
    }

    const courseExists = snapshot.courses.some(
      (c) => c.id === params.courseTemplateId,
    );
    if (!courseExists) {
      throw new StoreError('Course not found in room', 404);
    }

    const existingIdx = snapshot.enrollments.findIndex(
      (e) =>
        e.memberId === params.memberId &&
        e.courseTemplateId === params.courseTemplateId,
    );
    const existing =
      existingIdx !== -1 ? snapshot.enrollments[existingIdx] : undefined;

    const updatedAt = new Date().toISOString();
    const mode = params.mode ?? existing?.mode ?? 'components';
    const visibility = params.visibility ?? existing?.visibility ?? 'components';
    const scores = params.scores ?? existing?.scores ?? {};

    const directGrade =
      params.directGrade === null
        ? undefined
        : params.directGrade !== undefined
          ? params.directGrade
          : existing?.directGrade;

    const directPercentage =
      params.directPercentage === null
        ? undefined
        : params.directPercentage !== undefined
          ? params.directPercentage
          : existing?.directPercentage;

    const enrollment: Enrollment = {
      id: existing?.id ?? createId(),
      memberId: params.memberId,
      courseTemplateId: params.courseTemplateId,
      mode,
      scores: JSON.parse(JSON.stringify(scores)) as Record<
        string,
        ComponentScore | null
      >,
      visibility,
      updatedAt,
    };

    if (directGrade !== undefined) {
      enrollment.directGrade = directGrade;
    }
    if (directPercentage !== undefined) {
      enrollment.directPercentage = directPercentage;
    }

    if (existingIdx !== -1) {
      snapshot.enrollments[existingIdx] = enrollment;
    } else {
      snapshot.enrollments.push(enrollment);
    }

    this.writeAll(rooms);
    return cloneSnapshot({ ...snapshot, enrollments: [enrollment] })
      .enrollments[0];
  }

  async deleteEnrollment(roomCode: string, enrollmentId: string): Promise<void> {
    const rooms = this.readAll();
    const snapshot = this.requireRoom(rooms, roomCode);

    const before = snapshot.enrollments.length;
    snapshot.enrollments = snapshot.enrollments.filter(
      (e) => e.id !== enrollmentId,
    );
    if (snapshot.enrollments.length === before) {
      throw new StoreError('Enrollment not found', 404);
    }

    this.writeAll(rooms);
  }
}

/**
 * Shared Room Server GradeStore (Option 2) talking to the Express + SQLite API.
 */
export class ServerGradeStore implements GradeStore {
  readonly mode = 'server' as const;
  private readonly baseUrl: string;

  constructor(baseUrl = '') {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const headers: Record<string, string> = {};
    if (init?.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        ...headers,
        ...(init?.headers as Record<string, string> | undefined),
      },
    });

    if (!res.ok) {
      let message = `Request failed with status ${res.status}`;
      try {
        const body = (await res.json()) as { error?: unknown };
        if (typeof body?.error === 'string' && body.error) {
          message = body.error;
        }
      } catch {
        // Ignore JSON parse errors on error bodies
      }
      throw new StoreError(message, res.status);
    }

    return (await res.json()) as T;
  }

  async createRoom(params: CreateRoomParams): Promise<RoomSnapshot> {
    return this.request<RoomSnapshot>('/api/rooms', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async getRoom(code: string, viewerId?: string): Promise<RoomSnapshot | null> {
    const encodedCode = encodeURIComponent(normalizeRoomCode(code));
    const query = viewerId?.trim()
      ? `?viewerId=${encodeURIComponent(viewerId.trim())}`
      : '';
    try {
      return await this.request<RoomSnapshot>(
        `/api/rooms/${encodedCode}${query}`,
      );
    } catch (err) {
      if (err instanceof StoreError && err.status === 404) {
        return null;
      }
      throw err;
    }
  }

  async addMember(roomCode: string, params: AddMemberParams): Promise<Member> {
    const encodedCode = encodeURIComponent(normalizeRoomCode(roomCode));
    return this.request<Member>(`/api/rooms/${encodedCode}/members`, {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async createCourse(
    roomCode: string,
    params: CreateCourseParams,
  ): Promise<CourseTemplate> {
    const encodedCode = encodeURIComponent(normalizeRoomCode(roomCode));
    return this.request<CourseTemplate>(`/api/rooms/${encodedCode}/courses`, {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async updateCourse(
    roomCode: string,
    courseId: string,
    params: UpdateCourseParams,
  ): Promise<CourseTemplate> {
    const encodedCode = encodeURIComponent(normalizeRoomCode(roomCode));
    const encodedCourseId = encodeURIComponent(courseId);
    return this.request<CourseTemplate>(
      `/api/rooms/${encodedCode}/courses/${encodedCourseId}`,
      {
        method: 'PUT',
        body: JSON.stringify(params),
      },
    );
  }

  async deleteCourse(roomCode: string, courseId: string): Promise<void> {
    const encodedCode = encodeURIComponent(normalizeRoomCode(roomCode));
    const encodedCourseId = encodeURIComponent(courseId);
    await this.request<{ ok: boolean; deletedId: string }>(
      `/api/rooms/${encodedCode}/courses/${encodedCourseId}`,
      { method: 'DELETE' },
    );
  }

  async upsertEnrollment(
    roomCode: string,
    params: UpsertEnrollmentParams,
  ): Promise<Enrollment> {
    const encodedCode = encodeURIComponent(normalizeRoomCode(roomCode));
    return this.request<Enrollment>(`/api/rooms/${encodedCode}/enrollments`, {
      method: 'PUT',
      body: JSON.stringify(params),
    });
  }

  async deleteEnrollment(roomCode: string, enrollmentId: string): Promise<void> {
    const encodedCode = encodeURIComponent(normalizeRoomCode(roomCode));
    const encodedEnrollmentId = encodeURIComponent(enrollmentId);
    await this.request<{ ok: boolean; deletedId: string }>(
      `/api/rooms/${encodedCode}/enrollments/${encodedEnrollmentId}`,
      { method: 'DELETE' },
    );
  }
}

/**
 * Pings `/api/health` with a short timeout so the UI can detect whether
 * the Option 2 shared room server is online.
 */
export async function checkServerHealth(
  baseUrl = '',
  timeoutMs = 2000,
): Promise<boolean> {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${normalizedBase}/api/health`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!res.ok) {
      return false;
    }
    const data = (await res.json()) as { ok?: unknown };
    return data?.ok === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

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
  SubItemScore,
  Visibility,
} from '../../shared/types';
import {
  LETTER_GRADE_ORDER,
  SPECIAL_GRADES,
  sanitizeRoomForViewer,
} from '../../shared/sfuGrading';

const SHARE_PAYLOAD_VERSION = 1;
const SHARE_VIEWER_SENTINEL = '__share_viewer__';

const VALID_GRADES = new Set<string>([...LETTER_GRADE_ORDER, ...SPECIAL_GRADES]);
const VALID_VISIBILITIES = new Set<string>([
  'components',
  'final_only',
  'private',
]);
const VALID_MODES = new Set<string>(['components', 'direct_grade']);

interface ShareEnvelopeV1 {
  v: 1;
  snapshot: RoomSnapshot;
}

export class ShareCodecError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ShareCodecError';
  }
}

function createId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base64UrlToBytes(encoded: string): Uint8Array {
  const trimmed = encoded.trim();
  if (!trimmed || !/^[A-Za-z0-9\-_]+$/.test(trimmed)) {
    throw new ShareCodecError('Share code contains invalid characters');
  }
  if (trimmed.length % 4 === 1) {
    throw new ShareCodecError('Share code has invalid length');
  }

  const base64 = trimmed.replace(/-/g, '+').replace(/_/g, '/');
  const paddingNeeded = (4 - (base64.length % 4)) % 4;
  const padded = base64 + '='.repeat(paddingNeeded);

  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    throw new ShareCodecError('Share code is not valid base64url');
  }

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new ShareCodecError(`Invalid ${field} in share payload`);
  }
  return value;
}

function assertString(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new ShareCodecError(`Invalid ${field} in share payload`);
  }
  return value;
}

function assertFiniteNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ShareCodecError(`Invalid ${field} in share payload`);
  }
  return value;
}

function validateRoom(raw: unknown): Room {
  if (!isPlainObject(raw)) {
    throw new ShareCodecError('Missing room metadata in share payload');
  }
  return {
    id: assertNonEmptyString(raw.id, 'room.id'),
    code: assertNonEmptyString(raw.code, 'room.code'),
    name: assertNonEmptyString(raw.name, 'room.name'),
    createdAt: assertString(raw.createdAt, 'room.createdAt'),
  };
}

function validateMember(raw: unknown, idx: number): Member {
  if (!isPlainObject(raw)) {
    throw new ShareCodecError(`Invalid member at index ${idx}`);
  }
  return {
    id: assertNonEmptyString(raw.id, `members[${idx}].id`),
    roomId: assertNonEmptyString(raw.roomId, `members[${idx}].roomId`),
    displayName: assertNonEmptyString(
      raw.displayName,
      `members[${idx}].displayName`,
    ),
    color: assertNonEmptyString(raw.color, `members[${idx}].color`),
    createdAt: assertString(raw.createdAt, `members[${idx}].createdAt`),
  };
}

function validateCutoffTable(raw: unknown, courseIdx: number): CutoffTable {
  if (!isPlainObject(raw)) {
    throw new ShareCodecError(
      `Invalid customCutoffs on courses[${courseIdx}]`,
    );
  }
  const table = {} as CutoffTable;
  for (const grade of LETTER_GRADE_ORDER) {
    table[grade] = assertFiniteNumber(
      raw[grade],
      `courses[${courseIdx}].customCutoffs.${grade}`,
    );
  }
  return table;
}

function validateComponents(
  raw: unknown,
  courseIdx: number,
): ComponentDefinition[] {
  if (!Array.isArray(raw)) {
    throw new ShareCodecError(`Invalid components on courses[${courseIdx}]`);
  }
  return raw.map((item, compIdx) => {
    if (!isPlainObject(item)) {
      throw new ShareCodecError(
        `Invalid component at courses[${courseIdx}].components[${compIdx}]`,
      );
    }
    const weight = assertFiniteNumber(
      item.weight,
      `courses[${courseIdx}].components[${compIdx}].weight`,
    );
    if (weight < 0) {
      throw new ShareCodecError(
        `Negative weight on courses[${courseIdx}].components[${compIdx}]`,
      );
    }
    const comp: ComponentDefinition = {
      id: assertNonEmptyString(
        item.id,
        `courses[${courseIdx}].components[${compIdx}].id`,
      ),
      name: assertNonEmptyString(
        item.name,
        `courses[${courseIdx}].components[${compIdx}].name`,
      ),
      weight,
    };
    if (item.dropLowest !== undefined) {
      const dropLowest = assertFiniteNumber(
        item.dropLowest,
        `courses[${courseIdx}].components[${compIdx}].dropLowest`,
      );
      if (dropLowest < 0) {
        throw new ShareCodecError(
          `Negative dropLowest on courses[${courseIdx}].components[${compIdx}]`,
        );
      }
      comp.dropLowest = Math.floor(dropLowest);
    }
    return comp;
  });
}

function validateCourse(raw: unknown, idx: number): CourseTemplate {
  if (!isPlainObject(raw)) {
    throw new ShareCodecError(`Invalid course at index ${idx}`);
  }
  const units = assertFiniteNumber(raw.units, `courses[${idx}].units`);
  if (units <= 0) {
    throw new ShareCodecError(`Invalid units on courses[${idx}]`);
  }
  return {
    id: assertNonEmptyString(raw.id, `courses[${idx}].id`),
    roomId: assertNonEmptyString(raw.roomId, `courses[${idx}].roomId`),
    code: assertNonEmptyString(raw.code, `courses[${idx}].code`),
    title: assertNonEmptyString(raw.title, `courses[${idx}].title`),
    term: assertString(raw.term, `courses[${idx}].term`),
    units,
    cutoffPreset: assertNonEmptyString(
      raw.cutoffPreset,
      `courses[${idx}].cutoffPreset`,
    ),
    customCutoffs: validateCutoffTable(raw.customCutoffs, idx),
    components: validateComponents(raw.components, idx),
    createdAt: assertString(raw.createdAt, `courses[${idx}].createdAt`),
  };
}

function validateSubItem(
  raw: unknown,
  enrIdx: number,
  compId: string,
  subIdx: number,
): SubItemScore {
  if (!isPlainObject(raw)) {
    throw new ShareCodecError(
      `Invalid sub-item on enrollments[${enrIdx}].scores.${compId}[${subIdx}]`,
    );
  }
  return {
    id: assertNonEmptyString(
      raw.id,
      `enrollments[${enrIdx}].scores.${compId}[${subIdx}].id`,
    ),
    label: assertString(
      raw.label,
      `enrollments[${enrIdx}].scores.${compId}[${subIdx}].label`,
    ),
    earned: assertFiniteNumber(
      raw.earned,
      `enrollments[${enrIdx}].scores.${compId}[${subIdx}].earned`,
    ),
    total: assertFiniteNumber(
      raw.total,
      `enrollments[${enrIdx}].scores.${compId}[${subIdx}].total`,
    ),
  };
}

function validateScores(
  raw: unknown,
  enrIdx: number,
): Record<string, ComponentScore | null> {
  if (!isPlainObject(raw)) {
    throw new ShareCodecError(`Invalid scores on enrollments[${enrIdx}]`);
  }
  const scores: Record<string, ComponentScore | null> = {};
  for (const [compId, rawScore] of Object.entries(raw)) {
    if (rawScore === null) {
      scores[compId] = null;
      continue;
    }
    if (!isPlainObject(rawScore)) {
      throw new ShareCodecError(
        `Invalid score on enrollments[${enrIdx}].scores.${compId}`,
      );
    }
    if ('items' in rawScore) {
      if (!Array.isArray(rawScore.items)) {
        throw new ShareCodecError(
          `Invalid items array on enrollments[${enrIdx}].scores.${compId}`,
        );
      }
      scores[compId] = {
        items: rawScore.items.map((item, subIdx) =>
          validateSubItem(item, enrIdx, compId, subIdx),
        ),
      };
      continue;
    }
    scores[compId] = {
      earned: assertFiniteNumber(
        rawScore.earned,
        `enrollments[${enrIdx}].scores.${compId}.earned`,
      ),
      total: assertFiniteNumber(
        rawScore.total,
        `enrollments[${enrIdx}].scores.${compId}.total`,
      ),
    };
  }
  return scores;
}

function validateEnrollment(raw: unknown, idx: number): Enrollment {
  if (!isPlainObject(raw)) {
    throw new ShareCodecError(`Invalid enrollment at index ${idx}`);
  }
  const mode = assertNonEmptyString(raw.mode, `enrollments[${idx}].mode`);
  if (!VALID_MODES.has(mode)) {
    throw new ShareCodecError(`Invalid mode on enrollments[${idx}]`);
  }
  const visibility = assertNonEmptyString(
    raw.visibility,
    `enrollments[${idx}].visibility`,
  );
  if (!VALID_VISIBILITIES.has(visibility)) {
    throw new ShareCodecError(`Invalid visibility on enrollments[${idx}]`);
  }

  const enrollment: Enrollment = {
    id: assertNonEmptyString(raw.id, `enrollments[${idx}].id`),
    memberId: assertNonEmptyString(raw.memberId, `enrollments[${idx}].memberId`),
    courseTemplateId: assertNonEmptyString(
      raw.courseTemplateId,
      `enrollments[${idx}].courseTemplateId`,
    ),
    mode: mode as 'components' | 'direct_grade',
    scores: validateScores(raw.scores, idx),
    visibility: visibility as Visibility,
    updatedAt: assertString(raw.updatedAt, `enrollments[${idx}].updatedAt`),
  };

  if (raw.directGrade !== undefined) {
    if (
      typeof raw.directGrade !== 'string' ||
      !VALID_GRADES.has(raw.directGrade)
    ) {
      throw new ShareCodecError(`Invalid directGrade on enrollments[${idx}]`);
    }
    enrollment.directGrade = raw.directGrade as AnyGrade;
  }

  if (raw.directPercentage !== undefined) {
    enrollment.directPercentage = assertFiniteNumber(
      raw.directPercentage,
      `enrollments[${idx}].directPercentage`,
    );
  }

  return enrollment;
}

function validateSnapshot(raw: unknown): RoomSnapshot {
  if (!isPlainObject(raw)) {
    throw new ShareCodecError('Share payload snapshot must be an object');
  }
  if (!Array.isArray(raw.members)) {
    throw new ShareCodecError('Share payload members must be an array');
  }
  if (!Array.isArray(raw.courses)) {
    throw new ShareCodecError('Share payload courses must be an array');
  }
  if (!Array.isArray(raw.enrollments)) {
    throw new ShareCodecError('Share payload enrollments must be an array');
  }

  return {
    room: validateRoom(raw.room),
    members: raw.members.map(validateMember),
    courses: raw.courses.map(validateCourse),
    enrollments: raw.enrollments.map(validateEnrollment),
  };
}

/**
 * Normalizes a course's code and term so equivalent courses across two local rooms
 * (e.g., "cmpt 225" / "CMPT225" in "Fall 2026") match during snapshot merging.
 */
export function normalizeCourseMergeKey(code: string, term: string): string {
  const normalizedCode = code.replace(/\s+/g, '').toUpperCase();
  const normalizedTerm = term.trim().replace(/\s+/g, ' ').toUpperCase();
  return `${normalizedCode}::${normalizedTerm}`;
}

/**
 * Encodes a RoomSnapshot (or a single member's slice of a room) into a compact
 * URL-safe base64url string. Applies privacy sanitization so `private` enrollments
 * are omitted and `final_only` enrollments strip raw component scores.
 */
export function encodeSharePayload(
  snapshot: RoomSnapshot,
  ownerMemberId?: string,
): string {
  const sanitized = sanitizeRoomForViewer(snapshot, SHARE_VIEWER_SENTINEL);
  let exportSnapshot: RoomSnapshot;

  if (ownerMemberId !== undefined) {
    const owner = sanitized.members.find((m) => m.id === ownerMemberId);
    if (!owner) {
      throw new ShareCodecError(
        `Member "${ownerMemberId}" not found in room snapshot`,
      );
    }

    const ownerEnrollments = sanitized.enrollments.filter(
      (e) => e.memberId === ownerMemberId,
    );
    const referencedCourseIds = new Set(
      ownerEnrollments.map((e) => e.courseTemplateId),
    );
    const ownerCourses = sanitized.courses.filter((c) =>
      referencedCourseIds.has(c.id),
    );

    exportSnapshot = {
      room: { ...sanitized.room },
      members: [{ ...owner }],
      courses: ownerCourses,
      enrollments: ownerEnrollments,
    };
  } else {
    exportSnapshot = sanitized;
  }

  const envelope: ShareEnvelopeV1 = {
    v: SHARE_PAYLOAD_VERSION,
    snapshot: exportSnapshot,
  };
  const json = JSON.stringify(envelope);
  const bytes = new TextEncoder().encode(json);
  return bytesToBase64Url(bytes);
}

/**
 * Decodes and validates a base64url share code produced by `encodeSharePayload`.
 * Throws `ShareCodecError` if the code is malformed, corrupt, or invalid.
 */
export function decodeSharePayload(code: string): RoomSnapshot {
  if (typeof code !== 'string') {
    throw new ShareCodecError('Share code must be a string');
  }

  const bytes = base64UrlToBytes(code);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new ShareCodecError('Share code does not contain valid UTF-8 data');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ShareCodecError('Share code does not contain valid JSON');
  }

  if (!isPlainObject(parsed) || parsed.v !== SHARE_PAYLOAD_VERSION) {
    throw new ShareCodecError('Unsupported or invalid share payload version');
  }

  return validateSnapshot(parsed.snapshot);
}

function buildComponentIdMap(
  incomingCourse: CourseTemplate,
  existingCourse: CourseTemplate,
): Map<string, string> {
  const map = new Map<string, string>();
  const usedExistingIds = new Set<string>();

  for (const incComp of incomingCourse.components) {
    const exactMatch = existingCourse.components.find(
      (c) => c.id === incComp.id && !usedExistingIds.has(c.id),
    );
    if (exactMatch) {
      map.set(incComp.id, exactMatch.id);
      usedExistingIds.add(exactMatch.id);
    }
  }

  for (const incComp of incomingCourse.components) {
    if (map.has(incComp.id)) {
      continue;
    }
    const normalizedName = incComp.name.trim().toLowerCase();
    const nameMatch = existingCourse.components.find(
      (c) =>
        !usedExistingIds.has(c.id) &&
        c.name.trim().toLowerCase() === normalizedName,
    );
    if (nameMatch) {
      map.set(incComp.id, nameMatch.id);
      usedExistingIds.add(nameMatch.id);
    }
  }

  return map;
}

function remapScores(
  scores: Record<string, ComponentScore | null>,
  componentIdMap: Map<string, string>,
): Record<string, ComponentScore | null> {
  const remapped: Record<string, ComponentScore | null> = {};
  for (const [compId, score] of Object.entries(scores)) {
    const targetCompId = componentIdMap.get(compId) ?? compId;
    remapped[targetCompId] = cloneScore(score);
  }
  return remapped;
}

function cloneScore(score: ComponentScore | null): ComponentScore | null {
  if (score === null) {
    return null;
  }
  if ('items' in score) {
    return {
      items: score.items.map((item) => ({ ...item })),
    };
  }
  return { earned: score.earned, total: score.total };
}

function cloneCourse(course: CourseTemplate, roomId: string): CourseTemplate {
  return {
    ...course,
    roomId,
    customCutoffs: { ...course.customCutoffs },
    components: course.components.map((c) => ({ ...c })),
  };
}

function cloneEnrollment(enrollment: Enrollment): Enrollment {
  const clonedScores: Record<string, ComponentScore | null> = {};
  for (const [k, v] of Object.entries(enrollment.scores)) {
    clonedScores[k] = cloneScore(v);
  }
  const cloned: Enrollment = {
    ...enrollment,
    scores: clonedScores,
  };
  return cloned;
}

/**
 * Merges an incoming friend's snapshot into the current local room without
 * overwriting the local user's own grades or duplicating shared courses.
 *
 * - Members are matched by `id` (new members are added under `current.room.id`).
 * - Courses are matched by normalized `code + term`; unmatched courses are added.
 * - Incoming enrollments are sanitized for external viewing before merging so
 *   `private` enrollments are never imported and `final_only` keeps scores hidden.
 */
export function mergeImportedSnapshot(
  current: RoomSnapshot,
  incoming: RoomSnapshot,
): RoomSnapshot {
  const targetRoomId = current.room.id;
  const safeIncoming = sanitizeRoomForViewer(incoming, SHARE_VIEWER_SENTINEL);

  const members: Member[] = current.members.map((m) => ({ ...m }));
  const memberIndexById = new Map<string, number>();
  members.forEach((m, idx) => memberIndexById.set(m.id, idx));

  const validIncomingMemberIds = new Set<string>();
  for (const incMember of safeIncoming.members) {
    validIncomingMemberIds.add(incMember.id);
    const existingIdx = memberIndexById.get(incMember.id);
    if (existingIdx !== undefined) {
      members[existingIdx] = {
        ...members[existingIdx],
        displayName: incMember.displayName,
        color: incMember.color,
        roomId: targetRoomId,
      };
    } else {
      memberIndexById.set(incMember.id, members.length);
      members.push({
        ...incMember,
        roomId: targetRoomId,
      });
    }
  }

  const courses: CourseTemplate[] = current.courses.map((c) =>
    cloneCourse(c, targetRoomId),
  );
  const existingCourseById = new Map<string, CourseTemplate>();
  const existingCourseByKey = new Map<string, CourseTemplate>();
  for (const course of courses) {
    existingCourseById.set(course.id, course);
    existingCourseByKey.set(
      normalizeCourseMergeKey(course.code, course.term),
      course,
    );
  }

  const courseIdMap = new Map<string, string>();
  const componentIdMaps = new Map<string, Map<string, string>>();

  for (const incCourse of safeIncoming.courses) {
    const mergeKey = normalizeCourseMergeKey(incCourse.code, incCourse.term);
    const matched = existingCourseByKey.get(mergeKey);

    if (matched) {
      courseIdMap.set(incCourse.id, matched.id);
      componentIdMaps.set(
        incCourse.id,
        buildComponentIdMap(incCourse, matched),
      );
      continue;
    }

    const newCourseId = existingCourseById.has(incCourse.id)
      ? createId()
      : incCourse.id;
    const cloned = cloneCourse({ ...incCourse, id: newCourseId }, targetRoomId);
    courses.push(cloned);
    existingCourseById.set(cloned.id, cloned);
    existingCourseByKey.set(mergeKey, cloned);
    courseIdMap.set(incCourse.id, cloned.id);
  }

  const enrollments: Enrollment[] = current.enrollments.map(cloneEnrollment);
  const usedEnrollmentIds = new Set(enrollments.map((e) => e.id));
  const enrollmentIndexByPair = new Map<string, number>();
  enrollments.forEach((e, idx) => {
    enrollmentIndexByPair.set(`${e.memberId}::${e.courseTemplateId}`, idx);
  });

  for (const incEnrollment of safeIncoming.enrollments) {
    if (!validIncomingMemberIds.has(incEnrollment.memberId)) {
      continue;
    }
    const targetCourseId = courseIdMap.get(incEnrollment.courseTemplateId);
    if (!targetCourseId) {
      continue;
    }

    const compMap = componentIdMaps.get(incEnrollment.courseTemplateId);
    const remappedScores = compMap
      ? remapScores(incEnrollment.scores, compMap)
      : cloneEnrollment(incEnrollment).scores;

    const pairKey = `${incEnrollment.memberId}::${targetCourseId}`;
    const existingIdx = enrollmentIndexByPair.get(pairKey);

    if (existingIdx !== undefined) {
      const existing = enrollments[existingIdx];
      const existingIsDetailed =
        existing.mode === 'components' &&
        Object.keys(existing.scores).length > 0;
      const incomingIsStrippedFinalOnly =
        incEnrollment.visibility === 'final_only' &&
        Object.keys(incEnrollment.scores).length === 0;

      // Never downgrade an existing detailed local enrollment with a sanitized
      // final_only copy unless the incoming update is strictly newer.
      if (
        existingIsDetailed &&
        incomingIsStrippedFinalOnly &&
        incEnrollment.updatedAt <= existing.updatedAt
      ) {
        continue;
      }

      if (incEnrollment.updatedAt >= existing.updatedAt) {
        const updated: Enrollment = {
          id: existing.id,
          memberId: incEnrollment.memberId,
          courseTemplateId: targetCourseId,
          mode: incEnrollment.mode,
          scores: remappedScores,
          visibility: incEnrollment.visibility,
          updatedAt: incEnrollment.updatedAt,
        };
        if (incEnrollment.directGrade !== undefined) {
          updated.directGrade = incEnrollment.directGrade;
        }
        if (incEnrollment.directPercentage !== undefined) {
          updated.directPercentage = incEnrollment.directPercentage;
        }
        enrollments[existingIdx] = updated;
      }
      continue;
    }

    const newEnrollmentId = usedEnrollmentIds.has(incEnrollment.id)
      ? createId()
      : incEnrollment.id;
    usedEnrollmentIds.add(newEnrollmentId);

    const created: Enrollment = {
      id: newEnrollmentId,
      memberId: incEnrollment.memberId,
      courseTemplateId: targetCourseId,
      mode: incEnrollment.mode,
      scores: remappedScores,
      visibility: incEnrollment.visibility,
      updatedAt: incEnrollment.updatedAt,
    };
    if (incEnrollment.directGrade !== undefined) {
      created.directGrade = incEnrollment.directGrade;
    }
    if (incEnrollment.directPercentage !== undefined) {
      created.directPercentage = incEnrollment.directPercentage;
    }

    enrollmentIndexByPair.set(pairKey, enrollments.length);
    enrollments.push(created);
  }

  return {
    room: { ...current.room },
    members,
    courses,
    enrollments,
  };
}

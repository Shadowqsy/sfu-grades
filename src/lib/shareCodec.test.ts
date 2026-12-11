import { describe, expect, it } from 'vitest';
import type { CourseTemplate, Enrollment, RoomSnapshot } from '../../shared/types';
import { CUTOFF_PRESETS, computeCourseStanding } from '../../shared/sfuGrading';
import {
  ShareCodecError,
  decodeSharePayload,
  encodeSharePayload,
  mergeImportedSnapshot,
  normalizeCourseMergeKey,
} from './shareCodec';

function makeCourse(overrides: Partial<CourseTemplate> = {}): CourseTemplate {
  return {
    id: 'course-cmpt225',
    roomId: 'room-1',
    code: 'CMPT 225',
    title: 'Data Structures & Programming',
    term: 'Fall 2026',
    units: 3,
    cutoffPreset: 'fas',
    customCutoffs: { ...CUTOFF_PRESETS.fas.cutoffs },
    components: [
      { id: 'c-labs', name: 'Labs', weight: 20, dropLowest: 1 },
      { id: 'c-midterm', name: 'Midterm', weight: 30 },
      { id: 'c-final', name: 'Final', weight: 50 },
    ],
    createdAt: '2026-09-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeSnapshot(): RoomSnapshot {
  const cmpt225 = makeCourse();
  const stat270 = makeCourse({
    id: 'course-stat270',
    code: 'STAT 270',
    title: 'Intro to Probability & Statistics',
    cutoffPreset: 'standard',
    customCutoffs: { ...CUTOFF_PRESETS.standard.cutoffs },
    components: [
      { id: 's-assign', name: 'Assignments', weight: 20 },
      { id: 's-midterm', name: 'Midterm', weight: 30 },
      { id: 's-final', name: 'Final', weight: 50 },
    ],
  });
  const secretCourse = makeCourse({
    id: 'course-secret',
    code: 'PHIL 105',
    title: 'Critical Thinking',
    cutoffPreset: 'standard',
    customCutoffs: { ...CUTOFF_PRESETS.standard.cutoffs },
    components: [{ id: 'p-essay', name: 'Essay', weight: 100 }],
  });

  const enrollments: Enrollment[] = [
    {
      id: 'enr-alex-225',
      memberId: 'member-alex',
      courseTemplateId: cmpt225.id,
      mode: 'components',
      scores: {
        'c-labs': {
          items: [
            { id: 'l1', label: 'Lab 1', earned: 9, total: 10 },
            { id: 'l2', label: 'Lab 2', earned: 6, total: 10 },
            { id: 'l3', label: 'Lab 3', earned: 10, total: 10 },
          ],
        },
        'c-midterm': { earned: 27, total: 30 },
        'c-final': null,
      },
      visibility: 'components',
      updatedAt: '2026-11-01T10:00:00.000Z',
    },
    {
      id: 'enr-alex-270',
      memberId: 'member-alex',
      courseTemplateId: stat270.id,
      mode: 'components',
      scores: {
        's-assign': { earned: 18, total: 20 },
        's-midterm': { earned: 24, total: 30 },
        's-final': null,
      },
      visibility: 'final_only',
      updatedAt: '2026-11-01T10:05:00.000Z',
    },
    {
      id: 'enr-alex-secret',
      memberId: 'member-alex',
      courseTemplateId: secretCourse.id,
      mode: 'components',
      scores: {
        'p-essay': { earned: 72, total: 100 },
      },
      visibility: 'private',
      updatedAt: '2026-11-01T10:10:00.000Z',
    },
    {
      id: 'enr-maya-225',
      memberId: 'member-maya',
      courseTemplateId: cmpt225.id,
      mode: 'direct_grade',
      directGrade: 'A+',
      directPercentage: 94,
      scores: {},
      visibility: 'components',
      updatedAt: '2026-11-02T10:00:00.000Z',
    },
  ];

  return {
    room: {
      id: 'room-1',
      code: 'SFU-ABCD',
      name: 'SFU Study Group 🍁',
      createdAt: '2026-09-01T00:00:00.000Z',
    },
    members: [
      {
        id: 'member-alex',
        roomId: 'room-1',
        displayName: 'Alex Chen — 陈',
        color: '#CC0633',
        createdAt: '2026-09-01T00:01:00.000Z',
      },
      {
        id: 'member-maya',
        roomId: 'room-1',
        displayName: 'Maya',
        color: '#2563EB',
        createdAt: '2026-09-01T00:02:00.000Z',
      },
    ],
    courses: [cmpt225, stat270, secretCourse],
    enrollments,
  };
}

describe('shareCodec', () => {
  it('encodes and decodes a full RoomSnapshot with UTF-8 characters into base64url', () => {
    const snapshot = makeSnapshot();
    const encoded = encodeSharePayload(snapshot);

    expect(encoded).toMatch(/^[A-Za-z0-9\-_]+$/);

    const decoded = decodeSharePayload(encoded);
    expect(decoded.room).toEqual(snapshot.room);
    expect(decoded.members).toEqual(snapshot.members);
    expect(decoded.courses).toEqual(snapshot.courses);

    // Private enrollment stripped, final_only sanitized, components preserved
    expect(decoded.enrollments).toHaveLength(3);
    expect(
      decoded.enrollments.find((e) => e.id === 'enr-alex-secret'),
    ).toBeUndefined();

    const alex225 = decoded.enrollments.find((e) => e.id === 'enr-alex-225');
    expect(alex225).toEqual(snapshot.enrollments[0]);

    const alex270 = decoded.enrollments.find((e) => e.id === 'enr-alex-270');
    expect(alex270?.mode).toBe('direct_grade');
    expect(alex270?.scores).toEqual({});
    expect(alex270?.directPercentage).toBeCloseTo(84, 5);
    expect(alex270?.directGrade).toBe('B+');
  });

  it('exports a single member slice while respecting private and final_only visibility', () => {
    const snapshot = makeSnapshot();
    const encoded = encodeSharePayload(snapshot, 'member-alex');
    const decoded = decodeSharePayload(encoded);

    expect(decoded.members).toHaveLength(1);
    expect(decoded.members[0].id).toBe('member-alex');

    // Only CMPT 225 and STAT 270 remain; PHIL 105 (private) is omitted completely
    expect(decoded.courses.map((c) => c.code)).toEqual(['CMPT 225', 'STAT 270']);
    expect(decoded.enrollments).toHaveLength(2);
    expect(
      decoded.enrollments.every((e) => e.memberId === 'member-alex'),
    ).toBe(true);

    const statEnr = decoded.enrollments.find(
      (e) => e.courseTemplateId === 'course-stat270',
    );
    expect(statEnr?.visibility).toBe('final_only');
    expect(statEnr?.scores).toEqual({});
    expect(statEnr?.directPercentage).toBeCloseTo(84, 5);
    expect(statEnr?.directGrade).toBe('B+');
  });

  it('throws ShareCodecError when exporting a non-existent member', () => {
    const snapshot = makeSnapshot();
    expect(() => encodeSharePayload(snapshot, 'missing-member')).toThrow(
      ShareCodecError,
    );
  });

  it('rejects invalid or corrupt share codes cleanly', () => {
    expect(() => decodeSharePayload('')).toThrow(ShareCodecError);
    expect(() => decodeSharePayload('   ')).toThrow(ShareCodecError);
    expect(() => decodeSharePayload('not valid!@#')).toThrow(ShareCodecError);
    expect(() => decodeSharePayload('a')).toThrow(ShareCodecError); // invalid base64url length
    expect(() => decodeSharePayload('YWJjZA')).toThrow(ShareCodecError); // valid base64url ("abcd"), invalid JSON

    // Valid JSON but wrong payload version
    const wrongVersion = btoa(JSON.stringify({ v: 2, snapshot: {} }))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    expect(() => decodeSharePayload(wrongVersion)).toThrow(ShareCodecError);

    // Valid envelope v1 but missing required fields / invalid visibility
    const badSnapshot = makeSnapshot();
    const corruptObj = {
      v: 1,
      snapshot: {
        ...badSnapshot,
        enrollments: [
          {
            ...badSnapshot.enrollments[0],
            visibility: 'invalid_vis',
          },
        ],
      },
    };
    const corruptEncoded = btoa(
      unescape(encodeURIComponent(JSON.stringify(corruptObj))),
    )
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    expect(() => decodeSharePayload(corruptEncoded)).toThrow(ShareCodecError);
  });

  it('normalizes course merge keys across spacing and casing differences', () => {
    expect(normalizeCourseMergeKey('CMPT 225', 'Fall 2026')).toBe(
      normalizeCourseMergeKey('cmpt225', '  fall   2026 '),
    );
    expect(normalizeCourseMergeKey('CMPT 225', 'Fall 2026')).not.toBe(
      normalizeCourseMergeKey('CMPT 225', 'Spring 2026'),
    );
  });

  it('merges an incoming friend snapshot into a local room without overwriting local grades', () => {
    // Local user ("Jordan") has their own local room with CMPT 225
    const localRoom: RoomSnapshot = {
      room: {
        id: 'local-room',
        code: 'SFU-LOCAL',
        name: 'My Local Grades',
        createdAt: '2026-09-01T00:00:00.000Z',
      },
      members: [
        {
          id: 'member-jordan',
          roomId: 'local-room',
          displayName: 'Jordan',
          color: '#059669',
          createdAt: '2026-09-01T00:00:00.000Z',
        },
      ],
      courses: [
        makeCourse({
          id: 'local-cmpt225',
          roomId: 'local-room',
          code: 'CMPT 225',
          term: 'Fall 2026',
          components: [
            { id: 'local-labs', name: 'Labs', weight: 20, dropLowest: 1 },
            { id: 'local-midterm', name: 'Midterm', weight: 30 },
            { id: 'local-final', name: 'Final', weight: 50 },
          ],
        }),
      ],
      enrollments: [
        {
          id: 'local-enr-jordan-225',
          memberId: 'member-jordan',
          courseTemplateId: 'local-cmpt225',
          mode: 'components',
          scores: {
            'local-labs': { earned: 17, total: 20 },
            'local-midterm': { earned: 24, total: 30 },
            'local-final': null,
          },
          visibility: 'components',
          updatedAt: '2026-11-01T08:00:00.000Z',
        },
      ],
    };

    // Friend ("Alex") created their own local room with different IDs and "cmpt225" / "fall 2026"
    const friendRoom: RoomSnapshot = {
      room: {
        id: 'friend-room',
        code: 'SFU-ALEX',
        name: 'Alex Room',
        createdAt: '2026-09-01T00:00:00.000Z',
      },
      members: [
        {
          id: 'member-alex',
          roomId: 'friend-room',
          displayName: 'Alex',
          color: '#CC0633',
          createdAt: '2026-09-01T00:00:00.000Z',
        },
      ],
      courses: [
        makeCourse({
          id: 'alex-cmpt225',
          roomId: 'friend-room',
          code: 'cmpt225',
          term: 'fall 2026',
          components: [
            { id: 'alex-labs', name: 'Labs', weight: 20, dropLowest: 1 },
            { id: 'alex-midterm', name: 'Midterm', weight: 30 },
            { id: 'alex-final', name: 'Final', weight: 50 },
          ],
        }),
        makeCourse({
          id: 'alex-math152',
          roomId: 'friend-room',
          code: 'MATH 152',
          title: 'Calculus II',
          term: 'Fall 2026',
          cutoffPreset: 'standard',
          customCutoffs: { ...CUTOFF_PRESETS.standard.cutoffs },
          components: [{ id: 'alex-mt', name: 'Midterm', weight: 100 }],
        }),
        makeCourse({
          id: 'alex-secret',
          roomId: 'friend-room',
          code: 'PHIL 105',
          title: 'Critical Thinking',
          term: 'Fall 2026',
          components: [{ id: 'alex-essay', name: 'Essay', weight: 100 }],
        }),
      ],
      enrollments: [
        {
          id: 'alex-enr-225',
          memberId: 'member-alex',
          courseTemplateId: 'alex-cmpt225',
          mode: 'components',
          scores: {
            'alex-labs': { earned: 19, total: 20 },
            'alex-midterm': { earned: 27, total: 30 },
            'alex-final': null,
          },
          visibility: 'components',
          updatedAt: '2026-11-02T09:00:00.000Z',
        },
        {
          id: 'alex-enr-152',
          memberId: 'member-alex',
          courseTemplateId: 'alex-math152',
          mode: 'components',
          scores: {
            'alex-mt': { earned: 82, total: 100 },
          },
          visibility: 'final_only',
          updatedAt: '2026-11-02T09:00:00.000Z',
        },
        {
          id: 'alex-enr-secret',
          memberId: 'member-alex',
          courseTemplateId: 'alex-secret',
          mode: 'components',
          scores: {
            'alex-essay': { earned: 70, total: 100 },
          },
          visibility: 'private',
          updatedAt: '2026-11-02T09:00:00.000Z',
        },
      ],
    };

    const shareCode = encodeSharePayload(friendRoom, 'member-alex');
    const decodedIncoming = decodeSharePayload(shareCode);
    const merged = mergeImportedSnapshot(localRoom, decodedIncoming);

    // Room metadata stays localRoom's
    expect(merged.room).toEqual(localRoom.room);

    // Both Jordan and Alex are now members under local-room
    expect(merged.members.map((m) => m.id)).toEqual([
      'member-jordan',
      'member-alex',
    ]);
    expect(merged.members.every((m) => m.roomId === 'local-room')).toBe(true);

    // CMPT 225 was matched (not duplicated); MATH 152 added; PHIL 105 (private) excluded
    expect(merged.courses.map((c) => c.code)).toEqual(['CMPT 225', 'MATH 152']);
    expect(merged.courses.every((c) => c.roomId === 'local-room')).toBe(true);

    // Jordan's enrollment is completely untouched
    const jordan225 = merged.enrollments.find(
      (e) => e.memberId === 'member-jordan',
    );
    expect(jordan225).toEqual(localRoom.enrollments[0]);

    // Alex's CMPT 225 enrollment points to local-cmpt225 and remaps component IDs!
    const alex225 = merged.enrollments.find(
      (e) =>
        e.memberId === 'member-alex' &&
        e.courseTemplateId === 'local-cmpt225',
    );
    expect(alex225).toBeDefined();
    expect(alex225?.scores['local-labs']).toEqual({ earned: 19, total: 20 });
    expect(alex225?.scores['local-midterm']).toEqual({ earned: 27, total: 30 });

    const localCourse = merged.courses.find((c) => c.id === 'local-cmpt225')!;
    const alexStanding = computeCourseStanding(localCourse, alex225!);
    expect(alexStanding.currentPercentage).toBeCloseTo(92, 5);
    expect(alexStanding.letterGrade).toBe('A+');

    // Alex's MATH 152 enrollment preserves final_only privacy (no raw scores)
    const mathCourse = merged.courses.find((c) => c.code === 'MATH 152')!;
    const alex152 = merged.enrollments.find(
      (e) =>
        e.memberId === 'member-alex' && e.courseTemplateId === mathCourse.id,
    );
    expect(alex152?.visibility).toBe('final_only');
    expect(alex152?.scores).toEqual({});
    expect(alex152?.directPercentage).toBeCloseTo(82, 5);
    expect(alex152?.directGrade).toBe('B+');

    // Re-importing updated scores from Alex updates Alex's enrollment without duplicating
    const updatedFriendRoom: RoomSnapshot = {
      ...friendRoom,
      enrollments: [
        {
          ...friendRoom.enrollments[0],
          scores: {
            'alex-labs': { earned: 20, total: 20 },
            'alex-midterm': { earned: 28, total: 30 },
            'alex-final': { earned: 45, total: 50 },
          },
          updatedAt: '2026-12-10T12:00:00.000Z',
        },
      ],
    };
    const mergedAgain = mergeImportedSnapshot(
      merged,
      decodeSharePayload(encodeSharePayload(updatedFriendRoom, 'member-alex')),
    );

    expect(mergedAgain.members).toHaveLength(2);
    expect(
      mergedAgain.enrollments.filter((e) => e.memberId === 'member-alex'),
    ).toHaveLength(2);
    const updatedAlex225 = mergedAgain.enrollments.find(
      (e) =>
        e.memberId === 'member-alex' &&
        e.courseTemplateId === 'local-cmpt225',
    )!;
    expect(
      computeCourseStanding(localCourse, updatedAlex225).currentPercentage,
    ).toBeCloseTo(93, 5);
  });

  it('still enforces private and final_only visibility if mergeImportedSnapshot receives unsanitized input', () => {
    const current: RoomSnapshot = {
      room: {
        id: 'r1',
        code: 'SFU-1111',
        name: 'Current',
        createdAt: '2026-09-01T00:00:00.000Z',
      },
      members: [],
      courses: [makeCourse({ id: 'c1', roomId: 'r1' })],
      enrollments: [],
    };

    const unsanitizedIncoming = makeSnapshot();
    const merged = mergeImportedSnapshot(current, unsanitizedIncoming);

    expect(
      merged.enrollments.find((e) => e.id === 'enr-alex-secret'),
    ).toBeUndefined();
    const alex270 = merged.enrollments.find(
      (e) => e.memberId === 'member-alex' && e.visibility === 'final_only',
    );
    expect(alex270?.scores).toEqual({});
    expect(alex270?.directGrade).toBe('B+');
  });
});

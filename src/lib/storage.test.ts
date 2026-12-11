import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeCourseStanding, computeGpa } from '../../shared/sfuGrading';
import {
  LOCAL_STORAGE_KEY,
  LocalGradeStore,
  ServerGradeStore,
  StoreError,
  checkServerHealth,
  createSampleRoomSnapshot,
  type StorageLike,
} from './storage';

function createMockStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

describe('createSampleRoomSnapshot', () => {
  it('provides 4 realistic SFU courses and 3 friends with valid standings and visibilities', () => {
    const sample = createSampleRoomSnapshot();

    expect(sample.room.code).toBe('SFU-DEMO');
    expect(sample.members.map((m) => m.displayName)).toEqual([
      'Alex',
      'Maya',
      'Jordan',
    ]);
    expect(sample.courses.map((c) => c.code)).toEqual([
      'CMPT 225',
      'MATH 152',
      'STAT 270',
      'CMPT 125',
    ]);

    const visibilities = new Set(sample.enrollments.map((e) => e.visibility));
    expect(visibilities).toEqual(new Set(['components', 'final_only', 'private']));

    // Verify Alex's GPA computes cleanly across completed & in-progress courses
    const courseById = new Map(sample.courses.map((c) => [c.id, c]));
    const alexEnrollments = sample.enrollments.filter(
      (e) => e.memberId === 'sample-member-alex',
    );
    const gpaEntries = alexEnrollments.map((enr) => {
      const course = courseById.get(enr.courseTemplateId)!;
      const standing = computeCourseStanding(course, enr);
      return { units: course.units, grade: standing.letterGrade };
    });
    const gpa = computeGpa(gpaEntries);
    expect(gpa.gpa).not.toBeNull();
    expect(gpa.gpa!).toBeGreaterThan(3.0);
    expect(gpa.gpaUnits).toBe(12);
  });
});

describe('LocalGradeStore', () => {
  it('persists rooms, members, courses, and enrollments under sfu_grades_local_v1', async () => {
    const mockStorage = createMockStorage();
    const store = new LocalGradeStore(mockStorage);

    const created = await store.createRoom({
      name: 'Local Test Room',
      code: 'sfu-test',
    });
    expect(created.room.code).toBe('SFU-TEST');
    expect(mockStorage.store.has(LOCAL_STORAGE_KEY)).toBe(true);

    // Duplicate room code throws 409
    await expect(
      store.createRoom({ name: 'Dup', code: 'SFU-TEST' }),
    ).rejects.toMatchObject({ status: 409 });

    const alex = await store.addMember('SFU-TEST', { displayName: 'Alex' });
    const maya = await store.addMember('SFU-TEST', {
      displayName: 'Maya',
      color: '#112233',
    });
    expect(alex.color).toMatch(/^#[0-9A-F]{6}$/i);
    expect(maya.color).toBe('#112233');

    const course = await store.createCourse('SFU-TEST', {
      code: 'CMPT 225',
      title: 'Data Structures',
      term: 'Fall 2026',
      units: 3,
      cutoffPreset: 'fas',
      components: [
        { id: 'c-labs', name: 'Labs', weight: 20 },
        { id: 'c-final', name: 'Final', weight: 80 },
      ],
    });
    expect(course.customCutoffs['A+']).toBe(90);

    // Updating cutoffPreset updates customCutoffs when customCutoffs is omitted
    const updatedCourse = await store.updateCourse('SFU-TEST', course.id, {
      cutoffPreset: 'standard',
    });
    expect(updatedCourse.customCutoffs['A+']).toBe(95);

    await store.upsertEnrollment('SFU-TEST', {
      memberId: alex.id,
      courseTemplateId: course.id,
      mode: 'components',
      scores: { 'c-labs': { earned: 18, total: 20 } },
      visibility: 'final_only',
    });

    await store.upsertEnrollment('SFU-TEST', {
      memberId: maya.id,
      courseTemplateId: course.id,
      mode: 'direct_grade',
      directGrade: 'A',
      visibility: 'private',
    });

    // Viewer sanitization mirrors ServerGradeStore GET ?viewerId=...
    const forAlex = await store.getRoom('SFU-TEST', alex.id);
    expect(forAlex?.enrollments).toHaveLength(1);
    expect(forAlex?.enrollments[0].memberId).toBe(alex.id);
    expect(forAlex?.enrollments[0].scores['c-labs']).toEqual({
      earned: 18,
      total: 20,
    });

    const forMaya = await store.getRoom('SFU-TEST', maya.id);
    expect(forMaya?.enrollments).toHaveLength(2);
    const sanitizedAlex = forMaya?.enrollments.find(
      (e) => e.memberId === alex.id,
    );
    expect(sanitizedAlex?.scores).toEqual({});
    expect(sanitizedAlex?.directPercentage).toBeCloseTo(90, 5);
    expect(sanitizedAlex?.directGrade).toBe('A');

    // Deleting a course cascades to enrollments
    await store.deleteCourse('SFU-TEST', course.id);
    const afterDelete = await store.getRoom('SFU-TEST');
    expect(afterDelete?.courses).toHaveLength(0);
    expect(afterDelete?.enrollments).toHaveLength(0);
  });

  it('seeds a sample room and creates default local rooms', async () => {
    const store = new LocalGradeStore(createMockStorage());
    const seeded = store.seedSampleRoom();
    expect(seeded.room.code).toBe('SFU-DEMO');
    expect(store.listRooms()).toHaveLength(1);

    const def = await store.createDefaultLocalRoom('Jordan', 'Fall 2026');
    expect(def.room.name).toBe('Fall 2026');
    expect(def.members).toHaveLength(1);
    expect(def.members[0].displayName).toBe('Jordan');
    expect(store.listRooms()).toHaveLength(2);
  });
});

describe('ServerGradeStore & checkServerHealth', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('checkServerHealth returns true only when /api/health returns ok: true', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, mode: 'server' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    expect(await checkServerHealth('http://localhost:3001')).toBe(true);

    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response('error', { status: 503 }),
    );
    expect(await checkServerHealth('http://localhost:3001')).toBe(false);

    globalThis.fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('ECONNREFUSED'));
    expect(await checkServerHealth('http://localhost:3001')).toBe(false);
  });

  it('ServerGradeStore calls exact Express API endpoints and handles 404/errors', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock;

    const store = new ServerGradeStore('http://localhost:3001/');

    // getRoom with viewerId
    const sample = createSampleRoomSnapshot('SFU-9999');
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(sample), { status: 200 }),
    );
    const room = await store.getRoom('sfu-9999', 'viewer-1');
    expect(room?.room.code).toBe('SFU-9999');
    expect(fetchMock).toHaveBeenLastCalledWith(
      'http://localhost:3001/api/rooms/SFU-9999?viewerId=viewer-1',
      expect.any(Object),
    );

    // getRoom returns null on 404
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'Room not found' }), { status: 404 }),
    );
    expect(await store.getRoom('MISSING')).toBeNull();

    // upsertEnrollment sends PUT /api/rooms/:code/enrollments
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(sample.enrollments[0]), { status: 200 }),
    );
    await store.upsertEnrollment('sfu-9999', {
      memberId: 'sample-member-alex',
      courseTemplateId: 'sample-course-cmpt225',
      visibility: 'components',
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      'http://localhost:3001/api/rooms/SFU-9999/enrollments',
      expect.objectContaining({
        method: 'PUT',
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
      }),
    );

    // Non-404 API error throws StoreError with server message
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'name is required' }), {
        status: 400,
      }),
    );
    await expect(store.createRoom({ name: '' })).rejects.toBeInstanceOf(
      StoreError,
    );
  });
});

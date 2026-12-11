import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CourseTemplate, Enrollment, Member, RoomSnapshot } from '../shared/types';
import { createApp, type AppInstance } from './app';

describe('SFU Grades API', () => {
  let instance: AppInstance;

  beforeEach(() => {
    instance = createApp(':memory:');
  });

  afterEach(() => {
    instance.db.close();
  });

  it('responds to health checks', async () => {
    const res = await request(instance.app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, mode: 'server' });
  });

  it('creates rooms, normalizes codes, rejects duplicates and invalid inputs, and returns 404 for unknown rooms', async () => {
    const autoRes = await request(instance.app)
      .post('/api/rooms')
      .send({ name: 'SFU CS Squad' });

    expect(autoRes.status).toBe(201);
    const autoBody = autoRes.body as RoomSnapshot;
    expect(autoBody.room.name).toBe('SFU CS Squad');
    expect(autoBody.room.code).toMatch(/^SFU-[A-Z0-9]{4}$/);
    expect(autoBody.members).toEqual([]);
    expect(autoBody.courses).toEqual([]);
    expect(autoBody.enrollments).toEqual([]);

    const customRes = await request(instance.app)
      .post('/api/rooms')
      .send({ name: 'Fall Cohort', code: ' cmpt-225 ' });

    expect(customRes.status).toBe(201);
    expect(customRes.body.room.code).toBe('CMPT-225');

    const dupRes = await request(instance.app)
      .post('/api/rooms')
      .send({ name: 'Duplicate', code: 'CMPT-225' });
    expect(dupRes.status).toBe(409);

    const badNameRes = await request(instance.app)
      .post('/api/rooms')
      .send({ name: '   ' });
    expect(badNameRes.status).toBe(400);

    const badJsonRes = await request(instance.app)
      .post('/api/rooms')
      .set('Content-Type', 'application/json')
      .send('{"name": ');
    expect(badJsonRes.status).toBe(400);

    const fetchRes = await request(instance.app).get('/api/rooms/cmpt-225');
    expect(fetchRes.status).toBe(200);
    expect(fetchRes.body.room.name).toBe('Fall Cohort');

    const missingRes = await request(instance.app).get('/api/rooms/SFU-NOPE');
    expect(missingRes.status).toBe(404);
  });

  it('adds multiple friends and rejects invalid member requests', async () => {
    const roomRes = await request(instance.app)
      .post('/api/rooms')
      .send({ name: 'Study Group', code: 'SFU-1001' });
    expect(roomRes.status).toBe(201);

    const aliceRes = await request(instance.app)
      .post('/api/rooms/SFU-1001/members')
      .send({ displayName: 'Alice' });
    expect(aliceRes.status).toBe(201);
    const alice = aliceRes.body as Member;
    expect(alice.displayName).toBe('Alice');
    expect(alice.color).toMatch(/^#/);

    const bobRes = await request(instance.app)
      .post('/api/rooms/SFU-1001/members')
      .send({ displayName: 'Bob', color: '#10B981' });
    expect(bobRes.status).toBe(201);
    const bob = bobRes.body as Member;
    expect(bob.displayName).toBe('Bob');
    expect(bob.color).toBe('#10B981');

    const badMemberRes = await request(instance.app)
      .post('/api/rooms/SFU-1001/members')
      .send({ displayName: '' });
    expect(badMemberRes.status).toBe(400);

    const unknownRoomRes = await request(instance.app)
      .post('/api/rooms/SFU-NONE/members')
      .send({ displayName: 'Charlie' });
    expect(unknownRoomRes.status).toBe(404);

    const snapshotRes = await request(instance.app).get('/api/rooms/SFU-1001');
    expect(snapshotRes.status).toBe(200);
    expect(snapshotRes.body.members).toHaveLength(2);
  });

  it('creates, updates, and deletes shared course templates with cascading enrollment cleanup', async () => {
    await request(instance.app)
      .post('/api/rooms')
      .send({ name: 'CMPT Room', code: 'SFU-2002' });

    const memberRes = await request(instance.app)
      .post('/api/rooms/SFU-2002/members')
      .send({ displayName: 'Alice' });
    const alice = memberRes.body as Member;

    const badCourseRes = await request(instance.app)
      .post('/api/rooms/SFU-2002/courses')
      .send({ code: 'CMPT 225' });
    expect(badCourseRes.status).toBe(400);

    const createCourseRes = await request(instance.app)
      .post('/api/rooms/SFU-2002/courses')
      .send({
        code: 'CMPT 225',
        title: 'Data Structures',
        term: 'Fall 2026',
        units: 3,
        cutoffPreset: 'fas',
        components: [
          { id: 'labs', name: 'Labs', weight: 20, dropLowest: 1 },
          { id: 'midterm', name: 'Midterm', weight: 30 },
          { id: 'final', name: 'Final', weight: 50 },
        ],
      });
    expect(createCourseRes.status).toBe(201);
    const course = createCourseRes.body as CourseTemplate;
    expect(course.cutoffPreset).toBe('fas');
    expect(course.customCutoffs['A+']).toBe(90);
    expect(course.components).toHaveLength(3);

    const updateRes = await request(instance.app)
      .put(`/api/rooms/SFU-2002/courses/${course.id}`)
      .send({
        title: 'Data Structures & Programming',
        units: 4,
        components: [
          { id: 'labs', name: 'Labs', weight: 25, dropLowest: 1 },
          { id: 'midterm', name: 'Midterm', weight: 25 },
          { id: 'final', name: 'Final', weight: 50 },
        ],
      });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.title).toBe('Data Structures & Programming');
    expect(updateRes.body.units).toBe(4);
    expect(updateRes.body.components[0].weight).toBe(25);

    const enrollRes = await request(instance.app)
      .put('/api/rooms/SFU-2002/enrollments')
      .send({
        memberId: alice.id,
        courseTemplateId: course.id,
        mode: 'components',
        scores: {
          midterm: { earned: 22, total: 25 },
        },
        visibility: 'components',
      });
    expect(enrollRes.status).toBe(200);

    const deleteCourseRes = await request(instance.app).delete(
      `/api/rooms/SFU-2002/courses/${course.id}`,
    );
    expect(deleteCourseRes.status).toBe(200);

    const deleteAgainRes = await request(instance.app).delete(
      `/api/rooms/SFU-2002/courses/${course.id}`,
    );
    expect(deleteAgainRes.status).toBe(404);

    const snapshotRes = await request(instance.app).get('/api/rooms/SFU-2002');
    expect(snapshotRes.status).toBe(200);
    expect(snapshotRes.body.courses).toEqual([]);
    expect(snapshotRes.body.enrollments).toEqual([]);
  });

  it('upserts enrollments for component scores and direct grades, validates refs, and enforces viewer visibility', async () => {
    await request(instance.app)
      .post('/api/rooms')
      .send({ name: 'Friends Room', code: 'SFU-3003' });

    const alice = (
      await request(instance.app)
        .post('/api/rooms/SFU-3003/members')
        .send({ displayName: 'Alice' })
    ).body as Member;
    const bob = (
      await request(instance.app)
        .post('/api/rooms/SFU-3003/members')
        .send({ displayName: 'Bob' })
    ).body as Member;

    const cmpt = (
      await request(instance.app)
        .post('/api/rooms/SFU-3003/courses')
        .send({
          code: 'CMPT 225',
          title: 'Data Structures',
          term: 'Fall 2026',
          units: 3,
          cutoffPreset: 'standard',
          components: [
            { id: 'labs', name: 'Labs', weight: 20, dropLowest: 1 },
            { id: 'midterm', name: 'Midterm', weight: 30 },
            { id: 'final', name: 'Final', weight: 50 },
          ],
        })
    ).body as CourseTemplate;

    const math = (
      await request(instance.app)
        .post('/api/rooms/SFU-3003/courses')
        .send({
          code: 'MATH 152',
          title: 'Calculus II',
          term: 'Fall 2026',
          units: 3,
          cutoffPreset: 'standard',
          components: [{ id: 'final', name: 'Final', weight: 100 }],
        })
    ).body as CourseTemplate;

    const stat = (
      await request(instance.app)
        .post('/api/rooms/SFU-3003/courses')
        .send({
          code: 'STAT 270',
          title: 'Probability & Statistics',
          term: 'Fall 2026',
          units: 3,
          cutoffPreset: 'standard',
          components: [{ id: 'midterm', name: 'Midterm', weight: 100 }],
        })
    ).body as CourseTemplate;

    // Missing required fields -> 400
    const missingMemberRes = await request(instance.app)
      .put('/api/rooms/SFU-3003/enrollments')
      .send({ courseTemplateId: cmpt.id });
    expect(missingMemberRes.status).toBe(400);

    // Unknown member -> 404
    const unknownMemberRes = await request(instance.app)
      .put('/api/rooms/SFU-3003/enrollments')
      .send({ memberId: 'nonexistent', courseTemplateId: cmpt.id });
    expect(unknownMemberRes.status).toBe(404);

    // Alice enrolls in CMPT 225 with 'components' visibility, then updates via upsert
    const aliceCmptInitial = (
      await request(instance.app)
        .put('/api/rooms/SFU-3003/enrollments')
        .send({
          memberId: alice.id,
          courseTemplateId: cmpt.id,
          mode: 'components',
          visibility: 'components',
          scores: {
            labs: {
              items: [
                { id: 'l1', label: 'Lab 1', earned: 5, total: 10 },
                { id: 'l2', label: 'Lab 2', earned: 10, total: 10 },
              ],
            },
          },
        })
    ).body as Enrollment;

    const aliceCmptUpdated = (
      await request(instance.app)
        .put('/api/rooms/SFU-3003/enrollments')
        .send({
          memberId: alice.id,
          courseTemplateId: cmpt.id,
          scores: {
            labs: {
              items: [
                { id: 'l1', label: 'Lab 1', earned: 5, total: 10 },
                { id: 'l2', label: 'Lab 2', earned: 10, total: 10 },
              ],
            },
            midterm: { earned: 27, total: 30 },
          },
        })
    ).body as Enrollment;

    expect(aliceCmptUpdated.id).toBe(aliceCmptInitial.id);

    // Bob enrolls in CMPT 225 with 'final_only' visibility (90% -> A on standard)
    await request(instance.app)
      .put('/api/rooms/SFU-3003/enrollments')
      .send({
        memberId: bob.id,
        courseTemplateId: cmpt.id,
        mode: 'components',
        visibility: 'final_only',
        scores: {
          midterm: { earned: 27, total: 30 },
        },
      });

    // Bob enrolls in MATH 152 with 'private' visibility
    await request(instance.app)
      .put('/api/rooms/SFU-3003/enrollments')
      .send({
        memberId: bob.id,
        courseTemplateId: math.id,
        mode: 'direct_grade',
        directGrade: 'A+',
        directPercentage: 96,
        visibility: 'private',
      });

    // Alice enrolls in STAT 270 with direct special grade 'P'
    const aliceStatRes = await request(instance.app)
      .put('/api/rooms/SFU-3003/enrollments')
      .send({
        memberId: alice.id,
        courseTemplateId: stat.id,
        mode: 'direct_grade',
        directGrade: 'P',
        visibility: 'components',
      });
    expect(aliceStatRes.status).toBe(200);
    expect(aliceStatRes.body.directGrade).toBe('P');

    // Fetch as Alice:
    // - Sees her own CMPT 225 & STAT 270
    // - Sees Bob's CMPT 225 as final_only (scores stripped, directGrade A, directPercentage 90)
    // - Does NOT see Bob's private MATH 152
    const aliceViewRes = await request(instance.app).get(
      `/api/rooms/SFU-3003?viewerId=${alice.id}`,
    );
    expect(aliceViewRes.status).toBe(200);
    const aliceView = aliceViewRes.body as RoomSnapshot;
    expect(aliceView.enrollments).toHaveLength(3);

    const bobCmptFromAlice = aliceView.enrollments.find(
      (e) => e.memberId === bob.id && e.courseTemplateId === cmpt.id,
    );
    expect(bobCmptFromAlice).toBeDefined();
    expect(bobCmptFromAlice!.mode).toBe('direct_grade');
    expect(bobCmptFromAlice!.scores).toEqual({});
    expect(bobCmptFromAlice!.directPercentage).toBeCloseTo(90);
    expect(bobCmptFromAlice!.directGrade).toBe('A');

    const bobMathFromAlice = aliceView.enrollments.find(
      (e) => e.memberId === bob.id && e.courseTemplateId === math.id,
    );
    expect(bobMathFromAlice).toBeUndefined();

    // Fetch as Bob:
    // - Sees his own private MATH 152 AND his own full component scores for CMPT 225
    // - Sees Alice's full component scores for CMPT 225
    const bobViewRes = await request(instance.app).get(
      `/api/rooms/SFU-3003?viewerId=${bob.id}`,
    );
    expect(bobViewRes.status).toBe(200);
    const bobView = bobViewRes.body as RoomSnapshot;
    expect(bobView.enrollments).toHaveLength(4);

    const bobMathOwn = bobView.enrollments.find(
      (e) => e.memberId === bob.id && e.courseTemplateId === math.id,
    );
    expect(bobMathOwn).toBeDefined();
    expect(bobMathOwn!.visibility).toBe('private');
    expect(bobMathOwn!.directGrade).toBe('A+');

    const bobCmptOwn = bobView.enrollments.find(
      (e) => e.memberId === bob.id && e.courseTemplateId === cmpt.id,
    );
    expect(bobCmptOwn!.mode).toBe('components');
    expect(bobCmptOwn!.scores.midterm).toEqual({ earned: 27, total: 30 });

    // Delete an enrollment
    const delEnrollRes = await request(instance.app).delete(
      `/api/rooms/SFU-3003/enrollments/${aliceStatRes.body.id}`,
    );
    expect(delEnrollRes.status).toBe(200);

    const delMissingEnrollRes = await request(instance.app).delete(
      `/api/rooms/SFU-3003/enrollments/${aliceStatRes.body.id}`,
    );
    expect(delMissingEnrollRes.status).toBe(404);
  });
});

import { describe, expect, it } from 'vitest';
import type { CourseTemplate, Enrollment, RoomSnapshot } from '../../shared/types';
import { CUTOFF_PRESETS } from '../../shared/sfuGrading';
import { createSampleRoomSnapshot } from './storage';
import { computeWrappedStats, formatWrappedSummaryText } from './wrappedStats';

function makeCourse(
  overrides: Partial<CourseTemplate> & { id: string; code: string },
): CourseTemplate {
  return {
    roomId: 'room-1',
    title: 'Test Course',
    term: 'Fall 2026',
    units: 3,
    cutoffPreset: 'standard',
    customCutoffs: { ...CUTOFF_PRESETS.standard.cutoffs },
    components: [
      { id: 'assign', name: 'Assignments', weight: 30 },
      { id: 'mt1', name: 'Midterm 1', weight: 30 },
      { id: 'final', name: 'Final Exam', weight: 40 },
    ],
    createdAt: '2026-09-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeRoom(
  courses: CourseTemplate[],
  enrollments: Enrollment[],
  members = [
    {
      id: 'm1',
      roomId: 'room-1',
      displayName: 'Sam',
      color: '#CC0633',
      createdAt: '2026-09-01T00:00:00.000Z',
    },
    {
      id: 'm2',
      roomId: 'room-1',
      displayName: 'Taylor',
      color: '#2563EB',
      createdAt: '2026-09-01T00:00:00.000Z',
    },
  ],
): RoomSnapshot {
  return {
    room: {
      id: 'room-1',
      code: 'TEST01',
      name: 'SFU Test Crew',
      createdAt: '2026-09-01T00:00:00.000Z',
    },
    members,
    courses,
    enrollments,
  };
}

describe('wrappedStats', () => {
  it('computes accurate GPA, highlights, term filtering, and standing for the sample SFU room', () => {
    const sample = createSampleRoomSnapshot();
    const alexAll = computeWrappedStats(sample, 'sample-member-alex');

    expect(alexAll.isEmpty).toBe(false);
    expect(alexAll.termLabel).toBe('All Terms');
    expect(alexAll.availableTerms).toEqual(['Fall 2026', 'Summer 2026']);
    expect(alexAll.courseCount).toBe(4);
    expect(alexAll.gradedCourseCount).toBe(4);
    expect(alexAll.totalUnits).toBe(12);
    expect(alexAll.gpaUnits).toBe(12);
    expect(alexAll.gpa).toBeCloseTo(3.665, 2);
    expect(alexAll.standingLabel).toBe("Dean's Honour Roll");

    // Top course is CMPT 225 (~88.7%, A)
    expect(alexAll.topCourse?.code).toBe('CMPT 225');
    expect(alexAll.topCourse?.letterGrade).toBe('A');
    expect(alexAll.topCourse?.percentage).toBeCloseTo(88.72, 1);

    // Best component is CMPT 225 Labs (dropLowest: 1 -> 95.0%)
    expect(alexAll.bestComponent?.courseCode).toBe('CMPT 225');
    expect(alexAll.bestComponent?.componentName).toBe('Labs');
    expect(alexAll.bestComponent?.percentage).toBeCloseTo(95.0, 1);

    // Toughest battle is STAT 270 Midterm (76.0%)
    expect(alexAll.toughestBattle?.courseCode).toBe('STAT 270');
    expect(alexAll.toughestBattle?.componentName).toBe('Midterm');
    expect(alexAll.toughestBattle?.percentage).toBeCloseTo(76.0, 1);

    // Closest call detects STAT 270 (80.6% -> 0.6% above B+ 80% cutoff)
    expect(alexAll.closestCall).not.toBeNull();
    expect(alexAll.closestCall?.courseCode).toBe('STAT 270');
    expect(alexAll.closestCall?.margin).toBeCloseTo(0.6, 1);

    // Alex coursework avg (~90.4%) beats exam avg (~82.2%) -> Assignment Grinder
    expect(alexAll.persona.title).toBe('The Assignment Grinder');

    // Fall 2026 filter excludes Summer 2026 CMPT 125
    const alexFall = computeWrappedStats(
      sample,
      'sample-member-alex',
      'Fall 2026',
    );
    expect(alexFall.termLabel).toBe('Fall 2026');
    expect(alexFall.courseCount).toBe(3);
    expect(alexFall.totalUnits).toBe(9);
    expect(alexFall.gpa).toBeCloseTo((4.0 + 3.33 + 3.33) / 3, 2);
  });

  it('assigns distinct academic personas based on real score patterns', () => {
    const sample = createSampleRoomSnapshot();

    // 1. Maya has straight A/A+ and 4.08 GPA -> Straight-A Machine
    const mayaStats = computeWrappedStats(sample, 'sample-member-maya');
    expect(mayaStats.gpa).toBeGreaterThan(4.0);
    expect(mayaStats.standingLabel).toBe("President's Honour Roll");
    expect(mayaStats.persona.title).toBe('The Straight-A Machine');

    // 2. Clutch Finisher: Final Exam dramatically exceeds midterms and coursework
    const courseA = makeCourse({ id: 'c1', code: 'CMPT 300' });
    const clutchRoom = makeRoom(
      [courseA],
      [
        {
          id: 'e1',
          memberId: 'm1',
          courseTemplateId: 'c1',
          mode: 'components',
          scores: {
            assign: { earned: 74, total: 100 },
            mt1: { earned: 70, total: 100 },
            final: { earned: 94, total: 100 },
          },
          visibility: 'components',
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
      ],
    );
    const clutchStats = computeWrappedStats(clutchRoom, 'm1');
    expect(clutchStats.persona.title).toBe('The Clutch Finisher');

    // 3. Steady Climber: Midterm 2 climbs well above Midterm 1 with balanced coursework
    const courseClimb = makeCourse({
      id: 'c2',
      code: 'MACM 101',
      components: [
        { id: 'hw', name: 'Homework', weight: 20 },
        { id: 'mt1', name: 'Midterm 1', weight: 25 },
        { id: 'mt2', name: 'Midterm 2', weight: 25 },
        { id: 'final', name: 'Final Exam', weight: 30 },
      ],
    });
    const climbRoom = makeRoom(
      [courseClimb],
      [
        {
          id: 'e2',
          memberId: 'm1',
          courseTemplateId: 'c2',
          mode: 'components',
          scores: {
            hw: { earned: 75, total: 100 },
            mt1: { earned: 66, total: 100 },
            mt2: { earned: 82, total: 100 },
            final: null,
          },
          visibility: 'components',
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
      ],
    );
    const climbStats = computeWrappedStats(climbRoom, 'm1');
    expect(climbStats.persona.title).toBe('The Steady Climber');

    // 4. Balanced Scholar: uniform solid scores across coursework & exams
    const balancedRoom = makeRoom(
      [courseA],
      [
        {
          id: 'e3',
          memberId: 'm1',
          courseTemplateId: 'c1',
          mode: 'components',
          scores: {
            assign: { earned: 83, total: 100 },
            mt1: { earned: 82, total: 100 },
            final: { earned: 81, total: 100 },
          },
          visibility: 'components',
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
      ],
    );
    const balancedStats = computeWrappedStats(balancedRoom, 'm1');
    expect(balancedStats.persona.title).toBe('The Balanced Scholar');
  });

  it('handles empty rooms, ungraded enrollments, and direct grades gracefully', () => {
    const course1 = makeCourse({ id: 'c1', code: 'CMPT 120', term: 'Fall 2026' });
    const emptyRoom = makeRoom([course1], []);

    const noCourses = computeWrappedStats(emptyRoom, 'm1');
    expect(noCourses.isEmpty).toBe(true);
    expect(noCourses.courseCount).toBe(0);
    expect(noCourses.gpa).toBeNull();
    expect(noCourses.standingLabel).toBe('In Progress');
    expect(noCourses.topCourse).toBeNull();
    expect(noCourses.bestComponent).toBeNull();

    // Enrolled in a course with no scores entered yet
    const ungradedRoom = makeRoom(
      [course1],
      [
        {
          id: 'e-empty',
          memberId: 'm1',
          courseTemplateId: 'c1',
          mode: 'components',
          scores: { assign: null, mt1: null, final: null },
          visibility: 'components',
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
      ],
    );
    const ungradedStats = computeWrappedStats(ungradedRoom, 'm1');
    expect(ungradedStats.isEmpty).toBe(true);
    expect(ungradedStats.courseCount).toBe(1);
    expect(ungradedStats.gradedCourseCount).toBe(0);
    expect(ungradedStats.gpa).toBeNull();

    // Direct letter grade without percentage still produces GPA & topCourse
    const directRoom = makeRoom(
      [course1],
      [
        {
          id: 'e-direct',
          memberId: 'm1',
          courseTemplateId: 'c1',
          mode: 'direct_grade',
          directGrade: 'B+',
          scores: {},
          visibility: 'components',
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
      ],
    );
    const directStats = computeWrappedStats(directRoom, 'm1');
    expect(directStats.isEmpty).toBe(false);
    expect(directStats.gpa).toBeCloseTo(3.33, 2);
    expect(directStats.standingLabel).toBe('Good Standing');
    expect(directStats.topCourse?.code).toBe('CMPT 120');
    expect(directStats.topCourse?.letterGrade).toBe('B+');
    expect(directStats.bestComponent).toBeNull();
  });

  it('strictly enforces private and final_only visibility in crewHighlights', () => {
    const sharedCourse = makeCourse({
      id: 'c-shared',
      code: 'CMPT 225',
      components: [
        { id: 'labs', name: 'Labs', weight: 20 },
        { id: 'midterm', name: 'Midterm', weight: 40 },
        { id: 'final', name: 'Final Exam', weight: 40 },
      ],
    });
    const secretCourse = makeCourse({
      id: 'c-secret',
      code: 'BUS 201',
    });

    const room = makeRoom(
      [sharedCourse, secretCourse],
      [
        // Sam (viewer): 84% overall in CMPT 225
        {
          id: 'e-sam-225',
          memberId: 'm1',
          courseTemplateId: 'c-shared',
          mode: 'components',
          scores: {
            labs: { earned: 90, total: 100 },
            midterm: { earned: 80, total: 100 },
            final: { earned: 85, total: 100 },
          },
          visibility: 'components',
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
        // Sam also took BUS 201
        {
          id: 'e-sam-bus',
          memberId: 'm1',
          courseTemplateId: 'c-secret',
          mode: 'direct_grade',
          directGrade: 'B',
          directPercentage: 77,
          scores: {},
          visibility: 'components',
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
        // Taylor has CMPT 225 as final_only (with a 99% Labs component score that MUST NOT leak!)
        {
          id: 'e-taylor-225',
          memberId: 'm2',
          courseTemplateId: 'c-shared',
          mode: 'components',
          scores: {
            labs: { earned: 99, total: 100 },
            midterm: { earned: 88, total: 100 },
            final: { earned: 88, total: 100 },
          },
          visibility: 'final_only',
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
        // Taylor has BUS 201 as private (98% A+ that MUST be completely excluded from Sam's crew stats!)
        {
          id: 'e-taylor-bus',
          memberId: 'm2',
          courseTemplateId: 'c-secret',
          mode: 'components',
          scores: {
            assign: { earned: 98, total: 100 },
            mt1: { earned: 98, total: 100 },
            final: { earned: 98, total: 100 },
          },
          visibility: 'private',
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
      ],
    );

    const samStats = computeWrappedStats(room, 'm1');
    const taylorEntry = samStats.crewHighlights.leaderboard.find(
      (e) => e.memberId === 'm2',
    )!;

    // Taylor's private BUS 201 (A+ = 4.33) is hidden from Sam -> Taylor only has CMPT 225 (90.2% -> A, 4.00)
    expect(taylorEntry.visibleCourseCount).toBe(1);
    expect(taylorEntry.gpa).toBeCloseTo(4.0, 2);

    // Overall showdown can compare Sam vs Taylor on CMPT 225 (final_only exposes final/overall %)
    expect(samStats.crewHighlights.sharedCourseShowdown).not.toBeNull();
    expect(samStats.crewHighlights.sharedCourseShowdown?.courseCode).toBe(
      'CMPT 225',
    );
    expect(
      samStats.crewHighlights.sharedCourseShowdown?.friendPercentage,
    ).toBeCloseTo(90.2, 1);

    // CRITICAL: Taylor's final_only enrollment must NEVER leak component scores into sharedComponentShowdown!
    expect(samStats.crewHighlights.sharedComponentShowdown).toBeNull();

    // And sharedCoursesCount only counts CMPT 225 (1), NOT Taylor's private BUS 201
    expect(samStats.crewHighlights.sharedCoursesCount).toBe(1);

    // When Taylor views their OWN Wrapped, Taylor sees both of Taylor's own courses including private BUS 201
    const taylorOwnStats = computeWrappedStats(room, 'm2');
    expect(taylorOwnStats.courseCount).toBe(2);
    expect(taylorOwnStats.gpa).toBeCloseTo((4.0 + 4.33) / 2, 2);
  });

  it('scopes crewHighlights rank, average GPA, and showdowns to the selected term', () => {
    const sample = createSampleRoomSnapshot();
    const fallStats = computeWrappedStats(
      sample,
      'sample-member-alex',
      'Fall 2026',
    );

    // Fall 2026 Alex GPA = (4.00 + 3.33 + 3.33) / 3 = 3.553
    // Fall 2026 Maya GPA = (4.33 + 4.00 + 3.67) / 3 = 4.00
    // Fall 2026 Jordan visible GPA (MATH 152 is private) = (3.33 + 3.33) / 2 = 3.33
    expect(fallStats.crewHighlights.rank).toBe(2);
    expect(fallStats.crewHighlights.rankedCrewCount).toBe(3);
    expect(fallStats.crewHighlights.crewAverageGpa).toBeCloseTo(
      (3.5533 + 4.0 + 3.33) / 3,
      2,
    );
    expect(fallStats.crewHighlights.sharedCourseShowdown?.term).toBe(
      'Fall 2026',
    );
    // Maya's MATH 152 is final_only, so component showdown must only use components-visible courses (CMPT 225 or STAT 270)
    expect(fallStats.crewHighlights.sharedComponentShowdown?.courseCode).not.toBe(
      'MATH 152',
    );
  });

  it('formats a shareable Wrapped summary text for Slide 6', () => {
    const sample = createSampleRoomSnapshot();
    const alexStats = computeWrappedStats(sample, 'sample-member-alex');
    const summary = formatWrappedSummaryText(alexStats, sample.room.name);

    expect(summary).toContain("Alex's SFU Grade Wrapped (All Terms)");
    expect(summary).toContain('3.67 / 4.33');
    expect(summary).toContain("Dean's Honour Roll");
    expect(summary).toContain('CMPT 225');
    expect(summary).toContain('The Assignment Grinder');
    expect(summary).toContain('Crew Rank: #2 of 3');
  });
});

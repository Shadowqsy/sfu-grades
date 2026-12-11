import { describe, expect, it } from 'vitest';
import type {
  CourseTemplate,
  CutoffTable,
  Enrollment,
  RoomSnapshot,
} from './types';
import {
  CUTOFF_PRESETS,
  SFU_GPA_POINTS,
  computeComponentPercentage,
  computeCourseStanding,
  computeGpa,
  computePublicEnrollmentSummary,
  gradeToPoints,
  neededForTarget,
  percentageToLetter,
  sanitizeEnrollmentForViewer,
  sanitizeRoomForViewer,
} from './sfuGrading';

function makeCourse(overrides: Partial<CourseTemplate> = {}): CourseTemplate {
  return {
    id: 'course-1',
    roomId: 'room-1',
    code: 'CMPT 225',
    title: 'Data Structures & Programming',
    term: 'Fall 2026',
    units: 3,
    cutoffPreset: 'standard',
    customCutoffs: { ...CUTOFF_PRESETS.standard.cutoffs },
    components: [
      { id: 'c-labs', name: 'Labs', weight: 20 },
      { id: 'c-midterm', name: 'Midterm', weight: 30 },
      { id: 'c-final', name: 'Final', weight: 50 },
    ],
    createdAt: '2026-09-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeEnrollment(overrides: Partial<Enrollment> = {}): Enrollment {
  return {
    id: 'enr-1',
    memberId: 'member-1',
    courseTemplateId: 'course-1',
    mode: 'components',
    scores: {},
    visibility: 'components',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('SFU 4.33 grading scale & cutoffs', () => {
  it('maps all SFU letter grades and special grades to exact 4.33 GPA points', () => {
    expect(SFU_GPA_POINTS).toEqual({
      'A+': 4.33,
      A: 4.0,
      'A-': 3.67,
      'B+': 3.33,
      B: 3.0,
      'B-': 2.67,
      'C+': 2.33,
      C: 2.0,
      'C-': 1.67,
      D: 1.0,
      F: 0,
      N: 0,
      FD: 0,
      P: null,
      CR: null,
      W: null,
      AU: null,
    });

    expect(gradeToPoints('A+')).toBe(4.33);
    expect(gradeToPoints('A')).toBe(4.0);
    expect(gradeToPoints('A-')).toBe(3.67);
    expect(gradeToPoints('B+')).toBe(3.33);
    expect(gradeToPoints('B')).toBe(3.0);
    expect(gradeToPoints('B-')).toBe(2.67);
    expect(gradeToPoints('C+')).toBe(2.33);
    expect(gradeToPoints('C')).toBe(2.0);
    expect(gradeToPoints('C-')).toBe(1.67);
    expect(gradeToPoints('D')).toBe(1.0);
    expect(gradeToPoints('F')).toBe(0);
    expect(gradeToPoints('N')).toBe(0);
    expect(gradeToPoints('FD')).toBe(0);
    expect(gradeToPoints('P')).toBeNull();
    expect(gradeToPoints('CR')).toBeNull();
    expect(gradeToPoints('W')).toBeNull();
    expect(gradeToPoints('AU')).toBeNull();
  });

  it('defines labeled standard, fas, siat, and beedie cutoff presets', () => {
    expect(CUTOFF_PRESETS.standard).toEqual({
      id: 'standard',
      label: expect.any(String),
      cutoffs: {
        'A+': 95,
        A: 90,
        'A-': 85,
        'B+': 80,
        B: 75,
        'B-': 70,
        'C+': 65,
        C: 60,
        'C-': 55,
        D: 50,
        F: 0,
      },
    });
    expect(CUTOFF_PRESETS.fas.cutoffs).toEqual({
      'A+': 90,
      A: 85,
      'A-': 80,
      'B+': 75,
      B: 70,
      'B-': 65,
      'C+': 60,
      C: 55,
      'C-': 50,
      D: 45,
      F: 0,
    });
    expect(CUTOFF_PRESETS.siat.cutoffs).toEqual({
      'A+': 95,
      A: 90,
      'A-': 85,
      'B+': 80,
      B: 75,
      'B-': 70,
      'C+': 65,
      C: 60,
      'C-': 55,
      D: 50,
      F: 0,
    });
    expect(CUTOFF_PRESETS.beedie.cutoffs).toEqual({
      'A+': 95,
      A: 90,
      'A-': 85,
      'B+': 82,
      B: 78,
      'B-': 74,
      'C+': 70,
      C: 66,
      'C-': 62,
      D: 50,
      F: 0,
    });
  });

  it('converts percentage to letter grade using standard and custom cutoffs', () => {
    expect(percentageToLetter(105)).toBe('A+');
    expect(percentageToLetter(95)).toBe('A+');
    expect(percentageToLetter(94.9)).toBe('A');
    expect(percentageToLetter(90)).toBe('A');
    expect(percentageToLetter(85)).toBe('A-');
    expect(percentageToLetter(50)).toBe('D');
    expect(percentageToLetter(49.99)).toBe('F');
    expect(percentageToLetter(0)).toBe('F');
    expect(percentageToLetter(-5)).toBe('F');

    // FAS curve: 90 is A+, 45 is D
    expect(percentageToLetter(90, CUTOFF_PRESETS.fas.cutoffs)).toBe('A+');
    expect(percentageToLetter(45, CUTOFF_PRESETS.fas.cutoffs)).toBe('D');
    expect(percentageToLetter(44.9, CUTOFF_PRESETS.fas.cutoffs)).toBe('F');

    // Beedie curve: 81 is B (since B+ is 82, B is 78)
    expect(percentageToLetter(81, CUTOFF_PRESETS.beedie.cutoffs)).toBe('B');
    expect(percentageToLetter(65, CUTOFF_PRESETS.beedie.cutoffs)).toBe('C-');

    const custom: CutoffTable = {
      'A+': 98,
      A: 93,
      'A-': 88,
      'B+': 83,
      B: 78,
      'B-': 73,
      'C+': 68,
      C: 63,
      'C-': 58,
      D: 52,
      F: 0,
    };
    expect(percentageToLetter(95, custom)).toBe('A');
    expect(percentageToLetter(51, custom)).toBe('F');
  });
});

describe('computeComponentPercentage', () => {
  it('computes flat component percentages including bonus marks (>100%)', () => {
    expect(computeComponentPercentage({ earned: 42, total: 50 })).toBeCloseTo(84);
    expect(computeComponentPercentage({ earned: 55, total: 50 })).toBeCloseTo(110);
    expect(computeComponentPercentage({ earned: 0, total: 20 })).toBe(0);
  });

  it('returns null for null/undefined or total <= 0', () => {
    expect(computeComponentPercentage(null)).toBeNull();
    expect(computeComponentPercentage(undefined)).toBeNull();
    expect(computeComponentPercentage({ earned: 10, total: 0 })).toBeNull();
    expect(computeComponentPercentage({ earned: 10, total: -5 })).toBeNull();
  });

  it('computes grouped sub-items and drops N lowest-percentage items when items.length > dropLowest', () => {
    const score = {
      items: [
        { id: 'q1', label: 'Quiz 1', earned: 4, total: 10 }, // 40% - dropped
        { id: 'q2', label: 'Quiz 2', earned: 9, total: 10 }, // 90%
        { id: 'q3', label: 'Quiz 3', earned: 2, total: 10 }, // 20% - dropped
        { id: 'q4', label: 'Quiz 4', earned: 16, total: 20 }, // 80%
      ],
    };

    // No drop: (4+9+2+16)/(10+10+10+20) = 31/50 = 62%
    expect(computeComponentPercentage(score)).toBeCloseTo(62);
    // Drop 1 (q3 20%): (4+9+16)/(10+10+20) = 29/40 = 72.5%
    expect(computeComponentPercentage(score, 1)).toBeCloseTo(72.5);
    // Drop 2 (q3 20%, q1 40%): (9+16)/(10+20) = 25/30 = 83.333...%
    expect(computeComponentPercentage(score, 2)).toBeCloseTo(83.333333, 4);
  });

  it('handles dropLowest edge cases (items.length <= dropLowest, empty items, total === 0)', () => {
    expect(computeComponentPercentage({ items: [] }, 1)).toBeNull();
    expect(
      computeComponentPercentage(
        { items: [{ id: 'q1', label: 'Q1', earned: 0, total: 0 }] },
        1,
      ),
    ).toBeNull();

    // items.length === dropLowest -> keep all items rather than dropping to empty
    const twoItems = {
      items: [
        { id: 'q1', label: 'Q1', earned: 7, total: 10 },
        { id: 'q2', label: 'Q2', earned: 9, total: 10 },
      ],
    };
    expect(computeComponentPercentage(twoItems, 2)).toBeCloseTo(80);
    expect(computeComponentPercentage(twoItems, 3)).toBeCloseTo(80);
  });
});

describe('computeCourseStanding', () => {
  it('computes weighted average, partial weights, guaranteed minimum, and letter grade', () => {
    const course = makeCourse();
    const enrollment = makeEnrollment({
      scores: {
        'c-labs': { earned: 18, total: 20 }, // 90% * 20 = 18
        'c-midterm': { earned: 24, total: 30 }, // 80% * 30 = 24
        'c-final': null,
      },
    });

    const standing = computeCourseStanding(course, enrollment);
    expect(standing.completedWeight).toBe(50);
    expect(standing.totalConfiguredWeight).toBe(100);
    // (90*20 + 80*30) / 50 = 4200 / 50 = 84%
    expect(standing.currentPercentage).toBeCloseTo(84);
    // (90*20 + 80*30) / 100 = 42%
    expect(standing.guaranteedMinimum).toBeCloseTo(42);
    expect(standing.letterGrade).toBe('B+');
    expect(standing.gpaPoints).toBe(3.33);
    expect(standing.componentPercentages).toEqual({
      'c-labs': 90,
      'c-midterm': 80,
      'c-final': null,
    });
  });

  it('handles bonus marks (>100%) pushing current percentage above 100%', () => {
    const course = makeCourse({
      components: [
        { id: 'c1', name: 'Project', weight: 60 },
        { id: 'c2', name: 'Exam', weight: 40 },
      ],
    });
    const enrollment = makeEnrollment({
      scores: {
        c1: { earned: 110, total: 100 }, // 110%
        c2: { earned: 95, total: 100 }, // 95%
      },
    });
    const standing = computeCourseStanding(course, enrollment);
    // 110*0.6 + 95*0.4 = 66 + 38 = 104%
    expect(standing.currentPercentage).toBeCloseTo(104);
    expect(standing.guaranteedMinimum).toBeCloseTo(104);
    expect(standing.letterGrade).toBe('A+');
    expect(standing.gpaPoints).toBe(4.33);
  });

  it('returns null standing fields when no components are graded', () => {
    const course = makeCourse();
    const enrollment = makeEnrollment({ scores: {} });
    const standing = computeCourseStanding(course, enrollment);

    expect(standing.currentPercentage).toBeNull();
    expect(standing.completedWeight).toBe(0);
    expect(standing.totalConfiguredWeight).toBe(100);
    expect(standing.guaranteedMinimum).toBeNull();
    expect(standing.letterGrade).toBeNull();
    expect(standing.gpaPoints).toBeNull();
  });

  it('supports direct_grade mode with percentage and with special grades', () => {
    const course = makeCourse();

    const pctDirect = makeEnrollment({
      mode: 'direct_grade',
      directPercentage: 87.5,
    });
    const standing1 = computeCourseStanding(course, pctDirect);
    expect(standing1.currentPercentage).toBe(87.5);
    expect(standing1.completedWeight).toBe(100);
    expect(standing1.guaranteedMinimum).toBe(87.5);
    expect(standing1.letterGrade).toBe('A-');
    expect(standing1.gpaPoints).toBe(3.67);

    const specialDirect = makeEnrollment({
      mode: 'direct_grade',
      directGrade: 'P',
    });
    const standing2 = computeCourseStanding(course, specialDirect);
    expect(standing2.currentPercentage).toBeNull();
    expect(standing2.completedWeight).toBe(100);
    expect(standing2.letterGrade).toBe('P');
    expect(standing2.gpaPoints).toBeNull();

    const fdDirect = makeEnrollment({
      mode: 'direct_grade',
      directGrade: 'FD',
    });
    const standing3 = computeCourseStanding(course, fdDirect);
    expect(standing3.letterGrade).toBe('FD');
    expect(standing3.gpaPoints).toBe(0);
  });
});

describe('neededForTarget', () => {
  it('calculates achievable needed percentage across remaining weight', () => {
    const course = makeCourse(); // 20 + 30 + 50
    const enrollment = makeEnrollment({
      scores: {
        'c-labs': { earned: 18, total: 20 }, // 90% * 20 = 18
        'c-midterm': { earned: 24, total: 30 }, // 80% * 30 = 24 -> 42 pts earned
      },
    });

    // Target 85% (A-): need (85 - 42) / 50 * 100 = 86%
    const res = neededForTarget(course, enrollment, 85);
    expect(res.remainingWeight).toBe(50);
    expect(res.neededPercentage).toBeCloseTo(86);
    expect(res.achievable).toBe(true);
  });

  it('reports impossible (>100%) targets as achievable: false', () => {
    const course = makeCourse();
    const enrollment = makeEnrollment({
      scores: {
        'c-labs': { earned: 10, total: 20 }, // 50% * 20 = 10
        'c-midterm': { earned: 15, total: 30 }, // 50% * 30 = 15 -> 25 pts earned
      },
    });

    // Target 90%: need (90 - 25) / 50 * 100 = 130%
    const res = neededForTarget(course, enrollment, 90);
    expect(res.remainingWeight).toBe(50);
    expect(res.neededPercentage).toBeCloseTo(130);
    expect(res.achievable).toBe(false);
  });

  it('reports already guaranteed targets (<= 0%) as achievable: true', () => {
    const course = makeCourse();
    const enrollment = makeEnrollment({
      scores: {
        'c-labs': { earned: 20, total: 20 }, // 20 pts
        'c-midterm': { earned: 30, total: 30 }, // 30 pts -> 50 pts earned
      },
    });

    // Target 50% (D): need (50 - 50) / 50 * 100 = 0%
    const exact = neededForTarget(course, enrollment, 50);
    expect(exact.neededPercentage).toBeCloseTo(0);
    expect(exact.achievable).toBe(true);

    // Target 45%: need (45 - 50) / 50 * 100 = -10%
    const below = neededForTarget(course, enrollment, 45);
    expect(below.neededPercentage).toBeCloseTo(-10);
    expect(below.achievable).toBe(true);
  });

  it('handles no remaining weight cleanly', () => {
    const course = makeCourse();
    const enrollment = makeEnrollment({
      scores: {
        'c-labs': { earned: 18, total: 20 }, // 18
        'c-midterm': { earned: 24, total: 30 }, // 24
        'c-final': { earned: 40, total: 50 }, // 40 -> 82% total
      },
    });

    expect(neededForTarget(course, enrollment, 80)).toEqual({
      neededPercentage: null,
      remainingWeight: 0,
      achievable: true,
    });
    expect(neededForTarget(course, enrollment, 85)).toEqual({
      neededPercentage: null,
      remainingWeight: 0,
      achievable: false,
    });
  });
});

describe('computeGpa', () => {
  it('computes unit-weighted Term GPA / CGPA excluding P, CR, W, AU, and null while including N and FD as 0', () => {
    const result = computeGpa([
      { units: 3, grade: 'A+' }, // 3 * 4.33 = 12.99
      { units: 4, grade: 'B+' }, // 4 * 3.33 = 13.32
      { units: 3, grade: 'P' }, // excluded from gpaUnits
      { units: 3, grade: 'CR' }, // excluded
      { units: 3, grade: 'W' }, // excluded
      { units: 3, grade: 'AU' }, // excluded
      { units: 3, grade: null }, // excluded
      { units: 3, grade: 'N' }, // 3 * 0 = 0 (included!)
      { units: 1, grade: 'FD' }, // 1 * 0 = 0 (included!)
    ]);

    expect(result.gpaUnits).toBe(11);
    expect(result.totalUnits).toBe(26);
    expect(result.gpa).toBeCloseTo((12.99 + 13.32) / 11, 6);
  });

  it('returns null gpa when there are no GPA-eligible units', () => {
    const result = computeGpa([
      { units: 3, grade: 'P' },
      { units: 3, grade: 'W' },
      { units: 3, grade: null },
    ]);
    expect(result).toEqual({
      gpa: null,
      gpaUnits: 0,
      totalUnits: 9,
    });
  });
});

describe('visibility sanitization', () => {
  const course = makeCourse();
  const baseScores = {
    'c-labs': { earned: 18, total: 20 },
    'c-midterm': { earned: 27, total: 30 },
    'c-final': { earned: 40, total: 50 },
  };
  // 18 + 27 + 40 = 85% -> A- (3.67)

  it('returns full enrollment and standing to the owner regardless of visibility', () => {
    const privateOwn = makeEnrollment({
      memberId: 'owner-1',
      visibility: 'private',
      scores: baseScores,
    });

    const sanitized = sanitizeEnrollmentForViewer(course, privateOwn, 'owner-1');
    expect(sanitized).toEqual(privateOwn);

    const summary = computePublicEnrollmentSummary(course, privateOwn, 'owner-1');
    expect(summary).not.toBeNull();
    expect(summary?.hiddenComponents).toBe(false);
    expect(summary?.enrollment.scores).toEqual(baseScores);
    expect(summary?.standing.currentPercentage).toBeCloseTo(85);
    expect(summary?.standing.letterGrade).toBe('A-');
    expect(summary?.standing.componentPercentages).toEqual({
      'c-labs': 90,
      'c-midterm': 90,
      'c-final': 80,
    });
  });

  it('returns null to friends when visibility is private', () => {
    const privateEnr = makeEnrollment({
      memberId: 'owner-1',
      visibility: 'private',
      scores: baseScores,
    });

    expect(sanitizeEnrollmentForViewer(course, privateEnr, 'friend-2')).toBeNull();
    expect(computePublicEnrollmentSummary(course, privateEnr, 'friend-2')).toBeNull();
  });

  it('strips raw scores and componentPercentages for final_only while preserving overall standing', () => {
    const finalOnlyEnr = makeEnrollment({
      memberId: 'owner-1',
      visibility: 'final_only',
      scores: baseScores,
    });

    const sanitized = sanitizeEnrollmentForViewer(course, finalOnlyEnr, 'friend-2');
    expect(sanitized).toEqual({
      ...finalOnlyEnr,
      mode: 'direct_grade',
      directPercentage: 85,
      directGrade: 'A-',
      scores: {},
      visibility: 'final_only',
    });

    const summary = computePublicEnrollmentSummary(course, finalOnlyEnr, 'friend-2');
    expect(summary).not.toBeNull();
    expect(summary?.hiddenComponents).toBe(true);
    expect(summary?.enrollment.scores).toEqual({});
    expect(summary?.enrollment.mode).toBe('direct_grade');
    expect(summary?.standing.currentPercentage).toBeCloseTo(85);
    expect(summary?.standing.letterGrade).toBe('A-');
    expect(summary?.standing.gpaPoints).toBe(3.67);
    expect(summary?.standing.componentPercentages).toEqual({});
  });

  it('shares full components with friends when visibility is components', () => {
    const publicEnr = makeEnrollment({
      memberId: 'owner-1',
      visibility: 'components',
      scores: baseScores,
    });

    const sanitized = sanitizeEnrollmentForViewer(course, publicEnr, 'friend-2');
    expect(sanitized).toEqual(publicEnr);

    const summary = computePublicEnrollmentSummary(course, publicEnr, 'friend-2');
    expect(summary?.hiddenComponents).toBe(false);
    expect(summary?.standing.componentPercentages).toEqual({
      'c-labs': 90,
      'c-midterm': 90,
      'c-final': 80,
    });
  });

  it('sanitizes an entire RoomSnapshot for a viewer', () => {
    const snapshot: RoomSnapshot = {
      room: {
        id: 'room-1',
        code: 'SFU-2026',
        name: 'CS Squad',
        createdAt: '2026-09-01T00:00:00.000Z',
      },
      members: [
        {
          id: 'owner-1',
          roomId: 'room-1',
          displayName: 'Alex',
          color: '#A6192E',
          createdAt: '2026-09-01T00:00:00.000Z',
        },
        {
          id: 'friend-2',
          roomId: 'room-1',
          displayName: 'Sam',
          color: '#2563EB',
          createdAt: '2026-09-01T00:00:00.000Z',
        },
      ],
      courses: [course],
      enrollments: [
        makeEnrollment({
          id: 'e1',
          memberId: 'owner-1',
          visibility: 'final_only',
          scores: baseScores,
        }),
        makeEnrollment({
          id: 'e2',
          memberId: 'owner-1',
          visibility: 'private',
          scores: baseScores,
        }),
        makeEnrollment({
          id: 'e3',
          memberId: 'friend-2',
          visibility: 'private',
          scores: baseScores,
        }),
      ],
    };

    const forFriend = sanitizeRoomForViewer(snapshot, 'friend-2');
    expect(forFriend.enrollments).toHaveLength(2);
    expect(forFriend.enrollments[0]).toMatchObject({
      id: 'e1',
      mode: 'direct_grade',
      directPercentage: 85,
      directGrade: 'A-',
      scores: {},
      visibility: 'final_only',
    });
    expect(forFriend.enrollments[1]).toMatchObject({
      id: 'e3',
      visibility: 'private',
      scores: baseScores,
    });
  });
});

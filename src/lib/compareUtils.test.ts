import { describe, expect, it } from 'vitest';
import type { CourseTemplate, Enrollment, RoomSnapshot } from '../../shared/types';
import { CUTOFF_PRESETS } from '../../shared/sfuGrading';
import { createSampleRoomSnapshot } from './storage';
import {
  buildCourseComparisonData,
  buildMemberGpaSummaries,
  extractRoomTerms,
  getVisibleCourseEnrollees,
  getVisibleCourseOptions,
} from './compareUtils';

describe('compareUtils', () => {
  it('extracts room terms chronologically and excludes terms only present in hidden private courses', () => {
    const sample = createSampleRoomSnapshot();
    const secretCourse: CourseTemplate = {
      id: 'course-secret-winter',
      roomId: sample.room.id,
      code: 'PHIL 100',
      title: 'Knowledge & Reality',
      term: 'Spring 2025',
      units: 3,
      cutoffPreset: 'standard',
      customCutoffs: { ...CUTOFF_PRESETS.standard.cutoffs },
      components: [{ id: 'essay', name: 'Essay', weight: 100 }],
      createdAt: '2025-01-10T00:00:00.000Z',
    };
    const secretEnrollment: Enrollment = {
      id: 'enr-jordan-secret-spring',
      memberId: 'sample-member-jordan',
      courseTemplateId: secretCourse.id,
      mode: 'direct_grade',
      directGrade: 'A',
      directPercentage: 91,
      scores: {},
      visibility: 'private',
      updatedAt: '2025-04-20T00:00:00.000Z',
    };

    const snapshot: RoomSnapshot = {
      ...sample,
      courses: [...sample.courses, secretCourse],
      enrollments: [...sample.enrollments, secretEnrollment],
    };

    // Alex should not see Spring 2025 because Jordan's enrollment is private
    expect(extractRoomTerms(snapshot, 'sample-member-alex')).toEqual([
      'Fall 2026',
      'Summer 2026',
    ]);

    // Jordan sees Spring 2025 because Jordan owns it
    expect(extractRoomTerms(snapshot, 'sample-member-jordan')).toEqual([
      'Fall 2026',
      'Summer 2026',
      'Spring 2025',
    ]);
  });

  it('computes cumulative & term GPA per member while hiding private courses from non-owners', () => {
    const sample = createSampleRoomSnapshot();

    // Viewing as Alex: Jordan's MATH 152 is private -> Jordan has 3 visible courses (2 in Fall 2026)
    const asAlex = buildMemberGpaSummaries(
      sample,
      'sample-member-alex',
      'Fall 2026',
    );

    const alexRow = asAlex.find((r) => r.member.id === 'sample-member-alex')!;
    const mayaRow = asAlex.find((r) => r.member.id === 'sample-member-maya')!;
    const jordanRow = asAlex.find(
      (r) => r.member.id === 'sample-member-jordan',
    )!;

    expect(alexRow.visibleCourseCount).toBe(4);
    expect(alexRow.termCourseCount).toBe(3);
    expect(alexRow.cumulativeGpa.gpa).not.toBeNull();
    expect(alexRow.termGpa.gpa).not.toBeNull();

    // Maya has MATH 152 as final_only -> still included in Maya's GPA & counts
    expect(mayaRow.visibleCourseCount).toBe(4);
    expect(mayaRow.termCourseCount).toBe(3);
    expect(mayaRow.cumulativeGpa.gpa).toBeGreaterThan(3.8);

    // Jordan's MATH 152 is private -> hidden from Alex's view of Jordan
    expect(jordanRow.visibleCourseCount).toBe(3);
    expect(jordanRow.termCourseCount).toBe(2);
    expect(jordanRow.ownPrivateCount).toBe(0);

    // Viewing as Jordan: Jordan sees all 4 of Jordan's courses including private MATH 152
    const asJordan = buildMemberGpaSummaries(
      sample,
      'sample-member-jordan',
      'Fall 2026',
    );
    const jordanOwnRow = asJordan.find(
      (r) => r.member.id === 'sample-member-jordan',
    )!;
    expect(jordanOwnRow.visibleCourseCount).toBe(4);
    expect(jordanOwnRow.termCourseCount).toBe(3);
    expect(jordanOwnRow.ownPrivateCount).toBe(1);
  });

  it('enforces final_only component hiding and excludes private enrollments in shared course comparison', () => {
    const sample = createSampleRoomSnapshot();
    const cmpt225 = sample.courses.find((c) => c.code === 'CMPT 225')!;
    const math152 = sample.courses.find((c) => c.code === 'MATH 152')!;

    // CMPT 225 viewed by Alex: Alex (components), Maya (components), Jordan (final_only)
    const cmpt225Comp = buildCourseComparisonData(
      cmpt225,
      sample,
      'sample-member-alex',
    );

    expect(cmpt225Comp.rows).toHaveLength(3);
    const jordan225 = cmpt225Comp.rows.find(
      (r) => r.member.id === 'sample-member-jordan',
    )!;
    expect(jordan225.summary.hiddenComponents).toBe(true);
    expect(jordan225.summary.standing.componentPercentages).toEqual({});
    expect(jordan225.summary.standing.currentPercentage).not.toBeNull();
    expect(jordan225.summary.standing.letterGrade).not.toBeNull();

    // Labs component chart row must omit Jordan (null) while Overall includes Jordan
    const labsRow = cmpt225Comp.chartRows.find((r) => r.key === 'cmpt225-labs')!;
    expect(labsRow['sample-member-alex']).not.toBeNull();
    expect(labsRow['sample-member-maya']).not.toBeNull();
    expect(labsRow['sample-member-jordan']).toBeNull();

    // Component average for Labs counts only Alex and Maya (count === 2), never Jordan
    expect(cmpt225Comp.componentAverages['cmpt225-labs'].count).toBe(2);

    // Overall chart row & overallAverage include all 3 (Alex, Maya, Jordan)
    const overallRow = cmpt225Comp.chartRows.find((r) => r.isOverall)!;
    expect(overallRow['sample-member-jordan']).not.toBeNull();
    expect(cmpt225Comp.overallAverage.count).toBe(3);

    // MATH 152 viewed by Alex: Jordan is private -> completely omitted (only Alex & Maya)
    const math152Comp = buildCourseComparisonData(
      math152,
      sample,
      'sample-member-alex',
    );
    expect(math152Comp.rows.map((r) => r.member.displayName)).toEqual([
      'Alex',
      'Maya',
    ]);
    const maya152 = math152Comp.rows.find(
      (r) => r.member.id === 'sample-member-maya',
    )!;
    expect(maya152.summary.hiddenComponents).toBe(true);
  });

  it('hides solely-private courses from getVisibleCourseOptions and private enrollees from CourseLibraryView helper', () => {
    const sample = createSampleRoomSnapshot();
    const privateCourse: CourseTemplate = {
      id: 'course-only-jordan-private',
      roomId: sample.room.id,
      code: 'ECON 103',
      title: 'Principles of Microeconomics',
      term: 'Fall 2026',
      units: 3,
      cutoffPreset: 'standard',
      customCutoffs: { ...CUTOFF_PRESETS.standard.cutoffs },
      components: [{ id: 'econ-final', name: 'Final', weight: 100 }],
      createdAt: '2026-09-04T00:00:00.000Z',
    };
    const privateEnr: Enrollment = {
      id: 'enr-jordan-econ',
      memberId: 'sample-member-jordan',
      courseTemplateId: privateCourse.id,
      mode: 'components',
      scores: { 'econ-final': { earned: 88, total: 100 } },
      visibility: 'private',
      updatedAt: '2026-11-18T00:00:00.000Z',
    };

    const snapshot: RoomSnapshot = {
      ...sample,
      courses: [...sample.courses, privateCourse],
      enrollments: [...sample.enrollments, privateEnr],
    };

    // Alex does not see ECON 103 in Compare options and sees 0 enrollees in Course Library
    const alexOptions = getVisibleCourseOptions(snapshot, 'sample-member-alex');
    expect(alexOptions.some((o) => o.course.id === privateCourse.id)).toBe(false);
    expect(
      getVisibleCourseEnrollees(privateCourse, snapshot, 'sample-member-alex'),
    ).toEqual([]);

    // Jordan sees ECON 103 in both
    const jordanOptions = getVisibleCourseOptions(
      snapshot,
      'sample-member-jordan',
    );
    expect(jordanOptions.some((o) => o.course.id === privateCourse.id)).toBe(
      true,
    );
    expect(
      getVisibleCourseEnrollees(
        privateCourse,
        snapshot,
        'sample-member-jordan',
      ),
    ).toHaveLength(1);
  });
});

import type {
  CourseTemplate,
  GpaResult,
  Member,
  PublicEnrollmentSummary,
  RoomSnapshot,
} from '../../shared/types';
import {
  computeGpa,
  computePublicEnrollmentSummary,
  percentageToLetter,
} from '../../shared/sfuGrading';

const SEASON_ORDER: Record<string, number> = {
  spring: 1,
  summer: 2,
  fall: 3,
};

export function termSortKey(term: string): number {
  const match = term
    .trim()
    .toLowerCase()
    .match(/^(spring|summer|fall)\s+(\d{4})$/);
  if (!match) {
    return -1;
  }
  const seasonRank = SEASON_ORDER[match[1]] ?? 0;
  const year = Number(match[2]);
  return year * 10 + seasonRank;
}

export function sortTermsDescending(terms: string[]): string[] {
  return [...terms].sort((a, b) => {
    const keyA = termSortKey(a);
    const keyB = termSortKey(b);
    if (keyA !== -1 && keyB !== -1) {
      return keyB - keyA;
    }
    if (keyA !== -1) {
      return -1;
    }
    if (keyB !== -1) {
      return 1;
    }
    return b.localeCompare(a);
  });
}

export function extractRoomTerms(
  snapshot: RoomSnapshot,
  viewerMemberId: string,
): string[] {
  const courseById = new Map(snapshot.courses.map((c) => [c.id, c]));
  const terms = new Set<string>();

  for (const enrollment of snapshot.enrollments) {
    const course = courseById.get(enrollment.courseTemplateId);
    if (!course) {
      continue;
    }
    const summary = computePublicEnrollmentSummary(
      course,
      enrollment,
      viewerMemberId,
    );
    if (!summary) {
      continue;
    }
    const trimmed = course.term.trim();
    if (trimmed) {
      terms.add(trimmed);
    }
  }

  return sortTermsDescending(Array.from(terms));
}

export interface MemberGpaSummary {
  member: Member;
  isViewer: boolean;
  cumulativeGpa: GpaResult;
  termGpa: GpaResult;
  visibleCourseCount: number;
  termCourseCount: number;
  averagePercentage: number | null;
  ownPrivateCount: number;
}

export function buildMemberGpaSummaries(
  snapshot: RoomSnapshot,
  viewerMemberId: string,
  selectedTerm: string | null,
): MemberGpaSummary[] {
  const courseById = new Map(snapshot.courses.map((c) => [c.id, c]));

  const summaries: MemberGpaSummary[] = snapshot.members.map((member) => {
    const isViewer = member.id === viewerMemberId;
    const memberEnrollments = snapshot.enrollments.filter(
      (e) => e.memberId === member.id,
    );

    const visibleItems: Array<{
      course: CourseTemplate;
      summary: PublicEnrollmentSummary;
    }> = [];
    let ownPrivateCount = 0;

    for (const enrollment of memberEnrollments) {
      const course = courseById.get(enrollment.courseTemplateId);
      if (!course) {
        continue;
      }
      if (isViewer && enrollment.visibility === 'private') {
        ownPrivateCount += 1;
      }
      const summary = computePublicEnrollmentSummary(
        course,
        enrollment,
        viewerMemberId,
      );
      if (summary) {
        visibleItems.push({ course, summary });
      }
    }

    const cumulativeGpa = computeGpa(
      visibleItems.map((item) => ({
        units: item.course.units,
        grade: item.summary.standing.letterGrade,
      })),
    );

    const termItems = selectedTerm
      ? visibleItems.filter(
          (item) => item.course.term.trim() === selectedTerm.trim(),
        )
      : visibleItems;

    const termGpa = computeGpa(
      termItems.map((item) => ({
        units: item.course.units,
        grade: item.summary.standing.letterGrade,
      })),
    );

    const percentages = visibleItems
      .map((item) => item.summary.standing.currentPercentage)
      .filter((pct): pct is number => pct !== null && Number.isFinite(pct));

    const averagePercentage =
      percentages.length > 0
        ? percentages.reduce((sum, pct) => sum + pct, 0) / percentages.length
        : null;

    return {
      member,
      isViewer,
      cumulativeGpa,
      termGpa,
      visibleCourseCount: visibleItems.length,
      termCourseCount: termItems.length,
      averagePercentage,
      ownPrivateCount,
    };
  });

  return summaries.sort((a, b) => {
    const gpaA = a.cumulativeGpa.gpa;
    const gpaB = b.cumulativeGpa.gpa;
    if (gpaA !== null && gpaB !== null) {
      if (Math.abs(gpaB - gpaA) > 1e-6) {
        return gpaB - gpaA;
      }
      if (b.cumulativeGpa.gpaUnits !== a.cumulativeGpa.gpaUnits) {
        return b.cumulativeGpa.gpaUnits - a.cumulativeGpa.gpaUnits;
      }
    } else if (gpaA !== null) {
      return -1;
    } else if (gpaB !== null) {
      return 1;
    }
    return a.member.displayName.localeCompare(b.member.displayName);
  });
}

export interface VisibleCourseOption {
  course: CourseTemplate;
  visibleCount: number;
}

export function getVisibleCourseOptions(
  snapshot: RoomSnapshot,
  viewerMemberId: string,
): VisibleCourseOption[] {
  const options: VisibleCourseOption[] = [];

  for (const course of snapshot.courses) {
    let visibleCount = 0;
    for (const enrollment of snapshot.enrollments) {
      if (enrollment.courseTemplateId !== course.id) {
        continue;
      }
      if (computePublicEnrollmentSummary(course, enrollment, viewerMemberId)) {
        visibleCount += 1;
      }
    }
    if (visibleCount > 0) {
      options.push({ course, visibleCount });
    }
  }

  return options.sort((a, b) => {
    const sharedA = a.visibleCount >= 2 ? 1 : 0;
    const sharedB = b.visibleCount >= 2 ? 1 : 0;
    if (sharedB !== sharedA) {
      return sharedB - sharedA;
    }
    const termDiff = termSortKey(b.course.term) - termSortKey(a.course.term);
    if (termDiff !== 0) {
      return termDiff;
    }
    if (b.visibleCount !== a.visibleCount) {
      return b.visibleCount - a.visibleCount;
    }
    return a.course.code.localeCompare(b.course.code);
  });
}

export interface CourseComparisonMemberRow {
  member: Member;
  isViewer: boolean;
  summary: PublicEnrollmentSummary;
}

export interface ComponentGroupAverage {
  average: number | null;
  count: number;
}

export interface CourseComparisonChartRow {
  key: string;
  label: string;
  shortLabel: string;
  isOverall: boolean;
  groupAvg: number | null;
  [memberId: string]: string | number | boolean | null;
}

export interface CourseComparisonResult {
  course: CourseTemplate;
  rows: CourseComparisonMemberRow[];
  componentAverages: Record<string, ComponentGroupAverage>;
  overallAverage: ComponentGroupAverage;
  overallAverageLetter: string | null;
  chartRows: CourseComparisonChartRow[];
  hasAnyNumericScores: boolean;
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

export function buildCourseComparisonData(
  course: CourseTemplate,
  snapshot: RoomSnapshot,
  viewerMemberId: string,
): CourseComparisonResult {
  const memberById = new Map(snapshot.members.map((m) => [m.id, m]));
  const rows: CourseComparisonMemberRow[] = [];

  for (const enrollment of snapshot.enrollments) {
    if (enrollment.courseTemplateId !== course.id) {
      continue;
    }
    const member = memberById.get(enrollment.memberId);
    if (!member) {
      continue;
    }
    const summary = computePublicEnrollmentSummary(
      course,
      enrollment,
      viewerMemberId,
    );
    if (!summary) {
      continue;
    }
    rows.push({
      member,
      isViewer: member.id === viewerMemberId,
      summary,
    });
  }

  // Keep viewer first or sort highest standing first while preserving clear order
  rows.sort((a, b) => {
    if (a.isViewer && !b.isViewer) {
      return -1;
    }
    if (!a.isViewer && b.isViewer) {
      return 1;
    }
    const pctA = a.summary.standing.currentPercentage;
    const pctB = b.summary.standing.currentPercentage;
    if (pctA !== null && pctB !== null && Math.abs(pctB - pctA) > 1e-6) {
      return pctB - pctA;
    }
    if (pctA !== null && pctB === null) {
      return -1;
    }
    if (pctA === null && pctB !== null) {
      return 1;
    }
    return a.member.displayName.localeCompare(b.member.displayName);
  });

  const componentAverages: Record<string, ComponentGroupAverage> = {};
  for (const comp of course.components) {
    const values: number[] = [];
    for (const row of rows) {
      if (
        row.summary.hiddenComponents ||
        row.summary.enrollment.mode !== 'components'
      ) {
        continue;
      }
      const pct = row.summary.standing.componentPercentages[comp.id];
      if (typeof pct === 'number' && Number.isFinite(pct)) {
        values.push(pct);
      }
    }
    componentAverages[comp.id] = {
      average:
        values.length > 0
          ? values.reduce((sum, val) => sum + val, 0) / values.length
          : null,
      count: values.length,
    };
  }

  const overallValues = rows
    .map((row) => row.summary.standing.currentPercentage)
    .filter((pct): pct is number => pct !== null && Number.isFinite(pct));

  const overallAvgVal =
    overallValues.length > 0
      ? overallValues.reduce((sum, val) => sum + val, 0) / overallValues.length
      : null;

  const overallAverage: ComponentGroupAverage = {
    average: overallAvgVal,
    count: overallValues.length,
  };

  const overallAverageLetter =
    overallAvgVal !== null
      ? percentageToLetter(overallAvgVal, course.customCutoffs)
      : null;

  let hasAnyNumericScores = false;
  const chartRows: CourseComparisonChartRow[] = course.components.map(
    (comp) => {
      const avg = componentAverages[comp.id]?.average ?? null;
      const point: CourseComparisonChartRow = {
        key: comp.id,
        label: `${comp.name} (${comp.weight}%)`,
        shortLabel: comp.name,
        isOverall: false,
        groupAvg: avg !== null ? roundOneDecimal(avg) : null,
      };
      for (const row of rows) {
        if (
          row.summary.hiddenComponents ||
          row.summary.enrollment.mode !== 'components'
        ) {
          point[row.member.id] = null;
          continue;
        }
        const pct = row.summary.standing.componentPercentages[comp.id];
        if (typeof pct === 'number' && Number.isFinite(pct)) {
          point[row.member.id] = roundOneDecimal(pct);
          hasAnyNumericScores = true;
        } else {
          point[row.member.id] = null;
        }
      }
      return point;
    },
  );

  const overallPoint: CourseComparisonChartRow = {
    key: '__overall__',
    label: 'Overall',
    shortLabel: 'Overall',
    isOverall: true,
    groupAvg:
      overallAverage.average !== null
        ? roundOneDecimal(overallAverage.average)
        : null,
  };
  for (const row of rows) {
    const pct = row.summary.standing.currentPercentage;
    if (pct !== null && Number.isFinite(pct)) {
      overallPoint[row.member.id] = roundOneDecimal(pct);
      hasAnyNumericScores = true;
    } else {
      overallPoint[row.member.id] = null;
    }
  }
  chartRows.push(overallPoint);

  return {
    course,
    rows,
    componentAverages,
    overallAverage,
    overallAverageLetter,
    chartRows,
    hasAnyNumericScores,
  };
}

export interface VisibleCourseEnrollee {
  member: Member;
  isViewer: boolean;
  summary: PublicEnrollmentSummary;
}

export function getVisibleCourseEnrollees(
  course: CourseTemplate,
  snapshot: RoomSnapshot,
  viewerMemberId: string,
): VisibleCourseEnrollee[] {
  const memberById = new Map(snapshot.members.map((m) => [m.id, m]));
  const result: VisibleCourseEnrollee[] = [];

  for (const enrollment of snapshot.enrollments) {
    if (enrollment.courseTemplateId !== course.id) {
      continue;
    }
    const member = memberById.get(enrollment.memberId);
    if (!member) {
      continue;
    }
    const summary = computePublicEnrollmentSummary(
      course,
      enrollment,
      viewerMemberId,
    );
    if (!summary) {
      continue;
    }
    result.push({
      member,
      isViewer: member.id === viewerMemberId,
      summary,
    });
  }

  return result.sort((a, b) => {
    if (a.isViewer && !b.isViewer) {
      return -1;
    }
    if (!a.isViewer && b.isViewer) {
      return 1;
    }
    return a.member.displayName.localeCompare(b.member.displayName);
  });
}

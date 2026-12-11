import type {
  AnyGrade,
  ComponentScore,
  CourseStanding,
  CourseTemplate,
  CutoffPreset,
  CutoffPresetId,
  CutoffTable,
  Enrollment,
  GpaResult,
  LetterGrade,
  NeededForTargetResult,
  PublicEnrollmentSummary,
  RoomSnapshot,
} from './types';

export const LETTER_GRADE_ORDER: readonly LetterGrade[] = [
  'A+',
  'A',
  'A-',
  'B+',
  'B',
  'B-',
  'C+',
  'C',
  'C-',
  'D',
  'F',
];

export const SPECIAL_GRADES = ['N', 'FD', 'P', 'CR', 'W', 'AU'] as const;

export const SFU_GPA_POINTS: Record<AnyGrade, number | null> = {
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
};

export const CUTOFF_PRESETS: Record<CutoffPresetId, CutoffPreset> = {
  standard: {
    id: 'standard',
    label: 'Standard SFU',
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
  },
  fas: {
    id: 'fas',
    label: 'FAS / CMPT Curve',
    cutoffs: {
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
    },
  },
  siat: {
    id: 'siat',
    label: 'SIAT',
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
  },
  beedie: {
    id: 'beedie',
    label: 'Beedie Business',
    cutoffs: {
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
    },
  },
};

export function getPresetCutoffs(presetId: string): CutoffTable {
  if (presetId in CUTOFF_PRESETS) {
    return { ...CUTOFF_PRESETS[presetId as CutoffPresetId].cutoffs };
  }
  return { ...CUTOFF_PRESETS.standard.cutoffs };
}

export function percentageToLetter(
  pct: number,
  cutoffs: CutoffTable = CUTOFF_PRESETS.standard.cutoffs,
): LetterGrade {
  if (!Number.isFinite(pct)) {
    return 'F';
  }
  for (const grade of LETTER_GRADE_ORDER) {
    if (grade === 'F') {
      return 'F';
    }
    if (pct >= cutoffs[grade]) {
      return grade;
    }
  }
  return 'F';
}

export function gradeToPoints(grade: AnyGrade): number | null {
  return SFU_GPA_POINTS[grade] ?? null;
}

export function computeComponentPercentage(
  score: ComponentScore | null | undefined,
  dropLowest?: number,
): number | null {
  if (!score) {
    return null;
  }

  if ('earned' in score) {
    if (
      !Number.isFinite(score.earned) ||
      !Number.isFinite(score.total) ||
      score.total <= 0
    ) {
      return null;
    }
    return (score.earned / score.total) * 100;
  }

  const validItems = score.items.filter(
    (item) =>
      Number.isFinite(item.earned) &&
      Number.isFinite(item.total) &&
      item.total > 0,
  );
  if (validItems.length === 0) {
    return null;
  }

  const drop =
    dropLowest !== undefined && Number.isFinite(dropLowest) && dropLowest > 0
      ? Math.floor(dropLowest)
      : 0;

  const kept =
    validItems.length > drop
      ? [...validItems]
          .sort(
            (a, b) =>
              a.earned / a.total - b.earned / b.total || a.total - b.total,
          )
          .slice(drop)
      : validItems;

  const totalEarned = kept.reduce((sum, item) => sum + item.earned, 0);
  const totalPossible = kept.reduce((sum, item) => sum + item.total, 0);
  if (totalPossible <= 0) {
    return null;
  }

  return (totalEarned / totalPossible) * 100;
}

export function computeCourseStanding(
  course: CourseTemplate,
  enrollment: Enrollment,
): CourseStanding {
  const cutoffs = course.customCutoffs ?? getPresetCutoffs(course.cutoffPreset);
  const totalConfiguredWeight = course.components.reduce(
    (sum, c) => sum + (Number.isFinite(c.weight) && c.weight > 0 ? c.weight : 0),
    0,
  );

  if (enrollment.mode === 'direct_grade') {
    const hasPct =
      typeof enrollment.directPercentage === 'number' &&
      Number.isFinite(enrollment.directPercentage);
    const hasGrade = enrollment.directGrade !== undefined;
    const currentPercentage = hasPct ? enrollment.directPercentage! : null;
    const letterGrade = hasGrade
      ? enrollment.directGrade!
      : hasPct
        ? percentageToLetter(currentPercentage!, cutoffs)
        : null;
    const gpaPoints = letterGrade !== null ? gradeToPoints(letterGrade) : null;
    const completedWeight = hasPct || hasGrade ? 100 : 0;

    return {
      currentPercentage,
      completedWeight,
      totalConfiguredWeight,
      guaranteedMinimum: currentPercentage,
      letterGrade,
      gpaPoints,
      componentPercentages: {},
    };
  }

  const componentPercentages: Record<string, number | null> = {};
  let completedWeight = 0;
  let weightedPoints = 0;

  for (const component of course.components) {
    const pct = computeComponentPercentage(
      enrollment.scores?.[component.id],
      component.dropLowest,
    );
    componentPercentages[component.id] = pct;

    if (
      pct !== null &&
      Number.isFinite(component.weight) &&
      component.weight > 0
    ) {
      completedWeight += component.weight;
      weightedPoints += pct * component.weight;
    }
  }

  const currentPercentage =
    completedWeight > 0 ? weightedPoints / completedWeight : null;
  const denom = totalConfiguredWeight > 0 ? totalConfiguredWeight : 100;
  const guaranteedMinimum =
    completedWeight > 0 ? weightedPoints / denom : null;
  const letterGrade =
    currentPercentage !== null
      ? percentageToLetter(currentPercentage, cutoffs)
      : null;
  const gpaPoints = letterGrade !== null ? gradeToPoints(letterGrade) : null;

  return {
    currentPercentage,
    completedWeight,
    totalConfiguredWeight,
    guaranteedMinimum,
    letterGrade,
    gpaPoints,
    componentPercentages,
  };
}

export function neededForTarget(
  course: CourseTemplate,
  enrollment: Enrollment,
  targetPercentage: number,
): NeededForTargetResult {
  const standing = computeCourseStanding(course, enrollment);

  if (enrollment.mode === 'direct_grade') {
    return {
      neededPercentage: null,
      remainingWeight: 0,
      achievable:
        standing.currentPercentage !== null
          ? standing.currentPercentage >= targetPercentage
          : false,
    };
  }

  const baseWeight =
    standing.totalConfiguredWeight > 0 ? standing.totalConfiguredWeight : 100;
  const remainingWeight = Math.max(0, baseWeight - standing.completedWeight);

  if (remainingWeight <= 0) {
    return {
      neededPercentage: null,
      remainingWeight: 0,
      achievable:
        standing.currentPercentage !== null
          ? standing.currentPercentage >= targetPercentage
          : false,
    };
  }

  const earnedWeightedPoints =
    (standing.currentPercentage ?? 0) * standing.completedWeight;
  const neededPercentage =
    (targetPercentage * baseWeight - earnedWeightedPoints) / remainingWeight;

  return {
    neededPercentage,
    remainingWeight,
    achievable: neededPercentage <= 100,
  };
}

export function computeGpa(
  entries: Array<{ units: number; grade: AnyGrade | null }>,
): GpaResult {
  let totalPoints = 0;
  let gpaUnits = 0;
  let totalUnits = 0;

  for (const entry of entries) {
    if (!Number.isFinite(entry.units) || entry.units <= 0) {
      continue;
    }
    totalUnits += entry.units;

    if (entry.grade !== null) {
      const points = gradeToPoints(entry.grade);
      if (points !== null) {
        gpaUnits += entry.units;
        totalPoints += points * entry.units;
      }
    }
  }

  return {
    gpa: gpaUnits > 0 ? totalPoints / gpaUnits : null,
    gpaUnits,
    totalUnits,
  };
}

export function sanitizeEnrollmentForViewer(
  course: CourseTemplate,
  enrollment: Enrollment,
  viewerMemberId: string,
): Enrollment | null {
  if (
    enrollment.memberId === viewerMemberId ||
    enrollment.visibility === 'components'
  ) {
    return enrollment;
  }

  if (enrollment.visibility === 'private') {
    return null;
  }

  const standing = computeCourseStanding(course, enrollment);
  return {
    ...enrollment,
    mode: 'direct_grade',
    directPercentage: standing.currentPercentage ?? undefined,
    directGrade: standing.letterGrade ?? undefined,
    scores: {},
  };
}

export function computePublicEnrollmentSummary(
  course: CourseTemplate,
  enrollment: Enrollment,
  viewerMemberId: string,
): PublicEnrollmentSummary | null {
  if (
    enrollment.memberId !== viewerMemberId &&
    enrollment.visibility === 'private'
  ) {
    return null;
  }

  const standing = computeCourseStanding(course, enrollment);
  const sanitized = sanitizeEnrollmentForViewer(
    course,
    enrollment,
    viewerMemberId,
  );
  if (!sanitized) {
    return null;
  }

  const hiddenComponents =
    enrollment.memberId !== viewerMemberId &&
    enrollment.visibility === 'final_only';

  return {
    enrollment: sanitized,
    standing: hiddenComponents
      ? { ...standing, componentPercentages: {} }
      : standing,
    hiddenComponents,
  };
}

export function sanitizeRoomForViewer(
  snapshot: RoomSnapshot,
  viewerMemberId: string,
): RoomSnapshot {
  const courseById = new Map(snapshot.courses.map((c) => [c.id, c]));
  const enrollments: Enrollment[] = [];

  for (const enrollment of snapshot.enrollments) {
    const course = courseById.get(enrollment.courseTemplateId);
    if (!course) {
      if (
        enrollment.memberId === viewerMemberId ||
        enrollment.visibility === 'components'
      ) {
        enrollments.push(enrollment);
      } else if (enrollment.visibility === 'final_only') {
        enrollments.push({
          ...enrollment,
          mode: 'direct_grade',
          scores: {},
        });
      }
      continue;
    }

    const sanitized = sanitizeEnrollmentForViewer(
      course,
      enrollment,
      viewerMemberId,
    );
    if (sanitized) {
      enrollments.push(sanitized);
    }
  }

  return {
    ...snapshot,
    enrollments,
  };
}

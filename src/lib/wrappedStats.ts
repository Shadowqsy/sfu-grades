import type {
  AnyGrade,
  CourseStanding,
  CourseTemplate,
  Enrollment,
  LetterGrade,
  Member,
  PublicEnrollmentSummary,
  RoomSnapshot,
} from '../../shared/types';
import {
  LETTER_GRADE_ORDER,
  computeGpa,
  computePublicEnrollmentSummary,
  getPresetCutoffs,
  percentageToLetter,
} from '../../shared/sfuGrading';
import { buildMemberGpaSummaries, sortTermsDescending } from './compareUtils';

export interface WrappedCourseHighlight {
  courseId: string;
  code: string;
  title: string;
  term: string;
  units: number;
  percentage: number | null;
  letterGrade: AnyGrade | null;
  gpaPoints: number | null;
  completedWeight: number;
}

export interface WrappedComponentHighlight {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  term: string;
  componentId: string;
  componentName: string;
  weight: number;
  percentage: number;
}

export interface ClosestCallHighlight {
  courseId: string;
  courseCode: string;
  term: string;
  currentPercentage: number;
  currentGrade: LetterGrade;
  targetGrade: LetterGrade;
  cutoff: number;
  margin: number;
  direction: 'away_from_next' | 'above_cutoff';
  label: string;
}

export interface AcademicPersona {
  title: string;
  tagline: string;
  badge: string;
}

export interface GradeDistributionItem {
  grade: AnyGrade;
  count: number;
}

export interface CrewLeaderboardEntry {
  memberId: string;
  displayName: string;
  color: string;
  isViewer: boolean;
  gpa: number | null;
  gpaUnits: number;
  visibleCourseCount: number;
}

export interface CrewCourseShowdown {
  kind: 'course' | 'component';
  courseId: string;
  courseCode: string;
  courseTitle: string;
  term: string;
  componentName?: string;
  friendId: string;
  friendName: string;
  friendColor: string;
  viewerPercentage: number;
  friendPercentage: number;
  diff: number;
  mode: 'closest' | 'biggest_lead' | 'rival_lead';
  headline: string;
  detail: string;
}

export interface CrewHighlights {
  crewSize: number;
  rankedCrewCount: number;
  rank: number | null;
  crewAverageGpa: number | null;
  leaderboard: CrewLeaderboardEntry[];
  sharedCourseShowdown: CrewCourseShowdown | null;
  sharedComponentShowdown: CrewCourseShowdown | null;
  sharedCoursesCount: number;
}

export interface WrappedStats {
  member: Member | null;
  termLabel: string;
  selectedTerm: string | null;
  availableTerms: string[];
  gpa: number | null;
  gpaUnits: number;
  totalUnits: number;
  courseCount: number;
  gradedCourseCount: number;
  averagePercentage: number | null;
  standingLabel: string;
  letterDistribution: GradeDistributionItem[];
  courses: WrappedCourseHighlight[];
  topCourse: WrappedCourseHighlight | null;
  bestComponent: WrappedComponentHighlight | null;
  toughestBattle: WrappedComponentHighlight | null;
  closestCall: ClosestCallHighlight | null;
  courseworkAverage: number | null;
  examAverage: number | null;
  gradedComponentCount: number;
  persona: AcademicPersona;
  gradeInsight: string;
  crewHighlights: CrewHighlights;
  isEmpty: boolean;
}

interface ViewerCourseEntry {
  course: CourseTemplate;
  enrollment: Enrollment;
  summary: PublicEnrollmentSummary;
  standing: CourseStanding;
}

interface ComponentSample extends WrappedComponentHighlight {
  category: 'final' | 'midterm' | 'exam' | 'coursework';
}

const FINAL_REGEX = /\bfinal\b/i;
const MIDTERM_REGEX = /\b(midterm|mt\s*\d*|test)\b/i;
const EXAM_REGEX = /\bexam\b/i;
const A_RANGE_GRADES = new Set<AnyGrade>(['A+', 'A', 'A-']);

function normalizeTermFilter(term?: string | null): string | null {
  if (!term) {
    return null;
  }
  const trimmed = term.trim();
  if (!trimmed || trimmed.toUpperCase() === 'ALL') {
    return null;
  }
  return trimmed;
}

function classifyComponentCategory(
  name: string,
): 'final' | 'midterm' | 'exam' | 'coursework' {
  if (FINAL_REGEX.test(name)) {
    return 'final';
  }
  if (MIDTERM_REGEX.test(name)) {
    return 'midterm';
  }
  if (EXAM_REGEX.test(name)) {
    return 'exam';
  }
  return 'coursework';
}

function mean(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

export function getStandingLabel(gpa: number | null): string {
  if (gpa === null || !Number.isFinite(gpa)) {
    return 'In Progress';
  }
  if (gpa >= 4.0) {
    return "President's Honour Roll";
  }
  if (gpa >= 3.5) {
    return "Dean's Honour Roll";
  }
  if (gpa >= 2.0) {
    return 'Good Standing';
  }
  if (gpa >= 1.0) {
    return 'Academic Warning';
  }
  return 'Academic Probation';
}

function buildLetterDistribution(
  entries: ViewerCourseEntry[],
): GradeDistributionItem[] {
  const counts = new Map<AnyGrade, number>();
  for (const entry of entries) {
    const grade = entry.standing.letterGrade;
    if (!grade) {
      continue;
    }
    counts.set(grade, (counts.get(grade) ?? 0) + 1);
  }

  const ordered: GradeDistributionItem[] = [];
  for (const grade of LETTER_GRADE_ORDER) {
    const count = counts.get(grade);
    if (count) {
      ordered.push({ grade, count });
      counts.delete(grade);
    }
  }
  for (const [grade, count] of counts.entries()) {
    ordered.push({ grade, count });
  }
  return ordered;
}

function toCourseHighlight(entry: ViewerCourseEntry): WrappedCourseHighlight {
  return {
    courseId: entry.course.id,
    code: entry.course.code,
    title: entry.course.title,
    term: entry.course.term,
    units: entry.course.units,
    percentage: entry.standing.currentPercentage,
    letterGrade: entry.standing.letterGrade,
    gpaPoints: entry.standing.gpaPoints,
    completedWeight: entry.standing.completedWeight,
  };
}

function compareCoursesByPerformance(
  a: WrappedCourseHighlight,
  b: WrappedCourseHighlight,
): number {
  const pctA = a.percentage;
  const pctB = b.percentage;
  if (pctA !== null && pctB !== null && Math.abs(pctB - pctA) > 1e-6) {
    return pctB - pctA;
  }
  if (pctA !== null && pctB === null) {
    return -1;
  }
  if (pctA === null && pctB !== null) {
    return 1;
  }
  const gpaA = a.gpaPoints ?? -1;
  const gpaB = b.gpaPoints ?? -1;
  if (Math.abs(gpaB - gpaA) > 1e-6) {
    return gpaB - gpaA;
  }
  if (b.units !== a.units) {
    return b.units - a.units;
  }
  return a.code.localeCompare(b.code);
}

function computeClosestCall(
  entries: ViewerCourseEntry[],
): ClosestCallHighlight | null {
  let best: ClosestCallHighlight | null = null;

  for (const entry of entries) {
    const pct = entry.standing.currentPercentage;
    if (pct === null || !Number.isFinite(pct)) {
      continue;
    }
    const cutoffs =
      entry.course.customCutoffs ?? getPresetCutoffs(entry.course.cutoffPreset);
    const currentGrade = percentageToLetter(pct, cutoffs);
    const gradeIdx = LETTER_GRADE_ORDER.indexOf(currentGrade);

    const candidates: ClosestCallHighlight[] = [];

    if (gradeIdx > 0) {
      const nextGrade = LETTER_GRADE_ORDER[gradeIdx - 1];
      const nextCutoff = cutoffs[nextGrade];
      const margin = nextCutoff - pct;
      if (Number.isFinite(margin) && margin > 0) {
        candidates.push({
          courseId: entry.course.id,
          courseCode: entry.course.code,
          term: entry.course.term,
          currentPercentage: pct,
          currentGrade,
          targetGrade: nextGrade,
          cutoff: nextCutoff,
          margin,
          direction: 'away_from_next',
          label: `${margin.toFixed(1)}% away from ${nextGrade} in ${entry.course.code}`,
        });
      }
    }

    if (currentGrade !== 'F') {
      const curCutoff = cutoffs[currentGrade];
      const margin = pct - curCutoff;
      if (Number.isFinite(margin) && margin >= 0) {
        candidates.push({
          courseId: entry.course.id,
          courseCode: entry.course.code,
          term: entry.course.term,
          currentPercentage: pct,
          currentGrade,
          targetGrade: currentGrade,
          cutoff: curCutoff,
          margin,
          direction: 'above_cutoff',
          label: `${margin.toFixed(1)}% above ${currentGrade} cutoff in ${entry.course.code}`,
        });
      }
    }

    for (const candidate of candidates) {
      if (!best) {
        best = candidate;
        continue;
      }
      if (Math.abs(candidate.margin - best.margin) < 1e-6) {
        if (
          candidate.direction === 'away_from_next' &&
          best.direction === 'above_cutoff'
        ) {
          best = candidate;
        }
      } else if (candidate.margin < best.margin) {
        best = candidate;
      }
    }
  }

  return best;
}

function detectUpwardMomentum(
  entries: ViewerCourseEntry[],
  allMemberEntries: ViewerCourseEntry[],
  selectedTerm: string | null,
): boolean {
  for (const entry of entries) {
    if (entry.enrollment.mode !== 'components') {
      continue;
    }
    const orderedScores: Array<{ name: string; pct: number }> = [];
    for (const comp of entry.course.components) {
      const pct = entry.standing.componentPercentages[comp.id];
      if (typeof pct === 'number' && Number.isFinite(pct)) {
        orderedScores.push({ name: comp.name, pct });
      }
    }

    const midtermScores = orderedScores.filter(
      (s) => classifyComponentCategory(s.name) === 'midterm',
    );
    const finalScores = orderedScores.filter(
      (s) => classifyComponentCategory(s.name) === 'final',
    );

    if (midtermScores.length >= 2) {
      if (
        midtermScores[midtermScores.length - 1].pct - midtermScores[0].pct >=
        3
      ) {
        return true;
      }
    }
    if (midtermScores.length >= 1 && finalScores.length >= 1) {
      const mtAvg = mean(midtermScores.map((s) => s.pct));
      const fnAvg = mean(finalScores.map((s) => s.pct));
      if (mtAvg !== null && fnAvg !== null && fnAvg - mtAvg >= 3) {
        return true;
      }
    }
  }

  if (selectedTerm === null) {
    const termBuckets = new Map<string, ViewerCourseEntry[]>();
    for (const entry of allMemberEntries) {
      const t = entry.course.term.trim();
      if (!t) {
        continue;
      }
      const list = termBuckets.get(t) ?? [];
      list.push(entry);
      termBuckets.set(t, list);
    }
    const sortedTerms = sortTermsDescending(Array.from(termBuckets.keys()));
    if (sortedTerms.length >= 2) {
      const latestGpa = computeGpa(
        (termBuckets.get(sortedTerms[0]) ?? []).map((e) => ({
          units: e.course.units,
          grade: e.standing.letterGrade,
        })),
      ).gpa;
      const prevGpa = computeGpa(
        (termBuckets.get(sortedTerms[1]) ?? []).map((e) => ({
          units: e.course.units,
          grade: e.standing.letterGrade,
        })),
      ).gpa;
      if (latestGpa !== null && prevGpa !== null && latestGpa - prevGpa >= 0.15) {
        return true;
      }
    }
  }

  return false;
}

function assignAcademicPersona(params: {
  gpa: number | null;
  gradedCourseCount: number;
  entries: ViewerCourseEntry[];
  allMemberEntries: ViewerCourseEntry[];
  selectedTerm: string | null;
  componentSamples: ComponentSample[];
  courseworkAverage: number | null;
  examAverage: number | null;
}): { persona: AcademicPersona; gradeInsight: string } {
  const {
    gpa,
    gradedCourseCount,
    entries,
    allMemberEntries,
    selectedTerm,
    componentSamples,
    courseworkAverage,
    examAverage,
  } = params;

  const finalAvg = mean(
    componentSamples
      .filter((c) => c.category === 'final')
      .map((c) => c.percentage),
  );
  const midtermAvg = mean(
    componentSamples
      .filter((c) => c.category === 'midterm')
      .map((c) => c.percentage),
  );

  const gradedGrades = entries
    .map((e) => e.standing.letterGrade)
    .filter((g): g is AnyGrade => g !== null);

  const allARange =
    gradedGrades.length >= 2 &&
    gradedGrades.every((g) => A_RANGE_GRADES.has(g));

  const hasMomentum = detectUpwardMomentum(
    entries,
    allMemberEntries,
    selectedTerm,
  );

  let persona: AcademicPersona;
  if (gradedCourseCount === 0) {
    persona = {
      title: 'The Rising Contender',
      tagline:
        'Blank slate, full potential — log your first quiz, lab, or course grade to unlock your SFU archetype.',
      badge: 'Season Opener',
    };
  } else if (gpa !== null && (gpa >= 4.0 || (gpa >= 3.85 && allARange))) {
    persona = {
      title: 'The Straight-A Machine',
      tagline:
        'Relentless precision across every syllabus — turning tough SFU curves into personal highlight reels.',
      badge: 'Honour Roll Tier',
    };
  } else if (
    finalAvg !== null &&
    ((midtermAvg !== null &&
      finalAvg - midtermAvg >= 4 &&
      (courseworkAverage === null || finalAvg >= courseworkAverage - 1)) ||
      (courseworkAverage !== null &&
        finalAvg >= 85 &&
        finalAvg > courseworkAverage + 2))
  ) {
    persona = {
      title: 'The Clutch Finisher',
      tagline:
        'Built for high-stakes finals — stepping up sharpest when 40%+ of the course is on the line.',
      badge: 'Final Exam MVP',
    };
  } else if (
    courseworkAverage !== null &&
    ((examAverage !== null &&
      courseworkAverage - examAverage >= 4 &&
      courseworkAverage >= 78) ||
      (examAverage === null && courseworkAverage >= 85))
  ) {
    persona = {
      title: 'The Assignment Grinder',
      tagline:
        'Never leaves easy marks on the table — stacking labs, quizzes, and problem sets week after week.',
      badge: 'Coursework Ace',
    };
  } else if (hasMomentum) {
    persona = {
      title: 'The Steady Climber',
      tagline:
        'Stronger with every checkpoint — converting early feedback into late-term momentum.',
      badge: 'Upward Trajectory',
    };
  } else if (gpa !== null && gpa < 2.33) {
    persona = {
      title: 'The Curve Challenger',
      tagline:
        'Battling through heavy weights and steep SFU curves — every single percent earned the hard way.',
      badge: 'Resilient Scholar',
    };
  } else {
    persona = {
      title: 'The Balanced Scholar',
      tagline:
        'Even-keeled across labs, midterms, and finals — keeping every course cleanly on track.',
      badge: 'All-Rounder',
    };
  }

  let gradeInsight: string;
  if (courseworkAverage !== null && examAverage !== null) {
    const diff = courseworkAverage - examAverage;
    if (diff >= 1) {
      gradeInsight = `Your coursework average (${courseworkAverage.toFixed(1)}%) outpaced your exam average (${examAverage.toFixed(1)}%) by ${diff.toFixed(1)}%.`;
    } else if (diff <= -1) {
      gradeInsight = `Your exam average (${examAverage.toFixed(1)}%) outscored your coursework average (${courseworkAverage.toFixed(1)}%) by ${Math.abs(diff).toFixed(1)}%.`;
    } else {
      gradeInsight = `Dead even consistency: ${courseworkAverage.toFixed(1)}% across coursework and ${examAverage.toFixed(1)}% across exams.`;
    }
  } else if (finalAvg !== null && midtermAvg !== null) {
    const diff = finalAvg - midtermAvg;
    gradeInsight =
      diff >= 0
        ? `Finals averaged ${finalAvg.toFixed(1)}% vs ${midtermAvg.toFixed(1)}% on midterms (+${diff.toFixed(1)}%).`
        : `Midterms averaged ${midtermAvg.toFixed(1)}% vs ${finalAvg.toFixed(1)}% on finals.`;
  } else {
    const pcts = entries
      .map((e) => e.standing.currentPercentage)
      .filter((p): p is number => p !== null && Number.isFinite(p));
    const avgPct = mean(pcts);
    if (avgPct !== null && gradedCourseCount > 0) {
      gradeInsight = `Averaging ${avgPct.toFixed(1)}% across ${gradedCourseCount} graded course${gradedCourseCount === 1 ? '' : 's'}.`;
    } else if (gradedCourseCount > 0) {
      gradeInsight = `${gradedCourseCount} graded course${gradedCourseCount === 1 ? '' : 's'} logged in ${selectedTerm ?? 'your transcript'}.`;
    } else {
      gradeInsight =
        'Add component scores or direct grades to unlock breakdown insights.';
    }
  }

  return { persona, gradeInsight };
}

function selectShowdown(candidates: CrewCourseShowdown[]): CrewCourseShowdown | null {
  if (candidates.length === 0) {
    return null;
  }

  const closest = [...candidates].sort(
    (a, b) => Math.abs(a.diff) - Math.abs(b.diff),
  )[0];
  if (Math.abs(closest.diff) <= 5.0) {
    return {
      ...closest,
      mode: 'closest',
      headline: closest.componentName ? 'Closest Component Duel' : 'Closest Course Battle',
      detail: formatShowdownDetail(closest),
    };
  }

  const viewerLeads = candidates.filter((c) => c.diff > 0);
  if (viewerLeads.length > 0) {
    const biggest = [...viewerLeads].sort((a, b) => b.diff - a.diff)[0];
    return {
      ...biggest,
      mode: 'biggest_lead',
      headline: biggest.componentName ? 'Biggest Component Lead' : 'Biggest Course Lead',
      detail: formatShowdownDetail(biggest),
    };
  }

  return {
    ...closest,
    mode: 'rival_lead',
    headline: closest.componentName ? 'Tightest Component Chase' : 'Tightest Course Chase',
    detail: formatShowdownDetail(closest),
  };
}

function formatShowdownDetail(item: CrewCourseShowdown): string {
  const label = item.componentName
    ? `${item.courseCode} · ${item.componentName}`
    : item.courseCode;
  const diffLabel =
    Math.abs(item.diff) < 0.05
      ? 'Tied'
      : `${item.diff > 0 ? '+' : ''}${item.diff.toFixed(1)}%`;
  return `${label}: You ${item.viewerPercentage.toFixed(1)}% vs ${item.friendName} ${item.friendPercentage.toFixed(1)}% (${diffLabel})`;
}

function buildCrewHighlights(params: {
  snapshot: RoomSnapshot;
  memberId: string;
  selectedTerm: string | null;
  viewerEntries: ViewerCourseEntry[];
}): CrewHighlights {
  const { snapshot, memberId, selectedTerm, viewerEntries } = params;
  const memberById = new Map(snapshot.members.map((m) => [m.id, m]));

  const summaries = buildMemberGpaSummaries(snapshot, memberId, selectedTerm);

  const leaderboard: CrewLeaderboardEntry[] = summaries
    .map((summary) => {
      const scoped = selectedTerm ? summary.termGpa : summary.cumulativeGpa;
      const visibleCourseCount = selectedTerm
        ? summary.termCourseCount
        : summary.visibleCourseCount;
      return {
        memberId: summary.member.id,
        displayName: summary.member.displayName,
        color: summary.member.color,
        isViewer: summary.isViewer,
        gpa: scoped.gpa,
        gpaUnits: scoped.gpaUnits,
        visibleCourseCount,
      };
    })
    .sort((a, b) => {
      if (a.gpa !== null && b.gpa !== null) {
        if (Math.abs(b.gpa - a.gpa) > 1e-6) {
          return b.gpa - a.gpa;
        }
        if (b.gpaUnits !== a.gpaUnits) {
          return b.gpaUnits - a.gpaUnits;
        }
      } else if (a.gpa !== null) {
        return -1;
      } else if (b.gpa !== null) {
        return 1;
      }
      if (a.isViewer && !b.isViewer) {
        return -1;
      }
      if (!a.isViewer && b.isViewer) {
        return 1;
      }
      return a.displayName.localeCompare(b.displayName);
    });

  const rankedEntries = leaderboard.filter((e) => e.gpa !== null);
  const viewerEntry = leaderboard.find((e) => e.isViewer) ?? null;
  const rank =
    viewerEntry && viewerEntry.gpa !== null
      ? 1 +
        rankedEntries.filter(
          (e) => e.gpa !== null && e.gpa > viewerEntry.gpa! + 1e-6,
        ).length
      : null;

  const crewAverageGpa = mean(
    rankedEntries
      .map((e) => e.gpa)
      .filter((g): g is number => g !== null && Number.isFinite(g)),
  );

  const courseCandidates: CrewCourseShowdown[] = [];
  const componentCandidates: CrewCourseShowdown[] = [];
  const sharedCourseIds = new Set<string>();

  for (const viewerEntryItem of viewerEntries) {
    const { course, summary: viewerSummary } = viewerEntryItem;
    const friendEnrollments = snapshot.enrollments.filter(
      (e) =>
        e.courseTemplateId === course.id && e.memberId !== memberId,
    );

    for (const friendEnrollment of friendEnrollments) {
      const friend = memberById.get(friendEnrollment.memberId);
      if (!friend) {
        continue;
      }

      // Strictly enforce per-course visibility: private -> null, final_only -> componentPercentages: {}
      const friendSummary = computePublicEnrollmentSummary(
        course,
        friendEnrollment,
        memberId,
      );
      if (!friendSummary) {
        continue;
      }

      sharedCourseIds.add(course.id);

      const viewerPct = viewerSummary.standing.currentPercentage;
      const friendPct = friendSummary.standing.currentPercentage;
      if (
        viewerPct !== null &&
        friendPct !== null &&
        Number.isFinite(viewerPct) &&
        Number.isFinite(friendPct)
      ) {
        const candidate: CrewCourseShowdown = {
          kind: 'course',
          courseId: course.id,
          courseCode: course.code,
          courseTitle: course.title,
          term: course.term,
          friendId: friend.id,
          friendName: friend.displayName,
          friendColor: friend.color,
          viewerPercentage: viewerPct,
          friendPercentage: friendPct,
          diff: viewerPct - friendPct,
          mode: 'closest',
          headline: '',
          detail: '',
        };
        candidate.detail = formatShowdownDetail(candidate);
        courseCandidates.push(candidate);
      }

      if (
        viewerSummary.enrollment.mode === 'components' &&
        !friendSummary.hiddenComponents &&
        friendSummary.enrollment.mode === 'components'
      ) {
        for (const comp of course.components) {
          const vCompPct = viewerSummary.standing.componentPercentages[comp.id];
          const fCompPct = friendSummary.standing.componentPercentages[comp.id];
          if (
            typeof vCompPct === 'number' &&
            Number.isFinite(vCompPct) &&
            typeof fCompPct === 'number' &&
            Number.isFinite(fCompPct)
          ) {
            const compCandidate: CrewCourseShowdown = {
              kind: 'component',
              courseId: course.id,
              courseCode: course.code,
              courseTitle: course.title,
              term: course.term,
              componentName: comp.name,
              friendId: friend.id,
              friendName: friend.displayName,
              friendColor: friend.color,
              viewerPercentage: vCompPct,
              friendPercentage: fCompPct,
              diff: vCompPct - fCompPct,
              mode: 'closest',
              headline: '',
              detail: '',
            };
            compCandidate.detail = formatShowdownDetail(compCandidate);
            componentCandidates.push(compCandidate);
          }
        }
      }
    }
  }

  return {
    crewSize: snapshot.members.length,
    rankedCrewCount: rankedEntries.length,
    rank,
    crewAverageGpa,
    leaderboard,
    sharedCourseShowdown: selectShowdown(courseCandidates),
    sharedComponentShowdown: selectShowdown(componentCandidates),
    sharedCoursesCount: sharedCourseIds.size,
  };
}

/**
 * Computes all Spotify Wrapped-style highlights, persona archetype, and
 * visibility-safe crew comparisons for the active member in a RoomSnapshot.
 */
export function computeWrappedStats(
  snapshot: RoomSnapshot,
  memberId: string,
  term?: string | null,
): WrappedStats {
  const member = snapshot.members.find((m) => m.id === memberId) ?? null;
  const selectedTerm = normalizeTermFilter(term);
  const termLabel = selectedTerm ?? 'All Terms';

  const courseById = new Map(snapshot.courses.map((c) => [c.id, c]));
  const allMemberEntries: ViewerCourseEntry[] = [];

  for (const enrollment of snapshot.enrollments) {
    if (enrollment.memberId !== memberId) {
      continue;
    }
    const course = courseById.get(enrollment.courseTemplateId);
    if (!course) {
      continue;
    }
    const summary = computePublicEnrollmentSummary(
      course,
      enrollment,
      memberId,
    );
    if (!summary) {
      continue;
    }
    allMemberEntries.push({
      course,
      enrollment,
      summary,
      standing: summary.standing,
    });
  }

  const termSet = new Set<string>();
  for (const entry of allMemberEntries) {
    const trimmed = entry.course.term.trim();
    if (trimmed) {
      termSet.add(trimmed);
    }
  }
  const availableTerms = sortTermsDescending(Array.from(termSet));

  const entries = selectedTerm
    ? allMemberEntries.filter(
        (entry) => entry.course.term.trim() === selectedTerm,
      )
    : allMemberEntries;

  const gpaResult = computeGpa(
    entries.map((entry) => ({
      units: entry.course.units,
      grade: entry.standing.letterGrade,
    })),
  );

  const courseHighlights = entries
    .map(toCourseHighlight)
    .sort(compareCoursesByPerformance);

  const gradedCourseCount = entries.filter(
    (entry) =>
      entry.standing.letterGrade !== null ||
      entry.standing.currentPercentage !== null,
  ).length;

  const averagePercentage = mean(
    entries
      .map((entry) => entry.standing.currentPercentage)
      .filter((pct): pct is number => pct !== null && Number.isFinite(pct)),
  );

  const topCourse =
    courseHighlights.find(
      (c) => c.percentage !== null || c.letterGrade !== null,
    ) ?? null;

  const componentSamples: ComponentSample[] = [];
  for (const entry of entries) {
    if (entry.enrollment.mode !== 'components') {
      continue;
    }
    for (const comp of entry.course.components) {
      const pct = entry.standing.componentPercentages[comp.id];
      if (typeof pct !== 'number' || !Number.isFinite(pct)) {
        continue;
      }
      componentSamples.push({
        courseId: entry.course.id,
        courseCode: entry.course.code,
        courseTitle: entry.course.title,
        term: entry.course.term,
        componentId: comp.id,
        componentName: comp.name,
        weight: comp.weight,
        percentage: pct,
        category: classifyComponentCategory(comp.name),
      });
    }
  }

  const sortedComponentsDesc = [...componentSamples].sort((a, b) => {
    if (Math.abs(b.percentage - a.percentage) > 1e-6) {
      return b.percentage - a.percentage;
    }
    if (b.weight !== a.weight) {
      return b.weight - a.weight;
    }
    return a.courseCode.localeCompare(b.courseCode);
  });

  const bestComponent: WrappedComponentHighlight | null =
    sortedComponentsDesc[0] ?? null;

  const sortedComponentsAsc = [...componentSamples].sort((a, b) => {
    if (Math.abs(a.percentage - b.percentage) > 1e-6) {
      return a.percentage - b.percentage;
    }
    if (b.weight !== a.weight) {
      return b.weight - a.weight;
    }
    return a.courseCode.localeCompare(b.courseCode);
  });

  const toughestBattle: WrappedComponentHighlight | null =
    sortedComponentsAsc[0] ?? null;

  const courseworkAverage = mean(
    componentSamples
      .filter((c) => c.category === 'coursework')
      .map((c) => c.percentage),
  );
  const examAverage = mean(
    componentSamples
      .filter((c) => c.category !== 'coursework')
      .map((c) => c.percentage),
  );

  const closestCall = computeClosestCall(entries);
  const { persona, gradeInsight } = assignAcademicPersona({
    gpa: gpaResult.gpa,
    gradedCourseCount,
    entries,
    allMemberEntries,
    selectedTerm,
    componentSamples,
    courseworkAverage,
    examAverage,
  });

  const crewHighlights = buildCrewHighlights({
    snapshot,
    memberId,
    selectedTerm,
    viewerEntries: entries,
  });

  return {
    member,
    termLabel,
    selectedTerm,
    availableTerms,
    gpa: gpaResult.gpa,
    gpaUnits: gpaResult.gpaUnits,
    totalUnits: gpaResult.totalUnits,
    courseCount: entries.length,
    gradedCourseCount,
    averagePercentage,
    standingLabel: getStandingLabel(gpaResult.gpa),
    letterDistribution: buildLetterDistribution(entries),
    courses: courseHighlights,
    topCourse,
    bestComponent,
    toughestBattle,
    closestCall,
    courseworkAverage,
    examAverage,
    gradedComponentCount: componentSamples.length,
    persona,
    gradeInsight,
    crewHighlights,
    isEmpty: gradedCourseCount === 0,
  };
}

/**
 * Formats a shareable plain-text Wrapped recap for clipboard export on Slide 6.
 */
export function formatWrappedSummaryText(
  stats: WrappedStats,
  roomName?: string,
): string {
  const who = stats.member ? `${stats.member.displayName}'s ` : '';
  const lines: string[] = [
    `✨ ${who}SFU Grade Wrapped (${stats.termLabel})`,
    `📊 GPA: ${stats.gpa !== null ? stats.gpa.toFixed(2) : '—'} / 4.33 · ${stats.standingLabel} (${stats.totalUnits} units)`,
  ];

  if (stats.topCourse) {
    const pctText =
      stats.topCourse.percentage !== null
        ? `${stats.topCourse.percentage.toFixed(1)}%`
        : '';
    const gradeText = stats.topCourse.letterGrade
      ? ` (${stats.topCourse.letterGrade})`
      : '';
    const detail = [pctText, gradeText].join('').trim();
    lines.push(
      `🏆 Top Course: ${stats.topCourse.code}${detail ? ` — ${detail}` : ''}`,
    );
  }

  if (stats.bestComponent) {
    lines.push(
      `⚡ MVP Component: ${stats.bestComponent.courseCode} ${stats.bestComponent.componentName} — ${stats.bestComponent.percentage.toFixed(1)}%`,
    );
  }

  lines.push(`🎭 Academic Persona: ${stats.persona.title}`);

  if (stats.crewHighlights.rank !== null) {
    const avgPart =
      stats.crewHighlights.crewAverageGpa !== null
        ? ` (Crew Avg: ${stats.crewHighlights.crewAverageGpa.toFixed(2)})`
        : '';
    const roomPart = roomName ? ` in ${roomName}` : '';
    lines.push(
      `👥 Crew Rank: #${stats.crewHighlights.rank} of ${stats.crewHighlights.rankedCrewCount}${roomPart}${avgPart}`,
    );
  }

  return lines.join('\n');
}

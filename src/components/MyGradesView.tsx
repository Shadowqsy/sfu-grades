import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  BookPlus,
  ChevronRight,
  CloudDownload,
  Edit3,
  EyeOff,
  Globe,
  GraduationCap,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  Users,
} from 'lucide-react';
import type {
  AnyGrade,
  CourseStanding,
  CourseTemplate,
  Enrollment,
  RoomSnapshot,
  Visibility,
} from '../../shared/types';
import { computeCourseStanding, computeGpa } from '../../shared/sfuGrading';

export interface MyGradesViewProps {
  snapshot: RoomSnapshot;
  activeMemberId: string;
  selectedTerm?: string;
  onSelectTerm?: (term: string) => void;
  onOpenCourse: (courseId: string) => void;
  onAddCourse: () => void;
  onJoinCourse?: () => void;
  onQuickJoinCourse?: (courseId: string) => Promise<void> | void;
  onEditCourse?: (course: CourseTemplate) => void;
  onPullCanvasGrades?: (refresh: boolean) => Promise<void> | void;
  pullingCanvas?: boolean;
}

interface EnrolledCourseItem {
  course: CourseTemplate;
  enrollment: Enrollment;
  standing: CourseStanding;
}

const SEASON_ORDER: Record<string, number> = {
  spring: 1,
  summer: 2,
  fall: 3,
};

function termSortKey(term: string): number {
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

function sortTermsDescending(terms: string[]): string[] {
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

function formatGpa(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return '—';
  }
  return value.toFixed(2);
}

function gradeBadgeClasses(grade: AnyGrade | null): string {
  if (!grade) {
    return 'border-slate-700 bg-slate-800/80 text-slate-400';
  }
  if (grade === 'A+' || grade === 'A' || grade === 'A-') {
    return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
  }
  if (grade === 'B+' || grade === 'B' || grade === 'B-') {
    return 'border-sky-500/40 bg-sky-500/15 text-sky-300';
  }
  if (grade === 'C+' || grade === 'C' || grade === 'C-') {
    return 'border-amber-500/40 bg-amber-500/15 text-amber-300';
  }
  if (grade === 'P' || grade === 'CR' || grade === 'W' || grade === 'AU') {
    return 'border-slate-600 bg-slate-800 text-slate-300';
  }
  return 'border-rose-500/40 bg-rose-500/15 text-rose-300';
}

function VisibilityPill({ visibility }: { visibility: Visibility }) {
  if (visibility === 'private') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[10px] font-medium text-rose-300">
        <Lock className="h-2.5 w-2.5" />
        Private
      </span>
    );
  }
  if (visibility === 'final_only') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-300">
        <EyeOff className="h-2.5 w-2.5" />
        Final only
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
      <Globe className="h-2.5 w-2.5" />
      Shared
    </span>
  );
}

export function MyGradesView({
  snapshot,
  activeMemberId,
  selectedTerm: controlledTerm,
  onSelectTerm,
  onOpenCourse,
  onAddCourse,
  onJoinCourse,
  onQuickJoinCourse,
  onEditCourse,
  onPullCanvasGrades,
  pullingCanvas = false,
}: MyGradesViewProps) {
  const [internalTerm, setInternalTerm] = useState('ALL');
  const [joiningCourseId, setJoiningCourseId] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const activeTerm = controlledTerm ?? internalTerm;

  const setActiveTerm = (term: string) => {
    setJoinError(null);
    if (onSelectTerm) {
      onSelectTerm(term);
    } else {
      setInternalTerm(term);
    }
  };

  const handleQuickJoin = async (courseId: string) => {
    if (!onQuickJoinCourse || joiningCourseId !== null) {
      return;
    }
    setJoinError(null);
    setJoiningCourseId(courseId);
    try {
      await onQuickJoinCourse(courseId);
    } catch (err) {
      setJoinError(
        err instanceof Error ? err.message : 'Failed to join course.',
      );
    } finally {
      setJoiningCourseId(null);
    }
  };

  const activeMember = useMemo(
    () => snapshot.members.find((m) => m.id === activeMemberId) ?? null,
    [snapshot.members, activeMemberId],
  );

  const enrolledItems: EnrolledCourseItem[] = useMemo(() => {
    const courseById = new Map(snapshot.courses.map((c) => [c.id, c]));
    const items: EnrolledCourseItem[] = [];

    for (const enrollment of snapshot.enrollments) {
      if (enrollment.memberId !== activeMemberId) {
        continue;
      }
      const course = courseById.get(enrollment.courseTemplateId);
      if (!course) {
        continue;
      }
      items.push({
        course,
        enrollment,
        standing: computeCourseStanding(course, enrollment),
      });
    }

    return items.sort((a, b) => {
      const termDiff = termSortKey(b.course.term) - termSortKey(a.course.term);
      if (termDiff !== 0) {
        return termDiff;
      }
      return a.course.code.localeCompare(b.course.code);
    });
  }, [snapshot.courses, snapshot.enrollments, activeMemberId]);

  const availableCoursesToJoin = useMemo(() => {
    const enrolledIds = new Set(enrolledItems.map((item) => item.course.id));
    return snapshot.courses.filter((c) => !enrolledIds.has(c.id));
  }, [snapshot.courses, enrolledItems]);

  const terms = useMemo(() => {
    const set = new Set<string>();
    for (const item of enrolledItems) {
      const trimmed = item.course.term.trim();
      if (trimmed) {
        set.add(trimmed);
      }
    }
    return sortTermsDescending(Array.from(set));
  }, [enrolledItems]);

  const effectiveTerm =
    activeTerm === 'ALL' || terms.includes(activeTerm) ? activeTerm : 'ALL';

  const filteredItems = useMemo(() => {
    if (effectiveTerm === 'ALL') {
      return enrolledItems;
    }
    return enrolledItems.filter(
      (item) => item.course.term.trim() === effectiveTerm,
    );
  }, [enrolledItems, effectiveTerm]);

  const cumulativeGpa = useMemo(
    () =>
      computeGpa(
        enrolledItems.map((item) => ({
          units: item.course.units,
          grade: item.standing.letterGrade,
        })),
      ),
    [enrolledItems],
  );

  const focusTermName =
    effectiveTerm !== 'ALL' ? effectiveTerm : (terms[0] ?? null);

  const termGpa = useMemo(() => {
    const targetItems = focusTermName
      ? enrolledItems.filter(
          (item) => item.course.term.trim() === focusTermName,
        )
      : enrolledItems;

    return computeGpa(
      targetItems.map((item) => ({
        units: item.course.units,
        grade: item.standing.letterGrade,
      })),
    );
  }, [enrolledItems, focusTermName]);

  const viewUnits = useMemo(
    () =>
      filteredItems.reduce(
        (sum, item) =>
          sum +
          (Number.isFinite(item.course.units) && item.course.units > 0
            ? item.course.units
            : 0),
        0,
      ),
    [filteredItems],
  );

  const gradedCount = filteredItems.filter(
    (item) => item.standing.letterGrade !== null,
  ).length;

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            {activeMember && (
              <span
                className="inline-block h-3 w-3 rounded-full ring-2 ring-white/15"
                style={{ backgroundColor: activeMember.color }}
              />
            )}
            <h1 className="text-2xl font-bold tracking-tight text-slate-100">
              {activeMember
                ? `${activeMember.displayName}'s Grades`
                : 'My Grades'}
            </h1>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            SFU 4.33 GPA scale · Click any course card to enter scores, run
            What-If simulations, or check target grades.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onPullCanvasGrades && (
            <div className="inline-flex items-stretch overflow-hidden rounded-xl border border-emerald-500/35 bg-emerald-950/40 shadow-sm">
              <button
                type="button"
                disabled={pullingCanvas}
                onClick={() => void onPullCanvasGrades(false)}
                title="Import latest scraped Canvas grades from Desktop/All Classes ANTI"
                className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/15 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <CloudDownload className="h-4 w-4 text-emerald-400" />
                <span>
                  {pullingCanvas ? 'Pulling Canvas...' : 'Pull from Canvas'}
                </span>
              </button>
              <button
                type="button"
                disabled={pullingCanvas}
                onClick={() => void onPullCanvasGrades(true)}
                title="Run the All Classes ANTI Canvas scraper live, then import fresh grades"
                aria-label="Live refresh from Canvas scraper"
                className="inline-flex items-center justify-center border-l border-emerald-500/25 px-2.5 text-emerald-300 transition hover:bg-emerald-500/20 hover:text-emerald-100 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${pullingCanvas ? 'animate-spin' : ''}`}
                />
              </button>
            </div>
          )}
          {onJoinCourse && (
            <button
              type="button"
              onClick={onJoinCourse}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
            >
              <Users className="h-4 w-4 text-sky-400" />
              <span>Join Friend&apos;s Course</span>
              {availableCoursesToJoin.length > 0 && (
                <span className="rounded-full bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                  {availableCoursesToJoin.length}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onAddCourse}
            className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-rose-600/20 transition hover:bg-rose-500"
          >
            <Plus className="h-4 w-4" />
            <span>Add Course</span>
          </button>
        </div>
      </div>

      {/* Summary Metric Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-rose-950/30 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Cumulative GPA</span>
            <GraduationCap className="h-4 w-4 text-rose-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold tracking-tight text-white">
              {formatGpa(cumulativeGpa.gpa)}
            </span>
            <span className="text-xs text-slate-500">/ 4.33</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-400">
            {cumulativeGpa.gpaUnits} GPA units across {enrolledItems.length}{' '}
            course{enrolledItems.length === 1 ? '' : 's'}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>
              {focusTermName ? `${focusTermName} GPA` : 'Term GPA'}
            </span>
            <Award className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold tracking-tight text-white">
              {formatGpa(termGpa.gpa)}
            </span>
            <span className="text-xs text-slate-500">/ 4.33</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-400">
            {termGpa.gpaUnits} GPA units in{' '}
            {focusTermName ?? 'selected term'}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Total Units</span>
            <Layers className="h-4 w-4 text-sky-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold tracking-tight text-white">
              {effectiveTerm === 'ALL' ? cumulativeGpa.totalUnits : viewUnits}
            </span>
            <span className="text-xs text-slate-500">units</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-400">
            {effectiveTerm === 'ALL'
              ? `${cumulativeGpa.gpaUnits} counted toward CGPA`
              : `${cumulativeGpa.totalUnits} cumulative units overall`}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Active Courses</span>
            <BookPlus className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold tracking-tight text-white">
              {filteredItems.length}
            </span>
            <span className="text-xs text-slate-500">
              {effectiveTerm === 'ALL' ? 'total' : effectiveTerm}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-slate-400">
            {gradedCount} with active standing
          </p>
        </div>
      </div>

      {/* Term Filter Tabs */}
      {terms.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTerm('ALL')}
            className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
              effectiveTerm === 'ALL'
                ? 'bg-rose-600 text-white shadow-sm'
                : 'border border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
          >
            All Terms ({enrolledItems.length})
          </button>
          {terms.map((termName) => {
            const count = enrolledItems.filter(
              (item) => item.course.term.trim() === termName,
            ).length;
            const active = effectiveTerm === termName;
            return (
              <button
                key={termName}
                type="button"
                onClick={() => setActiveTerm(termName)}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-rose-600 text-white shadow-sm'
                    : 'border border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                {termName} ({count})
              </button>
            );
          })}
        </div>
      )}

      {joinError && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-950/40 px-4 py-3 text-xs text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{joinError}</span>
        </div>
      )}

      {/* Course Cards Grid */}
      {filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-10 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-600/15 text-rose-400">
            <GraduationCap className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-slate-100">
            {enrolledItems.length === 0
              ? 'No courses added yet'
              : `No courses in ${effectiveTerm}`}
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-400">
            Create an SFU course syllabus with component weights or join a
            course template a friend already set up in this room.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onAddCourse}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500"
            >
              <Plus className="h-4 w-4" />
              Add New Course
            </button>
            {onJoinCourse && (
              <button
                type="button"
                onClick={onJoinCourse}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
              >
                <Users className="h-4 w-4 text-sky-400" />
                Browse Room Courses ({availableCoursesToJoin.length})
              </button>
            )}
          </div>

          {onQuickJoinCourse && availableCoursesToJoin.length > 0 && (
            <div className="mx-auto mt-6 max-w-lg border-t border-slate-800/80 pt-5">
              <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Quick-join a course from your room
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {availableCoursesToJoin.slice(0, 4).map((course) => {
                  const isJoining = joiningCourseId === course.id;
                  return (
                    <button
                      key={course.id}
                      type="button"
                      disabled={joiningCourseId !== null}
                      onClick={() => void handleQuickJoin(course.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-rose-500/50 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5 text-rose-400" />
                      <span>
                        {isJoining ? `Joining ${course.code}...` : course.code}
                      </span>
                      {!isJoining && course.term && (
                        <span className="text-[10px] text-slate-500">
                          · {course.term}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredItems.map(({ course, enrollment, standing }) => {
            const denom =
              standing.totalConfiguredWeight > 0
                ? standing.totalConfiguredWeight
                : 100;
            const completionPct = Math.min(
              100,
              Math.round((standing.completedWeight / denom) * 100),
            );

            return (
              <div
                key={enrollment.id}
                role="button"
                tabIndex={0}
                onClick={() => onOpenCourse(course.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpenCourse(course.id);
                  }
                }}
                className="group flex cursor-pointer flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/80 p-5 text-left transition hover:-translate-y-0.5 hover:border-rose-500/40 hover:bg-slate-900 hover:shadow-xl hover:shadow-rose-950/20 focus:outline-none focus:ring-2 focus:ring-rose-500/50"
              >
                <div>
                  {/* Card Top Row */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-lg bg-rose-600/20 px-2.5 py-1 text-xs font-bold tracking-wide text-rose-300 ring-1 ring-rose-500/30">
                        {course.code}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {course.term || 'No Term'} · {course.units}u
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <VisibilityPill visibility={enrollment.visibility} />
                      {onEditCourse && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditCourse(course);
                          }}
                          title="Edit course syllabus"
                          aria-label={`Edit ${course.code} syllabus`}
                          className="rounded-lg p-1 text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Course Title & Standing */}
                  <div className="mt-3 flex items-start justify-between gap-3">
                    <h3 className="line-clamp-2 text-base font-semibold text-slate-100 group-hover:text-white">
                      {course.title}
                    </h3>
                    <div
                      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border text-lg font-black ${gradeBadgeClasses(
                        standing.letterGrade,
                      )}`}
                    >
                      {standing.letterGrade ?? '—'}
                    </div>
                  </div>

                  {/* Percentage & GPA */}
                  <div className="mt-3 flex items-baseline justify-between">
                    <div className="text-2xl font-extrabold text-white">
                      {standing.currentPercentage !== null
                        ? `${standing.currentPercentage.toFixed(1)}%`
                        : standing.letterGrade
                          ? standing.letterGrade
                          : 'No scores'}
                    </div>
                    <div className="text-xs text-slate-400">
                      {standing.gpaPoints !== null
                        ? `${standing.gpaPoints.toFixed(2)} GPA`
                        : standing.letterGrade
                          ? 'Non-GPA'
                          : '—'}
                    </div>
                  </div>

                  {/* Weight Progress Bar */}
                  {enrollment.mode === 'components' ? (
                    <div className="mt-3 space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>
                          {standing.completedWeight}% /{' '}
                          {standing.totalConfiguredWeight}% graded
                        </span>
                        <span>{completionPct}%</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-rose-600 to-rose-400"
                          style={{ width: `${completionPct}%` }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="mt-3 text-[11px] font-medium text-slate-400">
                      Direct final grade mode
                    </div>
                  )}

                  {/* Component Preview Pills */}
                  {enrollment.mode === 'components' &&
                    course.components.length > 0 && (
                      <div className="mt-4 flex flex-wrap gap-1.5">
                        {course.components.slice(0, 4).map((comp) => {
                          const pct = standing.componentPercentages[comp.id];
                          return (
                            <span
                              key={comp.id}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-950/70 px-2 py-0.5 text-[11px] text-slate-300"
                            >
                              <span className="truncate max-w-[85px] text-slate-400">
                                {comp.name}
                              </span>
                              <span className="font-semibold text-slate-200">
                                {pct !== null && pct !== undefined
                                  ? `${pct.toFixed(0)}%`
                                  : '—'}
                              </span>
                            </span>
                          );
                        })}
                        {course.components.length > 4 && (
                          <span className="rounded-md bg-slate-800/70 px-2 py-0.5 text-[11px] text-slate-400">
                            +{course.components.length - 4} more
                          </span>
                        )}
                      </div>
                    )}
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-800/80 pt-3 text-xs font-medium text-rose-400 group-hover:text-rose-300">
                  <span>Open grade editor &amp; What-If</span>
                  <ChevronRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

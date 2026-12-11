import { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  Award,
  BarChart3,
  BookOpen,
  Edit3,
  EyeOff,
  Lock,
  Plus,
  Trophy,
  Users,
} from 'lucide-react';
import type { AnyGrade, RoomSnapshot } from '../../shared/types';
import { CUTOFF_PRESETS } from '../../shared/sfuGrading';
import {
  buildCourseComparisonData,
  buildMemberGpaSummaries,
  extractRoomTerms,
  getVisibleCourseOptions,
} from '../lib/compareUtils';

export interface CompareViewProps {
  snapshot: RoomSnapshot;
  activeMemberId: string;
  selectedTerm?: string;
  onSelectTerm?: (term: string) => void;
  onOpenCourseLibrary?: () => void;
  onOpenMyCourse?: (courseId: string) => void;
  onJoinCourse?: (courseId: string) => Promise<void> | void;
}

type GpaChartMode = 'both' | 'cumulative' | 'term';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0 || !parts[0]) {
    return '?';
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function formatGpa(gpa: number | null): string {
  if (gpa === null || !Number.isFinite(gpa)) {
    return '—';
  }
  return gpa.toFixed(2);
}

function formatPct(pct: number | null | undefined, digits = 1): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) {
    return '—';
  }
  return `${pct.toFixed(digits)}%`;
}

function gradeBadgeClasses(grade: AnyGrade | string | null): string {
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

interface TooltipPayloadEntry {
  name?: string;
  value?: number | null;
  color?: string;
  dataKey?: string;
  payload?: Record<string, unknown>;
}

function GpaChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }
  const row = payload[0]?.payload as
    | {
        fullName?: string;
        cumulativeGpa?: number | null;
        termGpa?: number | null;
        cumulativeUnits?: number;
        termUnits?: number;
        termLabel?: string;
      }
    | undefined;

  return (
    <div className="rounded-xl border border-slate-700 bg-slate-950/95 px-3.5 py-2.5 text-xs shadow-xl">
      <div className="mb-1.5 font-semibold text-white">
        {row?.fullName ?? label}
      </div>
      <div className="space-y-1">
        {payload.map((entry) => (
          <div
            key={String(entry.dataKey ?? entry.name)}
            className="flex items-center justify-between gap-4"
          >
            <span className="flex items-center gap-1.5 text-slate-300">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: entry.color || '#e11d48' }}
              />
              {entry.name}
            </span>
            <span className="font-bold text-white">
              {typeof entry.value === 'number'
                ? `${entry.value.toFixed(2)} / 4.33`
                : '—'}
            </span>
          </div>
        ))}
        {row && (
          <div className="mt-1 border-t border-slate-800 pt-1 text-[11px] text-slate-400">
            {row.cumulativeUnits ?? 0} cumulative GPA units
            {row.termLabel ? ` · ${row.termUnits ?? 0} ${row.termLabel} units` : ''}
          </div>
        )}
      </div>
    </div>
  );
}

function CourseChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  return (
    <div className="rounded-xl border border-slate-700 bg-slate-950/95 px-3.5 py-2.5 text-xs shadow-xl">
      <div className="mb-1.5 font-semibold text-white">{label}</div>
      <div className="space-y-1">
        {payload.map((entry) => (
          <div
            key={String(entry.dataKey ?? entry.name)}
            className="flex items-center justify-between gap-4"
          >
            <span className="flex items-center gap-1.5 text-slate-300">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: entry.color || '#64748b' }}
              />
              {entry.name}
            </span>
            <span className="font-bold text-white">
              {typeof entry.value === 'number'
                ? `${entry.value.toFixed(1)}%`
                : '—'}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CompareView({
  snapshot,
  activeMemberId,
  selectedTerm: controlledTerm,
  onSelectTerm,
  onOpenCourseLibrary,
  onOpenMyCourse,
  onJoinCourse,
}: CompareViewProps) {
  const [internalTerm, setInternalTerm] = useState<string>('');
  const [gpaChartMode, setGpaChartMode] = useState<GpaChartMode>('both');
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [showGroupAvgBar, setShowGroupAvgBar] = useState<boolean>(true);
  const [joiningCourseId, setJoiningCourseId] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);

  const terms = useMemo(
    () => extractRoomTerms(snapshot, activeMemberId),
    [snapshot, activeMemberId],
  );

  const focusTerm = useMemo(() => {
    const candidate = controlledTerm && controlledTerm !== 'ALL'
      ? controlledTerm
      : internalTerm;
    if (candidate && terms.includes(candidate)) {
      return candidate;
    }
    return terms[0] ?? null;
  }, [controlledTerm, internalTerm, terms]);

  const handleSelectTerm = (nextTerm: string) => {
    if (onSelectTerm) {
      onSelectTerm(nextTerm);
    } else {
      setInternalTerm(nextTerm);
    }
  };

  const memberSummaries = useMemo(
    () => buildMemberGpaSummaries(snapshot, activeMemberId, focusTerm),
    [snapshot, activeMemberId, focusTerm],
  );

  const visibleCourseOptions = useMemo(
    () => getVisibleCourseOptions(snapshot, activeMemberId),
    [snapshot, activeMemberId],
  );

  const activeCourseId = useMemo(() => {
    if (
      selectedCourseId &&
      visibleCourseOptions.some((o) => o.course.id === selectedCourseId)
    ) {
      return selectedCourseId;
    }
    return visibleCourseOptions[0]?.course.id ?? '';
  }, [selectedCourseId, visibleCourseOptions]);

  const selectedCourse = useMemo(
    () =>
      visibleCourseOptions.find((o) => o.course.id === activeCourseId)?.course ??
      null,
    [visibleCourseOptions, activeCourseId],
  );

  const courseComparison = useMemo(() => {
    if (!selectedCourse) {
      return null;
    }
    return buildCourseComparisonData(selectedCourse, snapshot, activeMemberId);
  }, [selectedCourse, snapshot, activeMemberId]);

  const gpaChartData = useMemo(
    () =>
      memberSummaries.map((item) => ({
        memberId: item.member.id,
        name: item.isViewer
          ? `${item.member.displayName} (You)`
          : item.member.displayName,
        fullName: item.isViewer
          ? `${item.member.displayName} (You)`
          : item.member.displayName,
        color: item.member.color,
        cumulativeGpa:
          item.cumulativeGpa.gpa !== null
            ? Math.round(item.cumulativeGpa.gpa * 100) / 100
            : null,
        termGpa:
          item.termGpa.gpa !== null
            ? Math.round(item.termGpa.gpa * 100) / 100
            : null,
        cumulativeUnits: item.cumulativeGpa.gpaUnits,
        termUnits: item.termGpa.gpaUnits,
        termLabel: focusTerm ?? '',
      })),
    [memberSummaries, focusTerm],
  );

  const hasAnyGpaData = useMemo(
    () =>
      gpaChartData.some(
        (d) => d.cumulativeGpa !== null || d.termGpa !== null,
      ),
    [gpaChartData],
  );

  const chartYMax = useMemo(() => {
    if (!courseComparison) {
      return 100;
    }
    let highest = 100;
    for (const row of courseComparison.chartRows) {
      for (const [k, v] of Object.entries(row)) {
        if (
          k !== 'key' &&
          k !== 'label' &&
          k !== 'shortLabel' &&
          k !== 'isOverall' &&
          typeof v === 'number' &&
          v > highest
        ) {
          highest = v;
        }
      }
    }
    return highest > 100 ? Math.ceil(highest / 10) * 10 : 100;
  }, [courseComparison]);

  const viewerEnrolledInSelected = useMemo(() => {
    if (!courseComparison) {
      return false;
    }
    return courseComparison.rows.some((r) => r.isViewer);
  }, [courseComparison]);

  const anyHiddenComponentsInSelected = useMemo(() => {
    if (!courseComparison) {
      return false;
    }
    return courseComparison.rows.some((r) => r.summary.hiddenComponents);
  }, [courseComparison]);

  const handleSelectCourse = (courseId: string) => {
    setSelectedCourseId(courseId);
    setJoinError(null);
  };

  const handleJoinSelectedCourse = async (courseId: string) => {
    if (!onJoinCourse || joiningCourseId !== null) {
      return;
    }
    setJoinError(null);
    setJoiningCourseId(courseId);
    try {
      await onJoinCourse(courseId);
    } catch (err) {
      setJoinError(
        err instanceof Error ? err.message : 'Failed to join course.',
      );
    } finally {
      setJoiningCourseId(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Section 1: Friend GPA Comparison */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Trophy className="h-5 w-5 text-amber-400" />
              <h1 className="text-2xl font-bold tracking-tight text-slate-100">
                Friend GPA Comparison
              </h1>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Cumulative GPA and term GPA on SFU&apos;s 4.33 scale across
              visible courses in{' '}
              <span className="font-medium text-slate-200">
                {snapshot.room.name}
              </span>
              .
            </p>
          </div>

          {terms.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Term GPA:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {terms.map((termName) => {
                  const active = focusTerm === termName;
                  return (
                    <button
                      key={termName}
                      type="button"
                      onClick={() => handleSelectTerm(termName)}
                      className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                        active
                          ? 'bg-rose-600 text-white shadow-sm'
                          : 'border border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                      }`}
                    >
                      {termName}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Member Leaderboard Cards */}
        {memberSummaries.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/50 p-8 text-center text-xs text-slate-400">
            No members in this room yet. Add friends in Switch Room to compare
            GPAs.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {memberSummaries.map((item, idx) => {
              const isLeader = idx === 0 && item.cumulativeGpa.gpa !== null;
              return (
                <div
                  key={item.member.id}
                  className={`relative flex flex-col justify-between rounded-2xl border p-5 transition ${
                    item.isViewer
                      ? 'border-rose-500/40 bg-gradient-to-br from-slate-900 via-slate-900 to-rose-950/25'
                      : 'border-slate-800 bg-slate-900/80'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white shadow-inner"
                        style={{ backgroundColor: item.member.color }}
                      >
                        {getInitials(item.member.displayName)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h2 className="truncate text-base font-bold text-white">
                            {item.member.displayName}
                          </h2>
                          {item.isViewer && (
                            <span className="rounded-md bg-rose-600/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-rose-300 ring-1 ring-rose-500/30">
                              You
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-400">
                          {item.visibleCourseCount} visible course
                          {item.visibleCourseCount === 1 ? '' : 's'} ·{' '}
                          {item.cumulativeGpa.gpaUnits} GPA units
                        </p>
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold ${
                        isLeader
                          ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                          : 'border-slate-700 bg-slate-950 text-slate-400'
                      }`}
                    >
                      {isLeader && <Trophy className="h-3 w-3" />}#
                      {item.cumulativeGpa.gpa !== null ? idx + 1 : '—'}
                    </span>
                  </div>

                  <div className="mt-5 grid grid-cols-2 gap-3">
                    <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                      <div className="text-[11px] font-medium text-slate-400">
                        Cumulative GPA
                      </div>
                      <div className="mt-1 flex items-baseline gap-1.5">
                        <span className="text-2xl font-extrabold text-white">
                          {formatGpa(item.cumulativeGpa.gpa)}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          / 4.33
                        </span>
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                      <div className="truncate text-[11px] font-medium text-slate-400">
                        {focusTerm ? `${focusTerm} GPA` : 'Term GPA'}
                      </div>
                      <div className="mt-1 flex items-baseline gap-1.5">
                        <span className="text-2xl font-extrabold text-sky-300">
                          {formatGpa(item.termGpa.gpa)}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          / 4.33
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span>
                      Avg standing:{' '}
                      <strong className="text-slate-200">
                        {formatPct(item.averagePercentage)}
                      </strong>
                    </span>
                    {item.isViewer && item.ownPrivateCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-rose-300/90">
                        <Lock className="h-3 w-3" />
                        Includes {item.ownPrivateCount} private
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* GPA Recharts BarChart */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-rose-400" />
              <h2 className="text-sm font-semibold text-slate-100">
                Cumulative vs Term GPA Chart
              </h2>
            </div>

            <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1">
              {(
                [
                  { id: 'both', label: 'Both' },
                  { id: 'cumulative', label: 'Cumulative' },
                  { id: 'term', label: focusTerm ?? 'Term' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setGpaChartMode(opt.id)}
                  className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                    gpaChartMode === opt.id
                      ? 'bg-rose-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {!hasAnyGpaData ? (
            <div className="flex h-56 items-center justify-center rounded-xl border border-dashed border-slate-800 bg-slate-950/50 text-xs text-slate-400">
              Add graded courses in My Grades to plot friend GPA bars.
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={gpaChartData}
                  margin={{ top: 10, right: 16, left: -8, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="#1e293b"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="name"
                    stroke="#94a3b8"
                    tick={{ fill: '#cbd5e1', fontSize: 12 }}
                    axisLine={{ stroke: '#334155' }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 4.33]}
                    ticks={[0, 1, 2, 3, 4, 4.33]}
                    stroke="#94a3b8"
                    tick={{ fill: '#94a3b8', fontSize: 11 }}
                    tickFormatter={(v) => Number(v).toFixed(2)}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
                    content={<GpaChartTooltip />}
                  />
                  {gpaChartMode === 'both' && (
                    <Legend
                      wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }}
                    />
                  )}
                  {(gpaChartMode === 'both' ||
                    gpaChartMode === 'cumulative') && (
                    <Bar
                      dataKey="cumulativeGpa"
                      name="Cumulative GPA"
                      fill="#e11d48"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={42}
                    >
                      {gpaChartMode === 'cumulative' &&
                        gpaChartData.map((entry) => (
                          <Cell key={entry.memberId} fill={entry.color} />
                        ))}
                    </Bar>
                  )}
                  {(gpaChartMode === 'both' || gpaChartMode === 'term') &&
                    terms.length > 0 && (
                      <Bar
                        dataKey="termGpa"
                        name={focusTerm ? `${focusTerm} GPA` : 'Term GPA'}
                        fill="#38bdf8"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={42}
                      >
                        {gpaChartMode === 'term' &&
                          gpaChartData.map((entry) => (
                            <Cell key={entry.memberId} fill={entry.color} />
                          ))}
                      </Bar>
                    )}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      {/* Section 2: Shared Course Component Comparison */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-sky-400" />
              <h2 className="text-xl font-bold tracking-tight text-slate-100">
                Shared Course Component Comparison
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Compare every syllabus component, overall standing, SFU letter
              grade, and group average side by side.
            </p>
          </div>

          {visibleCourseOptions.length > 0 && (
            <div className="flex items-center gap-2">
              <label
                htmlFor="compare-course-select"
                className="text-xs font-medium text-slate-400"
              >
                Course:
              </label>
              <select
                id="compare-course-select"
                value={activeCourseId}
                onChange={(e) => handleSelectCourse(e.target.value)}
                className="rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-100 focus:border-rose-500 focus:outline-none"
              >
                {visibleCourseOptions.map(({ course, visibleCount }) => (
                  <option key={course.id} value={course.id}>
                    {course.code}
                    {course.term ? ` (${course.term})` : ''} · {visibleCount}{' '}
                    {visibleCount === 1 ? 'friend' : 'friends'}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Clickable Course Tabs */}
        {visibleCourseOptions.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {visibleCourseOptions.map(({ course, visibleCount }) => {
              const active = course.id === activeCourseId;
              return (
                <button
                  key={course.id}
                  type="button"
                  onClick={() => handleSelectCourse(course.id)}
                  className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                    active
                      ? 'bg-rose-600 text-white shadow-md shadow-rose-600/20'
                      : 'border border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  <span>{course.code}</span>
                  {course.term && (
                    <span
                      className={`text-[10px] ${
                        active ? 'text-rose-100/80' : 'text-slate-500'
                      }`}
                    >
                      {course.term}
                    </span>
                  )}
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {visibleCount}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {!courseComparison ? (
          <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/50 p-10 text-center">
            <BookOpen className="mx-auto h-8 w-8 text-slate-500" />
            <h3 className="mt-3 text-base font-semibold text-slate-100">
              No visible courses to compare yet
            </h3>
            <p className="mx-auto mt-1 max-w-md text-xs text-slate-400">
              Create a course in My Grades, join a friend&apos;s course template
              in Course Library, or import a friend&apos;s share link.
            </p>
            {onOpenCourseLibrary && (
              <button
                type="button"
                onClick={onOpenCourseLibrary}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-500"
              >
                <BookOpen className="h-3.5 w-3.5" />
                Browse Course Library
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-5">
            {/* Course Summary Banner */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-lg bg-rose-600/20 px-2.5 py-1 text-xs font-bold tracking-wide text-rose-300 ring-1 ring-rose-500/30">
                    {courseComparison.course.code}
                  </span>
                  <span className="text-xs text-slate-400">
                    {courseComparison.course.term || 'No Term'} ·{' '}
                    {courseComparison.course.units} units ·{' '}
                    {CUTOFF_PRESETS[
                      courseComparison.course
                        .cutoffPreset as keyof typeof CUTOFF_PRESETS
                    ]?.label ?? 'Custom Cutoffs'}
                  </span>
                </div>
                <h3 className="text-lg font-bold text-white">
                  {courseComparison.course.title}
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/80 px-3.5 py-2">
                  <Award className="h-4 w-4 text-emerald-400" />
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Group Average
                    </div>
                    <div className="flex items-center gap-1.5 text-sm font-bold text-white">
                      <span>
                        {formatPct(courseComparison.overallAverage.average)}
                      </span>
                      {courseComparison.overallAverageLetter && (
                        <span
                          className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${gradeBadgeClasses(
                            courseComparison.overallAverageLetter,
                          )}`}
                        >
                          {courseComparison.overallAverageLetter}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {viewerEnrolledInSelected && onOpenMyCourse && (
                  <button
                    type="button"
                    onClick={() => onOpenMyCourse(courseComparison.course.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 hover:text-white"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit My Scores
                  </button>
                )}

                {!viewerEnrolledInSelected && onJoinCourse && (
                  <button
                    type="button"
                    disabled={joiningCourseId !== null}
                    onClick={() =>
                      void handleJoinSelectedCourse(courseComparison.course.id)
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {joiningCourseId === courseComparison.course.id
                      ? 'Joining...'
                      : 'Join This Course'}
                  </button>
                )}
              </div>
            </div>

            {joinError && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-950/40 px-4 py-3 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                <span>{joinError}</span>
              </div>
            )}

            {/* Side-by-Side Comparison Table */}
            <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/80">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/80 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="px-4 py-3.5">Friend</th>
                      {courseComparison.course.components.map((comp) => (
                        <th key={comp.id} className="px-4 py-3.5 text-right">
                          <div className="text-slate-200">{comp.name}</div>
                          <div className="mt-0.5 text-[10px] font-normal normal-case text-slate-500">
                            {comp.weight}%
                            {comp.dropLowest && comp.dropLowest > 0
                              ? ` · drop ${comp.dropLowest}`
                              : ''}
                          </div>
                        </th>
                      ))}
                      <th className="px-4 py-3.5 text-right text-slate-200">
                        Overall Standing
                      </th>
                      <th className="px-4 py-3.5 text-center text-slate-200">
                        SFU Grade
                      </th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-800/80">
                    {courseComparison.rows.map((row) => {
                      const compCount =
                        courseComparison.course.components.length;
                      const visibility = row.summary.enrollment.visibility;

                      return (
                        <tr
                          key={row.member.id}
                          className={`transition hover:bg-slate-800/35 ${
                            row.isViewer ? 'bg-rose-950/15' : ''
                          }`}
                        >
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-2.5">
                              <div
                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                                style={{ backgroundColor: row.member.color }}
                              >
                                {getInitials(row.member.displayName)}
                              </div>
                              <div>
                                <div className="flex items-center gap-1.5 font-semibold text-slate-100">
                                  <span>{row.member.displayName}</span>
                                  {row.isViewer && (
                                    <span className="rounded bg-rose-600/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-300">
                                      You
                                    </span>
                                  )}
                                </div>
                                {row.isViewer && visibility !== 'components' && (
                                  <div className="mt-0.5 flex items-center gap-1 text-[10px] text-slate-400">
                                    {visibility === 'private' ? (
                                      <>
                                        <Lock className="h-2.5 w-2.5 text-rose-400" />
                                        <span>Private to you</span>
                                      </>
                                    ) : (
                                      <>
                                        <EyeOff className="h-2.5 w-2.5 text-amber-400" />
                                        <span>Shared as final only</span>
                                      </>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>

                          {row.summary.hiddenComponents ? (
                            compCount > 0 && (
                              <td
                                colSpan={compCount}
                                className="px-4 py-3.5 text-center"
                              >
                                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-[11px] font-medium text-amber-300">
                                  <Lock className="h-3 w-3" />
                                  Components hidden
                                </span>
                              </td>
                            )
                          ) : row.summary.enrollment.mode === 'direct_grade' ? (
                            compCount > 0 && (
                              <td
                                colSpan={compCount}
                                className="px-4 py-3.5 text-center text-[11px] italic text-slate-500"
                              >
                                Direct final grade mode
                              </td>
                            )
                          ) : (
                            courseComparison.course.components.map((comp) => {
                              const pct =
                                row.summary.standing.componentPercentages[
                                  comp.id
                                ];
                              return (
                                <td
                                  key={comp.id}
                                  className="px-4 py-3.5 text-right font-semibold tabular-nums text-slate-200"
                                >
                                  {pct !== null && pct !== undefined ? (
                                    <span>{pct.toFixed(1)}%</span>
                                  ) : (
                                    <span className="font-normal text-slate-500">
                                      —
                                    </span>
                                  )}
                                </td>
                              );
                            })
                          )}

                          <td className="px-4 py-3.5 text-right font-bold tabular-nums text-white">
                            {formatPct(row.summary.standing.currentPercentage)}
                          </td>

                          <td className="px-4 py-3.5 text-center">
                            <span
                              className={`inline-flex min-w-[2.25rem] items-center justify-center rounded-lg border px-2 py-1 text-xs font-bold ${gradeBadgeClasses(
                                row.summary.standing.letterGrade,
                              )}`}
                            >
                              {row.summary.standing.letterGrade ?? '—'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>

                  <tfoot>
                    <tr className="border-t border-slate-700 bg-slate-950/90 font-semibold text-slate-200">
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="inline-block h-2.5 w-2.5 rounded-full bg-slate-500" />
                          <span>Group Average</span>
                        </div>
                      </td>

                      {courseComparison.course.components.map((comp) => {
                        const avg = courseComparison.componentAverages[comp.id];
                        return (
                          <td
                            key={comp.id}
                            className="px-4 py-3.5 text-right tabular-nums text-slate-300"
                          >
                            {avg && avg.average !== null ? (
                              <span>{avg.average.toFixed(1)}%</span>
                            ) : (
                              <span className="font-normal text-slate-500">
                                —
                              </span>
                            )}
                          </td>
                        );
                      })}

                      <td className="px-4 py-3.5 text-right font-bold tabular-nums text-white">
                        {formatPct(courseComparison.overallAverage.average)}
                      </td>

                      <td className="px-4 py-3.5 text-center">
                        <span
                          className={`inline-flex min-w-[2.25rem] items-center justify-center rounded-lg border px-2 py-1 text-xs font-bold ${gradeBadgeClasses(
                            courseComparison.overallAverageLetter,
                          )}`}
                        >
                          {courseComparison.overallAverageLetter ?? '—'}
                        </span>
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Grouped Recharts Component Comparison BarChart */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">
                    Component &amp; Overall Score Breakdown
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Grouped bar chart comparing every visible component and
                    overall standing.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowGroupAvgBar((prev) => !prev)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                    showGroupAvgBar
                      ? 'border-slate-600 bg-slate-800 text-slate-100'
                      : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {showGroupAvgBar ? 'Showing Group Avg' : 'Show Group Avg'}
                </button>
              </div>

              {!courseComparison.hasAnyNumericScores ? (
                <div className="flex h-60 items-center justify-center rounded-xl border border-dashed border-slate-800 bg-slate-950/50 text-xs text-slate-400">
                  No graded scores entered yet for {courseComparison.course.code}
                  .
                </div>
              ) : (
                <div className="h-80 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={courseComparison.chartRows}
                      margin={{ top: 10, right: 16, left: -6, bottom: 8 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="#1e293b"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="label"
                        stroke="#94a3b8"
                        tick={{ fill: '#cbd5e1', fontSize: 11 }}
                        axisLine={{ stroke: '#334155' }}
                        tickLine={false}
                        interval={0}
                      />
                      <YAxis
                        domain={[0, chartYMax]}
                        stroke="#94a3b8"
                        tick={{ fill: '#94a3b8', fontSize: 11 }}
                        tickFormatter={(v) => `${v}%`}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
                        content={<CourseChartTooltip />}
                      />
                      <Legend
                        wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }}
                      />
                      {courseComparison.rows.map((row) => (
                        <Bar
                          key={row.member.id}
                          dataKey={row.member.id}
                          name={
                            row.isViewer
                              ? `${row.member.displayName} (You)`
                              : row.member.displayName
                          }
                          fill={row.member.color}
                          radius={[5, 5, 0, 0]}
                          maxBarSize={34}
                        />
                      ))}
                      {showGroupAvgBar && (
                        <Bar
                          dataKey="groupAvg"
                          name="Group Avg"
                          fill="#64748b"
                          radius={[5, 5, 0, 0]}
                          maxBarSize={30}
                        />
                      )}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}

              {anyHiddenComponentsInSelected && (
                <p className="mt-3 flex items-center gap-1.5 text-[11px] text-amber-300/90">
                  <Lock className="h-3 w-3 shrink-0" />
                  <span>
                    Members using &ldquo;Final grade only&rdquo; visibility
                    hide individual component bars and only display Overall
                    standing.
                  </span>
                </p>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

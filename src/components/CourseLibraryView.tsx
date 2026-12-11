import { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  Edit3,
  Layers,
  Plus,
  Search,
  Sparkles,
  Users,
} from 'lucide-react';
import type { CourseTemplate, RoomSnapshot } from '../../shared/types';
import { CUTOFF_PRESETS } from '../../shared/sfuGrading';
import {
  getVisibleCourseEnrollees,
  sortTermsDescending,
  termSortKey,
} from '../lib/compareUtils';
import {
  SFU_COURSE_PRESETS,
  type SfuCoursePreset,
} from '../lib/sfuCoursePresets';

export interface CourseLibraryViewProps {
  snapshot: RoomSnapshot;
  activeMemberId: string;
  onJoinCourse: (courseId: string) => Promise<void> | void;
  onOpenCourse: (courseId: string) => void;
  onAddCourse: () => void;
  onEditCourse?: (course: CourseTemplate) => void;
  onImportPresets?: (presets: SfuCoursePreset[]) => Promise<void> | void;
}

const SEGMENT_COLORS = [
  'bg-rose-500',
  'bg-sky-500',
  'bg-emerald-500',
  'bg-amber-500',
  'bg-violet-500',
  'bg-cyan-500',
];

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

export function CourseLibraryView({
  snapshot,
  activeMemberId,
  onJoinCourse,
  onOpenCourse,
  onAddCourse,
  onEditCourse,
  onImportPresets,
}: CourseLibraryViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTerm, setSelectedTerm] = useState('ALL');
  const [joiningCourseId, setJoiningCourseId] = useState<string | null>(null);
  const [importingPresetId, setImportingPresetId] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);

  const terms = useMemo(() => {
    const set = new Set<string>();
    for (const course of snapshot.courses) {
      const trimmed = course.term.trim();
      if (trimmed) {
        set.add(trimmed);
      }
    }
    return sortTermsDescending(Array.from(set));
  }, [snapshot.courses]);

  const effectiveTerm =
    selectedTerm === 'ALL' || terms.includes(selectedTerm)
      ? selectedTerm
      : 'ALL';

  const sortedCourses = useMemo(() => {
    return [...snapshot.courses].sort((a, b) => {
      const termDiff = termSortKey(b.term) - termSortKey(a.term);
      if (termDiff !== 0) {
        return termDiff;
      }
      return a.code.localeCompare(b.code);
    });
  }, [snapshot.courses]);

  const filteredCourses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedCourses.filter((course) => {
      if (effectiveTerm !== 'ALL' && course.term.trim() !== effectiveTerm) {
        return false;
      }
      if (!q) {
        return true;
      }
      return (
        course.code.toLowerCase().includes(q) ||
        course.title.toLowerCase().includes(q) ||
        course.term.toLowerCase().includes(q)
      );
    });
  }, [sortedCourses, effectiveTerm, searchQuery]);

  const handleJoin = async (courseId: string) => {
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

  const existingCourseKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const c of snapshot.courses) {
      keys.add(`${c.code.trim().toUpperCase()}::${c.term.trim().toLowerCase()}`);
    }
    return keys;
  }, [snapshot.courses]);

  const missingPresets = useMemo(
    () =>
      SFU_COURSE_PRESETS.filter(
        (p) =>
          !existingCourseKeys.has(
            `${p.code.trim().toUpperCase()}::${p.term.trim().toLowerCase()}`,
          ),
      ),
    [existingCourseKeys],
  );

  const handleImportPresetBatch = async (
    key: string,
    presets: SfuCoursePreset[],
  ) => {
    if (!onImportPresets || presets.length === 0) {
      return;
    }
    setJoinError(null);
    setImportingPresetId(key);
    try {
      await onImportPresets(presets);
    } catch (err) {
      setJoinError(
        err instanceof Error ? err.message : 'Failed to add course template.',
      );
    } finally {
      setImportingPresetId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-rose-400" />
            <h1 className="text-2xl font-bold tracking-tight text-slate-100">
              Course Library
            </h1>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Shared SFU syllabus templates in{' '}
            <span className="font-medium text-slate-200">
              {snapshot.room.name}
            </span>{' '}
            · Join any course with one click to inherit weights &amp; cutoffs.
          </p>
        </div>

        <button
          type="button"
          onClick={onAddCourse}
          className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-rose-600/20 transition hover:bg-rose-500"
        >
          <Plus className="h-4 w-4" />
          <span>New Course Template</span>
        </button>
      </div>

      {/* Built-in Fall 2026 SFU Syllabus Presets */}
      {onImportPresets && (
        <div className="rounded-2xl border border-rose-500/25 bg-gradient-to-br from-rose-950/30 via-slate-900/90 to-slate-900/90 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-rose-400" />
                <h2 className="text-sm font-semibold text-slate-100">
                  Your SFU Fall 2026 Syllabus Templates
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-slate-400">
                Pre-configured from your class syllabi — add any course (or all
                4 at once) to share with friends in this room.
              </p>
            </div>
            {missingPresets.length > 0 && (
              <button
                type="button"
                disabled={importingPresetId !== null}
                onClick={() =>
                  void handleImportPresetBatch('all', missingPresets)
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:opacity-60"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>
                  {importingPresetId === 'all'
                    ? 'Adding...'
                    : `Add All ${missingPresets.length} Courses`}
                </span>
              </button>
            )}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {SFU_COURSE_PRESETS.map((preset) => {
              const alreadyAdded = existingCourseKeys.has(
                `${preset.code.trim().toUpperCase()}::${preset.term.trim().toLowerCase()}`,
              );
              const isAdding =
                importingPresetId === preset.id ||
                (importingPresetId === 'all' && !alreadyAdded);
              return (
                <div
                  key={preset.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950/70 p-3.5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-100">
                        {preset.code}
                      </span>
                      <span className="rounded-md bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                        {preset.units}u
                      </span>
                    </div>
                    <p className="mt-0.5 line-clamp-1 text-xs text-slate-400">
                      {preset.title}
                    </p>
                    <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                      {preset.components
                        .map((c) => `${c.name} ${c.weight}%`)
                        .join(' · ')}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={alreadyAdded || importingPresetId !== null}
                    onClick={() =>
                      void handleImportPresetBatch(preset.id, [preset])
                    }
                    className={`mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                      alreadyAdded
                        ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                        : 'border border-slate-700 bg-slate-900 text-slate-200 hover:border-rose-500/60 hover:bg-rose-600/20 hover:text-white'
                    } disabled:cursor-not-allowed`}
                  >
                    {alreadyAdded ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        <span>In Room</span>
                      </>
                    ) : isAdding ? (
                      <span>Adding...</span>
                    ) : (
                      <>
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add &amp; Join</span>
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Filter & Search Bar */}
      {snapshot.courses.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search courses (e.g. CMPT 225, Calculus)..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-rose-500 focus:outline-none"
            />
          </div>

          {terms.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedTerm('ALL')}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  effectiveTerm === 'ALL'
                    ? 'bg-rose-600 text-white shadow-sm'
                    : 'border border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                All ({snapshot.courses.length})
              </button>
              {terms.map((termName) => {
                const count = snapshot.courses.filter(
                  (c) => c.term.trim() === termName,
                ).length;
                const active = effectiveTerm === termName;
                return (
                  <button
                    key={termName}
                    type="button"
                    onClick={() => setSelectedTerm(termName)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'bg-rose-600 text-white shadow-sm'
                        : 'border border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    {termName} ({count})
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {joinError && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-950/40 px-4 py-3 text-xs text-rose-200">
          {joinError}
        </div>
      )}

      {/* Course Template Cards */}
      {snapshot.courses.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-10 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-600/15 text-rose-400">
            <BookOpen className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-slate-100">
            No course templates in this room yet
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-400">
            Create the first SFU course template with syllabus weights so
            everyone in your study squad can join in one click.
          </p>
          <button
            type="button"
            onClick={onAddCourse}
            className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-rose-500"
          >
            <Plus className="h-4 w-4" />
            Create First Course
          </button>
        </div>
      ) : filteredCourses.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-8 text-center text-xs text-slate-400">
          No course templates match &ldquo;{searchQuery}&rdquo;
          {effectiveTerm !== 'ALL' ? ` in ${effectiveTerm}` : ''}.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filteredCourses.map((course) => {
            const enrollees = getVisibleCourseEnrollees(
              course,
              snapshot,
              activeMemberId,
            );
            const viewerEnrolled = enrollees.some((e) => e.isViewer);
            const totalWeight = course.components.reduce(
              (sum, c) =>
                sum + (Number.isFinite(c.weight) && c.weight > 0 ? c.weight : 0),
              0,
            );
            const presetLabel =
              CUTOFF_PRESETS[
                course.cutoffPreset as keyof typeof CUTOFF_PRESETS
              ]?.label ?? 'Custom Cutoffs';
            const isJoining = joiningCourseId === course.id;

            return (
              <div
                key={course.id}
                className={`flex flex-col justify-between rounded-2xl border p-5 transition ${
                  viewerEnrolled
                    ? 'border-emerald-500/25 bg-slate-900/85'
                    : 'border-slate-800 bg-slate-900/80 hover:border-slate-700'
                }`}
              >
                <div className="space-y-4">
                  {/* Top Meta Row */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-lg bg-rose-600/20 px-2.5 py-1 text-xs font-bold tracking-wide text-rose-300 ring-1 ring-rose-500/30">
                        {course.code}
                      </span>
                      <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-300">
                        {course.term || 'No Term'}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {course.units} units · {presetLabel}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {viewerEnrolled && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                          <Check className="h-3 w-3" />
                          Enrolled
                        </span>
                      )}
                      {onEditCourse && (
                        <button
                          type="button"
                          onClick={() => onEditCourse(course)}
                          aria-label={`Edit ${course.code} syllabus`}
                          title="Edit syllabus template"
                          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Course Title */}
                  <div>
                    <h2 className="text-lg font-bold text-white">
                      {course.title}
                    </h2>
                  </div>

                  {/* Syllabus Weights Breakdown */}
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-slate-400">
                        <Layers className="h-3.5 w-3.5 text-rose-400" />
                        Syllabus Weights
                      </span>
                      <span
                        className={`font-semibold ${
                          Math.abs(totalWeight - 100) < 0.05
                            ? 'text-emerald-400'
                            : 'text-amber-300'
                        }`}
                      >
                        Total {Math.round(totalWeight * 10) / 10}%
                      </span>
                    </div>

                    {course.components.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        No syllabus components configured (direct grade mode).
                      </p>
                    ) : (
                      <>
                        {/* Stacked Weight Proportion Bar */}
                        {totalWeight > 0 && (
                          <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-800">
                            {course.components.map((comp, idx) => {
                              const pct = Math.max(
                                0,
                                (comp.weight / totalWeight) * 100,
                              );
                              return (
                                <div
                                  key={comp.id}
                                  title={`${comp.name}: ${comp.weight}%`}
                                  className={`${
                                    SEGMENT_COLORS[idx % SEGMENT_COLORS.length]
                                  } border-r border-slate-950 last:border-r-0`}
                                  style={{ width: `${pct}%` }}
                                />
                              );
                            })}
                          </div>
                        )}

                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {course.components.map((comp, idx) => (
                            <span
                              key={comp.id}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs text-slate-200"
                            >
                              <span
                                className={`h-2 w-2 rounded-full ${
                                  SEGMENT_COLORS[idx % SEGMENT_COLORS.length]
                                }`}
                              />
                              <span className="font-medium">{comp.name}</span>
                              <span className="font-bold text-slate-300">
                                {comp.weight}%
                              </span>
                              {(comp.dropLowest ?? 0) > 0 && (
                                <span className="rounded bg-slate-800 px-1 py-0.5 text-[10px] text-amber-300">
                                  drop {comp.dropLowest}
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                      </>
                    )}
                  </div>

                  {/* Enrolled Friends */}
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <Users className="h-3.5 w-3.5 text-sky-400" />
                      <span>
                        Enrolled Friends ({enrollees.length})
                      </span>
                    </div>

                    {enrollees.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        No visible enrollments yet — join to start tracking!
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {enrollees.map(({ member, isViewer }) => (
                          <div
                            key={member.id}
                            className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs ${
                              isViewer
                                ? 'border-rose-500/40 bg-rose-600/15 text-rose-200'
                                : 'border-slate-800 bg-slate-950 text-slate-300'
                            }`}
                          >
                            <span
                              className="flex h-5 w-5 items-center justify-center rounded-full text-[9px] font-bold text-white"
                              style={{ backgroundColor: member.color }}
                            >
                              {getInitials(member.displayName)}
                            </span>
                            <span className="font-medium">
                              {member.displayName}
                              {isViewer ? ' (You)' : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Card Footer CTA */}
                <div className="mt-5 flex items-center justify-between gap-3 border-t border-slate-800/80 pt-4">
                  {viewerEnrolled ? (
                    <button
                      type="button"
                      onClick={() => onOpenCourse(course.id)}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-700"
                    >
                      <span>Open in My Grades</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isJoining}
                      onClick={() => void handleJoin(course.id)}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-rose-600/20 transition hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Plus className="h-4 w-4" />
                      <span>
                        {isJoining ? 'Joining Course...' : 'Join Course'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

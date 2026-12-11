import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type MouseEvent,
} from 'react';
import {
  Award,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Flame,
  GraduationCap,
  Layers,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Target,
  Trophy,
  Users,
  Zap,
} from 'lucide-react';
import type { AnyGrade, RoomSnapshot } from '../../shared/types';
import {
  computeWrappedStats,
  formatWrappedSummaryText,
  type WrappedStats,
} from '../lib/wrappedStats';

export interface WrappedViewProps {
  snapshot: RoomSnapshot;
  activeMemberId: string;
  onAddCourse?: () => void;
  onOpenMyGrades?: () => void;
  onOpenCourseLibrary?: () => void;
  onLoadSampleData?: () => Promise<void> | void;
}

const SLIDE_COUNT = 6;
const AUTO_ADVANCE_MS = 6500;

interface SlideMeta {
  id: string;
  tag: string;
  gradientClass: string;
  accentGlowA: string;
  accentGlowB: string;
}

const SLIDE_THEMES: readonly SlideMeta[] = [
  {
    id: 'intro',
    tag: 'INTRO',
    gradientClass: 'from-[#CC0633] via-rose-700 to-fuchsia-950',
    accentGlowA: 'bg-rose-400/25',
    accentGlowB: 'bg-fuchsia-500/25',
  },
  {
    id: 'gpa',
    tag: 'GPA REVEAL',
    gradientClass: 'from-violet-700 via-indigo-800 to-slate-950',
    accentGlowA: 'bg-cyan-400/20',
    accentGlowB: 'bg-violet-400/25',
  },
  {
    id: 'peak',
    tag: 'TOP COURSE & MVP',
    gradientClass: 'from-emerald-600 via-teal-700 to-cyan-950',
    accentGlowA: 'bg-lime-300/20',
    accentGlowB: 'bg-teal-400/25',
  },
  {
    id: 'persona',
    tag: 'ACADEMIC PERSONA',
    gradientClass: 'from-amber-500 via-orange-600 to-rose-950',
    accentGlowA: 'bg-yellow-300/25',
    accentGlowB: 'bg-rose-500/25',
  },
  {
    id: 'crew',
    tag: 'CREW SHOWDOWN',
    gradientClass: 'from-blue-700 via-indigo-900 to-fuchsia-950',
    accentGlowA: 'bg-sky-400/25',
    accentGlowB: 'bg-pink-500/25',
  },
  {
    id: 'poster',
    tag: 'WRAPPED POSTER',
    gradientClass: 'from-slate-950 via-rose-950 to-indigo-950',
    accentGlowA: 'bg-rose-500/25',
    accentGlowB: 'bg-amber-400/20',
  },
];

async function copyTextWithFallback(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand below
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function formatGpaValue(gpa: number | null): string {
  if (gpa === null || !Number.isFinite(gpa)) {
    return '—';
  }
  return gpa.toFixed(2);
}

function gradePillTone(grade: AnyGrade | null): string {
  if (!grade) {
    return 'border-white/20 bg-white/10 text-white/80';
  }
  if (grade === 'A+' || grade === 'A' || grade === 'A-') {
    return 'border-emerald-300/40 bg-emerald-400/20 text-emerald-100';
  }
  if (grade === 'B+' || grade === 'B' || grade === 'B-') {
    return 'border-sky-300/40 bg-sky-400/20 text-sky-100';
  }
  if (grade === 'C+' || grade === 'C' || grade === 'C-') {
    return 'border-amber-300/40 bg-amber-400/20 text-amber-100';
  }
  return 'border-rose-300/40 bg-rose-400/20 text-rose-100';
}

export function WrappedView({
  snapshot,
  activeMemberId,
  onAddCourse,
  onOpenMyGrades,
  onOpenCourseLibrary,
  onLoadSampleData,
}: WrappedViewProps) {
  const [selectedTerm, setSelectedTerm] = useState<string>('ALL');
  const [slideIndex, setSlideIndex] = useState<number>(0);
  const [direction, setDirection] = useState<'next' | 'prev'>('next');
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [copiedSummary, setCopiedSummary] = useState<boolean>(false);

  useEffect(() => {
    setSlideIndex(0);
    setDirection('next');
    setIsPlaying(false);
    setCopiedSummary(false);
  }, [activeMemberId]);

  const stats: WrappedStats = useMemo(
    () =>
      computeWrappedStats(
        snapshot,
        activeMemberId,
        selectedTerm === 'ALL' ? null : selectedTerm,
      ),
    [snapshot, activeMemberId, selectedTerm],
  );

  // If active member switches and selectedTerm isn't in their availableTerms, fall back to ALL
  const effectiveTerm =
    selectedTerm === 'ALL' || stats.availableTerms.includes(selectedTerm)
      ? selectedTerm
      : 'ALL';

  const effectiveStats = useMemo(() => {
    if (effectiveTerm === selectedTerm) {
      return stats;
    }
    return computeWrappedStats(snapshot, activeMemberId, null);
  }, [effectiveTerm, selectedTerm, stats, snapshot, activeMemberId]);

  const goToSlide = useCallback((nextIdx: number) => {
    const clamped = Math.max(0, Math.min(SLIDE_COUNT - 1, nextIdx));
    setSlideIndex((prev) => {
      if (clamped === prev) {
        return prev;
      }
      setDirection(clamped > prev ? 'next' : 'prev');
      return clamped;
    });
  }, []);

  const goPrev = useCallback(() => {
    setSlideIndex((prev) => {
      if (prev <= 0) {
        return prev;
      }
      setDirection('prev');
      return prev - 1;
    });
  }, []);

  const goNext = useCallback(() => {
    setSlideIndex((prev) => {
      if (prev >= SLIDE_COUNT - 1) {
        setIsPlaying(false);
        return prev;
      }
      setDirection('next');
      return prev + 1;
    });
  }, []);

  // Keyboard navigation (ArrowLeft / ArrowRight)
  useEffect(() => {
    if (effectiveStats.isEmpty) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        target?.isContentEditable
      ) {
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goPrev();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        goNext();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [effectiveStats.isEmpty, goNext, goPrev]);

  // Auto-advance timer when Play is active
  useEffect(() => {
    if (!isPlaying || effectiveStats.isEmpty) {
      return;
    }
    if (slideIndex >= SLIDE_COUNT - 1) {
      setIsPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setDirection('next');
      setSlideIndex((prev) => Math.min(SLIDE_COUNT - 1, prev + 1));
    }, AUTO_ADVANCE_MS);
    return () => window.clearTimeout(timer);
  }, [isPlaying, slideIndex, effectiveStats.isEmpty]);

  const handleSelectTerm = (term: string) => {
    setSelectedTerm(term);
    setSlideIndex(0);
    setDirection('next');
    setIsPlaying(false);
  };

  const handleCopySummary = async (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const text = formatWrappedSummaryText(effectiveStats, snapshot.room.name);
    const ok = await copyTextWithFallback(text);
    if (ok) {
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2200);
    }
  };

  const handleReplay = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setDirection('prev');
    setSlideIndex(0);
    setIsPlaying(true);
  };

  const handleCardStageClick = (e: MouseEvent<HTMLDivElement>) => {
    if (effectiveStats.isEmpty) {
      return;
    }
    const selectedText = window.getSelection()?.toString();
    if (selectedText && selectedText.length > 0) {
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const relativeX = (e.clientX - rect.left) / rect.width;
    if (relativeX < 0.35) {
      goPrev();
    } else {
      goNext();
    }
  };

  const theme = SLIDE_THEMES[slideIndex] ?? SLIDE_THEMES[0];
  const memberName = effectiveStats.member?.displayName ?? 'You';
  const memberColor = effectiveStats.member?.color ?? '#CC0633';

  return (
    <div className="space-y-6">
      {/* Top Header & Term Filter */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-rose-500 to-fuchsia-600 text-white shadow-md shadow-rose-600/25">
              <Sparkles className="h-4 w-4" />
            </span>
            <h1 className="text-2xl font-bold tracking-tight text-slate-100">
              SFU Grade Wrapped
            </h1>
            {effectiveStats.member && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900 px-2.5 py-0.5 text-xs font-semibold text-slate-200">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: memberColor }}
                />
                {memberName}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Interactive highlight story across your SFU 4.33 GPA, top
            assessments, academic persona, and friend showdowns.
          </p>
        </div>

        {/* Term Filter Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleSelectTerm('ALL')}
            className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
              effectiveTerm === 'ALL'
                ? 'bg-rose-600 text-white shadow-sm shadow-rose-600/25'
                : 'border border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
          >
            All Terms
          </button>
          {effectiveStats.availableTerms.map((termName) => {
            const active = effectiveTerm === termName;
            return (
              <button
                key={termName}
                type="button"
                onClick={() => handleSelectTerm(termName)}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-rose-600 text-white shadow-sm shadow-rose-600/25'
                    : 'border border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                {termName}
              </button>
            );
          })}
        </div>
      </div>

      {/* Empty State Wrapped Card */}
      {effectiveStats.isEmpty ? (
        <div className="mx-auto max-w-3xl">
          <div className="relative overflow-hidden rounded-[28px] border border-white/15 bg-gradient-to-br from-[#CC0633] via-rose-800 to-indigo-950 p-8 shadow-2xl sm:p-12">
            <div className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-fuchsia-400/25 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-24 -left-20 h-72 w-72 rounded-full bg-amber-300/20 blur-3xl" />
            <div className="pointer-events-none absolute right-10 bottom-10 h-32 w-32 rotate-12 rounded-3xl border border-white/10 bg-white/5" />

            <div className="relative z-10 max-w-xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-white backdrop-blur-sm">
                <Sparkles className="h-3.5 w-3.5" />
                <span>SFU Wrapped · {effectiveStats.termLabel}</span>
              </div>

              <h2 className="mt-6 text-4xl font-black tracking-tight text-white sm:text-5xl">
                {effectiveStats.courseCount === 0
                  ? 'Your SFU Wrapped is waiting.'
                  : 'Almost ready to unwrap.'}
              </h2>

              <p className="mt-4 text-sm leading-relaxed text-white/85 sm:text-base">
                {effectiveStats.courseCount === 0
                  ? `Add your first SFU course or join a friend's template in ${snapshot.room.name} to generate your 4.33 GPA reveal, academic persona, and crew showdown.`
                  : `You have ${effectiveStats.courseCount} course${effectiveStats.courseCount === 1 ? '' : 's'} in ${effectiveStats.termLabel}, but no graded assessments yet. Log your first lab, midterm, or direct grade to unlock your Wrapped deck.`}
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                {effectiveTerm !== 'ALL' &&
                  effectiveStats.availableTerms.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleSelectTerm('ALL')}
                      className="inline-flex items-center gap-2 rounded-2xl bg-white px-5 py-3 text-xs font-bold text-slate-950 shadow-lg transition hover:bg-rose-50"
                    >
                      <Layers className="h-4 w-4" />
                      Switch to All Terms
                    </button>
                  )}

                {effectiveStats.courseCount > 0 && onOpenMyGrades && (
                  <button
                    type="button"
                    onClick={onOpenMyGrades}
                    className="inline-flex items-center gap-2 rounded-2xl bg-white px-5 py-3 text-xs font-bold text-slate-950 shadow-lg transition hover:bg-rose-50"
                  >
                    <GraduationCap className="h-4 w-4" />
                    Enter Course Grades
                  </button>
                )}

                {onAddCourse && (
                  <button
                    type="button"
                    onClick={onAddCourse}
                    className={`inline-flex items-center gap-2 rounded-2xl px-5 py-3 text-xs font-bold transition ${
                      effectiveStats.courseCount === 0
                        ? 'bg-white text-slate-950 shadow-lg hover:bg-rose-50'
                        : 'border border-white/30 bg-white/10 text-white hover:bg-white/20'
                    }`}
                  >
                    <Plus className="h-4 w-4" />
                    Add Course
                  </button>
                )}

                {onOpenCourseLibrary && (
                  <button
                    type="button"
                    onClick={onOpenCourseLibrary}
                    className="inline-flex items-center gap-2 rounded-2xl border border-white/30 bg-white/10 px-4 py-3 text-xs font-semibold text-white backdrop-blur-sm transition hover:bg-white/20"
                  >
                    <BookOpen className="h-4 w-4" />
                    Course Library
                  </button>
                )}

                {onLoadSampleData && (
                  <button
                    type="button"
                    onClick={() => void onLoadSampleData()}
                    className="inline-flex items-center gap-2 rounded-2xl border border-white/25 bg-slate-950/35 px-4 py-3 text-xs font-semibold text-white/95 backdrop-blur-sm transition hover:bg-slate-950/55"
                  >
                    <Sparkles className="h-4 w-4 text-amber-300" />
                    Load Sample SFU Data
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Interactive 6-Slide Story Card */
        <div className="mx-auto max-w-3xl space-y-4">
          <div
            onClick={handleCardStageClick}
            className={`relative flex min-h-[560px] cursor-pointer select-none flex-col justify-between overflow-hidden rounded-[28px] border border-white/15 bg-gradient-to-br ${theme.gradientClass} p-5 shadow-2xl transition-colors duration-500 sm:min-h-[600px] sm:p-8`}
          >
            {/* Decorative ambient geometry & glows */}
            <div
              className={`pointer-events-none absolute -top-28 -right-24 h-80 w-80 rounded-full blur-3xl transition-colors duration-500 ${theme.accentGlowA}`}
            />
            <div
              className={`pointer-events-none absolute -bottom-32 -left-24 h-96 w-96 rounded-full blur-3xl transition-colors duration-500 ${theme.accentGlowB}`}
            />
            <div className="pointer-events-none absolute top-1/2 right-8 h-48 w-48 -translate-y-1/2 rounded-full border border-white/10" />
            <div className="pointer-events-none absolute right-14 bottom-12 h-24 w-24 rotate-12 rounded-2xl border border-white/10 bg-white/[0.04]" />

            {/* Top Story Chrome: Segmented Progress Bars & Controls */}
            <div
              className="relative z-20 space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Segmented Progress Bars */}
              <div
                role="tablist"
                aria-label="Grade Wrapped story slides"
                className="grid grid-cols-6 gap-1.5 sm:gap-2"
              >
                {SLIDE_THEMES.map((slide, idx) => {
                  const isPast = idx < slideIndex;
                  const isCurrent = idx === slideIndex;
                  return (
                    <button
                      key={slide.id}
                      type="button"
                      role="tab"
                      aria-selected={isCurrent}
                      aria-label={`Slide ${idx + 1}: ${slide.tag}`}
                      onClick={() => goToSlide(idx)}
                      className="group py-1.5 focus:outline-none"
                    >
                      <span className="block h-1.5 w-full overflow-hidden rounded-full bg-white/25 transition group-hover:bg-white/40">
                        {isPast ? (
                          <span className="block h-full w-full rounded-full bg-white" />
                        ) : isCurrent && isPlaying ? (
                          <span
                            key={`progress-${slideIndex}-playing`}
                            className="wrapped-progress-active block h-full w-full rounded-full bg-white"
                            style={{ animationDuration: `${AUTO_ADVANCE_MS}ms` }}
                          />
                        ) : isCurrent ? (
                          <span className="block h-full w-full rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.65)]" />
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Header Controls Row */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/25 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-white/95 backdrop-blur-sm">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: memberColor }}
                    />
                    <span>
                      {slideIndex + 1}/{SLIDE_COUNT} · {theme.tag}
                    </span>
                  </span>
                  <span className="hidden rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[10px] font-semibold text-white/85 sm:inline-flex">
                    {effectiveStats.termLabel}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsPlaying((prev) => !prev)}
                    aria-label={isPlaying ? 'Pause auto-advance' : 'Play auto-advance'}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/25 px-3 py-1.5 text-[11px] font-semibold text-white backdrop-blur-sm transition hover:bg-black/40"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="h-3 w-3" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3 w-3" />
                        <span>Auto-Play</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={goPrev}
                    disabled={slideIndex === 0}
                    aria-label="Previous slide"
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/25 text-white backdrop-blur-sm transition hover:bg-black/40 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={goNext}
                    disabled={slideIndex === SLIDE_COUNT - 1}
                    aria-label="Next slide"
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/25 text-white backdrop-blur-sm transition hover:bg-black/40 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Active Slide Body */}
            <div
              key={`${effectiveTerm}-${activeMemberId}-${slideIndex}`}
              className={`relative z-10 my-auto py-6 ${
                direction === 'next' ? 'wrapped-slide-next' : 'wrapped-slide-prev'
              }`}
            >
              {slideIndex === 0 && (
                <IntroSlide
                  stats={effectiveStats}
                  memberName={memberName}
                  memberColor={memberColor}
                  roomName={snapshot.room.name}
                />
              )}

              {slideIndex === 1 && <GpaRevealSlide stats={effectiveStats} />}

              {slideIndex === 2 && <PeakPerformanceSlide stats={effectiveStats} />}

              {slideIndex === 3 && <PersonaSlide stats={effectiveStats} />}

              {slideIndex === 4 && (
                <CrewShowdownSlide
                  stats={effectiveStats}
                  roomName={snapshot.room.name}
                />
              )}

              {slideIndex === 5 && (
                <PosterSlide
                  stats={effectiveStats}
                  memberName={memberName}
                  memberColor={memberColor}
                  roomName={snapshot.room.name}
                  copied={copiedSummary}
                  onCopy={handleCopySummary}
                  onReplay={handleReplay}
                />
              )}
            </div>

            {/* Subtle Bottom Navigation Hint */}
            <div className="relative z-20 flex items-center justify-between text-[11px] font-medium text-white/70">
              <span>
                {slideIndex > 0 ? '← Tap left for previous' : 'SFU 4.33 Scale'}
              </span>
              <span>
                {slideIndex < SLIDE_COUNT - 1
                  ? 'Tap right or press →'
                  : 'End of Wrapped'}
              </span>
            </div>
          </div>

          {/* Slide Quick-Jump Footer Strip */}
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {SLIDE_THEMES.map((slide, idx) => (
              <button
                key={slide.id}
                type="button"
                onClick={() => goToSlide(idx)}
                className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                  idx === slideIndex
                    ? 'bg-slate-100 text-slate-950'
                    : 'border border-slate-800 bg-slate-900/80 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                {idx + 1}. {slide.tag}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function IntroSlide({
  stats,
  memberName,
  memberColor,
  roomName,
}: {
  stats: WrappedStats;
  memberName: string;
  memberColor: string;
  roomName: string;
}) {
  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <div className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3.5 py-1.5 text-xs font-bold tracking-wide text-white backdrop-blur-sm">
          <span
            className="h-2.5 w-2.5 rounded-full ring-2 ring-white/40"
            style={{ backgroundColor: memberColor }}
          />
          <span>
            {memberName} · {roomName}
          </span>
        </div>

        <h2 className="text-5xl font-black leading-[0.95] tracking-tighter text-white sm:text-7xl">
          Your SFU
          <span className="block bg-gradient-to-r from-amber-200 via-white to-rose-200 bg-clip-text text-transparent">
            Wrapped.
          </span>
        </h2>

        <p className="max-w-lg text-sm leading-relaxed text-white/85 sm:text-base">
          Every quiz, midterm, curve, and late-night lab submission from{' '}
          <span className="font-bold text-white">{stats.termLabel}</span> —
          distilled into your personal highlight reel.
        </p>
      </div>

      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <div className="rounded-2xl border border-white/20 bg-black/25 p-4 backdrop-blur-sm">
          <div className="text-[10px] font-bold uppercase tracking-widest text-white/70">
            Courses
          </div>
          <div className="mt-1 text-3xl font-black tracking-tight text-white tabular-nums sm:text-4xl">
            {stats.courseCount}
          </div>
          <div className="mt-0.5 text-[11px] text-white/75">
            {stats.gradedCourseCount} graded
          </div>
        </div>

        <div className="rounded-2xl border border-white/20 bg-black/25 p-4 backdrop-blur-sm">
          <div className="text-[10px] font-bold uppercase tracking-widest text-white/70">
            SFU Units
          </div>
          <div className="mt-1 text-3xl font-black tracking-tight text-white tabular-nums sm:text-4xl">
            {stats.totalUnits}
          </div>
          <div className="mt-0.5 text-[11px] text-white/75">
            {stats.gpaUnits} GPA units
          </div>
        </div>

        <div className="rounded-2xl border border-white/20 bg-black/25 p-4 backdrop-blur-sm">
          <div className="text-[10px] font-bold uppercase tracking-widest text-white/70">
            Assessments
          </div>
          <div className="mt-1 text-3xl font-black tracking-tight text-white tabular-nums sm:text-4xl">
            {stats.gradedComponentCount || stats.gradedCourseCount}
          </div>
          <div className="mt-0.5 text-[11px] text-white/75">
            {stats.averagePercentage !== null
              ? `${stats.averagePercentage.toFixed(1)}% avg`
              : 'Direct grades'}
          </div>
        </div>
      </div>
    </div>
  );
}

function GpaRevealSlide({ stats }: { stats: WrappedStats }) {
  return (
    <div className="space-y-7">
      <div>
        <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-cyan-200">
          The Headline Number · {stats.termLabel}
        </p>

        <div className="mt-3 flex flex-wrap items-baseline gap-3">
          <span className="text-7xl font-black leading-none tracking-tighter text-white tabular-nums sm:text-8xl">
            {formatGpaValue(stats.gpa)}
          </span>
          <span className="rounded-2xl border border-white/20 bg-white/10 px-3 py-1 text-lg font-extrabold text-white/90 sm:text-2xl">
            / 4.33
          </span>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-2 rounded-full border border-amber-300/40 bg-amber-400/20 px-4 py-1.5 text-xs font-extrabold tracking-wide text-amber-100 shadow-lg">
            <Award className="h-4 w-4 text-amber-200" />
            {stats.standingLabel}
          </span>
          {stats.averagePercentage !== null && (
            <span className="inline-flex items-center rounded-full border border-white/20 bg-black/25 px-3.5 py-1.5 text-xs font-bold text-white/90">
              {stats.averagePercentage.toFixed(1)}% overall average
            </span>
          )}
        </div>
      </div>

      {/* Letter Grade Distribution Pills */}
      <div className="rounded-2xl border border-white/15 bg-black/25 p-5 backdrop-blur-sm">
        <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-widest text-white/75">
          <span>Letter Grade Breakdown</span>
          <span>
            {stats.gpaUnits} GPA units · {stats.gradedCourseCount} courses
          </span>
        </div>

        {stats.letterDistribution.length > 0 ? (
          <div className="mt-3.5 flex flex-wrap gap-2">
            {stats.letterDistribution.map((item) => (
              <div
                key={item.grade}
                className={`inline-flex items-center gap-2 rounded-2xl border px-3.5 py-2 text-sm font-black shadow-sm ${gradePillTone(item.grade)}`}
              >
                <span>{item.grade}</span>
                <span className="rounded-full bg-black/30 px-2 py-0.5 text-[11px] font-bold text-white/90">
                  ×{item.count}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-3 text-xs text-white/75">
            No letter grades assigned yet in {stats.termLabel}.
          </p>
        )}
      </div>
    </div>
  );
}

function PeakPerformanceSlide({ stats }: { stats: WrappedStats }) {
  const top = stats.topCourse;
  const best = stats.bestComponent;
  const toughest = stats.toughestBattle;
  const showToughest =
    toughest &&
    (!best ||
      toughest.courseId !== best.courseId ||
      toughest.componentId !== best.componentId);

  return (
    <div className="space-y-5">
      <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-lime-200">
        Peak Performance · {stats.termLabel}
      </p>

      {/* Top Course Spotlight */}
      {top ? (
        <div className="rounded-3xl border border-white/25 bg-black/30 p-5 backdrop-blur-sm sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-lime-300/20 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-lime-100">
                <Trophy className="h-3 w-3" />
                #1 Top Course
              </span>
              <h2 className="mt-2 text-4xl font-black tracking-tight text-white sm:text-5xl">
                {top.code}
              </h2>
              <p className="mt-1 text-xs font-medium text-white/80 sm:text-sm">
                {top.title} · {top.term}
              </p>
            </div>

            <div className="text-right">
              {top.percentage !== null && (
                <div className="text-4xl font-black tracking-tight text-lime-200 tabular-nums sm:text-5xl">
                  {top.percentage.toFixed(1)}%
                </div>
              )}
              {top.letterGrade && (
                <span
                  className={`mt-1 inline-flex rounded-xl border px-3 py-1 text-sm font-black ${gradePillTone(top.letterGrade)}`}
                >
                  {top.letterGrade}
                </span>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* MVP Component & Closest Call Grid */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <div className="rounded-2xl border border-white/20 bg-black/25 p-4 backdrop-blur-sm">
          <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-widest text-emerald-200">
            <Zap className="h-3.5 w-3.5" />
            <span>MVP Component</span>
          </div>

          {best ? (
            <>
              <div className="mt-2 text-3xl font-black tracking-tight text-white tabular-nums">
                {best.percentage.toFixed(1)}%
              </div>
              <div className="mt-1 text-sm font-bold text-white">
                {best.courseCode} — {best.componentName}
              </div>
              <div className="mt-0.5 text-[11px] text-white/75">
                {best.weight}% syllabus weight
              </div>
            </>
          ) : (
            <p className="mt-2 text-xs leading-relaxed text-white/75">
              Logged via direct letter grades — add component breakdowns to
              unlock your single-assessment MVP.
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-white/20 bg-black/25 p-4 backdrop-blur-sm">
          <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-widest text-amber-200">
            {stats.closestCall ? (
              <>
                <Target className="h-3.5 w-3.5" />
                <span>Closest Cutoff Margin</span>
              </>
            ) : (
              <>
                <Flame className="h-3.5 w-3.5" />
                <span>Toughest Battle</span>
              </>
            )}
          </div>

          {stats.closestCall ? (
            <>
              <div className="mt-2 text-3xl font-black tracking-tight text-white tabular-nums">
                {stats.closestCall.margin.toFixed(1)}%
              </div>
              <div className="mt-1 text-sm font-bold text-white">
                {stats.closestCall.direction === 'away_from_next'
                  ? `away from ${stats.closestCall.targetGrade}`
                  : `above ${stats.closestCall.targetGrade} cutoff`}{' '}
                in {stats.closestCall.courseCode}
              </div>
              <div className="mt-0.5 text-[11px] text-white/75">
                Standing at {stats.closestCall.currentPercentage.toFixed(1)}% (
                {stats.closestCall.cutoff}% cutoff)
              </div>
            </>
          ) : showToughest ? (
            <>
              <div className="mt-2 text-3xl font-black tracking-tight text-white tabular-nums">
                {toughest.percentage.toFixed(1)}%
              </div>
              <div className="mt-1 text-sm font-bold text-white">
                {toughest.courseCode} — {toughest.componentName}
              </div>
            </>
          ) : (
            <p className="mt-2 text-xs leading-relaxed text-white/75">
              Enter percentage scores across components to spot your tightest
              grade boundaries.
            </p>
          )}
        </div>
      </div>

      {showToughest && stats.closestCall && (
        <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/25 px-3.5 py-1.5 text-xs text-white/85">
          <Flame className="h-3.5 w-3.5 text-amber-300" />
          <span>
            Toughest battle: <strong>{toughest.courseCode}</strong>{' '}
            {toughest.componentName} ({toughest.percentage.toFixed(1)}%)
          </span>
        </div>
      )}
    </div>
  );
}

function PersonaSlide({ stats }: { stats: WrappedStats }) {
  const hasSplit =
    stats.courseworkAverage !== null && stats.examAverage !== null;

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-amber-100">
          Your Academic Persona
        </p>

        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/30 bg-white/15 px-3.5 py-1 text-xs font-extrabold uppercase tracking-wider text-white backdrop-blur-sm">
          <Sparkles className="h-3.5 w-3.5 text-amber-200" />
          {stats.persona.badge}
        </span>

        <h2 className="text-4xl font-black leading-[1.02] tracking-tighter text-white sm:text-6xl">
          {stats.persona.title}
        </h2>

        <p className="max-w-xl text-sm leading-relaxed text-white/90 sm:text-base">
          {stats.persona.tagline}
        </p>
      </div>

      <div className="rounded-2xl border border-white/20 bg-black/30 p-5 backdrop-blur-sm">
        <div className="text-[10px] font-extrabold uppercase tracking-widest text-amber-200">
          Grade Breakdown Insight
        </div>
        <p className="mt-1.5 text-sm font-semibold text-white">
          {stats.gradeInsight}
        </p>

        {hasSplit && (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <div className="flex items-center justify-between text-xs font-bold text-white/90">
                <span>Labs, Quizzes &amp; Assignments</span>
                <span className="tabular-nums">
                  {stats.courseworkAverage!.toFixed(1)}%
                </span>
              </div>
              <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full rounded-full bg-amber-300"
                  style={{
                    width: `${Math.min(100, Math.max(4, stats.courseworkAverage!))}%`,
                  }}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs font-bold text-white/90">
                <span>Midterms &amp; Finals</span>
                <span className="tabular-nums">
                  {stats.examAverage!.toFixed(1)}%
                </span>
              </div>
              <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full rounded-full bg-rose-300"
                  style={{
                    width: `${Math.min(100, Math.max(4, stats.examAverage!))}%`,
                  }}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function CrewShowdownSlide({
  stats,
  roomName,
}: {
  stats: WrappedStats;
  roomName: string;
}) {
  const { crewHighlights } = stats;
  const showdown = crewHighlights.sharedCourseShowdown;
  const compDuel = crewHighlights.sharedComponentShowdown;

  if (crewHighlights.crewSize <= 1) {
    return (
      <div className="space-y-6">
        <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-sky-200">
          Crew Showdown · {roomName}
        </p>
        <h2 className="text-4xl font-black tracking-tighter text-white sm:text-6xl">
          #1 on Your Own Leaderboard.
        </h2>
        <p className="max-w-lg text-sm leading-relaxed text-white/85 sm:text-base">
          You&apos;re currently the only member in {roomName}. Share your room
          code or invite link with friends to unlock live GPA rankings and
          shared-course showdowns — while keeping private courses hidden.
        </p>
        <div className="inline-flex items-center gap-2 rounded-2xl border border-white/20 bg-black/25 px-4 py-3 text-xs font-semibold text-white/90">
          <Users className="h-4 w-4 text-sky-300" />
          <span>Your GPA: {formatGpaValue(stats.gpa)} / 4.33</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-sky-200">
            Crew Showdown · {roomName}
          </p>
          <div className="mt-2 flex items-baseline gap-3">
            <span className="text-5xl font-black tracking-tighter text-white tabular-nums sm:text-6xl">
              {crewHighlights.rank !== null ? `#${crewHighlights.rank}` : '—'}
            </span>
            <span className="text-sm font-bold text-white/80">
              of {crewHighlights.rankedCrewCount} ranked in {stats.termLabel}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-white/20 bg-black/25 px-4 py-2.5 text-right backdrop-blur-sm">
          <div className="text-[10px] font-bold uppercase tracking-widest text-sky-200">
            Crew Avg GPA
          </div>
          <div className="text-2xl font-black text-white tabular-nums">
            {formatGpaValue(crewHighlights.crewAverageGpa)}
          </div>
        </div>
      </div>

      {/* Shared Course Showdown */}
      {showdown ? (
        <div className="rounded-2xl border border-white/20 bg-black/30 p-4 backdrop-blur-sm sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-400/20 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-sky-100">
                <Zap className="h-3 w-3" />
                {showdown.headline}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                  Math.abs(showdown.diff) < 0.05
                    ? 'bg-white/15 text-white'
                    : showdown.diff > 0
                      ? 'bg-emerald-400/20 text-emerald-100'
                      : 'bg-rose-400/20 text-rose-100'
                }`}
              >
                {Math.abs(showdown.diff) < 0.05
                  ? 'Dead even'
                  : showdown.diff > 0
                    ? `+${showdown.diff.toFixed(1)}% ahead`
                    : `${Math.abs(showdown.diff).toFixed(1)}% behind`}
              </span>
            </div>
            <span className="text-xs font-bold text-white/80">
              {showdown.courseCode} · {showdown.courseTitle}
            </span>
          </div>

          <div className="mt-3.5 space-y-2.5">
            <div>
              <div className="flex items-center justify-between text-xs font-bold text-white">
                <span>You ({stats.member?.displayName ?? 'You'})</span>
                <span className="tabular-nums">
                  {showdown.viewerPercentage.toFixed(1)}%
                </span>
              </div>
              <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full rounded-full bg-white"
                  style={{
                    width: `${Math.min(100, Math.max(4, showdown.viewerPercentage))}%`,
                  }}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs font-bold text-white/90">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: showdown.friendColor }}
                  />
                  {showdown.friendName}
                </span>
                <span className="tabular-nums">
                  {showdown.friendPercentage.toFixed(1)}%
                </span>
              </div>
              <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full rounded-full bg-sky-300"
                  style={{
                    width: `${Math.min(100, Math.max(4, showdown.friendPercentage))}%`,
                  }}
                />
              </div>
            </div>
          </div>

          {compDuel && (
            <div className="mt-3 border-t border-white/10 pt-2.5 text-[11px] font-medium text-sky-100/90">
              ⚡ {compDuel.headline}: {compDuel.detail}
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-white/15 bg-black/25 p-4 text-xs text-white/80">
          No shared graded courses visible with friends in {stats.termLabel}{' '}
          yet. Join a shared course in the Course Library to spark a showdown!
        </div>
      )}

      {/* Mini Crew Leaderboard */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {crewHighlights.leaderboard.slice(0, 3).map((entry, idx) => (
          <div
            key={entry.memberId}
            className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs ${
              entry.isViewer
                ? 'border-white/40 bg-white/15 font-bold text-white'
                : 'border-white/15 bg-black/25 text-white/85'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className="text-[11px] font-black text-white/70">
                #{idx + 1}
              </span>
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: entry.color }}
              />
              <span className="truncate">
                {entry.displayName}
                {entry.isViewer ? ' (You)' : ''}
              </span>
            </div>
            <span className="ml-2 shrink-0 font-black tabular-nums">
              {formatGpaValue(entry.gpa)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function PosterSlide({
  stats,
  memberName,
  memberColor,
  roomName,
  copied,
  onCopy,
  onReplay,
}: {
  stats: WrappedStats;
  memberName: string;
  memberColor: string;
  roomName: string;
  copied: boolean;
  onCopy: (e: MouseEvent<HTMLButtonElement>) => void;
  onReplay: (e: MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <div className="space-y-5">
      <div className="rounded-3xl border border-white/25 bg-slate-950/75 p-5 shadow-2xl backdrop-blur-md sm:p-6">
        {/* Poster Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-2xl text-sm font-black text-white ring-2 ring-white/25"
              style={{ backgroundColor: memberColor }}
            >
              {memberName.slice(0, 2).toUpperCase()}
            </div>
            <div>
              <div className="text-sm font-black tracking-tight text-white">
                {memberName}&apos;s SFU Wrapped
              </div>
              <div className="text-[11px] text-white/70">
                {stats.termLabel} · {roomName}
              </div>
            </div>
          </div>

          <span className="rounded-full border border-rose-400/40 bg-rose-500/20 px-3 py-1 text-[11px] font-extrabold text-rose-100">
            {stats.persona.title}
          </span>
        </div>

        {/* Poster Hero Stats Grid */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-white/10 bg-white/[0.05] p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-white/60">
              GPA (4.33)
            </div>
            <div className="mt-1 text-2xl font-black text-white tabular-nums">
              {formatGpaValue(stats.gpa)}
            </div>
            <div className="truncate text-[10px] text-rose-200">
              {stats.standingLabel}
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.05] p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-white/60">
              Top Course
            </div>
            <div className="mt-1 truncate text-lg font-black text-white">
              {stats.topCourse?.code ?? '—'}
            </div>
            <div className="text-[10px] text-emerald-200">
              {stats.topCourse?.percentage !== null &&
              stats.topCourse?.percentage !== undefined
                ? `${stats.topCourse.percentage.toFixed(1)}%`
                : ''}{' '}
              {stats.topCourse?.letterGrade ?? ''}
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.05] p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-white/60">
              MVP Component
            </div>
            <div className="mt-1 truncate text-sm font-black text-white">
              {stats.bestComponent
                ? `${stats.bestComponent.courseCode} ${stats.bestComponent.componentName}`
                : 'Direct Scale'}
            </div>
            <div className="text-[10px] text-amber-200">
              {stats.bestComponent
                ? `${stats.bestComponent.percentage.toFixed(1)}%`
                : `${stats.totalUnits} units`}
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.05] p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-white/60">
              Crew Rank
            </div>
            <div className="mt-1 text-2xl font-black text-white tabular-nums">
              {stats.crewHighlights.rank !== null
                ? `#${stats.crewHighlights.rank}`
                : '—'}
            </div>
            <div className="text-[10px] text-sky-200">
              {stats.crewHighlights.rank !== null
                ? `of ${stats.crewHighlights.rankedCrewCount} member${stats.crewHighlights.rankedCrewCount === 1 ? '' : 's'}`
                : 'Unranked'}
            </div>
          </div>
        </div>

        {/* Top Courses Roster */}
        <div className="mt-4 space-y-2">
          <div className="text-[10px] font-bold uppercase tracking-widest text-white/60">
            Top Courses Lineup
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {stats.courses.slice(0, 4).map((course, idx) => (
              <div
                key={course.courseId}
                className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="font-mono text-[11px] font-bold text-white/50">
                    0{idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate font-bold text-white">
                      {course.code}
                    </div>
                    <div className="truncate text-[10px] text-white/65">
                      {course.term}
                    </div>
                  </div>
                </div>
                <div className="ml-2 flex shrink-0 items-center gap-2">
                  {course.percentage !== null && (
                    <span className="font-semibold text-white/90 tabular-nums">
                      {course.percentage.toFixed(1)}%
                    </span>
                  )}
                  <span
                    className={`rounded-lg border px-2 py-0.5 text-[11px] font-black ${gradePillTone(course.letterGrade)}`}
                  >
                    {course.letterGrade ?? '—'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Share & Replay Actions */}
      <div
        className="relative z-30 flex flex-wrap items-center gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onCopy}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-white px-5 py-3 text-xs font-black text-slate-950 shadow-xl transition hover:bg-rose-50 sm:flex-initial"
        >
          {copied ? (
            <>
              <Check className="h-4 w-4 text-emerald-600" />
              <span>Copied Wrapped Summary!</span>
            </>
          ) : (
            <>
              <Copy className="h-4 w-4" />
              <span>Copy Wrapped Summary</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onReplay}
          className="inline-flex items-center gap-2 rounded-2xl border border-white/25 bg-white/10 px-4 py-3 text-xs font-bold text-white backdrop-blur-sm transition hover:bg-white/20"
        >
          <RotateCcw className="h-4 w-4" />
          <span>Replay Story</span>
        </button>
      </div>
    </div>
  );
}

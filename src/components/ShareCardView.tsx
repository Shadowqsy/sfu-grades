import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  Link2,
  Palette,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { RoomSnapshot } from '../../shared/types';
import { computeCourseStanding, computeGpa } from '../../shared/sfuGrading';
import { sortTermsDescending } from '../lib/compareUtils';
import { encodeSharePayload } from '../lib/shareCodec';
import { computeWrappedStats } from '../lib/wrappedStats';
import {
  SHARE_CARD_THEMES,
  formatShareCardText,
  renderShareCardToDataUrl,
  sortShareCourses,
  type ShareCardThemeId,
} from '../lib/shareCardCanvas';

export interface ShareCardViewProps {
  snapshot: RoomSnapshot;
  activeMemberId: string;
}

const THEME_IDS: ShareCardThemeId[] = [
  'observatory',
  'aurora',
  'sfu',
  'receipt',
];

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export function ShareCardView({
  snapshot,
  activeMemberId,
}: ShareCardViewProps) {
  const [theme, setTheme] = useState<ShareCardThemeId>('observatory');
  const [selectedTerm, setSelectedTerm] = useState<string>('ALL');
  const [showPercentages, setShowPercentages] = useState<boolean>(true);
  const [showGpa, setShowGpa] = useState<boolean>(true);
  const [showPersona, setShowPersona] = useState<boolean>(true);
  const [showProgressBars, setShowProgressBars] = useState<boolean>(true);
  const [copiedAction, setCopiedAction] = useState<
    'link' | 'text' | 'png' | null
  >(null);

  const activeMember = useMemo(
    () => snapshot.members.find((m) => m.id === activeMemberId) ?? null,
    [snapshot.members, activeMemberId],
  );

  const memberEnrollments = useMemo(
    () => snapshot.enrollments.filter((e) => e.memberId === activeMemberId),
    [snapshot.enrollments, activeMemberId],
  );

  const courseById = useMemo(
    () => new Map(snapshot.courses.map((c) => [c.id, c])),
    [snapshot.courses],
  );

  const availableTerms = useMemo(() => {
    const terms = new Set<string>();
    for (const e of memberEnrollments) {
      if (e.visibility === 'private') continue;
      const c = courseById.get(e.courseTemplateId);
      if (c?.term.trim()) {
        terms.add(c.term.trim());
      }
    }
    return sortTermsDescending(Array.from(terms));
  }, [memberEnrollments, courseById]);

  const effectiveTerm =
    selectedTerm === 'ALL' || availableTerms.includes(selectedTerm)
      ? selectedTerm
      : 'ALL';

  const privateCount = useMemo(
    () => memberEnrollments.filter((e) => e.visibility === 'private').length,
    [memberEnrollments],
  );

  const publicCourseRows = useMemo(() => {
    const items: Array<{
      course: NonNullable<ReturnType<typeof courseById.get>>;
      standing: ReturnType<typeof computeCourseStanding>;
      hideComponents: boolean;
    }> = [];

    for (const e of memberEnrollments) {
      if (e.visibility === 'private') {
        continue;
      }
      const course = courseById.get(e.courseTemplateId);
      if (!course) {
        continue;
      }
      if (effectiveTerm !== 'ALL' && course.term.trim() !== effectiveTerm) {
        continue;
      }
      items.push({
        course,
        standing: computeCourseStanding(course, e),
        hideComponents: e.visibility === 'final_only',
      });
    }
    return sortShareCourses(items);
  }, [memberEnrollments, courseById, effectiveTerm]);

  const gpaResult = useMemo(
    () =>
      computeGpa(
        publicCourseRows.map((row) => ({
          units: row.units,
          grade: row.standing.letterGrade,
        })),
      ),
    [publicCourseRows],
  );

  const wrappedStats = useMemo(
    () =>
      computeWrappedStats(
        snapshot,
        activeMemberId,
        effectiveTerm === 'ALL' ? undefined : effectiveTerm,
      ),
    [snapshot, activeMemberId, effectiveTerm],
  );

  const termLabel = effectiveTerm === 'ALL' ? 'All Terms' : effectiveTerm;

  const renderOptions = useMemo(
    () => ({
      theme,
      studentName: activeMember?.displayName ?? 'SFU Student',
      termLabel,
      gpa: gpaResult.gpa,
      totalUnits: gpaResult.totalUnits,
      standingLabel: wrappedStats.standingLabel,
      personaTitle: wrappedStats.persona.title,
      personaBadge: wrappedStats.persona.badge,
      courses: publicCourseRows,
      showPercentages,
      showGpa,
      showPersona,
      showProgressBars,
    }),
    [
      theme,
      activeMember,
      termLabel,
      gpaResult,
      wrappedStats,
      publicCourseRows,
      showPercentages,
      showGpa,
      showPersona,
      showProgressBars,
    ],
  );

  const flashCopied = (kind: 'link' | 'text' | 'png') => {
    setCopiedAction(kind);
    window.setTimeout(() => {
      setCopiedAction((prev) => (prev === kind ? null : prev));
    }, 2200);
  };

  const handleDownloadPng = () => {
    const dataUrl = renderShareCardToDataUrl(renderOptions);
    const link = document.createElement('a');
    const safeName = (activeMember?.displayName ?? 'sfu')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
    link.download = `sfu-grades-${safeName}-${theme}.png`;
    link.href = dataUrl;
    link.click();
    flashCopied('png');
  };

  const handleCopyShareLink = async () => {
    const code = encodeSharePayload(snapshot, activeMemberId);
    const base =
      typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}`
        : '';
    const url = `${base}?share=${encodeURIComponent(code)}`;
    const ok = await copyText(url);
    if (ok) {
      flashCopied('link');
    }
  };

  const handleCopyText = async () => {
    const text = formatShareCardText(renderOptions);
    const ok = await copyText(text);
    if (ok) {
      flashCopied('text');
    }
  };

  const activeTheme = SHARE_CARD_THEMES[theme];
  const isLightTheme = theme === 'receipt';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Palette className="h-5 w-5 text-rose-400" />
            <h1 className="text-2xl font-bold tracking-tight text-slate-100">
              Share Card Studio
            </h1>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Customize a sleek poster card of your SFU grades — download as a PNG
            for Discord/IG, or copy an interactive Share Link.
          </p>
        </div>

        {privateCount > 0 && (
          <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-950/30 px-3.5 py-2 text-xs text-emerald-200">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <span>
              {privateCount} private course{privateCount === 1 ? '' : 's'}{' '}
              automatically hidden
            </span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Live Poster Preview */}
        <div className="lg:col-span-7">
          <div
            className={`relative overflow-hidden rounded-3xl border p-6 shadow-2xl transition-all sm:p-8 bg-gradient-to-br ${activeTheme.swatch} ${
              isLightTheme
                ? 'border-slate-300 text-[#1f1b24] font-mono'
                : 'border-slate-700/70 text-slate-100'
            }`}
          >
            {/* Subtle futuristic glow orbs */}
            {!isLightTheme && (
              <>
                <div className="pointer-events-none absolute -left-16 -top-16 h-56 w-56 rounded-full bg-rose-500/15 blur-3xl" />
                <div className="pointer-events-none absolute -bottom-20 -right-16 h-56 w-56 rounded-full bg-emerald-400/15 blur-3xl" />
              </>
            )}

            <div
              className={`relative space-y-5 rounded-2xl border p-6 backdrop-blur-md ${
                isLightTheme
                  ? 'border-[#1f1b24]/15 bg-[#fffcf7]/90'
                  : 'border-white/10 bg-slate-950/45'
              }`}
            >
              {/* Top Tag & Student Name */}
              <div>
                <p
                  className={`font-mono text-[11px] font-semibold uppercase tracking-[0.18em] ${
                    isLightTheme ? 'text-[#b84a39]' : 'text-rose-300'
                  }`}
                >
                  SFU Grade Card · {termLabel}
                </p>
                <h2 className="mt-1.5 text-3xl font-extrabold tracking-tight">
                  {activeMember?.displayName ?? 'SFU Student'}
                </h2>
              </div>

              {/* GPA Hero */}
              {showGpa && (
                <div
                  className={`flex flex-wrap items-center justify-between gap-4 rounded-2xl border px-5 py-4 ${
                    isLightTheme
                      ? 'border-[#b84a39]/20 bg-[#b84a39]/8'
                      : 'border-white/10 bg-white/5'
                  }`}
                >
                  <div>
                    <p
                      className={`font-mono text-[10px] font-semibold uppercase tracking-wider ${
                        isLightTheme ? 'text-[#6c6270]' : 'text-slate-400'
                      }`}
                    >
                      SFU 4.33 GPA
                    </p>
                    <p className="mt-0.5 font-mono text-4xl font-extrabold tracking-tight">
                      {gpaResult.gpa !== null ? gpaResult.gpa.toFixed(2) : '—'}
                    </p>
                  </div>
                  <div className="text-right">
                    <p
                      className={`text-sm font-bold ${
                        isLightTheme ? 'text-[#b84a39]' : 'text-amber-300'
                      }`}
                    >
                      {wrappedStats.standingLabel}
                    </p>
                    <p
                      className={`mt-0.5 font-mono text-xs ${
                        isLightTheme ? 'text-[#5b5260]' : 'text-slate-400'
                      }`}
                    >
                      {publicCourseRows.length} course
                      {publicCourseRows.length === 1 ? '' : 's'} ·{' '}
                      {gpaResult.totalUnits} units
                    </p>
                  </div>
                </div>
              )}

              {/* Academic Persona */}
              {showPersona && wrappedStats.persona.title && (
                <div
                  className={`flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-xs font-semibold ${
                    isLightTheme
                      ? 'bg-[#1f1b24]/6 text-[#1f1b24]'
                      : 'bg-white/6 text-slate-200'
                  }`}
                >
                  <Sparkles
                    className={`h-4 w-4 shrink-0 ${
                      isLightTheme ? 'text-[#b84a39]' : 'text-amber-300'
                    }`}
                  />
                  <span>
                    {wrappedStats.persona.badge
                      ? `${wrappedStats.persona.badge} `
                      : ''}
                    {wrappedStats.persona.title}
                  </span>
                </div>
              )}

              {/* Courses List */}
              <div
                className={`space-y-3 border-t pt-4 ${
                  isLightTheme ? 'border-[#1f1b24]/15' : 'border-white/10'
                }`}
              >
                {publicCourseRows.length === 0 ? (
                  <p
                    className={`py-4 text-center text-xs ${
                      isLightTheme ? 'text-[#6c6270]' : 'text-slate-400'
                    }`}
                  >
                    No public courses to display yet. Add courses in My Grades
                    (or check that they aren&apos;t set to Private).
                  </p>
                ) : (
                  publicCourseRows.map((row) => {
                    const pct = row.standing.currentPercentage;
                    const gradeText =
                      showPercentages && pct !== null
                        ? `${row.standing.letterGrade ?? ''} · ${pct.toFixed(1)}%`
                        : (row.standing.letterGrade ?? 'In Progress');

                    return (
                      <div key={`${row.code}-${row.term}`} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold">
                              {row.code}
                            </p>
                            <p
                              className={`truncate text-[11px] ${
                                isLightTheme
                                  ? 'text-[#6c6270]'
                                  : 'text-slate-400'
                              }`}
                            >
                              {row.title} · {row.units}u
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-lg px-2.5 py-1 font-mono text-xs font-bold ${
                              isLightTheme
                                ? 'bg-[#b84a39]/12 text-[#8f3325]'
                                : 'bg-rose-500/20 text-rose-200'
                            }`}
                          >
                            {gradeText}
                          </span>
                        </div>
                        {showProgressBars && (
                          <div
                            className={`h-1.5 w-full overflow-hidden rounded-full ${
                              isLightTheme ? 'bg-[#1f1b24]/10' : 'bg-white/10'
                            }`}
                          >
                            <div
                              className={`h-full rounded-full transition-all ${
                                isLightTheme
                                  ? 'bg-[#b84a39]'
                                  : theme === 'aurora'
                                    ? 'bg-emerald-400'
                                    : 'bg-rose-500'
                              }`}
                              style={{
                                width: `${Math.max(0, Math.min(100, pct ?? 0))}%`,
                              }}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Card Footer */}
              <div
                className={`flex items-center justify-between pt-2 font-mono text-[10px] ${
                  isLightTheme ? 'text-[#7c7380]' : 'text-slate-500'
                }`}
              >
                <span>SFU Grade Tracker · 4.33 Scale</span>
                <span>{new Date().toLocaleDateString()}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Customization & Export Controls */}
        <div className="space-y-5 lg:col-span-5">
          {/* Theme Picker */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Card Theme
            </h3>
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              {THEME_IDS.map((id) => {
                const t = SHARE_CARD_THEMES[id];
                const selected = theme === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTheme(id)}
                    className={`flex flex-col items-start rounded-xl border p-3 text-left transition ${
                      selected
                        ? 'border-rose-500 bg-rose-600/15'
                        : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                    }`}
                  >
                    <div
                      className={`mb-2 h-4 w-full rounded-md bg-gradient-to-r ${t.swatch} border border-white/10`}
                    />
                    <span className="text-xs font-semibold text-slate-100">
                      {t.name}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {t.subtitle}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Term & Display Toggles */}
          <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                Term Scope
              </label>
              <select
                value={effectiveTerm}
                onChange={(e) => setSelectedTerm(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-rose-500 focus:outline-none"
              >
                <option value="ALL">All Terms</option>
                {availableTerms.map((term) => (
                  <option key={term} value={term}>
                    {term}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2 pt-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Display Options
              </p>
              {[
                {
                  label: 'Show exact percentages',
                  value: showPercentages,
                  toggle: () => setShowPercentages((v) => !v),
                },
                {
                  label: 'Show SFU 4.33 GPA hero',
                  value: showGpa,
                  toggle: () => setShowGpa((v) => !v),
                },
                {
                  label: 'Show Academic Persona badge',
                  value: showPersona,
                  toggle: () => setShowPersona((v) => !v),
                },
                {
                  label: 'Show course standing bars',
                  value: showProgressBars,
                  toggle: () => setShowProgressBars((v) => !v),
                },
              ].map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={opt.toggle}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5 text-xs text-slate-200 transition hover:border-slate-700"
                >
                  <span>{opt.label}</span>
                  {opt.value ? (
                    <span className="inline-flex items-center gap-1 text-emerald-400">
                      <Eye className="h-3.5 w-3.5" />
                      <span>Shown</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-slate-500">
                      <EyeOff className="h-3.5 w-3.5" />
                      <span>Hidden</span>
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* Export Actions */}
          <div className="space-y-2.5 rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
            <button
              type="button"
              onClick={handleDownloadPng}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 text-xs font-semibold text-white shadow-lg shadow-rose-600/20 transition hover:bg-rose-500"
            >
              {copiedAction === 'png' ? (
                <>
                  <Check className="h-4 w-4" />
                  <span>PNG Poster Downloaded!</span>
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" />
                  <span>Download High-Res PNG Poster</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleCopyShareLink()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-950/35 px-4 py-2.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/15"
            >
              {copiedAction === 'link' ? (
                <>
                  <Check className="h-4 w-4 text-emerald-400" />
                  <span>Interactive Share Link Copied!</span>
                </>
              ) : (
                <>
                  <Link2 className="h-4 w-4 text-emerald-400" />
                  <span>Copy Interactive Share Link (?share=...)</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleCopyText()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-800"
            >
              {copiedAction === 'text' ? (
                <>
                  <Check className="h-4 w-4 text-emerald-400" />
                  <span>Text Card Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4 text-slate-400" />
                  <span>Copy Text Card (Discord / iMessage)</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

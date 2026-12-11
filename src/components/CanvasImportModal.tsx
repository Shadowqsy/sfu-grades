import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
  CloudDownload,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';
import type {
  ComponentScore,
  CourseTemplate,
  RoomSnapshot,
} from '../../shared/types';
import type { CanvasStatusResponse } from '../../shared/canvasTypes';
import { buildCanvasPastePreview } from '../lib/canvasPasteParser';

export interface CanvasImportModalProps {
  isOpen: boolean;
  snapshot: RoomSnapshot;
  activeMemberId: string;
  serverOnline: boolean;
  onClose: () => void;
  onImportPastedScores: (
    courseId: string,
    scores: Record<string, ComponentScore | null>,
    matchedCount: number,
  ) => Promise<void>;
  onPullWithToken: (token: string) => Promise<void>;
  onPullLocalScraper: (refresh: boolean) => Promise<void>;
}

type ImportTab = 'paste' | 'token' | 'scraper';

export function CanvasImportModal({
  isOpen,
  snapshot,
  activeMemberId,
  serverOnline,
  onClose,
  onImportPastedScores,
  onPullWithToken,
  onPullLocalScraper,
}: CanvasImportModalProps) {
  const [activeTab, setActiveTab] = useState<ImportTab>('paste');
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [pasteText, setPasteText] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localStatus, setLocalStatus] = useState<CanvasStatusResponse | null>(
    null,
  );

  // Check if local All Classes ANTI scraper is available on this machine
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setError(null);

    if (!selectedCourseId && snapshot.courses.length > 0) {
      const enrolledCourseId = snapshot.enrollments.find(
        (e) => e.memberId === activeMemberId,
      )?.courseTemplateId;
      setSelectedCourseId(enrolledCourseId ?? snapshot.courses[0].id);
    }

    let cancelled = false;
    fetch('/api/canvas/status', { signal: AbortSignal.timeout(2000) })
      .then((res) => (res.ok ? (res.json() as Promise<CanvasStatusResponse>) : null))
      .then((data) => {
        if (!cancelled) {
          setLocalStatus(data);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLocalStatus(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, snapshot.courses, snapshot.enrollments, activeMemberId, selectedCourseId]);

  const selectedCourse: CourseTemplate | null = useMemo(
    () => snapshot.courses.find((c) => c.id === selectedCourseId) ?? null,
    [snapshot.courses, selectedCourseId],
  );

  const existingScores = useMemo(() => {
    if (!selectedCourse) {
      return {};
    }
    const enrollment = snapshot.enrollments.find(
      (e) =>
        e.memberId === activeMemberId &&
        e.courseTemplateId === selectedCourse.id,
    );
    return enrollment?.scores ?? {};
  }, [snapshot.enrollments, activeMemberId, selectedCourse]);

  const pastePreview = useMemo(() => {
    if (!selectedCourse || !pasteText.trim()) {
      return null;
    }
    return buildCanvasPastePreview(selectedCourse, pasteText, existingScores);
  }, [selectedCourse, pasteText, existingScores]);

  if (!isOpen) {
    return null;
  }

  const handleConfirmPaste = async () => {
    if (!selectedCourse || !pastePreview || pastePreview.matched.length === 0) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onImportPastedScores(
        selectedCourse.id,
        pastePreview.scores,
        pastePreview.matched.length,
      );
      setPasteText('');
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to import pasted grades.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmToken = async () => {
    if (!token.trim()) {
      setError('Please paste your SFU Canvas personal access token.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onPullWithToken(token.trim());
      setToken('');
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to pull grades with Canvas token.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmLocalScraper = async (refresh: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await onPullLocalScraper(refresh);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to pull from local Canvas scraper.',
      );
    } finally {
      setBusy(false);
    }
  };

  const showLocalScraperTab = Boolean(localStatus?.available);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onClose();
        }
      }}
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-800 bg-slate-900/95 px-6 py-4 backdrop-blur">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <CloudDownload className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-slate-100">
                Import Grades from SFU Canvas
              </h2>
              <p className="text-xs text-slate-400">
                Works for anyone — paste your Canvas Grades page or use your own
                Canvas token.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close Canvas import modal"
            className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="border-b border-slate-800 px-6 pt-3">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                setActiveTab('paste');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-t-xl border-b-2 px-3.5 py-2.5 text-xs font-semibold transition ${
                activeTab === 'paste'
                  ? 'border-emerald-400 text-emerald-300'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              <span>Paste Canvas Grades</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('token');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-t-xl border-b-2 px-3.5 py-2.5 text-xs font-semibold transition ${
                activeTab === 'token'
                  ? 'border-emerald-400 text-emerald-300'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Canvas API Token</span>
            </button>

            {showLocalScraperTab && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab('scraper');
                  setError(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-t-xl border-b-2 px-3.5 py-2.5 text-xs font-semibold transition ${
                  activeTab === 'scraper'
                    ? 'border-emerald-400 text-emerald-300'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Terminal className="h-3.5 w-3.5" />
                <span>Local Scraper</span>
              </button>
            )}
          </div>
        </div>

        <div className="space-y-5 p-6">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-950/40 px-4 py-3 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {/* TAB 1: PASTE CANVAS GRADES (WORKS FOR EVERYONE, 100% CLIENT-SIDE) */}
          {activeTab === 'paste' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-xs text-slate-300">
                <p className="font-semibold text-slate-100">
                  How to copy your grades (works in any browser, no script needed):
                </p>
                <ol className="mt-1.5 list-inside list-decimal space-y-1 text-slate-400">
                  <li>
                    Open your course&apos;s{' '}
                    <span className="font-medium text-slate-200">Grades</span>{' '}
                    page on{' '}
                    <span className="font-mono text-emerald-300">
                      canvas.sfu.ca
                    </span>
                    .
                  </li>
                  <li>
                    Press{' '}
                    <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-200">
                      Cmd+A
                    </kbd>{' '}
                    then{' '}
                    <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-200">
                      Cmd+C
                    </kbd>{' '}
                    (or highlight the grades table and copy).
                  </li>
                  <li>Pick the course below and paste it in — we&apos;ll auto-match your components.</li>
                </ol>
              </div>

              {snapshot.courses.length === 0 ? (
                <div className="rounded-xl border border-amber-500/30 bg-amber-950/30 p-4 text-xs text-amber-200">
                  Add a course template first (e.g., from{' '}
                  <span className="font-semibold">Course Library</span> or{' '}
                  <span className="font-semibold">Add Course</span>) so we know
                  which components to match your Canvas scores into.
                </div>
              ) : (
                <>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-300">
                      Target Course
                    </label>
                    <select
                      value={selectedCourseId}
                      onChange={(e) => setSelectedCourseId(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 focus:border-emerald-400 focus:outline-none"
                    >
                      {snapshot.courses.map((course) => (
                        <option key={course.id} value={course.id}>
                          {course.code} — {course.title} ({course.term})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-300">
                      Paste Canvas Grades Page Here
                    </label>
                    <textarea
                      rows={6}
                      value={pasteText}
                      onChange={(e) => setPasteText(e.target.value)}
                      placeholder={`Paste copied text from Canvas Grades, e.g.:\nMidterm 1\tOct 7\t26.5 / 30\nLab 1\tSep 15\t1 / 1\nAssignment 01\tSep 18\t17 / 25`}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
                    />
                  </div>

                  {pastePreview && (
                    <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-200">
                          Match Preview ({pastePreview.matched.length}{' '}
                          component{pastePreview.matched.length === 1 ? '' : 's'}{' '}
                          matched)
                        </span>
                        <span className="text-slate-400">
                          {pastePreview.parsedItems.length} graded item
                          {pastePreview.parsedItems.length === 1 ? '' : 's'} found
                        </span>
                      </div>

                      {pastePreview.matched.length === 0 ? (
                        <p className="text-xs text-amber-300">
                          No pasted items matched this course&apos;s component
                          names yet. Double-check you selected the right course.
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {pastePreview.matched.map((m) => (
                            <div
                              key={m.componentId}
                              className="flex items-center justify-between rounded-lg border border-emerald-500/20 bg-emerald-950/25 px-3 py-2 text-xs"
                            >
                              <div className="flex items-center gap-2">
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                                <span className="font-semibold text-slate-100">
                                  {m.componentName}
                                </span>
                              </div>
                              <span className="font-mono text-emerald-300">
                                {m.items.length === 1
                                  ? `${m.items[0].earned} / ${m.items[0].total}`
                                  : `${m.items.length} items`}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {pastePreview.unmatched.length > 0 && (
                        <p className="text-[11px] text-slate-500">
                          Skipped {pastePreview.unmatched.length} unmatched item
                          {pastePreview.unmatched.length === 1 ? '' : 's'}:{' '}
                          {pastePreview.unmatched
                            .slice(0, 4)
                            .map((u) => u.title)
                            .join(', ')}
                          {pastePreview.unmatched.length > 4 ? '…' : ''}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="flex justify-end gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={onClose}
                      disabled={busy}
                      className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-300 transition hover:bg-slate-800"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={
                        busy ||
                        !pastePreview ||
                        pastePreview.matched.length === 0
                      }
                      onClick={() => void handleConfirmPaste()}
                      className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <CloudDownload className="h-3.5 w-3.5" />
                      <span>
                        {busy
                          ? 'Importing...'
                          : `Import ${pastePreview?.matched.length ?? 0} Component${(pastePreview?.matched.length ?? 0) === 1 ? '' : 's'}`}
                      </span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 2: CANVAS PERSONAL ACCESS TOKEN */}
          {activeTab === 'token' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-xs text-slate-300">
                <p className="font-semibold text-slate-100">
                  Pull all your active SFU Canvas courses at once:
                </p>
                <ol className="mt-1.5 list-inside list-decimal space-y-1 text-slate-400">
                  <li>
                    Go to{' '}
                    <span className="font-mono text-emerald-300">
                      canvas.sfu.ca
                    </span>{' '}
                    → <span className="text-slate-200">Account</span> →{' '}
                    <span className="text-slate-200">Settings</span>.
                  </li>
                  <li>
                    Scroll to <span className="text-slate-200">Approved Integrations</span> and click{' '}
                    <span className="text-slate-200">+ New Access Token</span>.
                  </li>
                  <li>Paste the token below — we fetch your grades and immediately discard the token.</li>
                </ol>
              </div>

              <div className="flex items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-950/20 px-3.5 py-2.5 text-xs text-emerald-200">
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
                <span>
                  Your token is never saved to disk, localStorage, or the database.
                </span>
              </div>

              {!serverOnline && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-950/30 p-3.5 text-xs text-amber-200">
                  Direct Canvas API token pull requires the Express server
                  running (<code className="font-mono">npm run dev</code>) to
                  proxy requests past Canvas CORS. Use the{' '}
                  <span className="font-semibold">Paste Canvas Grades</span> tab
                  if you&apos;re running without a server!
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  SFU Canvas Personal Access Token
                </label>
                <input
                  type="password"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Paste your Canvas access token..."
                  autoComplete="off"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={busy}
                  className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-300 transition hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy || !serverOnline || !token.trim()}
                  onClick={() => void handleConfirmToken()}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <CloudDownload className="h-3.5 w-3.5" />
                  <span>
                    {busy ? 'Pulling from Canvas...' : 'Pull All Courses'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 3: LOCAL ALL CLASSES ANTI SCRAPER (ONLY SHOWN WHEN DETECTED) */}
          {activeTab === 'scraper' && showLocalScraperTab && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-300">
                <p className="font-semibold text-slate-100">
                  Desktop/All Classes ANTI Scraper Detected
                </p>
                <p className="mt-1 text-slate-400">
                  Source:{' '}
                  <span className="font-mono text-slate-300">
                    {localStatus?.sourceDir}
                  </span>
                </p>
                {localStatus?.lastSyncedAt && (
                  <p className="mt-1 text-slate-400">
                    Last scraped:{' '}
                    <span className="text-emerald-300">
                      {new Date(localStatus.lastSyncedAt).toLocaleString()}
                    </span>
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={busy || !localStatus?.hasCachedGrades}
                  onClick={() => void handleConfirmLocalScraper(false)}
                  className="flex flex-col items-start gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-950/30 p-4 text-left transition hover:bg-emerald-500/15 disabled:opacity-50"
                >
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-200">
                    <CloudDownload className="h-4 w-4 text-emerald-400" />
                    <span>Pull Latest Cached Grades</span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Instant (&lt;1s) — imports your latest scraped Canvas,
                    CourSys &amp; Crowdmark breakdown.
                  </p>
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmLocalScraper(true)}
                  className="flex flex-col items-start gap-1.5 rounded-xl border border-slate-700 bg-slate-950/70 p-4 text-left transition hover:border-emerald-500/40 hover:bg-slate-800/70 disabled:opacity-50"
                >
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                    <RefreshCw
                      className={`h-4 w-4 text-emerald-400 ${busy ? 'animate-spin' : ''}`}
                    />
                    <span>Live Re-Scrape Canvas</span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Runs <code className="font-mono">scrape_materials.py</code>{' '}
                    live, then imports fresh scores.
                  </p>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

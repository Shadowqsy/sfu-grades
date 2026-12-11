import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  EyeOff,
  Globe,
  Lock,
  Share2,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import type { RoomSnapshot } from '../../shared/types';
import {
  ShareCodecError,
  decodeSharePayload,
  encodeSharePayload,
} from '../lib/shareCodec';

export function extractShareCode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }

  try {
    const url = new URL(trimmed);
    const param = url.searchParams.get('share');
    if (param) {
      return param.trim();
    }
  } catch {
    // Input is not a full URL; check query fragments or raw code next
  }

  const queryMatch = trimmed.match(/(?:^|[?&#])share=([^&#\s]+)/);
  if (queryMatch?.[1]) {
    try {
      return decodeURIComponent(queryMatch[1]).trim();
    } catch {
      return queryMatch[1].trim();
    }
  }

  return trimmed;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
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

export interface ShareModalProps {
  isOpen: boolean;
  snapshot: RoomSnapshot;
  activeMemberId: string;
  onClose: () => void;
  onImportSnapshot: (incoming: RoomSnapshot) => Promise<void> | void;
}

export function ShareModal({
  isOpen,
  snapshot,
  activeMemberId,
  onClose,
  onImportSnapshot,
}: ShareModalProps) {
  const [exportScope, setExportScope] = useState<'self' | 'room'>('self');
  const [copiedField, setCopiedField] = useState<'link' | 'code' | null>(null);
  const [importInput, setImportInput] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const activeMember = useMemo(
    () => snapshot.members.find((m) => m.id === activeMemberId) ?? null,
    [snapshot.members, activeMemberId],
  );

  const privacyBreakdown = useMemo(() => {
    const courseById = new Map(snapshot.courses.map((c) => [c.id, c]));
    const scopedEnrollments =
      exportScope === 'self'
        ? snapshot.enrollments.filter((e) => e.memberId === activeMemberId)
        : snapshot.enrollments;

    const componentsCodes: string[] = [];
    const finalOnlyCodes: string[] = [];
    const privateCodes: string[] = [];

    for (const enrollment of scopedEnrollments) {
      const code =
        courseById.get(enrollment.courseTemplateId)?.code ?? 'Course';
      if (enrollment.visibility === 'private') {
        privateCodes.push(code);
      } else if (enrollment.visibility === 'final_only') {
        finalOnlyCodes.push(code);
      } else {
        componentsCodes.push(code);
      }
    }

    return {
      total: scopedEnrollments.length,
      componentsCodes,
      finalOnlyCodes,
      privateCodes,
    };
  }, [snapshot, exportScope, activeMemberId]);

  const { shareCode, shareLink, encodeError } = useMemo(() => {
    try {
      const ownerId =
        exportScope === 'self'
          ? (activeMember?.id ?? activeMemberId)
          : undefined;
      const code = encodeSharePayload(snapshot, ownerId);
      const base =
        typeof window !== 'undefined'
          ? `${window.location.origin}${window.location.pathname}`
          : '';
      return {
        shareCode: code,
        shareLink: `${base}?share=${code}`,
        encodeError: null,
      };
    } catch (err) {
      return {
        shareCode: '',
        shareLink: '',
        encodeError:
          err instanceof Error ? err.message : 'Unable to encode share payload',
      };
    }
  }, [snapshot, exportScope, activeMember, activeMemberId]);

  const decodedPreview = useMemo(() => {
    const extracted = extractShareCode(importInput);
    if (!extracted) {
      return { snapshot: null, error: null };
    }
    try {
      const decoded = decodeSharePayload(extracted);
      return { snapshot: decoded, error: null };
    } catch (err) {
      return {
        snapshot: null,
        error:
          err instanceof ShareCodecError
            ? err.message
            : 'Invalid share code or link',
      };
    }
  }, [importInput]);

  if (!isOpen) {
    return null;
  }

  const handleCopy = async (field: 'link' | 'code', value: string) => {
    if (!value) {
      return;
    }
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopiedField(field);
      window.setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 2000);
    }
  };

  const handleImport = async () => {
    if (!decodedPreview.snapshot) {
      setImportError(
        decodedPreview.error ?? 'Paste a valid share link or code first.',
      );
      return;
    }

    setImporting(true);
    setImportError(null);
    setImportSuccess(null);

    try {
      const importedNames = decodedPreview.snapshot.members
        .map((m) => m.displayName)
        .join(', ');
      await onImportSnapshot(decodedPreview.snapshot);
      setImportInput('');
      setImportSuccess(
        importedNames
          ? `Merged grades from ${importedNames} into your local room.`
          : 'Merged friend snapshot into your local room.',
      );
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Failed to import share payload',
      );
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-800 bg-slate-900/95 px-6 py-4 backdrop-blur">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-600/20 text-rose-400">
              <Share2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-slate-100">
                Share & Import Grades
              </h2>
              <p className="text-xs text-slate-400">
                Local Mode · No backend needed · Privacy enforced on export
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share modal"
            className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-6 p-6">
          {/* Export Section */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  1. Share Your Grades With Friends
                </h3>
                <p className="text-xs text-slate-400">
                  Send this link or code to a friend so they can compare with
                  you.
                </p>
              </div>

              <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1">
                <button
                  type="button"
                  onClick={() => setExportScope('self')}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    exportScope === 'self'
                      ? 'bg-rose-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>My Profile ({activeMember?.displayName ?? 'Me'})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setExportScope('room')}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    exportScope === 'room'
                      ? 'bg-rose-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Users className="h-3.5 w-3.5" />
                  <span>Entire Room</span>
                </button>
              </div>
            </div>

            {/* Privacy Protection Notice */}
            <div className="rounded-xl border border-emerald-500/20 bg-emerald-950/20 p-4">
              <div className="flex items-start gap-3">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                <div className="space-y-2 text-xs">
                  <p className="font-medium text-emerald-200">
                    Privacy Guarantee on Export
                  </p>
                  <p className="text-slate-300">
                    Your share payload is automatically sanitized before
                    encoding: <span className="font-medium text-white">Private</span>{' '}
                    courses are completely stripped out, and{' '}
                    <span className="font-medium text-white">
                      Final grade only
                    </span>{' '}
                    courses keep only your overall percentage &amp; letter grade
                    with raw component scores removed.
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <span className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900/80 px-2 py-0.5 text-[11px] text-slate-300">
                      <Globe className="h-3 w-3 text-emerald-400" />
                      {privacyBreakdown.componentsCodes.length} full component
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900/80 px-2 py-0.5 text-[11px] text-amber-300">
                      <EyeOff className="h-3 w-3 text-amber-400" />
                      {privacyBreakdown.finalOnlyCodes.length} final-only
                      {privacyBreakdown.finalOnlyCodes.length > 0 &&
                        ` (${privacyBreakdown.finalOnlyCodes.join(', ')})`}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900/80 px-2 py-0.5 text-[11px] text-rose-300">
                      <Lock className="h-3 w-3 text-rose-400" />
                      {privacyBreakdown.privateCodes.length} private omitted
                      {privacyBreakdown.privateCodes.length > 0 &&
                        ` (${privacyBreakdown.privateCodes.join(', ')})`}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {encodeError ? (
              <div className="rounded-xl border border-rose-500/30 bg-rose-950/30 px-4 py-3 text-xs text-rose-300">
                {encodeError}
              </div>
            ) : (
              <div className="space-y-3">
                {/* Share Link */}
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Share Link
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      readOnly
                      value={shareLink}
                      onFocus={(e) => e.target.select()}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-300 focus:border-rose-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleCopy('link', shareLink)}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-500"
                    >
                      {copiedField === 'link' ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy Link
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Share Code */}
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Share Code
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      readOnly
                      value={shareCode}
                      onFocus={(e) => e.target.select()}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-300 focus:border-rose-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleCopy('code', shareCode)}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-100 transition hover:bg-slate-700"
                    >
                      {copiedField === 'code' ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy Code
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>

          <hr className="border-slate-800" />

          {/* Import Section */}
          <section className="space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                2. Import a Friend&apos;s Share Link or Code
              </h3>
              <p className="text-xs text-slate-400">
                Merges their visible courses and scores into your room without
                overwriting your own grades.
              </p>
            </div>

            <textarea
              rows={3}
              value={importInput}
              onChange={(e) => {
                setImportInput(e.target.value);
                setImportError(null);
                setImportSuccess(null);
              }}
              placeholder="Paste a ?share=... URL or raw Share Code from a friend..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-rose-500 focus:outline-none"
            />

            {importInput.trim() && decodedPreview.error && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{decodedPreview.error}</span>
              </div>
            )}

            {decodedPreview.snapshot && (
              <div className="rounded-xl border border-sky-500/30 bg-sky-950/20 px-4 py-3 text-xs text-sky-200">
                <p className="font-semibold">
                  Ready to merge:{' '}
                  {decodedPreview.snapshot.members
                    .map((m) => m.displayName)
                    .join(', ') || 'Friend snapshot'}
                </p>
                <p className="mt-0.5 text-sky-300/80">
                  {decodedPreview.snapshot.courses.length} course(s) ·{' '}
                  {decodedPreview.snapshot.enrollments.length} shared
                  enrollment(s)
                </p>
              </div>
            )}

            {importError && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{importError}</span>
              </div>
            )}

            {importSuccess && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-950/30 px-3.5 py-2.5 text-xs text-emerald-300">
                <Check className="h-4 w-4 shrink-0" />
                <span>{importSuccess}</span>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
              >
                Done
              </button>
              <button
                type="button"
                onClick={handleImport}
                disabled={importing || !decodedPreview.snapshot}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                {importing ? 'Importing...' : 'Import & Merge Friend'}
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

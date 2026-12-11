import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calculator,
  Check,
  Edit3,
  EyeOff,
  FlaskConical,
  Globe,
  Layers,
  Lock,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AnyGrade,
  ComponentDefinition,
  ComponentScore,
  CourseTemplate,
  Enrollment,
  SubItemScore,
  Visibility,
} from '../../shared/types';
import {
  CUTOFF_PRESETS,
  LETTER_GRADE_ORDER,
  SFU_GPA_POINTS,
  SPECIAL_GRADES,
  computeComponentPercentage,
  computeCourseStanding,
  getPresetCutoffs,
  neededForTarget,
} from '../../shared/sfuGrading';

export interface EnrollmentUpdatePayload {
  mode: 'components' | 'direct_grade';
  directGrade?: AnyGrade | null;
  directPercentage?: number | null;
  scores: Record<string, ComponentScore | null>;
  visibility: Visibility;
}

export interface ComponentEditorProps {
  course: CourseTemplate;
  enrollment: Enrollment;
  onSaveEnrollment: (updates: EnrollmentUpdatePayload) => Promise<void> | void;
  onEditCourse?: (course: CourseTemplate) => void;
  onDropCourse?: (enrollmentId: string) => Promise<void> | void;
  onBack?: () => void;
  saving?: boolean;
}

interface DraftState {
  mode: 'components' | 'direct_grade';
  directGrade: AnyGrade | undefined;
  directPercentage: number | undefined;
  scores: Record<string, ComponentScore | null>;
  visibility: Visibility;
}

const SPECIAL_GRADE_META: Record<
  (typeof SPECIAL_GRADES)[number],
  { label: string; note: string }
> = {
  P: { label: 'Pass', note: 'Excluded from GPA' },
  CR: { label: 'Credit', note: 'Excluded from GPA' },
  W: { label: 'Withdrawal', note: 'Excluded from GPA' },
  AU: { label: 'Audit', note: 'Excluded from GPA' },
  N: { label: 'Incomplete / Did Not Write', note: '0.00 GPA' },
  FD: { label: 'Academic Dishonesty', note: '0.00 GPA' },
};

const VISIBILITY_OPTIONS: Array<{
  value: Visibility;
  label: string;
  description: string;
}> = [
  {
    value: 'components',
    label: 'Share components',
    description: 'Friends see individual component scores & overall grade',
  },
  {
    value: 'final_only',
    label: 'Share final grade only',
    description: 'Friends see overall % & letter grade, scores hidden',
  },
  {
    value: 'private',
    label: 'Private',
    description: 'Completely hidden from friends',
  },
];

function createSubItemId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `sub-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function cloneScores(
  scores: Record<string, ComponentScore | null> | undefined,
): Record<string, ComponentScore | null> {
  const result: Record<string, ComponentScore | null> = {};
  if (!scores) {
    return result;
  }
  for (const [k, v] of Object.entries(scores)) {
    if (v === null) {
      result[k] = null;
    } else if ('items' in v) {
      result[k] = { items: v.items.map((item) => ({ ...item })) };
    } else {
      result[k] = { earned: v.earned, total: v.total };
    }
  }
  return result;
}

function toEnrollmentUpdatePayload(
  target: DraftState,
): EnrollmentUpdatePayload {
  return {
    mode: target.mode,
    directGrade: target.directGrade ?? null,
    directPercentage: target.directPercentage ?? null,
    scores: cloneScores(target.scores),
    visibility: target.visibility,
  };
}

function enrollmentToDraft(enrollment: Enrollment): DraftState {
  return {
    mode: enrollment.mode,
    directGrade: enrollment.directGrade,
    directPercentage: enrollment.directPercentage,
    scores: cloneScores(enrollment.scores),
    visibility: enrollment.visibility,
  };
}

function cloneDraft(draft: DraftState): DraftState {
  return {
    mode: draft.mode,
    directGrade: draft.directGrade,
    directPercentage: draft.directPercentage,
    scores: cloneScores(draft.scores),
    visibility: draft.visibility,
  };
}

function getDroppedSubItemIds(
  items: SubItemScore[],
  dropLowest?: number,
): Set<string> {
  const dropped = new Set<string>();
  const drop =
    dropLowest !== undefined && Number.isFinite(dropLowest) && dropLowest > 0
      ? Math.floor(dropLowest)
      : 0;
  if (drop <= 0) {
    return dropped;
  }

  const validItems = items.filter(
    (item) =>
      Number.isFinite(item.earned) &&
      Number.isFinite(item.total) &&
      item.total > 0,
  );
  if (validItems.length <= drop) {
    return dropped;
  }

  const sorted = [...validItems].sort(
    (a, b) => a.earned / a.total - b.earned / b.total || a.total - b.total,
  );
  for (let i = 0; i < drop; i++) {
    dropped.add(sorted[i].id);
  }
  return dropped;
}

interface NumericInputProps {
  value: number | undefined;
  placeholder?: string;
  min?: number;
  max?: number;
  step?: number;
  ariaLabel?: string;
  className?: string;
  onValueChange: (val: number | undefined) => void;
}

function NumericInput({
  value,
  placeholder,
  min,
  max,
  step = 0.5,
  ariaLabel,
  className,
  onValueChange,
}: NumericInputProps) {
  const [text, setText] = useState(value !== undefined ? String(value) : '');
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setText(value !== undefined ? String(value) : '');
    }
  }, [value, focused]);

  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      value={text}
      placeholder={placeholder}
      aria-label={ariaLabel}
      className={className}
      onFocus={() => setFocused(true)}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        if (raw.trim() === '') {
          if (value !== undefined && min === undefined) {
            onValueChange(undefined);
          }
          return;
        }
        const parsed = Number(raw);
        if (!Number.isFinite(parsed)) {
          return;
        }
        if (min !== undefined && parsed < min) {
          return;
        }
        if (max !== undefined && parsed > max) {
          return;
        }
        onValueChange(parsed);
      }}
      onBlur={() => {
        setFocused(false);
        if (text.trim() === '') {
          if (value !== undefined) {
            onValueChange(undefined);
          }
          setText('');
          return;
        }
        let parsed = Number(text);
        if (!Number.isFinite(parsed)) {
          setText(value !== undefined ? String(value) : '');
          return;
        }
        if (min !== undefined && parsed < min) {
          parsed = min;
          onValueChange(parsed);
        } else if (max !== undefined && parsed > max) {
          parsed = max;
          onValueChange(parsed);
        }
        setText(String(parsed));
      }}
    />
  );
}

function formatPct(value: number | null, digits = 1): string {
  if (value === null || !Number.isFinite(value)) {
    return '—';
  }
  return `${value.toFixed(digits)}%`;
}

function gradeBadgeClasses(grade: AnyGrade | null): string {
  if (!grade) {
    return 'border-slate-700 bg-slate-800/80 text-slate-300';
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

export function ComponentEditor({
  course,
  enrollment,
  onSaveEnrollment,
  onEditCourse,
  onDropCourse,
  onBack,
  saving = false,
}: ComponentEditorProps) {
  const [draft, setDraft] = useState<DraftState>(() =>
    enrollmentToDraft(enrollment),
  );
  const [whatIfActive, setWhatIfActive] = useState(false);
  const [whatIfDraft, setWhatIfDraft] = useState<DraftState>(() =>
    enrollmentToDraft(enrollment),
  );
  const [singleEntryMode, setSingleEntryMode] = useState<
    Record<string, 'pts' | 'pct'>
  >(() => {
    const initial: Record<string, 'pts' | 'pct'> = {};
    for (const [compId, score] of Object.entries(enrollment.scores ?? {})) {
      if (score && !('items' in score) && score.total === 100) {
        initial[compId] = 'pct';
      }
    }
    return initial;
  });
  const [customTargetPct, setCustomTargetPct] = useState<number | undefined>(85);
  const [dirty, setDirty] = useState(false);
  const [localSaving, setLocalSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmDrop, setConfirmDrop] = useState(false);
  const [dropping, setDropping] = useState(false);

  const draftRef = useRef<DraftState>(draft);
  const editSeqRef = useRef(0);
  const savedSeqRef = useRef(0);
  const dispatchedSeqRef = useRef(0);
  const inFlightCountRef = useRef(0);
  const isDroppingRef = useRef(false);
  const mountedRef = useRef(true);
  const lastSyncedIdRef = useRef(enrollment.id);
  const lastSyncedUpdatedAtRef = useRef(enrollment.updatedAt);
  const lastSyncedStampRef = useRef(
    `${enrollment.id}::${enrollment.updatedAt}`,
  );
  const saveTargetRef = useRef<{
    enrollmentId: string;
    onSaveEnrollment: ComponentEditorProps['onSaveEnrollment'];
  }>({
    enrollmentId: enrollment.id,
    onSaveEnrollment,
  });
  const debounceTimerRef = useRef<number | null>(null);
  const savedToastTimerRef = useRef<number | null>(null);

  const flushPendingDraft = (
    targetCallback: ComponentEditorProps['onSaveEnrollment'],
  ) => {
    const hasPendingDebounce = debounceTimerRef.current !== null;
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    if (isDroppingRef.current) {
      return;
    }

    const hasUnsavedDraft =
      editSeqRef.current > savedSeqRef.current &&
      (inFlightCountRef.current === 0 ||
        editSeqRef.current > dispatchedSeqRef.current);

    if (!hasPendingDebounce && !hasUnsavedDraft) {
      return;
    }

    const payload = toEnrollmentUpdatePayload(draftRef.current);
    dispatchedSeqRef.current = Math.max(
      dispatchedSeqRef.current,
      editSeqRef.current,
    );
    try {
      void Promise.resolve(targetCallback(payload)).catch(() => {
        // Parent handles/surfaces errors when saving after unmount
      });
    } catch {
      // Ignore synchronous save failures during unmount flush
    }
  };

  useEffect(() => {
    const idChanged = enrollment.id !== lastSyncedIdRef.current;
    const stamp = `${enrollment.id}::${enrollment.updatedAt}`;
    if (idChanged || stamp !== lastSyncedStampRef.current) {
      if (!idChanged && enrollment.updatedAt < lastSyncedUpdatedAtRef.current) {
        return;
      }
      const prevSaveTarget = saveTargetRef.current;
      const prevEnrollmentId = lastSyncedIdRef.current;
      lastSyncedIdRef.current = enrollment.id;
      lastSyncedUpdatedAtRef.current = enrollment.updatedAt;
      lastSyncedStampRef.current = stamp;
      const fresh = enrollmentToDraft(enrollment);

      if (idChanged) {
        if (prevSaveTarget.enrollmentId === prevEnrollmentId) {
          flushPendingDraft(prevSaveTarget.onSaveEnrollment);
        } else if (debounceTimerRef.current !== null) {
          window.clearTimeout(debounceTimerRef.current);
          debounceTimerRef.current = null;
        }
        editSeqRef.current = 0;
        savedSeqRef.current = 0;
        dispatchedSeqRef.current = 0;
        inFlightCountRef.current = 0;
        isDroppingRef.current = false;
        draftRef.current = fresh;
        setDraft(fresh);
        setDirty(false);
        setLocalSaving(false);
        setDropping(false);
        setSaveError(null);
        setWhatIfActive(false);
        setWhatIfDraft(cloneDraft(fresh));
        setConfirmDrop(false);
        const nextEntryMode: Record<string, 'pts' | 'pct'> = {};
        for (const [compId, score] of Object.entries(enrollment.scores ?? {})) {
          if (score && !('items' in score) && score.total === 100) {
            nextEntryMode[compId] = 'pct';
          }
        }
        setSingleEntryMode(nextEntryMode);
        return;
      }

      const hasPendingLocalWork =
        editSeqRef.current > savedSeqRef.current ||
        debounceTimerRef.current !== null ||
        inFlightCountRef.current > 0;

      if (hasPendingLocalWork) {
        return;
      }

      draftRef.current = fresh;
      setDraft(fresh);
      setDirty(false);
      if (!whatIfActive) {
        setWhatIfDraft(cloneDraft(fresh));
      }
    }
  }, [enrollment, whatIfActive]);

  useEffect(() => {
    saveTargetRef.current = {
      enrollmentId: enrollment.id,
      onSaveEnrollment,
    };
  }, [enrollment.id, onSaveEnrollment]);

  const flushOnUnmountRef = useRef<() => void>(() => {});
  flushOnUnmountRef.current = () => {
    flushPendingDraft(saveTargetRef.current.onSaveEnrollment);
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      flushOnUnmountRef.current();
      if (savedToastTimerRef.current !== null) {
        window.clearTimeout(savedToastTimerRef.current);
      }
    };
  }, []);

  const activeDraft = whatIfActive ? whatIfDraft : draft;

  const persistDraft = async (
    target: DraftState,
    saveSeq = editSeqRef.current,
  ) => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const targetEnrollmentId = lastSyncedIdRef.current;
    inFlightCountRef.current += 1;
    dispatchedSeqRef.current = Math.max(dispatchedSeqRef.current, saveSeq);
    setLocalSaving(true);
    setSaveError(null);
    try {
      await onSaveEnrollment(toEnrollmentUpdatePayload(target));
      if (
        !mountedRef.current ||
        lastSyncedIdRef.current !== targetEnrollmentId
      ) {
        return;
      }
      savedSeqRef.current = Math.max(savedSeqRef.current, saveSeq);
      if (
        saveSeq === editSeqRef.current &&
        debounceTimerRef.current === null
      ) {
        setDirty(false);
        setJustSaved(true);
        if (savedToastTimerRef.current !== null) {
          window.clearTimeout(savedToastTimerRef.current);
        }
        savedToastTimerRef.current = window.setTimeout(() => {
          if (mountedRef.current) {
            setJustSaved(false);
          }
        }, 1800);
      }
    } catch (err) {
      if (lastSyncedIdRef.current === targetEnrollmentId) {
        if (dispatchedSeqRef.current === saveSeq) {
          dispatchedSeqRef.current = savedSeqRef.current;
        }
        if (mountedRef.current) {
          setSaveError(
            err instanceof Error ? err.message : 'Failed to save grades.',
          );
        }
      }
    } finally {
      if (lastSyncedIdRef.current === targetEnrollmentId) {
        inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
        if (mountedRef.current && inFlightCountRef.current === 0) {
          setLocalSaving(false);
        }
      }
    }
  };

  const updateNormalDraft = (
    updater: (prev: DraftState) => DraftState,
    saveMode: 'immediate' | 'debounced' = 'debounced',
  ) => {
    const next = updater(draftRef.current);
    editSeqRef.current += 1;
    const nextSeq = editSeqRef.current;
    draftRef.current = next;
    setDraft(next);
    setDirty(true);
    if (saveMode === 'immediate') {
      void persistDraft(next, nextSeq);
    } else {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        void persistDraft(draftRef.current, editSeqRef.current);
      }, 650);
    }
  };

  const updateActiveDraft = (
    updater: (prev: DraftState) => DraftState,
    saveMode: 'immediate' | 'debounced' = 'debounced',
  ) => {
    if (whatIfActive) {
      setWhatIfDraft((prev) => updater(prev));
      return;
    }
    updateNormalDraft(updater, saveMode);
  };

  const previewEnrollment: Enrollment = useMemo(
    () => ({
      ...enrollment,
      mode: activeDraft.mode,
      directGrade: activeDraft.directGrade,
      directPercentage: activeDraft.directPercentage,
      scores: activeDraft.scores,
      visibility: activeDraft.visibility,
    }),
    [enrollment, activeDraft],
  );

  const standing = useMemo(
    () => computeCourseStanding(course, previewEnrollment),
    [course, previewEnrollment],
  );

  const savedStanding = useMemo(
    () =>
      computeCourseStanding(course, {
        ...enrollment,
        mode: draft.mode,
        directGrade: draft.directGrade,
        directPercentage: draft.directPercentage,
        scores: draft.scores,
        visibility: draft.visibility,
      }),
    [course, enrollment, draft],
  );

  const cutoffs = useMemo(
    () => course.customCutoffs ?? getPresetCutoffs(course.cutoffPreset),
    [course.customCutoffs, course.cutoffPreset],
  );

  const targetRows = useMemo(() => {
    return LETTER_GRADE_ORDER.filter((g) => g !== 'F').map((grade) => ({
      grade,
      cutoff: cutoffs[grade],
      result: neededForTarget(course, previewEnrollment, cutoffs[grade]),
    }));
  }, [course, previewEnrollment, cutoffs]);

  const customTargetResult = useMemo(() => {
    if (customTargetPct === undefined || !Number.isFinite(customTargetPct)) {
      return null;
    }
    return neededForTarget(course, previewEnrollment, customTargetPct);
  }, [course, previewEnrollment, customTargetPct]);

  const handleToggleWhatIf = async () => {
    if (!whatIfActive) {
      if (
        debounceTimerRef.current !== null ||
        (editSeqRef.current > savedSeqRef.current &&
          inFlightCountRef.current === 0)
      ) {
        await persistDraft(draftRef.current, editSeqRef.current);
      }
      setWhatIfDraft(cloneDraft(draftRef.current));
      setWhatIfActive(true);
    } else {
      setWhatIfDraft(cloneDraft(draftRef.current));
      setWhatIfActive(false);
    }
  };

  const handleApplyWhatIf = async () => {
    const applied = cloneDraft(whatIfDraft);
    editSeqRef.current += 1;
    const appliedSeq = editSeqRef.current;
    draftRef.current = applied;
    setDraft(applied);
    setDirty(true);
    setWhatIfActive(false);
    await persistDraft(applied, appliedSeq);
  };

  const handleDiscardWhatIf = () => {
    setWhatIfDraft(cloneDraft(draftRef.current));
    setWhatIfActive(false);
  };

  const handleBackClick = async () => {
    if (
      !whatIfActive &&
      (debounceTimerRef.current !== null ||
        editSeqRef.current > savedSeqRef.current)
    ) {
      await persistDraft(draftRef.current, editSeqRef.current);
    }
    onBack?.();
  };

  const handleDropCourse = async () => {
    if (!onDropCourse || dropping) {
      return;
    }
    if (!confirmDrop) {
      setConfirmDrop(true);
      return;
    }
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    isDroppingRef.current = true;
    setDropping(true);
    setSaveError(null);
    try {
      await onDropCourse(enrollment.id);
    } catch (err) {
      isDroppingRef.current = false;
      if (mountedRef.current) {
        setConfirmDrop(false);
        setSaveError(
          err instanceof Error ? err.message : 'Failed to drop course.',
        );
      }
    } finally {
      if (mountedRef.current) {
        setDropping(false);
      }
    }
  };

  const setComponentSingleScore = (
    compId: string,
    earned: number,
    total: number,
    saveMode: 'immediate' | 'debounced' = 'debounced',
  ) => {
    updateActiveDraft(
      (prev) => ({
        ...prev,
        scores: {
          ...prev.scores,
          [compId]: { earned, total },
        },
      }),
      saveMode,
    );
  };

  const clearComponentScore = (compId: string) => {
    updateActiveDraft(
      (prev) => ({
        ...prev,
        scores: {
          ...prev.scores,
          [compId]: null,
        },
      }),
      'immediate',
    );
  };

  const switchToMultiItem = (comp: ComponentDefinition) => {
    const existing = activeDraft.scores[comp.id];
    if (existing && 'items' in existing) {
      return;
    }
    const seededItems: SubItemScore[] = existing
      ? [
          {
            id: createSubItemId(),
            label: `${comp.name} 1`,
            earned: existing.earned,
            total: existing.total,
          },
        ]
      : [
          {
            id: createSubItemId(),
            label: `${comp.name} 1`,
            earned: 10,
            total: 10,
          },
        ];

    updateActiveDraft(
      (prev) => ({
        ...prev,
        scores: {
          ...prev.scores,
          [comp.id]: { items: seededItems },
        },
      }),
      'immediate',
    );
  };

  const switchToSingleScore = (comp: ComponentDefinition) => {
    const existing = activeDraft.scores[comp.id];
    if (!existing || !('items' in existing)) {
      return;
    }
    const pct = computeComponentPercentage(existing, comp.dropLowest);
    const nextScore: ComponentScore | null =
      pct !== null ? { earned: Math.round(pct * 10) / 10, total: 100 } : null;

    setSingleEntryMode((prev) => ({ ...prev, [comp.id]: 'pct' }));
    updateActiveDraft(
      (prev) => ({
        ...prev,
        scores: {
          ...prev.scores,
          [comp.id]: nextScore,
        },
      }),
      'immediate',
    );
  };

  const addSubItem = (comp: ComponentDefinition) => {
    const existing = activeDraft.scores[comp.id];
    const items = existing && 'items' in existing ? existing.items : [];
    const lastTotal = items.length > 0 ? items[items.length - 1].total : 10;
    const nextItem: SubItemScore = {
      id: createSubItemId(),
      label: `${comp.name} ${items.length + 1}`,
      earned: lastTotal,
      total: lastTotal,
    };

    updateActiveDraft(
      (prev) => ({
        ...prev,
        scores: {
          ...prev.scores,
          [comp.id]: { items: [...items, nextItem] },
        },
      }),
      'immediate',
    );
  };

  const updateSubItem = (
    compId: string,
    itemId: string,
    patch: Partial<SubItemScore>,
    saveMode: 'immediate' | 'debounced' = 'debounced',
  ) => {
    updateActiveDraft(
      (prev) => {
        const existing = prev.scores[compId];
        if (!existing || !('items' in existing)) {
          return prev;
        }
        return {
          ...prev,
          scores: {
            ...prev.scores,
            [compId]: {
              items: existing.items.map((item) =>
                item.id === itemId ? { ...item, ...patch } : item,
              ),
            },
          },
        };
      },
      saveMode,
    );
  };

  const removeSubItem = (compId: string, itemId: string) => {
    updateActiveDraft(
      (prev) => {
        const existing = prev.scores[compId];
        if (!existing || !('items' in existing)) {
          return prev;
        }
        const remaining = existing.items.filter((item) => item.id !== itemId);
        return {
          ...prev,
          scores: {
            ...prev.scores,
            [compId]: remaining.length > 0 ? { items: remaining } : null,
          },
        };
      },
      'immediate',
    );
  };

  const isBusy = saving || localSaving || dropping;
  const presetLabel =
    CUTOFF_PRESETS[course.cutoffPreset as keyof typeof CUTOFF_PRESETS]?.label ??
    'Custom Cutoffs';
  const progressDenom =
    standing.totalConfiguredWeight > 0 ? standing.totalConfiguredWeight : 100;
  const completionPct = Math.min(
    100,
    Math.round((standing.completedWeight / progressDenom) * 100),
  );

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={() => void handleBackClick()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:border-slate-700 hover:bg-slate-800 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to My Grades
            </button>
          )}
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span className="rounded-md bg-slate-800 px-2 py-0.5 font-medium text-slate-300">
              {course.term || 'No Term'}
            </span>
            <span>·</span>
            <span>{course.units} units</span>
            <span>·</span>
            <span>{presetLabel}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleToggleWhatIf()}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
              whatIfActive
                ? 'border-violet-400 bg-violet-500/20 text-violet-200 shadow-lg shadow-violet-500/15'
                : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-violet-500/50 hover:text-violet-200'
            }`}
          >
            <FlaskConical className="h-3.5 w-3.5" />
            {whatIfActive ? 'What-If Simulator: ON' : 'What-If Simulator'}
          </button>

          {!whatIfActive && (
            <button
              type="button"
              onClick={() => void persistDraft(draftRef.current)}
              disabled={isBusy}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                dirty
                  ? 'bg-rose-600 text-white hover:bg-rose-500'
                  : 'border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              {isBusy ? (
                <>
                  <Save className="h-3.5 w-3.5 animate-pulse" />
                  Saving...
                </>
              ) : justSaved && !dirty ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  Saved
                </>
              ) : (
                <>
                  <Save className="h-3.5 w-3.5" />
                  {dirty ? 'Save Changes' : 'Saved'}
                </>
              )}
            </button>
          )}

          {onEditCourse && (
            <button
              type="button"
              onClick={() => onEditCourse(course)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 transition hover:bg-slate-800 hover:text-white"
            >
              <Edit3 className="h-3.5 w-3.5" />
              Edit Syllabus
            </button>
          )}

          {onDropCourse && (
            <button
              type="button"
              onClick={() => void handleDropCourse()}
              disabled={isBusy}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
                confirmDrop
                  ? 'bg-rose-600 text-white hover:bg-rose-500'
                  : 'border border-slate-800 bg-slate-900 text-slate-400 hover:border-rose-500/40 hover:text-rose-300'
              }`}
            >
              <Trash2 className="h-3.5 w-3.5" />
              {dropping
                ? 'Dropping...'
                : confirmDrop
                  ? 'Confirm Drop'
                  : 'Drop'}
            </button>
          )}
        </div>
      </div>

      {saveError && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-950/40 px-4 py-3 text-xs text-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{saveError}</span>
        </div>
      )}

      {/* What-If Simulator Banner */}
      {whatIfActive && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-violet-500/40 bg-violet-950/35 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/20 text-violet-300">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs font-semibold text-violet-100">
                What-If Simulator Active (Preview Only)
              </p>
              <p className="text-[11px] text-violet-300/80">
                Test hypothetical scores safely without saving. Saved standing:{' '}
                <span className="font-semibold text-white">
                  {formatPct(savedStanding.currentPercentage)} (
                  {savedStanding.letterGrade ?? '—'})
                </span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDiscardWhatIf}
              className="inline-flex items-center gap-1.5 rounded-xl border border-violet-500/30 bg-slate-900/70 px-3 py-1.5 text-xs font-medium text-violet-200 transition hover:bg-slate-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Discard &amp; Revert
            </button>
            <button
              type="button"
              onClick={() => void handleApplyWhatIf()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-violet-500"
            >
              <Check className="h-3.5 w-3.5" />
              Apply to Real Grades
            </button>
          </div>
        </div>
      )}

      {/* Hero Course Standing Card */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <span className="rounded-lg bg-rose-600/20 px-2.5 py-1 text-xs font-bold tracking-wide text-rose-300 ring-1 ring-rose-500/30">
                {course.code}
              </span>
              {whatIfActive && (
                <span className="rounded-full bg-violet-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-violet-300 ring-1 ring-violet-500/30">
                  Simulated Preview
                </span>
              )}
            </div>
            <h1 className="text-2xl font-bold text-slate-100">{course.title}</h1>

            {activeDraft.mode === 'components' && (
              <div className="max-w-md space-y-1.5 pt-2">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>
                    Graded Weight: {standing.completedWeight}% /{' '}
                    {standing.totalConfiguredWeight}%
                  </span>
                  <span>{completionPct}% completed</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-rose-600 to-rose-400 transition-all duration-300"
                    style={{ width: `${completionPct}%` }}
                  />
                </div>
                {standing.guaranteedMinimum !== null && (
                  <p className="text-[11px] text-slate-400">
                    Guaranteed floor (assuming 0% on remaining):{' '}
                    <span className="font-semibold text-slate-200">
                      {formatPct(standing.guaranteedMinimum)}
                    </span>
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-4">
            <div className="text-right">
              <div className="text-xs font-medium uppercase tracking-wider text-slate-400">
                {activeDraft.mode === 'direct_grade'
                  ? 'Final Standing'
                  : 'Current Standing'}
              </div>
              <div className="mt-1 text-3xl font-extrabold tracking-tight text-white">
                {standing.currentPercentage !== null
                  ? formatPct(standing.currentPercentage)
                  : standing.letterGrade ?? '—'}
              </div>
              <div className="mt-0.5 text-xs text-slate-400">
                {standing.gpaPoints !== null
                  ? `${standing.gpaPoints.toFixed(2)} SFU GPA`
                  : standing.letterGrade
                    ? 'Excluded from GPA'
                    : 'Enter scores below'}
              </div>
            </div>

            <div
              className={`flex h-16 w-16 flex-col items-center justify-center rounded-2xl border text-center ${gradeBadgeClasses(
                standing.letterGrade,
              )}`}
            >
              <span className="text-2xl font-black leading-none">
                {standing.letterGrade ?? '—'}
              </span>
            </div>
          </div>
        </div>

        {/* Mode & Visibility Controls */}
        <div className="mt-6 grid grid-cols-1 gap-4 border-t border-slate-800 pt-5 lg:grid-cols-2">
          {/* Entry Mode Toggle */}
          <div>
            <span className="mb-2 block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Grading Mode
            </span>
            <div className="inline-flex w-full rounded-xl border border-slate-800 bg-slate-950 p-1 sm:w-auto">
              <button
                type="button"
                onClick={() =>
                  updateActiveDraft(
                    (prev) => ({ ...prev, mode: 'components' }),
                    'immediate',
                  )
                }
                className={`flex-1 rounded-lg px-3.5 py-2 text-xs font-semibold transition sm:flex-none ${
                  activeDraft.mode === 'components'
                    ? 'bg-rose-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Component Breakdown
              </button>
              <button
                type="button"
                onClick={() =>
                  updateActiveDraft(
                    (prev) => ({ ...prev, mode: 'direct_grade' }),
                    'immediate',
                  )
                }
                className={`flex-1 rounded-lg px-3.5 py-2 text-xs font-semibold transition sm:flex-none ${
                  activeDraft.mode === 'direct_grade'
                    ? 'bg-rose-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Direct Final Grade
              </button>
            </div>
          </div>

          {/* Per-Course Visibility Selector */}
          <div>
            <span className="mb-2 block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Friend Visibility
            </span>
            <div className="grid grid-cols-3 gap-2">
              {VISIBILITY_OPTIONS.map((opt) => {
                const selected = activeDraft.visibility === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    title={opt.description}
                    onClick={() =>
                      updateActiveDraft(
                        (prev) => ({ ...prev, visibility: opt.value }),
                        'immediate',
                      )
                    }
                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium transition ${
                      selected
                        ? opt.value === 'private'
                          ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
                          : opt.value === 'final_only'
                            ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                            : 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                        : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    {opt.value === 'components' && (
                      <Globe className="h-3.5 w-3.5 shrink-0" />
                    )}
                    {opt.value === 'final_only' && (
                      <EyeOff className="h-3.5 w-3.5 shrink-0" />
                    )}
                    {opt.value === 'private' && (
                      <Lock className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Main Split: Score Editor + What Do I Need Calculator */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Left 2 cols: Component Breakdown or Direct Grade */}
        <div className="space-y-4 xl:col-span-2">
          {activeDraft.mode === 'direct_grade' ? (
            <div className="space-y-6 rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
              <div>
                <h2 className="text-base font-semibold text-slate-100">
                  Direct Final Grade Entry
                </h2>
                <p className="text-xs text-slate-400">
                  Enter a final percentage, an SFU letter grade, or a special
                  notation (P, CR, W, AU, N, FD).
                </p>
              </div>

              <div className="flex flex-wrap items-end gap-3">
                <div className="w-48">
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Final Percentage (Optional)
                  </label>
                  <div className="flex items-center rounded-xl border border-slate-700 bg-slate-950 px-3 py-2">
                    <NumericInput
                      value={activeDraft.directPercentage}
                      min={0}
                      max={150}
                      step={0.1}
                      placeholder="e.g. 88.5"
                      ariaLabel="Direct final percentage"
                      className="w-full bg-transparent text-sm font-semibold text-slate-100 placeholder:text-slate-600 focus:outline-none"
                      onValueChange={(val) =>
                        updateActiveDraft((prev) => ({
                          ...prev,
                          directPercentage: val,
                        }))
                      }
                    />
                    <span className="ml-1 text-xs text-slate-400">%</span>
                  </div>
                </div>

                {activeDraft.directPercentage !== undefined && (
                  <button
                    type="button"
                    onClick={() =>
                      updateActiveDraft(
                        (prev) => ({ ...prev, directPercentage: undefined }),
                        'immediate',
                      )
                    }
                    className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-slate-300 hover:bg-slate-700"
                  >
                    Clear %
                  </button>
                )}
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    SFU Letter Grades (4.33 Scale)
                  </span>
                  {activeDraft.directGrade !== undefined && (
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveDraft(
                          (prev) => ({ ...prev, directGrade: undefined }),
                          'immediate',
                        )
                      }
                      className="text-xs text-rose-400 hover:text-rose-300"
                    >
                      Auto-derive from %
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {LETTER_GRADE_ORDER.map((grade) => {
                    const selected = activeDraft.directGrade === grade;
                    const pts = SFU_GPA_POINTS[grade];
                    return (
                      <button
                        key={grade}
                        type="button"
                        onClick={() =>
                          updateActiveDraft(
                            (prev) => ({
                              ...prev,
                              directGrade:
                                prev.directGrade === grade ? undefined : grade,
                            }),
                            'immediate',
                          )
                        }
                        className={`rounded-xl border px-3 py-2.5 text-center transition ${
                          selected
                            ? 'border-rose-500 bg-rose-600 text-white shadow-md shadow-rose-600/20'
                            : 'border-slate-800 bg-slate-950 text-slate-200 hover:border-slate-700 hover:bg-slate-800'
                        }`}
                      >
                        <div className="text-sm font-bold">{grade}</div>
                        <div
                          className={`text-[10px] ${
                            selected ? 'text-rose-100' : 'text-slate-400'
                          }`}
                        >
                          {pts !== null ? pts.toFixed(2) : '—'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                <span className="block text-xs font-semibold uppercase tracking-wider text-slate-300">
                  SFU Special Grades
                </span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {SPECIAL_GRADES.map((grade) => {
                    const selected = activeDraft.directGrade === grade;
                    const meta = SPECIAL_GRADE_META[grade];
                    return (
                      <button
                        key={grade}
                        type="button"
                        onClick={() =>
                          updateActiveDraft(
                            (prev) => ({
                              ...prev,
                              directGrade:
                                prev.directGrade === grade ? undefined : grade,
                            }),
                            'immediate',
                          )
                        }
                        className={`rounded-xl border p-3 text-left transition ${
                          selected
                            ? 'border-rose-500 bg-rose-600/20 text-white'
                            : 'border-slate-800 bg-slate-950 text-slate-200 hover:border-slate-700 hover:bg-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold">{grade}</span>
                          <span className="text-[10px] text-slate-400">
                            {meta.note}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          {meta.label}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : course.components.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-8 text-center">
              <p className="text-sm font-medium text-slate-300">
                This course has no syllabus components configured yet.
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Add components via Edit Syllabus or switch to Direct Final Grade
                mode above.
              </p>
              {onEditCourse && (
                <button
                  type="button"
                  onClick={() => onEditCourse(course)}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  Configure Syllabus Components
                </button>
              )}
            </div>
          ) : (
            course.components.map((comp) => {
              const score = activeDraft.scores[comp.id] ?? null;
              const isMultiItem = score !== null && 'items' in score;
              const pct = standing.componentPercentages[comp.id] ?? null;
              const droppedIds = isMultiItem
                ? getDroppedSubItemIds(score.items, comp.dropLowest)
                : new Set<string>();
              const entryStyle = singleEntryMode[comp.id] ?? 'pts';

              return (
                <div
                  key={comp.id}
                  className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 transition hover:border-slate-700/80"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h3 className="text-sm font-semibold text-slate-100">
                        {comp.name}
                      </h3>
                      <span className="rounded-md bg-slate-800 px-2 py-0.5 text-xs font-semibold text-slate-300">
                        {comp.weight}% weight
                      </span>
                      {comp.dropLowest && comp.dropLowest > 0 ? (
                        <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300 ring-1 ring-amber-500/30">
                          Drop lowest {comp.dropLowest}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <span className="text-sm font-bold text-white">
                          {pct !== null ? formatPct(pct) : 'Ungraded'}
                        </span>
                        {pct !== null && (
                          <span className="ml-2 text-[11px] text-slate-400">
                            (+{((pct * comp.weight) / 100).toFixed(1)} pts)
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 p-0.5">
                        <button
                          type="button"
                          onClick={() => switchToSingleScore(comp)}
                          className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                            !isMultiItem
                              ? 'bg-slate-800 text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          Single
                        </button>
                        <button
                          type="button"
                          onClick={() => switchToMultiItem(comp)}
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                            isMultiItem
                              ? 'bg-slate-800 text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <Layers className="h-3 w-3" />
                          Multi-item
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Single Score Mode */}
                  {!isMultiItem && (
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              setSingleEntryMode((prev) => ({
                                ...prev,
                                [comp.id]: 'pts',
                              }))
                            }
                            className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                              entryStyle === 'pts'
                                ? 'bg-slate-800 text-slate-100'
                                : 'text-slate-500 hover:text-slate-300'
                            }`}
                          >
                            Earned / Total
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setSingleEntryMode((prev) => ({
                                ...prev,
                                [comp.id]: 'pct',
                              }))
                            }
                            className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                              entryStyle === 'pct'
                                ? 'bg-slate-800 text-slate-100'
                                : 'text-slate-500 hover:text-slate-300'
                            }`}
                          >
                            %
                          </button>
                        </div>

                        {entryStyle === 'pct' ? (
                          <div className="flex w-36 items-center rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5">
                            <NumericInput
                              value={
                                score && !('items' in score) && score.total > 0
                                  ? Math.round(
                                      (score.earned / score.total) * 1000,
                                    ) / 10
                                  : undefined
                              }
                              min={0}
                              max={200}
                              step={0.5}
                              placeholder="Score %"
                              ariaLabel={`${comp.name} percentage`}
                              className="w-full bg-transparent text-sm font-semibold text-slate-100 placeholder:text-slate-600 focus:outline-none"
                              onValueChange={(val) => {
                                if (val === undefined) {
                                  clearComponentScore(comp.id);
                                } else {
                                  setComponentSingleScore(comp.id, val, 100);
                                }
                              }}
                            />
                            <span className="ml-1 text-xs text-slate-400">%</span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <div className="flex w-24 items-center rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1.5">
                              <NumericInput
                                value={
                                  score && !('items' in score)
                                    ? score.earned
                                    : undefined
                                }
                                min={0}
                                step={0.5}
                                placeholder="Earned"
                                ariaLabel={`${comp.name} earned`}
                                className="w-full bg-transparent text-sm font-semibold text-slate-100 placeholder:text-slate-600 focus:outline-none"
                                onValueChange={(val) => {
                                  if (val === undefined) {
                                    clearComponentScore(comp.id);
                                    return;
                                  }
                                  const currTotal =
                                    score && !('items' in score)
                                      ? score.total
                                      : 100;
                                  setComponentSingleScore(
                                    comp.id,
                                    val,
                                    currTotal > 0 ? currTotal : 100,
                                  );
                                }}
                              />
                            </div>
                            <span className="text-xs text-slate-500">/</span>
                            <div className="flex w-24 items-center rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1.5">
                              <NumericInput
                                value={
                                  score && !('items' in score)
                                    ? score.total
                                    : undefined
                                }
                                min={0.1}
                                step={0.5}
                                placeholder="Total"
                                ariaLabel={`${comp.name} total`}
                                className="w-full bg-transparent text-sm font-semibold text-slate-100 placeholder:text-slate-600 focus:outline-none"
                                onValueChange={(val) => {
                                  if (val === undefined || val <= 0) {
                                    return;
                                  }
                                  const currEarned =
                                    score && !('items' in score)
                                      ? score.earned
                                      : 0;
                                  setComponentSingleScore(
                                    comp.id,
                                    currEarned,
                                    val,
                                  );
                                }}
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {score !== null && (
                        <button
                          type="button"
                          onClick={() => clearComponentScore(comp.id)}
                          className="rounded-lg px-2.5 py-1 text-xs text-slate-400 transition hover:bg-slate-800 hover:text-rose-300"
                        >
                          Mark Ungraded
                        </button>
                      )}
                    </div>
                  )}

                  {/* Multi-Item Mode */}
                  {isMultiItem && (
                    <div className="mt-4 space-y-2">
                      {score.items.map((item) => {
                        const isDropped = droppedIds.has(item.id);
                        const itemPct =
                          item.total > 0 ? (item.earned / item.total) * 100 : null;
                        return (
                          <div
                            key={item.id}
                            className={`flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 ${
                              isDropped
                                ? 'border-amber-500/20 bg-amber-950/15 opacity-70'
                                : 'border-slate-800 bg-slate-950/70'
                            }`}
                          >
                            <input
                              type="text"
                              value={item.label}
                              onChange={(e) =>
                                updateSubItem(comp.id, item.id, {
                                  label: e.target.value,
                                })
                              }
                              aria-label="Sub-item label"
                              className={`min-w-[110px] flex-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs text-slate-100 focus:border-rose-500 focus:outline-none ${
                                isDropped ? 'line-through' : ''
                              }`}
                            />

                            <div className="flex items-center gap-1.5">
                              <NumericInput
                                value={item.earned}
                                min={0}
                                step={0.5}
                                ariaLabel={`${item.label} earned`}
                                className="w-16 rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-center text-xs font-semibold text-slate-100 focus:border-rose-500 focus:outline-none"
                                onValueChange={(val) => {
                                  if (val !== undefined) {
                                    updateSubItem(comp.id, item.id, {
                                      earned: val,
                                    });
                                  }
                                }}
                              />
                              <span className="text-xs text-slate-500">/</span>
                              <NumericInput
                                value={item.total}
                                min={0.1}
                                step={0.5}
                                ariaLabel={`${item.label} total`}
                                className="w-16 rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-center text-xs font-semibold text-slate-100 focus:border-rose-500 focus:outline-none"
                                onValueChange={(val) => {
                                  if (val !== undefined && val > 0) {
                                    updateSubItem(comp.id, item.id, {
                                      total: val,
                                    });
                                  }
                                }}
                              />
                            </div>

                            <span className="w-14 text-right text-xs font-semibold text-slate-300">
                              {formatPct(itemPct)}
                            </span>

                            {isDropped && (
                              <span className="rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                                Dropped
                              </span>
                            )}

                            <button
                              type="button"
                              onClick={() => removeSubItem(comp.id, item.id)}
                              aria-label={`Delete ${item.label}`}
                              className="rounded-lg p-1 text-slate-500 transition hover:bg-rose-950/50 hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}

                      <div className="flex items-center justify-between pt-1">
                        <button
                          type="button"
                          onClick={() => addSubItem(comp)}
                          className="inline-flex items-center gap-1 rounded-lg border border-dashed border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-rose-500/50 hover:text-white"
                        >
                          <Plus className="h-3.5 w-3.5 text-rose-400" />
                          Add {comp.name} Item
                        </button>
                        <button
                          type="button"
                          onClick={() => clearComponentScore(comp.id)}
                          className="text-xs text-slate-500 hover:text-rose-300"
                        >
                          Clear all
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Right col: What Do I Need Target Calculator */}
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-600/20 text-rose-400">
                <Calculator className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  What Do I Need?
                </h2>
                <p className="text-[11px] text-slate-400">
                  {activeDraft.mode === 'direct_grade'
                    ? 'Available in Component Breakdown mode'
                    : `Remaining weight: ${Math.max(
                        0,
                        (standing.totalConfiguredWeight > 0
                          ? standing.totalConfiguredWeight
                          : 100) - standing.completedWeight,
                      )}%`}
                </p>
              </div>
            </div>

            {activeDraft.mode === 'direct_grade' ? (
              <p className="mt-4 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs text-slate-400">
                Switch to <span className="text-slate-200">Component Breakdown</span>{' '}
                to calculate exact scores needed on remaining exams and
                assignments.
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                {/* Custom Target Row */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-300">
                      Custom Target
                    </span>
                    <div className="flex w-24 items-center rounded-lg border border-slate-700 bg-slate-900 px-2 py-1">
                      <NumericInput
                        value={customTargetPct}
                        min={0}
                        max={100}
                        step={1}
                        ariaLabel="Custom target percentage"
                        className="w-full bg-transparent text-right text-xs font-semibold text-slate-100 focus:outline-none"
                        onValueChange={setCustomTargetPct}
                      />
                      <span className="ml-1 text-[11px] text-slate-400">%</span>
                    </div>
                  </div>
                  {customTargetResult && (
                    <div className="mt-2 text-right text-xs">
                      {customTargetResult.remainingWeight <= 0 ? (
                        <span
                          className={
                            customTargetResult.achievable
                              ? 'font-semibold text-emerald-400'
                              : 'text-slate-400'
                          }
                        >
                          {customTargetResult.achievable
                            ? 'Target reached'
                            : 'All components graded'}
                        </span>
                      ) : customTargetResult.neededPercentage !== null &&
                        customTargetResult.neededPercentage <= 0 ? (
                        <span className="font-semibold text-emerald-400">
                          Already guaranteed
                        </span>
                      ) : (
                        <span
                          className={
                            customTargetResult.achievable
                              ? 'font-semibold text-sky-300'
                              : 'text-rose-400'
                          }
                        >
                          Need {formatPct(customTargetResult.neededPercentage)}{' '}
                          on remaining {customTargetResult.remainingWeight}%
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Letter Grade Targets */}
                <div className="divide-y divide-slate-800/80 overflow-hidden rounded-xl border border-slate-800 bg-slate-950/60">
                  {targetRows.map(({ grade, cutoff, result }) => {
                    let statusText = '—';
                    let statusClass = 'text-slate-400';

                    if (result.remainingWeight <= 0) {
                      if (result.achievable) {
                        statusText = 'Achieved';
                        statusClass = 'text-emerald-400 font-semibold';
                      } else {
                        statusText = 'Not reached';
                        statusClass = 'text-slate-500';
                      }
                    } else if (
                      result.neededPercentage !== null &&
                      result.neededPercentage <= 0
                    ) {
                      statusText = 'Guaranteed';
                      statusClass = 'text-emerald-400 font-semibold';
                    } else if (
                      result.neededPercentage !== null &&
                      result.achievable
                    ) {
                      statusText = `Need ${result.neededPercentage.toFixed(1)}%`;
                      statusClass =
                        result.neededPercentage >= 90
                          ? 'text-amber-300 font-semibold'
                          : 'text-sky-300 font-semibold';
                    } else if (result.neededPercentage !== null) {
                      statusText = `${result.neededPercentage.toFixed(0)}% (>100%)`;
                      statusClass = 'text-slate-500';
                    }

                    return (
                      <div
                        key={grade}
                        className="flex items-center justify-between px-3.5 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span className="inline-block w-7 font-bold text-slate-200">
                            {grade}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            ≥ {cutoff}%
                          </span>
                        </div>
                        <span className={statusClass}>{statusText}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

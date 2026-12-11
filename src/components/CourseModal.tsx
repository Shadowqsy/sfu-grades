import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Plus,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ComponentDefinition,
  CourseTemplate,
  CutoffPresetId,
  CutoffTable,
  LetterGrade,
} from '../../shared/types';
import {
  CUTOFF_PRESETS,
  LETTER_GRADE_ORDER,
  getPresetCutoffs,
} from '../../shared/sfuGrading';
import {
  SFU_COURSE_PRESETS,
  type SfuCoursePreset,
} from '../lib/sfuCoursePresets';

export interface CourseFormData {
  code: string;
  title: string;
  term: string;
  units: number;
  cutoffPreset: string;
  customCutoffs: CutoffTable;
  components: ComponentDefinition[];
}

export interface CourseModalProps {
  isOpen: boolean;
  initialCourse?: CourseTemplate | null;
  defaultTerm?: string;
  onClose: () => void;
  onSave: (data: CourseFormData) => Promise<void> | void;
  onDelete?: (courseId: string) => Promise<void> | void;
  saving?: boolean;
}

interface EditableComponent {
  id: string;
  name: string;
  weight: string;
  dropLowest: string;
}

const TERM_SUGGESTIONS = ['Fall 2026', 'Summer 2026', 'Spring 2026', 'Spring 2027'];
const UNIT_OPTIONS = [1, 2, 3, 4, 5, 6];
const PRESET_IDS: CutoffPresetId[] = ['standard', 'fas', 'siat', 'beedie'];

function createComponentId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `comp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function defaultEditableComponents(): EditableComponent[] {
  return [
    { id: createComponentId(), name: 'Assignments', weight: '25', dropLowest: '0' },
    { id: createComponentId(), name: 'Midterm', weight: '30', dropLowest: '0' },
    { id: createComponentId(), name: 'Final Exam', weight: '45', dropLowest: '0' },
  ];
}

export function CourseModal({
  isOpen,
  initialCourse,
  defaultTerm = 'Fall 2026',
  onClose,
  onSave,
  onDelete,
  saving = false,
}: CourseModalProps) {
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [term, setTerm] = useState(defaultTerm);
  const [units, setUnits] = useState(3);
  const [cutoffPreset, setCutoffPreset] = useState<string>('standard');
  const [cutoffs, setCutoffs] = useState<CutoffTable>(() =>
    getPresetCutoffs('standard'),
  );
  const [showCutoffEditor, setShowCutoffEditor] = useState(false);
  const [components, setComponents] = useState<EditableComponent[]>(
    defaultEditableComponents,
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const applyCoursePreset = (preset: SfuCoursePreset) => {
    setCode(preset.code);
    setTitle(preset.title);
    setTerm(preset.term);
    setUnits(preset.units);
    setCutoffPreset(preset.cutoffPreset);
    setCutoffs(getPresetCutoffs(preset.cutoffPreset));
    setShowCutoffEditor(false);
    setComponents(
      preset.components.map((comp) => ({
        id: createComponentId(),
        name: comp.name,
        weight: String(comp.weight),
        dropLowest: comp.dropLowest ? String(comp.dropLowest) : '0',
      })),
    );
    setError(null);
  };

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    setError(null);
    setConfirmDelete(false);

    if (initialCourse) {
      setCode(initialCourse.code);
      setTitle(initialCourse.title);
      setTerm(initialCourse.term || defaultTerm);
      setUnits(initialCourse.units);
      setCutoffPreset(initialCourse.cutoffPreset || 'standard');
      setCutoffs({ ...initialCourse.customCutoffs });
      setComponents(
        initialCourse.components.map((c) => ({
          id: c.id,
          name: c.name,
          weight: String(c.weight),
          dropLowest: c.dropLowest ? String(c.dropLowest) : '0',
        })),
      );
      setShowCutoffEditor(initialCourse.cutoffPreset === 'custom');
    } else {
      setCode('');
      setTitle('');
      setTerm(defaultTerm);
      setUnits(3);
      setCutoffPreset('standard');
      setCutoffs(getPresetCutoffs('standard'));
      setComponents(defaultEditableComponents());
      setShowCutoffEditor(false);
    }
  }, [isOpen, initialCourse, defaultTerm]);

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

  const totalWeight = useMemo(
    () =>
      components.reduce((sum, item) => {
        const parsed = Number(item.weight);
        return sum + (Number.isFinite(parsed) && parsed > 0 ? parsed : 0);
      }, 0),
    [components],
  );

  if (!isOpen) {
    return null;
  }

  const isBusy = saving || submitting;
  const isEditing = Boolean(initialCourse);

  const handleSelectPreset = (presetId: CutoffPresetId) => {
    setCutoffPreset(presetId);
    setCutoffs(getPresetCutoffs(presetId));
  };

  const handleCutoffChange = (grade: LetterGrade, rawValue: string) => {
    const parsed = rawValue === '' ? 0 : Number(rawValue);
    if (!Number.isFinite(parsed)) {
      return;
    }
    setCutoffPreset('custom');
    setCutoffs((prev) => ({
      ...prev,
      [grade]: Math.max(0, Math.min(100, parsed)),
    }));
  };

  const handleAddComponent = () => {
    setComponents((prev) => [
      ...prev,
      { id: createComponentId(), name: '', weight: '10', dropLowest: '0' },
    ]);
  };

  const handleUpdateComponent = (
    id: string,
    field: keyof Omit<EditableComponent, 'id'>,
    value: string,
  ) => {
    setComponents((prev) =>
      prev.map((comp) => (comp.id === id ? { ...comp, [field]: value } : comp)),
    );
  };

  const handleRemoveComponent = (id: string) => {
    setComponents((prev) => prev.filter((comp) => comp.id !== id));
  };

  const handleNormalizeWeights = () => {
    if (totalWeight <= 0) {
      return;
    }
    let lastPositiveIdx = -1;
    components.forEach((comp, idx) => {
      const w = Number(comp.weight);
      if (Number.isFinite(w) && w > 0) {
        lastPositiveIdx = idx;
      }
    });
    if (lastPositiveIdx === -1) {
      return;
    }

    let running = 0;
    const normalized = components.map((comp, idx) => {
      const w = Number(comp.weight);
      if (!Number.isFinite(w) || w <= 0) {
        return { ...comp, weight: '0' };
      }
      if (idx === lastPositiveIdx) {
        const rem = Math.max(0, Math.round((100 - running) * 10) / 10);
        return { ...comp, weight: String(rem) };
      }
      const scaled = Math.round((w / totalWeight) * 1000) / 10;
      running += scaled;
      return { ...comp, weight: String(scaled) };
    });
    setComponents(normalized);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    const trimmedCode = code.trim().toUpperCase();
    const trimmedTitle = title.trim();
    const trimmedTerm = term.trim();

    if (!trimmedCode) {
      setError('Course code is required (e.g. CMPT 225).');
      return;
    }
    if (!trimmedTitle) {
      setError('Course title is required.');
      return;
    }
    if (!Number.isFinite(units) || units <= 0 || units > 12) {
      setError('Units must be between 1 and 6 (or up to 12 for special topics).');
      return;
    }

    // Validate monotonic descending cutoffs (A+ >= A >= ... >= D >= F)
    for (let i = 0; i < LETTER_GRADE_ORDER.length - 1; i++) {
      const curr = LETTER_GRADE_ORDER[i];
      const next = LETTER_GRADE_ORDER[i + 1];
      if (cutoffs[curr] < cutoffs[next]) {
        setError(
          `Cutoff for ${curr} (${cutoffs[curr]}%) cannot be lower than ${next} (${cutoffs[next]}%).`,
        );
        return;
      }
    }

    const parsedComponents: ComponentDefinition[] = [];
    for (let i = 0; i < components.length; i++) {
      const item = components[i];
      const name = item.name.trim();
      if (!name) {
        setError(`Component #${i + 1} needs a name.`);
        return;
      }
      const weight = Number(item.weight);
      if (!Number.isFinite(weight) || weight < 0) {
        setError(`Weight for "${name}" must be 0 or greater.`);
        return;
      }
      const dropLowestRaw = Number(item.dropLowest || '0');
      if (!Number.isFinite(dropLowestRaw) || dropLowestRaw < 0) {
        setError(`Drop lowest for "${name}" must be 0 or greater.`);
        return;
      }
      const dropLowest = Math.floor(dropLowestRaw);
      const def: ComponentDefinition = {
        id: item.id,
        name,
        weight,
      };
      if (dropLowest > 0) {
        def.dropLowest = dropLowest;
      }
      parsedComponents.push(def);
    }

    setSubmitting(true);
    try {
      await onSave({
        code: trimmedCode,
        title: trimmedTitle,
        term: trimmedTerm,
        units,
        cutoffPreset,
        customCutoffs: { ...cutoffs },
        components: parsedComponents,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save course.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!initialCourse || !onDelete) {
      return;
    }
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onDelete(initialCourse.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete course.');
    } finally {
      setSubmitting(false);
    }
  };

  const weightRounded = Math.round(totalWeight * 10) / 10;
  const isWeightExact = Math.abs(weightRounded - 100) < 0.05;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) {
          onClose();
        }
      }}
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-800 bg-slate-900/95 px-6 py-4 backdrop-blur">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-600/20 text-rose-400">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-slate-100">
                {initialCourse ? `Edit ${initialCourse.code}` : 'Add SFU Course'}
              </h2>
              <p className="text-xs text-slate-400">
                Shared syllabus template — friends in your room can join with one
                click.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            aria-label="Close course modal"
            className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6 p-6">
          {!initialCourse && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Quick-Fill SFU Templates (Fall 2026)
                </span>
                <span className="text-[10px] text-slate-500">
                  Preloads exact syllabus weights
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {SFU_COURSE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyCoursePreset(preset)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                      code.trim().toUpperCase() === preset.code
                        ? 'border-rose-500 bg-rose-600/20 text-rose-200'
                        : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-rose-500/60 hover:text-white'
                    }`}
                  >
                    {preset.code}
                  </button>
                ))}
              </div>
            </div>
          )}

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-950/40 px-4 py-3 text-xs text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {/* Core Course Info */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Course Code
              </label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="e.g. CMPT 225"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm font-medium text-slate-100 placeholder:text-slate-500 focus:border-rose-500 focus:outline-none"
                required
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Term
              </label>
              <input
                type="text"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                placeholder="e.g. Fall 2026"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-rose-500 focus:outline-none"
              />
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {TERM_SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => setTerm(suggestion)}
                    className={`rounded-md px-2 py-0.5 text-[11px] transition ${
                      term === suggestion
                        ? 'bg-rose-600/20 text-rose-300 ring-1 ring-rose-500/40'
                        : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Course Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Data Structures & Programming"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-rose-500 focus:outline-none"
                required
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Credit Units
              </label>
              <div className="flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-950 p-1">
                {UNIT_OPTIONS.map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => setUnits(u)}
                    className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                      units === u
                        ? 'bg-rose-600 text-white shadow-sm'
                        : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* SFU Cutoff Presets & Custom Cutoffs */}
          <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  SFU Letter Grade Cutoffs
                </h3>
                <p className="text-[11px] text-slate-400">
                  Choose a faculty scale or customize minimum percentages.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCutoffEditor((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-slate-800"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-rose-400" />
                <span>{showCutoffEditor ? 'Hide Cutoffs' : 'Customize %'}</span>
                {showCutoffEditor ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PRESET_IDS.map((presetId) => {
                const preset = CUTOFF_PRESETS[presetId];
                const active = cutoffPreset === presetId;
                return (
                  <button
                    key={presetId}
                    type="button"
                    onClick={() => handleSelectPreset(presetId)}
                    className={`rounded-xl border px-3 py-2 text-left transition ${
                      active
                        ? 'border-rose-500 bg-rose-600/15 text-rose-200'
                        : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    <div className="text-xs font-semibold">{preset.label}</div>
                    <div className="mt-0.5 text-[10px] opacity-80">
                      A+ {preset.cutoffs['A+']}% · A {preset.cutoffs.A}%
                    </div>
                  </button>
                );
              })}
            </div>

            {cutoffPreset === 'custom' && (
              <p className="text-[11px] font-medium text-amber-300">
                Using custom grade thresholds for this course.
              </p>
            )}

            {showCutoffEditor && (
              <div className="grid grid-cols-3 gap-2 pt-2 sm:grid-cols-6">
                {LETTER_GRADE_ORDER.map((grade) => (
                  <div
                    key={grade}
                    className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5"
                  >
                    <label className="block text-[10px] font-semibold text-slate-400">
                      {grade} min %
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      value={cutoffs[grade]}
                      disabled={grade === 'F'}
                      onChange={(e) => handleCutoffChange(grade, e.target.value)}
                      className="mt-0.5 w-full bg-transparent text-xs font-semibold text-slate-100 focus:outline-none disabled:text-slate-500"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Syllabus Grading Components */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Syllabus Components &amp; Weights
                </h3>
                <p className="text-[11px] text-slate-400">
                  Set drop-lowest count for Labs or Quizzes if the lowest items
                  are dropped.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    isWeightExact
                      ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30'
                  }`}
                >
                  Total: {weightRounded}%
                </span>
                {!isWeightExact && totalWeight > 0 && (
                  <button
                    type="button"
                    onClick={handleNormalizeWeights}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 transition hover:bg-slate-700"
                  >
                    Scale to 100%
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-2">
              {components.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-800 py-5 text-center text-xs text-slate-500">
                  No components yet — you can track a direct final grade or add
                  syllabus components below.
                </div>
              ) : (
                components.map((comp) => (
                  <div
                    key={comp.id}
                    className="grid grid-cols-12 items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-2.5"
                  >
                    <div className="col-span-12 sm:col-span-6">
                      <label className="mb-1 block text-[10px] font-medium text-slate-400 sm:hidden">
                        Component Name
                      </label>
                      <input
                        type="text"
                        value={comp.name}
                        onChange={(e) =>
                          handleUpdateComponent(comp.id, 'name', e.target.value)
                        }
                        placeholder="e.g. Midterm 1, Labs"
                        className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-rose-500 focus:outline-none"
                      />
                    </div>
                    <div className="col-span-5 sm:col-span-3">
                      <label className="mb-1 block text-[10px] font-medium text-slate-400 sm:hidden">
                        Weight (%)
                      </label>
                      <div className="flex items-center rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5">
                        <input
                          type="number"
                          min={0}
                          max={200}
                          step={0.5}
                          value={comp.weight}
                          onChange={(e) =>
                            handleUpdateComponent(
                              comp.id,
                              'weight',
                              e.target.value,
                            )
                          }
                          aria-label={`${comp.name || 'Component'} weight`}
                          className="w-full bg-transparent text-xs font-medium text-slate-100 focus:outline-none"
                        />
                        <span className="ml-1 text-[11px] text-slate-400">%</span>
                      </div>
                    </div>
                    <div className="col-span-5 sm:col-span-2">
                      <label className="mb-1 block text-[10px] font-medium text-slate-400 sm:hidden">
                        Drop Lowest
                      </label>
                      <div
                        className="flex items-center rounded-lg border border-slate-800 bg-slate-900 px-2 py-1.5"
                        title="Drop lowest N items"
                      >
                        <span className="mr-1 text-[10px] text-slate-500">
                          Drop
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={20}
                          step={1}
                          value={comp.dropLowest}
                          onChange={(e) =>
                            handleUpdateComponent(
                              comp.id,
                              'dropLowest',
                              e.target.value,
                            )
                          }
                          aria-label={`${comp.name || 'Component'} drop lowest`}
                          className="w-full bg-transparent text-xs font-medium text-slate-100 focus:outline-none"
                        />
                      </div>
                    </div>
                    <div className="col-span-2 flex justify-end sm:col-span-1">
                      <button
                        type="button"
                        onClick={() => handleRemoveComponent(comp.id)}
                        aria-label={`Remove ${comp.name || 'component'}`}
                        className="rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-950/50 hover:text-rose-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <button
              type="button"
              onClick={handleAddComponent}
              className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:border-rose-500/50 hover:bg-slate-800/50 hover:text-white"
            >
              <Plus className="h-3.5 w-3.5 text-rose-400" />
              Add Component
            </button>
          </div>

          {/* Footer Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4">
            <div>
              {isEditing && onDelete && (
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={isBusy}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                    confirmDelete
                      ? 'bg-rose-600 text-white hover:bg-rose-500'
                      : 'border border-rose-500/30 bg-rose-950/30 text-rose-300 hover:bg-rose-950/60'
                  }`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {confirmDelete ? 'Click again to delete course' : 'Delete Course'}
                </button>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={isBusy}
                className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isBusy}
                className="rounded-xl bg-rose-600 px-5 py-2 text-xs font-semibold text-white shadow-lg shadow-rose-600/20 transition hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isBusy
                  ? 'Saving...'
                  : isEditing
                    ? 'Save Course Changes'
                    : 'Create Course'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

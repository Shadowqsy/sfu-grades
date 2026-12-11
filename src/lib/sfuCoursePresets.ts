import type {
  ComponentDefinition,
  CutoffPresetId,
  CutoffTable,
} from '../../shared/types';
import { getPresetCutoffs } from '../../shared/sfuGrading';

export interface SfuCoursePresetComponent {
  name: string;
  weight: number;
  dropLowest?: number;
}

export interface SfuCoursePreset {
  id: string;
  code: string;
  title: string;
  term: string;
  units: number;
  cutoffPreset: CutoffPresetId;
  sourceNote: string;
  components: SfuCoursePresetComponent[];
}

export interface PresetCoursePayload {
  code: string;
  title: string;
  term: string;
  units: number;
  cutoffPreset: string;
  customCutoffs: CutoffTable;
  components: ComponentDefinition[];
}

/**
 * SFU Fall 2026 course templates extracted from Desktop/All Classes ANTI
 * (`scraper/grading_schemes.json` & course syllabus data).
 */
export const SFU_COURSE_PRESETS: SfuCoursePreset[] = [
  {
    id: 'math-151',
    code: 'MATH 151',
    title: 'Calculus I',
    term: 'Fall 2026',
    units: 3,
    cutoffPreset: 'standard',
    sourceNote:
      'From Canvas Syllabus (MATH 150/151 shared grading scheme; includes 3% Seminar Attendance + 2% Seminar Assignments, Quizzes drop lowest 1)',
    components: [
      { name: 'Seminar Attendance', weight: 3 },
      { name: 'Seminar Assignments', weight: 2 },
      { name: 'WebAssign CAs', weight: 10 },
      { name: 'Quizzes', weight: 10, dropLowest: 1 },
      { name: 'Midterm 1', weight: 15 },
      { name: 'Midterm 2', weight: 20 },
      { name: 'Final Exam', weight: 40 },
    ],
  },
  {
    id: 'cmpt-130',
    code: 'CMPT 130',
    title: 'Introduction to Computer Programming I',
    term: 'Fall 2026',
    units: 3,
    cutoffPreset: 'fas',
    sourceNote:
      'From 0-Admin.pdf & CourSys (Labs 10%, Quizzes 1–4: 3/5/6/6%, Project + Quiz 5: 10%, Midterm 25%, Final 35%)',
    components: [
      { name: 'Labs', weight: 10 },
      { name: 'Quiz 1', weight: 3 },
      { name: 'Quiz 2', weight: 5 },
      { name: 'Quiz 3', weight: 6 },
      { name: 'Quiz 4', weight: 6 },
      { name: 'Project + Quiz 5', weight: 10 },
      { name: 'Midterm', weight: 25 },
      { name: 'Final Exam', weight: 35 },
    ],
  },
  {
    id: 'chem-120',
    code: 'CHEM 120',
    title: 'General Chemistry I',
    term: 'Fall 2026',
    units: 3,
    cutoffPreset: 'standard',
    sourceNote: 'From Chem_120_121_Intro_Syllabus.pdf (Midterm 35%, Final 65%)',
    components: [
      { name: 'Midterm', weight: 35 },
      { name: 'Final Exam', weight: 65 },
    ],
  },
  {
    id: 'mse-103',
    code: 'MSE 103',
    title: 'Statics and Dynamics',
    term: 'Fall 2026',
    units: 3,
    cutoffPreset: 'standard',
    sourceNote:
      'From Canvas Syllabus (Assignments 15%, Lab Reports 10%, Midterm 35%, Final 40%)',
    components: [
      { name: 'Assignments', weight: 15 },
      { name: 'Lab Reports', weight: 10 },
      { name: 'Midterm', weight: 35 },
      { name: 'Final Exam', weight: 40 },
    ],
  },
];

function createPresetComponentId(presetId: string, index: number): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `${presetId}-c${index + 1}-${Date.now().toString(36)}`;
}

export function buildPresetCoursePayload(
  preset: SfuCoursePreset,
): PresetCoursePayload {
  return {
    code: preset.code,
    title: preset.title,
    term: preset.term,
    units: preset.units,
    cutoffPreset: preset.cutoffPreset,
    customCutoffs: getPresetCutoffs(preset.cutoffPreset),
    components: preset.components.map((comp, index) => {
      const def: ComponentDefinition = {
        id: createPresetComponentId(preset.id, index),
        name: comp.name,
        weight: comp.weight,
      };
      if (comp.dropLowest && comp.dropLowest > 0) {
        def.dropLowest = comp.dropLowest;
      }
      return def;
    }),
  };
}

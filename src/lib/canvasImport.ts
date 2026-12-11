import type {
  ComponentDefinition,
  ComponentScore,
  CourseTemplate,
  SubItemScore,
} from '../../shared/types';
import type {
  CanvasPulledCategory,
  CanvasPulledCourse,
} from '../../shared/canvasTypes';
import { getPresetCutoffs } from '../../shared/sfuGrading';
import {
  SFU_COURSE_PRESETS,
  buildPresetCoursePayload,
  type PresetCoursePayload,
} from './sfuCoursePresets';

export interface ParsedCountedItem {
  label: string;
  earned: number;
  total: number;
}

/**
 * Parses a Canvas scraper `counted` line such as:
 *   "Lab 5: 0.9/1"
 *   "CA1 - Sections 1.1-1.5, 2.1: 60/61"
 *   "Quiz 1 - Adjusted: 9/10"
 */
export function parseCountedEntry(entry: string): ParsedCountedItem | null {
  const trimmed = entry.trim();
  const match = trimmed.match(/^(.+?):\s*(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (!match) {
    return null;
  }
  const label = match[1].trim();
  const earned = Number(match[2]);
  const total = Number(match[3]);
  if (!label || !Number.isFinite(earned) || !Number.isFinite(total) || total <= 0) {
    return null;
  }
  return { label, earned, total };
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizeCode(code: string): string {
  return code.trim().toUpperCase().replace(/\s+/g, ' ');
}

function makeSubItemId(componentId: string, index: number): string {
  return `${componentId}-canvas-${index + 1}`;
}

function categoryToComponentScore(
  componentId: string,
  cat: CanvasPulledCategory,
): ComponentScore | null {
  if (cat.possible <= 0 && cat.counted.length === 0) {
    return null;
  }

  const parsedItems = cat.counted
    .map(parseCountedEntry)
    .filter((item): item is ParsedCountedItem => item !== null);

  if (parsedItems.length === 1) {
    return {
      earned: parsedItems[0].earned,
      total: parsedItems[0].total,
    };
  }

  if (parsedItems.length > 1) {
    const items: SubItemScore[] = parsedItems.map((item, idx) => ({
      id: makeSubItemId(componentId, idx),
      label: item.label,
      earned: item.earned,
      total: item.total,
    }));
    return { items };
  }

  if (cat.possible > 0) {
    return {
      earned: cat.earned,
      total: cat.possible,
    };
  }

  return null;
}

/**
 * Matches CMPT 130 split quiz components (Quiz 1, Quiz 2, Quiz 3, Quiz 4, Project + Quiz 5)
 * against counted entries inside Canvas's aggregated `Quizzes` category.
 */
function matchSplitQuizComponent(
  componentName: string,
  items: ParsedCountedItem[],
): ParsedCountedItem | null {
  const norm = normalizeName(componentName);
  const quizNumMatch = norm.match(/^quiz\s*(\d+)$/);
  if (quizNumMatch) {
    const num = quizNumMatch[1];
    const rx = new RegExp(`\\bquiz\\s*${num}\\b`, 'i');
    const candidates = items.filter((i) => rx.test(i.label));
    if (candidates.length === 0) {
      return null;
    }
    return (
      candidates.find((c) => /adjusted/i.test(c.label)) ?? candidates[0]
    );
  }

  if (norm.includes('quiz 5') || norm.includes('project')) {
    const candidates = items.filter((i) =>
      /\bquiz\s*5\b|\bprj\b|\bproject\b/i.test(i.label),
    );
    if (candidates.length === 0) {
      return null;
    }
    return (
      candidates.find((c) => /adjusted/i.test(c.label)) ?? candidates[0]
    );
  }

  return null;
}

/**
 * Finds the matching room CourseTemplate for a pulled Canvas course.
 * Handles MATH 150 <-> MATH 151 equivalence when matching existing room courses.
 */
export function findMatchingCourseTemplate(
  courses: CourseTemplate[],
  canvasCourse: CanvasPulledCourse,
): CourseTemplate | null {
  const targetCode = normalizeCode(canvasCourse.code);
  const targetTerm = canvasCourse.term.trim().toLowerCase();

  const exact = courses.find(
    (c) =>
      normalizeCode(c.code) === targetCode &&
      c.term.trim().toLowerCase() === targetTerm,
  );
  if (exact) {
    return exact;
  }

  // Fallback: match by course code regardless of term or MATH 150/151 alias
  const aliasCodes = new Set([targetCode]);
  if (targetCode === 'MATH 151' || canvasCourse.slug === 'math-150') {
    aliasCodes.add('MATH 150');
    aliasCodes.add('MATH 151');
  }

  return (
    courses.find((c) => aliasCodes.has(normalizeCode(c.code))) ?? null
  );
}

/**
 * Builds a CourseTemplate creation payload from a pulled Canvas course,
 * preferring our curated SFU_COURSE_PRESETS (e.g., CMPT 130 per-quiz weights)
 * when available.
 */
export function buildCourseTemplateFromCanvas(
  canvasCourse: CanvasPulledCourse,
): PresetCoursePayload {
  const targetCode = normalizeCode(canvasCourse.code);
  const preset = SFU_COURSE_PRESETS.find(
    (p) => normalizeCode(p.code) === targetCode,
  );
  if (preset) {
    return buildPresetCoursePayload(preset);
  }

  const components: ComponentDefinition[] = canvasCourse.categories.map(
    (cat, index) => {
      const def: ComponentDefinition = {
        id: `${canvasCourse.slug}-c${index + 1}-${Date.now().toString(36)}`,
        name: cat.name,
        weight: cat.weight,
      };
      if (cat.dropLowest && cat.dropLowest > 0) {
        def.dropLowest = cat.dropLowest;
      }
      return def;
    },
  );

  return {
    code: canvasCourse.code,
    title: canvasCourse.title,
    term: canvasCourse.term,
    units: canvasCourse.units,
    cutoffPreset: 'standard',
    customCutoffs: getPresetCutoffs('standard'),
    components,
  };
}

/**
 * Maps a pulled Canvas course's categories & counted items onto a CourseTemplate's
 * component IDs, preserving any existing scores on components not present in Canvas.
 */
export function mapCanvasCourseToScores(
  courseTemplate: CourseTemplate,
  canvasCourse: CanvasPulledCourse,
  existingScores: Record<string, ComponentScore | null> = {},
): Record<string, ComponentScore | null> {
  const nextScores: Record<string, ComponentScore | null> = { ...existingScores };
  const categoryByName = new Map<string, CanvasPulledCategory>();
  for (const cat of canvasCourse.categories) {
    categoryByName.set(normalizeName(cat.name), cat);
  }

  const quizzesCat = categoryByName.get('quizzes');
  const parsedQuizItems = quizzesCat
    ? quizzesCat.counted
        .map(parseCountedEntry)
        .filter((item): item is ParsedCountedItem => item !== null)
    : [];

  for (const comp of courseTemplate.components) {
    const normComp = normalizeName(comp.name);
    const directCat = categoryByName.get(normComp);
    if (directCat) {
      const mapped = categoryToComponentScore(comp.id, directCat);
      if (mapped !== null) {
        nextScores[comp.id] = mapped;
      }
      continue;
    }

    // Handle split quiz components (e.g., CMPT 130 Quiz 1-4 + Project + Quiz 5)
    if (parsedQuizItems.length > 0) {
      const quizItem = matchSplitQuizComponent(comp.name, parsedQuizItems);
      if (quizItem) {
        nextScores[comp.id] = {
          earned: quizItem.earned,
          total: quizItem.total,
        };
      }
    }
  }

  return nextScores;
}

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  CanvasPullResponse,
  CanvasPulledCategory,
  CanvasPulledCourse,
  CanvasStatusResponse,
} from '../shared/canvasTypes';

const execFileAsync = promisify(execFile);

export const DEFAULT_CANVAS_SCRAPER_DIR = path.join(
  os.homedir(),
  'Desktop',
  'All Classes ANTI',
);

interface RawGradeBreakdownCategory {
  name?: unknown;
  weight?: unknown;
  earned?: unknown;
  possible?: unknown;
  percent?: unknown;
  counted?: unknown;
}

interface RawGradeBreakdownCourse {
  score?: unknown;
  notes?: unknown;
  categories?: unknown;
}

interface RawGradeBreakdownFile {
  generatedAt?: unknown;
  courses?: unknown;
}

interface RawSchemeCategory {
  name?: unknown;
  weight?: unknown;
  drop_lowest?: unknown;
}

interface RawSchemeCourse {
  categories?: unknown;
}

const SLUG_METADATA: Record<
  string,
  { code: string; title: string; units: number }
> = {
  'math-150': { code: 'MATH 151', title: 'Calculus I', units: 3 },
  'math-151': { code: 'MATH 151', title: 'Calculus I', units: 3 },
  'cmpt-130': {
    code: 'CMPT 130',
    title: 'Introduction to Computer Programming I',
    units: 3,
  },
  'chem-120': { code: 'CHEM 120', title: 'General Chemistry I', units: 3 },
  'mse-103': { code: 'MSE 103', title: 'Statics and Dynamics', units: 3 },
  'phys-140': {
    code: 'PHYS 140',
    title: 'Studio Physics — Mechanics & Waves',
    units: 4,
  },
};

export class CanvasSyncError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'CanvasSyncError';
    this.status = status;
  }
}

export function resolveCanvasScraperDir(): string {
  const configured = process.env.CANVAS_SCRAPER_DIR?.trim();
  return configured || DEFAULT_CANVAS_SCRAPER_DIR;
}

function getBreakdownPath(scraperDir: string): string {
  return path.join(scraperDir, '.scraper_data', 'grade_breakdown.json');
}

function getSchemesPath(scraperDir: string): string {
  return path.join(scraperDir, 'scraper', 'grading_schemes.json');
}

function getScraperScriptPath(scraperDir: string): string {
  return path.join(scraperDir, 'scraper', 'scrape_materials.py');
}

function loadDropLowestMap(scraperDir: string): Map<string, number> {
  const map = new Map<string, number>();
  const schemesPath = getSchemesPath(scraperDir);
  if (!fs.existsSync(schemesPath)) {
    return map;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(schemesPath, 'utf8')) as Record<
      string,
      RawSchemeCourse
    >;
    for (const [slug, scheme] of Object.entries(raw)) {
      if (!scheme || !Array.isArray(scheme.categories)) {
        continue;
      }
      for (const cat of scheme.categories as RawSchemeCategory[]) {
        if (
          typeof cat?.name === 'string' &&
          typeof cat.drop_lowest === 'number' &&
          cat.drop_lowest > 0
        ) {
          map.set(
            `${slug.toLowerCase()}::${cat.name.trim().toLowerCase()}`,
            Math.floor(cat.drop_lowest),
          );
        }
      }
    }
  } catch {
    // Non-fatal; drop_lowest hints are optional.
  }
  return map;
}

function formatFallbackCode(slug: string): string {
  return slug.replace(/-/g, ' ').toUpperCase();
}

export function getCanvasStatus(
  scraperDir: string = resolveCanvasScraperDir(),
): CanvasStatusResponse {
  const scriptExists = fs.existsSync(getScraperScriptPath(scraperDir));
  const breakdownPath = getBreakdownPath(scraperDir);
  const hasCachedGrades = fs.existsSync(breakdownPath);
  let lastSyncedAt: string | null = null;

  if (hasCachedGrades) {
    try {
      const parsed = JSON.parse(
        fs.readFileSync(breakdownPath, 'utf8'),
      ) as RawGradeBreakdownFile;
      if (typeof parsed.generatedAt === 'string') {
        lastSyncedAt = parsed.generatedAt;
      }
    } catch {
      lastSyncedAt = null;
    }
  }

  return {
    available: scriptExists || hasCachedGrades,
    hasCachedGrades,
    lastSyncedAt,
    sourceDir: scraperDir,
  };
}

export async function runCanvasScraperScript(
  scraperDir: string = resolveCanvasScraperDir(),
): Promise<void> {
  const scriptPath = getScraperScriptPath(scraperDir);
  if (!fs.existsSync(scriptPath)) {
    throw new CanvasSyncError(
      404,
      `Canvas scraper script not found at ${scriptPath}.`,
    );
  }

  const pythonBin = process.env.CANVAS_PYTHON_BIN?.trim() || 'python3';
  try {
    await execFileAsync(pythonBin, [scriptPath, '--skip-external'], {
      cwd: scraperDir,
      timeout: 180_000,
      maxBuffer: 10 * 1024 * 1024,
    });
  } catch (err) {
    const execErr = err as {
      code?: number | string;
      stderr?: string;
      stdout?: string;
      killed?: boolean;
      message?: string;
    };
    if (execErr.code === 2) {
      throw new CanvasSyncError(
        409,
        'Canvas scraper paused because a CAPTCHA was detected. Please complete verification in your browser and try again.',
      );
    }
    if (execErr.code === 3) {
      throw new CanvasSyncError(
        401,
        'Your Canvas session expired. Re-authenticate using the scraper login script in Desktop/All Classes ANTI, then pull again.',
      );
    }
    if (execErr.killed) {
      throw new CanvasSyncError(
        504,
        'Canvas scraper timed out after 3 minutes. Try pulling the latest cached Canvas grades instead.',
      );
    }
    const detail = (execErr.stderr || execErr.message || '').trim();
    throw new CanvasSyncError(
      502,
      detail
        ? `Canvas scraper failed: ${detail.slice(0, 260)}`
        : 'Canvas scraper failed unexpectedly.',
    );
  }
}

export function readCanvasGradeBreakdown(
  scraperDir: string = resolveCanvasScraperDir(),
  refreshed = false,
): CanvasPullResponse {
  const breakdownPath = getBreakdownPath(scraperDir);
  if (!fs.existsSync(breakdownPath)) {
    throw new CanvasSyncError(
      404,
      `No scraped Canvas grades found at ${breakdownPath}. Try running "Live Refresh from Canvas" first.`,
    );
  }

  let parsed: RawGradeBreakdownFile;
  try {
    parsed = JSON.parse(
      fs.readFileSync(breakdownPath, 'utf8'),
    ) as RawGradeBreakdownFile;
  } catch {
    throw new CanvasSyncError(
      500,
      'Could not parse grade_breakdown.json from Desktop/All Classes ANTI.',
    );
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !parsed.courses ||
    typeof parsed.courses !== 'object'
  ) {
    throw new CanvasSyncError(
      500,
      'grade_breakdown.json is missing its courses object.',
    );
  }

  const dropLowestMap = loadDropLowestMap(scraperDir);
  const generatedAt =
    typeof parsed.generatedAt === 'string'
      ? parsed.generatedAt
      : new Date().toISOString();

  const courses: CanvasPulledCourse[] = [];
  for (const [slug, rawCourse] of Object.entries(
    parsed.courses as Record<string, RawGradeBreakdownCourse>,
  )) {
    if (!rawCourse || typeof rawCourse !== 'object') {
      continue;
    }
    const meta = SLUG_METADATA[slug.toLowerCase()] ?? {
      code: formatFallbackCode(slug),
      title: formatFallbackCode(slug),
      units: 3,
    };

    const categories: CanvasPulledCategory[] = [];
    if (Array.isArray(rawCourse.categories)) {
      for (const rawCat of rawCourse.categories as RawGradeBreakdownCategory[]) {
        if (typeof rawCat?.name !== 'string') {
          continue;
        }
        const weight =
          typeof rawCat.weight === 'number' && Number.isFinite(rawCat.weight)
            ? rawCat.weight
            : 0;
        const earned =
          typeof rawCat.earned === 'number' && Number.isFinite(rawCat.earned)
            ? rawCat.earned
            : 0;
        const possible =
          typeof rawCat.possible === 'number' &&
          Number.isFinite(rawCat.possible)
            ? rawCat.possible
            : 0;
        const percent =
          typeof rawCat.percent === 'number' && Number.isFinite(rawCat.percent)
            ? rawCat.percent
            : null;
        const counted = Array.isArray(rawCat.counted)
          ? rawCat.counted.filter((x): x is string => typeof x === 'string')
          : [];
        const dropLowest = dropLowestMap.get(
          `${slug.toLowerCase()}::${rawCat.name.trim().toLowerCase()}`,
        );

        categories.push({
          name: rawCat.name.trim(),
          weight,
          ...(dropLowest ? { dropLowest } : {}),
          earned,
          possible,
          percent,
          counted,
        });
      }
    }

    courses.push({
      slug,
      code: meta.code,
      title: meta.title,
      term: 'Fall 2026',
      units: meta.units,
      score:
        typeof rawCourse.score === 'number' && Number.isFinite(rawCourse.score)
          ? rawCourse.score
          : null,
      notes: typeof rawCourse.notes === 'string' ? rawCourse.notes : undefined,
      categories,
    });
  }

  return {
    generatedAt,
    sourceDir: scraperDir,
    refreshed,
    courses,
  };
}

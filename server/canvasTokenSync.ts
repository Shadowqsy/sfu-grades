import type {
  CanvasPullResponse,
  CanvasPulledCategory,
  CanvasPulledCourse,
} from '../shared/canvasTypes';
import { CanvasSyncError } from './canvasSync';

const ALLOWED_CANVAS_BASE = 'https://canvas.sfu.ca/api/v1';

interface CanvasApiCourse {
  id: number;
  name?: string;
  course_code?: string;
  workflow_state?: string;
  term?: { name?: string };
}

interface CanvasApiAssignmentGroup {
  id: number;
  name: string;
  group_weight?: number;
  rules?: { drop_lowest?: number };
  assignments?: Array<{
    id: number;
    name: string;
    points_possible?: number | null;
    submission?: {
      score?: number | null;
      excused?: boolean;
      workflow_state?: string;
    };
  }>;
}

async function canvasGet<T>(endpoint: string, token: string): Promise<T> {
  const url = `${ALLOWED_CANVAS_BASE}${endpoint}`;
  let res: Response;
  try {
    res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new CanvasSyncError(
      502,
      'Could not reach canvas.sfu.ca. Check your internet connection and try again.',
    );
  }

  if (res.status === 401 || res.status === 403) {
    throw new CanvasSyncError(
      401,
      'Canvas rejected that access token. Generate a fresh token in Canvas → Account → Settings → New Access Token.',
    );
  }

  if (!res.ok) {
    throw new CanvasSyncError(
      502,
      `SFU Canvas API returned HTTP ${res.status}.`,
    );
  }

  return (await res.json()) as T;
}

function extractSfuCourseCode(course: CanvasApiCourse): string {
  const raw = `${course.course_code ?? ''} ${course.name ?? ''}`;
  const match = raw.match(/\b([A-Z]{2,5})\s*[- ]?\s*(\d{3}[A-Z]?)\b/i);
  if (match) {
    return `${match[1].toUpperCase()} ${match[2].toUpperCase()}`;
  }
  return (course.course_code || course.name || `COURSE ${course.id}`)
    .trim()
    .slice(0, 24);
}

function cleanCourseTitle(course: CanvasApiCourse, code: string): string {
  const raw = (course.name || code).trim();
  const stripped = raw
    .replace(new RegExp(`^${code.replace(/\s+/g, '\\s*')}\\s*[-:–—]?\\s*`, 'i'), '')
    .trim();
  return stripped || raw;
}

/**
 * Pulls the authenticated student's active SFU Canvas courses & graded assignment
 * groups using their own Canvas Personal Access Token.
 * The token is used strictly in-memory for this request and never persisted.
 */
export async function pullCanvasGradesWithToken(
  token: string,
): Promise<CanvasPullResponse> {
  const trimmedToken = token.trim();
  if (!trimmedToken || trimmedToken.length < 10) {
    throw new CanvasSyncError(
      400,
      'Please enter a valid SFU Canvas personal access token.',
    );
  }

  const rawCourses = await canvasGet<CanvasApiCourse[]>(
    '/courses?enrollment_state=active&include[]=term&per_page=30',
    trimmedToken,
  );

  const activeCourses = rawCourses.filter(
    (c) => c && typeof c.id === 'number' && c.workflow_state !== 'deleted',
  );

  const courses: CanvasPulledCourse[] = [];

  for (const course of activeCourses) {
    let groups: CanvasApiAssignmentGroup[];
    try {
      groups = await canvasGet<CanvasApiAssignmentGroup[]>(
        `/courses/${course.id}/assignment_groups?include[]=assignments&include[]=submission&per_page=50`,
        trimmedToken,
      );
    } catch {
      continue;
    }

    const categories: CanvasPulledCategory[] = [];
    for (const group of groups) {
      const assignments = Array.isArray(group.assignments)
        ? group.assignments
        : [];
      const counted: string[] = [];
      let earned = 0;
      let possible = 0;

      for (const asgn of assignments) {
        const sub = asgn.submission;
        const pts = asgn.points_possible;
        if (
          sub &&
          typeof sub.score === 'number' &&
          Number.isFinite(sub.score) &&
          typeof pts === 'number' &&
          Number.isFinite(pts) &&
          pts > 0 &&
          !sub.excused
        ) {
          earned += sub.score;
          possible += pts;
          counted.push(`${asgn.name}: ${sub.score}/${pts}`);
        }
      }

      const weight =
        typeof group.group_weight === 'number' &&
        Number.isFinite(group.group_weight)
          ? group.group_weight
          : 0;

      if (weight <= 0 && counted.length === 0) {
        continue;
      }

      const dropLowest =
        typeof group.rules?.drop_lowest === 'number' &&
        group.rules.drop_lowest > 0
          ? Math.floor(group.rules.drop_lowest)
          : undefined;

      categories.push({
        name: group.name.trim(),
        weight,
        ...(dropLowest ? { dropLowest } : {}),
        earned: Math.round(earned * 1000) / 1000,
        possible: Math.round(possible * 1000) / 1000,
        percent:
          possible > 0 ? Math.round((earned / possible) * 10000) / 100 : null,
        counted,
      });
    }

    if (categories.length === 0) {
      continue;
    }

    // If the Canvas course uses points-based grading (all group_weights are 0),
    // compute proportional weights summing to 100% from each group's total possible points.
    const totalGroupWeight = categories.reduce((sum, c) => sum + c.weight, 0);
    if (totalGroupWeight <= 0) {
      const groupTotals = groups.map((g) => {
        const asgns = Array.isArray(g.assignments) ? g.assignments : [];
        return asgns.reduce(
          (sum, a) =>
            sum +
            (typeof a.points_possible === 'number' && a.points_possible > 0
              ? a.points_possible
              : 0),
          0,
        );
      });
      const totalPointsByName = new Map<string, number>();
      groups.forEach((g, idx) => {
        totalPointsByName.set(g.name.trim(), groupTotals[idx] ?? 0);
      });
      const grandTotalPoints = categories.reduce(
        (sum, c) => sum + (totalPointsByName.get(c.name) || c.possible || 0),
        0,
      );
      if (grandTotalPoints > 0) {
        let assigned = 0;
        categories.forEach((cat, idx) => {
          if (idx === categories.length - 1) {
            cat.weight = Math.max(0, Math.round((100 - assigned) * 10) / 10);
          } else {
            const pts = totalPointsByName.get(cat.name) || cat.possible || 0;
            const w = Math.round((pts / grandTotalPoints) * 1000) / 10;
            cat.weight = w;
            assigned += w;
          }
        });
      } else {
        const equal = Math.round((100 / categories.length) * 10) / 10;
        categories.forEach((cat, idx) => {
          cat.weight =
            idx === categories.length - 1
              ? Math.round((100 - equal * (categories.length - 1)) * 10) / 10
              : equal;
        });
      }
    }

    const code = extractSfuCourseCode(course);
    const title = cleanCourseTitle(course, code);
    const term = course.term?.name?.trim() || 'Fall 2026';

    courses.push({
      slug: code.toLowerCase().replace(/\s+/g, '-'),
      code,
      title,
      term,
      units: 3,
      score: null,
      notes: 'Pulled via SFU Canvas API token',
      categories,
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    sourceDir: 'canvas.sfu.ca',
    refreshed: true,
    courses,
  };
}

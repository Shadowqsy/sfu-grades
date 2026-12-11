import type {
  ComponentScore,
  CourseTemplate,
  SubItemScore,
} from '../../shared/types';

export interface ParsedCanvasPasteItem {
  title: string;
  earned: number;
  total: number;
}

export interface MatchedComponentPreview {
  componentId: string;
  componentName: string;
  items: ParsedCanvasPasteItem[];
  score: ComponentScore;
}

export interface CanvasPastePreview {
  parsedItems: ParsedCanvasPasteItem[];
  matched: MatchedComponentPreview[];
  unmatched: ParsedCanvasPasteItem[];
  scores: Record<string, ComponentScore | null>;
}

const SKIP_TITLE_RE =
  /^(name|due|submitted|status|score|out of|total|assignments|quizzes|labs|midterm exams|final exam|imported assignments|roll call attendance|attendance|click to test a different score|revert to actual score|show all details|arrange by|apply|print grades)$/i;

const DATE_OR_META_LINE_RE =
  /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s+\d{1,2}\b|^\d{1,2}:\d{2}\s*(am|pm)$|^(late|missing|excused|graded|ungraded|submitted)$/i;

function isLikelySummaryTitle(title: string): boolean {
  const t = title.trim();
  if (!t || t.length < 2) {
    return true;
  }
  if (SKIP_TITLE_RE.test(t)) {
    return true;
  }
  if (DATE_OR_META_LINE_RE.test(t)) {
    return true;
  }
  if (/^\d+(?:\.\d+)?%$/.test(t)) {
    return true;
  }
  return false;
}

function parseFraction(text: string): { earned: number; total: number } | null {
  // Matches "26.5 / 30", "1/1", "9.5 out of 10", etc. (skips "- / 10" or "N/A / 10")
  const m = text.match(
    /(?:^|\s)(-?\d+(?:\.\d+)?)\s*(?:\/|out of)\s*(\d+(?:\.\d+)?)(?:\s|$)/i,
  );
  if (!m) {
    return null;
  }
  const earned = Number(m[1]);
  const total = Number(m[2]);
  if (!Number.isFinite(earned) || !Number.isFinite(total) || total <= 0) {
    return null;
  }
  return { earned, total };
}

/**
 * Parses text copied directly from an SFU Canvas Grades page (Cmd+A / Cmd+C).
 * Handles both tab-separated single-line rows and multi-line Chrome/Safari copy blocks.
 */
export function parseCanvasGradesPaste(
  rawText: string,
): ParsedCanvasPasteItem[] {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const results: ParsedCanvasPasteItem[] = [];
  const seen = new Map<string, ParsedCanvasPasteItem>();

  const record = (title: string, earned: number, total: number) => {
    const cleanTitle = title
      .replace(/\s+/g, ' ')
      .replace(/\s*[-–—:]\s*$/, '')
      .trim();
    if (isLikelySummaryTitle(cleanTitle)) {
      return;
    }
    const key = cleanTitle.toLowerCase();
    // Avoid duplicating exact same title; prefer first non-zero or latest
    if (!seen.has(key)) {
      const item: ParsedCanvasPasteItem = { title: cleanTitle, earned, total };
      seen.set(key, item);
      results.push(item);
    }
  };

  let pendingTitle: string | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    // 1. Check "Title: 18/20" format (also supports manual paste of simple lists)
    const colonMatch = line.match(
      /^(.+?):\s*(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/,
    );
    if (colonMatch) {
      const earned = Number(colonMatch[2]);
      const total = Number(colonMatch[3]);
      if (Number.isFinite(earned) && Number.isFinite(total) && total > 0) {
        record(colonMatch[1], earned, total);
        pendingTitle = null;
        continue;
      }
    }

    // 2. Tab-separated row (standard Canvas table copy)
    if (line.includes('\t')) {
      const cols = line
        .split('\t')
        .map((c) => c.trim())
        .filter((c) => c.length > 0);
      if (cols.length >= 2) {
        let foundScore: { earned: number; total: number } | null = null;
        for (let c = cols.length - 1; c >= 1; c -= 1) {
          const frac = parseFraction(cols[c]);
          if (frac) {
            foundScore = frac;
            break;
          }
          // Canvas sometimes splits earned and "/ total" across adjacent cells
          if (
            c >= 2 &&
            /^\/\s*\d+(?:\.\d+)?$/.test(cols[c]) &&
            /^-?\d+(?:\.\d+)?$/.test(cols[c - 1])
          ) {
            const earned = Number(cols[c - 1]);
            const total = Number(cols[c].replace(/^\/\s*/, ''));
            if (Number.isFinite(earned) && Number.isFinite(total) && total > 0) {
              foundScore = { earned, total };
              break;
            }
          }
        }
        if (foundScore) {
          record(cols[0], foundScore.earned, foundScore.total);
          pendingTitle = null;
          continue;
        }
      }
    }

    // 3. Multi-line block: score line following a title line
    const inlineFrac = parseFraction(line);
    if (inlineFrac) {
      // Check if title is on the same line before the fraction
      const prefix = line
        .replace(
          /(-?\d+(?:\.\d+)?)\s*(?:\/|out of)\s*(\d+(?:\.\d+)?).*$/i,
          '',
        )
        .replace(/score\s*:?$/i, '')
        .trim();
      if (prefix && !isLikelySummaryTitle(prefix)) {
        record(prefix, inlineFrac.earned, inlineFrac.total);
        pendingTitle = null;
      } else if (pendingTitle) {
        record(pendingTitle, inlineFrac.earned, inlineFrac.total);
        pendingTitle = null;
      }
      continue;
    }

    // 4. Split earned on one line, "/ total" on next line (Safari/Firefox Canvas copy)
    if (
      /^-?\d+(?:\.\d+)?$/.test(line) &&
      i + 1 < lines.length &&
      /^\/\s*\d+(?:\.\d+)?$/.test(lines[i + 1])
    ) {
      const earned = Number(line);
      const total = Number(lines[i + 1].replace(/^\/\s*/, ''));
      if (
        pendingTitle &&
        Number.isFinite(earned) &&
        Number.isFinite(total) &&
        total > 0
      ) {
        record(pendingTitle, earned, total);
        pendingTitle = null;
        i += 1;
        continue;
      }
    }

    // 5. Remember candidate assignment title for upcoming score lines
    if (
      !isLikelySummaryTitle(line) &&
      !/^-\s*\/\s*\d+/.test(line) &&
      !/^\/\s*\d+/.test(line) &&
      !/^-?\d+(?:\.\d+)?$/.test(line)
    ) {
      pendingTitle = line;
    }
  }

  return results;
}

function normalizeText(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

function scoreComponentMatch(componentName: string, itemTitle: string): number {
  const comp = normalizeText(componentName);
  const title = normalizeText(itemTitle);

  if (title === comp) {
    return 100;
  }

  // Exact numbered quiz/midterm match (e.g. "Quiz 1" -> "Quiz 1 - Adjusted", "Midterm 2" -> "Midterm 2")
  const compQuizNum = comp.match(/^quiz\s*(\d+)$/);
  if (compQuizNum) {
    const rx = new RegExp(`\\bquiz\\s*${compQuizNum[1]}\\b`, 'i');
    return rx.test(title) ? (/adjusted/i.test(title) ? 98 : 95) : 0;
  }

  if (comp.includes('quiz 5') || comp.includes('project + quiz 5')) {
    return /\bquiz\s*5\b|\bprj\b|\bproject\s*quiz\b/i.test(title) ? 95 : 0;
  }

  const compMidtermNum = comp.match(/^midterm\s*(\d+)$/);
  if (compMidtermNum) {
    const rx = new RegExp(`\\bmidterm\\s*${compMidtermNum[1]}\\b`, 'i');
    return rx.test(title) ? 95 : 0;
  }

  if (comp === 'midterm' || comp === 'midterm exam') {
    return /\bmidterm\b/i.test(title) ? 85 : 0;
  }

  if (comp.includes('final')) {
    return /\bfinal\b/i.test(title) ? 90 : 0;
  }

  if (comp.includes('webassign') || comp.includes('ca')) {
    return /^ca\s*\d+\b|\bwebassign\b/i.test(title) ? 90 : 0;
  }

  if (comp.includes('seminar attendance')) {
    return /seminar\s*attendance/i.test(title) ? 95 : 0;
  }

  if (comp.includes('seminar assignment')) {
    return /seminar\s*assignment/i.test(title) ? 95 : 0;
  }

  if (comp.includes('lab report') || comp === 'labs' || comp === 'lab') {
    return /^lab\b|^labex|\blab\s*\d+|\blab\s*report/i.test(title) ? 85 : 0;
  }

  if (comp.includes('quiz')) {
    return /\bquiz\b/i.test(title) && !/\battendance\b/i.test(title) ? 80 : 0;
  }

  if (comp.includes('assignment')) {
    return /\bassignment\b|^a\d+\b|^hw\s*\d+/i.test(title) &&
      !/seminar/i.test(title)
      ? 80
      : 0;
  }

  if (comp.includes('homework')) {
    return /\bhomework\b|^hw\s*\d+/i.test(title) ? 80 : 0;
  }

  if (comp.includes('project')) {
    return /\bproject\b|\bprj\b/i.test(title) ? 80 : 0;
  }

  // Generic token overlap fallback
  const compTokens = comp
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
  if (compTokens.length > 0 && compTokens.every((tok) => title.includes(tok))) {
    return 60;
  }

  return 0;
}

/**
 * Matches parsed Canvas items to a CourseTemplate's components and produces
 * ready-to-save `ComponentScore` entries plus a preview of matched/unmatched items.
 */
export function buildCanvasPastePreview(
  course: CourseTemplate,
  rawText: string,
  existingScores: Record<string, ComponentScore | null> = {},
): CanvasPastePreview {
  const parsedItems = parseCanvasGradesPaste(rawText);
  const buckets = new Map<string, ParsedCanvasPasteItem[]>();
  const unmatched: ParsedCanvasPasteItem[] = [];

  for (const item of parsedItems) {
    let bestCompId: string | null = null;
    let bestScore = 0;

    for (const comp of course.components) {
      const s = scoreComponentMatch(comp.name, item.title);
      if (s > bestScore) {
        bestScore = s;
        bestCompId = comp.id;
      }
    }

    if (bestCompId && bestScore > 0) {
      const list = buckets.get(bestCompId) ?? [];
      list.push(item);
      buckets.set(bestCompId, list);
    } else {
      unmatched.push(item);
    }
  }

  const nextScores: Record<string, ComponentScore | null> = { ...existingScores };
  const matched: MatchedComponentPreview[] = [];

  for (const comp of course.components) {
    const items = buckets.get(comp.id);
    if (!items || items.length === 0) {
      continue;
    }

    let score: ComponentScore;
    if (items.length === 1) {
      score = { earned: items[0].earned, total: items[0].total };
    } else {
      const subItems: SubItemScore[] = items.map((item, idx) => ({
        id: `${comp.id}-paste-${idx + 1}`,
        label: item.title,
        earned: item.earned,
        total: item.total,
      }));
      score = { items: subItems };
    }

    nextScores[comp.id] = score;
    matched.push({
      componentId: comp.id,
      componentName: comp.name,
      items,
      score,
    });
  }

  return {
    parsedItems,
    matched,
    unmatched,
    scores: nextScores,
  };
}

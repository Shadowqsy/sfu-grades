import type { AnyGrade, CourseStanding, CourseTemplate } from '../../shared/types';

export type ShareCardThemeId = 'observatory' | 'aurora' | 'sfu' | 'receipt';

export interface ShareCardCourseRow {
  code: string;
  title: string;
  term: string;
  units: number;
  standing: CourseStanding;
  hideComponents: boolean;
}

export interface ShareCardRenderOptions {
  theme: ShareCardThemeId;
  studentName: string;
  termLabel: string;
  gpa: number | null;
  totalUnits: number;
  standingLabel: string;
  personaTitle?: string;
  personaBadge?: string;
  courses: ShareCardCourseRow[];
  showPercentages: boolean;
  showGpa: boolean;
  showPersona: boolean;
  showProgressBars: boolean;
}

interface ThemePalette {
  bgTop: string;
  bgBottom: string;
  glowA: string;
  glowB: string;
  cardBg: string;
  cardBorder: string;
  accent: string;
  accentSoft: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  barTrack: string;
  barFill: string;
  pillBg: string;
  pillText: string;
  isMono?: boolean;
}

export const SHARE_CARD_THEMES: Record<
  ShareCardThemeId,
  { name: string; subtitle: string; swatch: string; palette: ThemePalette }
> = {
  observatory: {
    name: 'Warm Observatory',
    subtitle: 'Obsidian & coral-amber glow',
    swatch: 'from-[#2e1717] via-[#1e1b24] to-[#141218]',
    palette: {
      bgTop: '#1c1823',
      bgBottom: '#121017',
      glowA: 'rgba(226, 120, 94, 0.28)',
      glowB: 'rgba(108, 205, 181, 0.18)',
      cardBg: 'rgba(34, 30, 42, 0.88)',
      cardBorder: 'rgba(244, 238, 229, 0.11)',
      accent: '#ee9880',
      accentSoft: 'rgba(226, 120, 94, 0.18)',
      textPrimary: '#f4eee5',
      textSecondary: '#cfc6be',
      textMuted: '#8f8488',
      barTrack: 'rgba(255, 255, 255, 0.08)',
      barFill: '#e2785e',
      pillBg: 'rgba(226, 120, 94, 0.2)',
      pillText: '#fad9ce',
    },
  },
  aurora: {
    name: 'Bioluminescent Aurora',
    subtitle: 'Midnight teal & soft mint',
    swatch: 'from-[#102927] via-[#131d28] to-[#0f131c]',
    palette: {
      bgTop: '#102029',
      bgBottom: '#0d111a',
      glowA: 'rgba(108, 205, 181, 0.28)',
      glowB: 'rgba(123, 196, 219, 0.22)',
      cardBg: 'rgba(20, 32, 42, 0.85)',
      cardBorder: 'rgba(154, 227, 207, 0.16)',
      accent: '#6ccdb5',
      accentSoft: 'rgba(108, 205, 181, 0.16)',
      textPrimary: '#eef7f5',
      textSecondary: '#bfd6d2',
      textMuted: '#789695',
      barTrack: 'rgba(154, 227, 207, 0.1)',
      barFill: '#6ccdb5',
      pillBg: 'rgba(108, 205, 181, 0.2)',
      pillText: '#c7f2e5',
    },
  },
  sfu: {
    name: 'SFU Crimson Gold',
    subtitle: 'Burnaby Mountain pride',
    swatch: 'from-[#4d1421] via-[#261219] to-[#140d11]',
    palette: {
      bgTop: '#3a111c',
      bgBottom: '#160c11',
      glowA: 'rgba(204, 6, 51, 0.34)',
      glowB: 'rgba(236, 192, 112, 0.22)',
      cardBg: 'rgba(42, 18, 25, 0.86)',
      cardBorder: 'rgba(244, 211, 149, 0.18)',
      accent: '#ecc070',
      accentSoft: 'rgba(236, 192, 112, 0.16)',
      textPrimary: '#faf3eb',
      textSecondary: '#dec8be',
      textMuted: '#a28382',
      barTrack: 'rgba(255, 255, 255, 0.1)',
      barFill: '#e05363',
      pillBg: 'rgba(236, 192, 112, 0.2)',
      pillText: '#f9e4be',
    },
  },
  receipt: {
    name: 'Transcript Receipt',
    subtitle: 'Warm parchment & mono print',
    swatch: 'from-[#f4eee5] via-[#ebe2d5] to-[#dfd3c3]',
    palette: {
      bgTop: '#f5efe6',
      bgBottom: '#e9dfd1',
      glowA: 'rgba(212, 98, 76, 0.08)',
      glowB: 'rgba(61, 155, 133, 0.08)',
      cardBg: 'rgba(255, 252, 247, 0.92)',
      cardBorder: 'rgba(43, 38, 50, 0.15)',
      accent: '#b84a39',
      accentSoft: 'rgba(184, 74, 57, 0.1)',
      textPrimary: '#1f1b24',
      textSecondary: '#4e4652',
      textMuted: '#7c7380',
      barTrack: 'rgba(31, 27, 36, 0.09)',
      barFill: '#b84a39',
      pillBg: 'rgba(184, 74, 57, 0.12)',
      pillText: '#8f3325',
      isMono: true,
    },
  },
};

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function formatGradeText(
  grade: AnyGrade | null,
  pct: number | null,
  showPercentages: boolean,
): string {
  if (!grade && pct === null) {
    return 'In Progress';
  }
  if (showPercentages && pct !== null) {
    return grade ? `${grade} · ${pct.toFixed(1)}%` : `${pct.toFixed(1)}%`;
  }
  return grade ?? '—';
}

/**
 * Renders a crisp 2x Retina PNG data URL of the customized SFU Grade Share Card
 * using pure HTML5 Canvas (zero external libraries, works offline & on GitHub Pages).
 */
export function renderShareCardToDataUrl(
  options: ShareCardRenderOptions,
): string {
  const { palette } = SHARE_CARD_THEMES[options.theme];
  const visibleCourses = options.courses.slice(0, 8);
  const rowHeight = options.showProgressBars ? 72 : 56;
  const width = 900;
  const headerHeight = options.showGpa ? 250 : 175;
  const personaHeight =
    options.showPersona && options.personaTitle ? 74 : 0;
  const coursesHeight = Math.max(1, visibleCourses.length) * rowHeight + 48;
  const footerHeight = 76;
  const height = headerHeight + personaHeight + coursesHeight + footerHeight + 60;

  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize canvas 2D context.');
  }
  ctx.scale(scale, scale);

  const fontSans = palette.isMono
    ? '"JetBrains Mono", ui-monospace, Menlo, monospace'
    : '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const fontMono = '"JetBrains Mono", ui-monospace, Menlo, monospace';

  // Background gradient
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, palette.bgTop);
  bgGrad.addColorStop(1, palette.bgBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Ambient futuristic radial glows
  const glow1 = ctx.createRadialGradient(140, 80, 10, 140, 80, 420);
  glow1.addColorStop(0, palette.glowA);
  glow1.addColorStop(1, 'transparent');
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, width, height);

  const glow2 = ctx.createRadialGradient(width - 120, height - 100, 10, width - 120, height - 100, 400);
  glow2.addColorStop(0, palette.glowB);
  glow2.addColorStop(1, 'transparent');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, width, height);

  // Outer frame card
  const pad = 36;
  drawRoundedRect(ctx, pad, pad, width - pad * 2, height - pad * 2, 28);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = palette.cardBorder;
  ctx.stroke();

  let y = pad + 44;
  const innerX = pad + 40;
  const innerW = width - (pad + 40) * 2;

  // Top label pill
  ctx.font = `600 13px ${fontMono}`;
  ctx.fillStyle = palette.accent;
  ctx.fillText(
    `SFU GRADE CARD  ·  ${options.termLabel.toUpperCase()}`,
    innerX,
    y,
  );

  // Student name
  y += 42;
  ctx.font = `800 36px ${fontSans}`;
  ctx.fillStyle = palette.textPrimary;
  ctx.fillText(options.studentName, innerX, y);

  // GPA Hero Box
  if (options.showGpa) {
    y += 28;
    drawRoundedRect(ctx, innerX, y, innerW, 96, 18);
    ctx.fillStyle = palette.accentSoft;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = palette.cardBorder;
    ctx.stroke();

    ctx.font = `600 12px ${fontMono}`;
    ctx.fillStyle = palette.textSecondary;
    ctx.fillText('SFU 4.33 GPA', innerX + 24, y + 32);

    ctx.font = `800 42px ${fontMono}`;
    ctx.fillStyle = palette.textPrimary;
    const gpaStr = options.gpa !== null ? options.gpa.toFixed(2) : '—';
    ctx.fillText(gpaStr, innerX + 24, y + 78);

    // Standing + Units on right side of GPA box
    ctx.textAlign = 'right';
    ctx.font = `700 18px ${fontSans}`;
    ctx.fillStyle = palette.accent;
    ctx.fillText(options.standingLabel, innerX + innerW - 24, y + 46);

    ctx.font = `500 14px ${fontMono}`;
    ctx.fillStyle = palette.textSecondary;
    ctx.fillText(
      `${visibleCourses.length} course${visibleCourses.length === 1 ? '' : 's'}  ·  ${options.totalUnits} units`,
      innerX + innerW - 24,
      y + 72,
    );
    ctx.textAlign = 'left';
    y += 118;
  } else {
    y += 30;
  }

  // Persona Strip
  if (options.showPersona && options.personaTitle) {
    drawRoundedRect(ctx, innerX, y, innerW, 52, 14);
    ctx.fillStyle = palette.barTrack;
    ctx.fill();
    ctx.font = `600 15px ${fontSans}`;
    ctx.fillStyle = palette.textPrimary;
    const badge = options.personaBadge ? `${options.personaBadge}  ` : '';
    ctx.fillText(`${badge}${options.personaTitle}`, innerX + 20, y + 32);
    y += 72;
  }

  // Divider
  ctx.beginPath();
  ctx.moveTo(innerX, y);
  ctx.lineTo(innerX + innerW, y);
  ctx.strokeStyle = palette.cardBorder;
  ctx.lineWidth = 1;
  ctx.stroke();
  y += 28;

  // Courses list
  if (visibleCourses.length === 0) {
    ctx.font = `500 16px ${fontSans}`;
    ctx.fillStyle = palette.textMuted;
    ctx.fillText('No public courses selected for this term.', innerX, y + 20);
    y += 56;
  } else {
    for (const row of visibleCourses) {
      ctx.font = `700 18px ${fontSans}`;
      ctx.fillStyle = palette.textPrimary;
      ctx.fillText(row.code, innerX, y + 18);

      ctx.font = `500 13px ${fontSans}`;
      ctx.fillStyle = palette.textMuted;
      const truncatedTitle =
        row.title.length > 40 ? `${row.title.slice(0, 39)}…` : row.title;
      ctx.fillText(`${truncatedTitle} · ${row.units}u`, innerX, y + 38);

      // Right-aligned grade pill
      const gradeLabel = formatGradeText(
        row.standing.letterGrade,
        row.standing.currentPercentage,
        options.showPercentages,
      );
      ctx.font = `700 14px ${fontMono}`;
      const pillTextW = ctx.measureText(gradeLabel).width;
      const pillW = pillTextW + 26;
      const pillX = innerX + innerW - pillW;
      drawRoundedRect(ctx, pillX, y + 4, pillW, 30, 10);
      ctx.fillStyle = palette.pillBg;
      ctx.fill();
      ctx.fillStyle = palette.pillText;
      ctx.fillText(gradeLabel, pillX + 13, y + 24);

      if (options.showProgressBars) {
        const pct = Math.max(
          0,
          Math.min(100, row.standing.currentPercentage ?? 0),
        );
        const barY = y + 50;
        drawRoundedRect(ctx, innerX, barY, innerW, 7, 4);
        ctx.fillStyle = palette.barTrack;
        ctx.fill();
        if (pct > 0) {
          drawRoundedRect(ctx, innerX, barY, (innerW * pct) / 100, 7, 4);
          ctx.fillStyle = palette.barFill;
          ctx.fill();
        }
      }

      y += rowHeight;
    }
  }

  // Footer
  const footerY = height - pad - 24;
  ctx.font = `500 12px ${fontMono}`;
  ctx.fillStyle = palette.textMuted;
  ctx.fillText('SFU Grade Tracker · 4.33 Scale', innerX, footerY);
  ctx.textAlign = 'right';
  ctx.fillText(new Date().toLocaleDateString(), innerX + innerW, footerY);
  ctx.textAlign = 'left';

  return canvas.toDataURL('image/png');
}

/**
 * Formats a sleek Discord / iMessage text summary of the customized Share Card.
 */
export function formatShareCardText(options: ShareCardRenderOptions): string {
  const lines: string[] = [
    `🎓 ${options.studentName}'s SFU Grade Card (${options.termLabel})`,
  ];
  if (options.showGpa && options.gpa !== null) {
    lines.push(
      `📊 GPA: ${options.gpa.toFixed(2)} / 4.33 (${options.standingLabel}) · ${options.totalUnits} units`,
    );
  }
  if (options.showPersona && options.personaTitle) {
    lines.push(
      `✨ Archetype: ${options.personaBadge ? `${options.personaBadge} ` : ''}${options.personaTitle}`,
    );
  }
  if (options.courses.length > 0) {
    lines.push('');
    for (const c of options.courses) {
      const label = formatGradeText(
        c.standing.letterGrade,
        c.standing.currentPercentage,
        options.showPercentages,
      );
      lines.push(`• ${c.code} (${c.units}u): ${label}`);
    }
  }
  return lines.join('\n');
}

export function sortShareCourses(
  courses: Array<{ course: CourseTemplate; standing: CourseStanding; hideComponents: boolean }>,
): ShareCardCourseRow[] {
  return [...courses]
    .sort((a, b) => {
      const pctDiff =
        (b.standing.currentPercentage ?? -1) -
        (a.standing.currentPercentage ?? -1);
      if (pctDiff !== 0) {
        return pctDiff;
      }
      return a.course.code.localeCompare(b.course.code);
    })
    .map(({ course, standing, hideComponents }) => ({
      code: course.code,
      title: course.title,
      term: course.term,
      units: course.units,
      standing,
      hideComponents,
    }));
}

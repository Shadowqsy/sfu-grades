import { describe, expect, it } from 'vitest';
import type { CourseTemplate } from '../../shared/types';
import { SFU_COURSE_PRESETS, buildPresetCoursePayload } from './sfuCoursePresets';
import {
  buildCanvasPastePreview,
  parseCanvasGradesPaste,
} from './canvasPasteParser';

describe('canvasPasteParser', () => {
  it('parses tab-separated Canvas Grades table rows and skips ungraded/header rows', () => {
    const pasted = `
Name\tDue\tSubmitted\tStatus\tScore\tOut of
Assignment 01\tSep 18 by 11:59pm\tSep 18 at 10:12pm\t\t17 / 25
Assignment 02\tSep 25 by 11:59pm\tSep 25 at 9:00pm\t\t15 / 15
Labex_01\tOct 2 by 11:59pm\t\t\t100 / 100
Midterm\tOct 22\t\t\t34 / 40
Final Exam\tDec 17\t\t\t- / 100
Total\t\t\t\t87.35%
    `;

    const items = parseCanvasGradesPaste(pasted);
    expect(items).toEqual([
      { title: 'Assignment 01', earned: 17, total: 25 },
      { title: 'Assignment 02', earned: 15, total: 15 },
      { title: 'Labex_01', earned: 100, total: 100 },
      { title: 'Midterm', earned: 34, total: 40 },
    ]);
  });

  it('parses multi-line Safari/Chrome Canvas copy blocks', () => {
    const pasted = `
Midterm 1
Oct 7 by 11:59pm
26.5
/ 30
Midterm 2
Nov 18 by 11:59pm
27 / 30
CA1 - Sections 1.1-1.5
60 / 61
    `;

    const items = parseCanvasGradesPaste(pasted);
    expect(items).toEqual([
      { title: 'Midterm 1', earned: 26.5, total: 30 },
      { title: 'Midterm 2', earned: 27, total: 30 },
      { title: 'CA1 - Sections 1.1-1.5', earned: 60, total: 61 },
    ]);
  });

  it('matches pasted MSE 103 Canvas items onto the MSE 103 course template', () => {
    const msePreset = SFU_COURSE_PRESETS.find((p) => p.code === 'MSE 103')!;
    const template: CourseTemplate = {
      id: 'course-mse',
      roomId: 'room-1',
      createdAt: '2026-12-10T00:00:00.000Z',
      ...buildPresetCoursePayload(msePreset),
    };

    const preview = buildCanvasPastePreview(
      template,
      `
Assignment 01\tSep 18\t17 / 25
Assignment 02\tSep 25\t15 / 15
Labex_01\tOct 2\t100 / 100
Labex_02\tNov 2\t96 / 100
Midterm\tOct 22\t34 / 40
Random Bonus Survey\tNov 5\t1 / 1
      `,
    );

    expect(preview.matched.map((m) => m.componentName)).toEqual([
      'Assignments',
      'Lab Reports',
      'Midterm',
    ]);
    expect(preview.unmatched).toEqual([
      { title: 'Random Bonus Survey', earned: 1, total: 1 },
    ]);

    const midtermId = template.components.find((c) => c.name === 'Midterm')!.id;
    expect(preview.scores[midtermId]).toEqual({ earned: 34, total: 40 });
  });
});

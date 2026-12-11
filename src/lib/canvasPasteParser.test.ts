import { describe, expect, it } from 'vitest';
import type { CourseTemplate } from '../../shared/types';
import { SFU_COURSE_PRESETS, buildPresetCoursePayload } from './sfuCoursePresets';
import {
  buildAutoTemplateFromPaste,
  buildCanvasPastePreview,
  parseCanvasGradeDistribution,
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

  it('extracts Canvas grade distribution sidebar and auto-generates a full course template with grades', () => {
    const pasted = `
CMPT 225 D100 Data Structures and Programming
Grades for Student
Name\tDue\tScore\tOut of
Assignment 1\tSep 20\t18 / 20
Assignment 2\tOct 4\t19 / 20
Midterm\tOct 25\t42 / 50
Final Exam\tDec 14\t- / 100

Assignments are weighted by group:
Group\tWeight
Assignments\t25%
Midterm\t30%
Final Exam\t45%
Total\t100%
    `;

    const dist = parseCanvasGradeDistribution(pasted);
    expect(dist).toEqual([
      { name: 'Assignments', weight: 25 },
      { name: 'Midterm', weight: 30 },
      { name: 'Final Exam', weight: 45 },
    ]);

    const auto = buildAutoTemplateFromPaste(pasted);
    expect(auto).not.toBeNull();
    expect(auto!.inferredCode).toBe('CMPT 225');
    expect(auto!.weightSource).toBe('canvas_sidebar');
    expect(auto!.templatePayload.code).toBe('CMPT 225');
    expect(auto!.templatePayload.components.map((c) => [c.name, c.weight])).toEqual([
      ['Assignments', 25],
      ['Midterm', 30],
      ['Final Exam', 45],
    ]);
    expect(auto!.preview.matched.map((m) => m.componentName)).toEqual([
      'Assignments',
      'Midterm',
    ]);
  });

  it('infers proportional groups when Canvas paste has no weight sidebar', () => {
    const pasted = `
STAT 270
Assignment 1\tSep 20\t9 / 10
Assignment 2\tOct 4\t10 / 10
Midterm 1\tOct 18\t24 / 30
Midterm 2\tNov 15\t45 / 50
    `;

    const auto = buildAutoTemplateFromPaste(pasted);
    expect(auto).not.toBeNull();
    expect(auto!.inferredCode).toBe('STAT 270');
    expect(auto!.weightSource).toBe('inferred_from_items');
    const totalWeight = auto!.templatePayload.components.reduce(
      (sum, c) => sum + c.weight,
      0,
    );
    expect(totalWeight).toBeCloseTo(100, 1);
    expect(auto!.preview.matched.length).toBe(3);
  });

  it('parses CourSys, Crowdmark, and WebAssign formats including percentage-only rows without misreading Canvas weight sidebar', () => {
    const pasted = `
Activity\tMark\tPercent
Quiz 1 - Adjusted\t9 / 10 (90.0%)
Midterm\t37.5 / 41\t91.5%
Lab 1\t95%
Quiz 2: 88.5%

Midterm 2
Graded
27 / 30
90%

WebAssign CA3
98.4%

Assignments are weighted by group:
Group\tWeight
Labs\t10%
Midterm\t25%
Final Exam\t35%
Total\t100%
    `;

    const items = parseCanvasGradesPaste(pasted);
    expect(items).toEqual([
      { title: 'Quiz 1 - Adjusted', earned: 9, total: 10 },
      { title: 'Midterm', earned: 37.5, total: 41 },
      { title: 'Lab 1', earned: 95, total: 100 },
      { title: 'Quiz 2', earned: 88.5, total: 100 },
      { title: 'Midterm 2', earned: 27, total: 30 },
      { title: 'WebAssign CA3', earned: 98.4, total: 100 },
    ]);
  });

  it('parses real SFU MATH 150/151 Canvas Cmd+A copy with separate Score/Out of columns and group subtitles', () => {
    const mathCanvasCopy = `
MATH 150 D100 Calculus I with Review
Grades for Student
Name\tDue\tSubmitted\tStatus\tScore\tOut of
CA1 - Sections 1.1-1.5, 2.1
WebAssign CAs\tSep 15 by 11:59pm\tSep 15 at 8:42pm\tClick to test a different score 60\t61
CA2 - Sections 2.2, 2.3
WebAssign CAs\tSep 22 by 11:59pm\tSep 22 at 10:11pm\t38\t38
Quiz 1
Quizzes\tSep 25 by 11:59pm\t\t8\t8
Quiz 2
Quizzes
Oct 2 by 11:59pm
Click to test a different score
7.5
8
Midterm 1
Midterm 1\tOct 7 by 11:59pm\t\t26.5\t30
Final Exam
Final Exam\tDec 9 by 11:59pm\t\t-\t100

Assignments are weighted by group:
Group\tWeight
WebAssign CAs\t10%
Quizzes\t10%
Midterm 1\t15%
Midterm 2\t20%
Final Exam\t40%
Total\t95%
    `;

    const auto = buildAutoTemplateFromPaste(mathCanvasCopy);
    expect(auto).not.toBeNull();
    expect(auto!.preview.parsedItems).toEqual([
      {
        title: 'CA1 - Sections 1.1-1.5, 2.1',
        earned: 60,
        total: 61,
        groupName: 'WebAssign CAs',
      },
      {
        title: 'CA2 - Sections 2.2, 2.3',
        earned: 38,
        total: 38,
        groupName: 'WebAssign CAs',
      },
      {
        title: 'Quiz 1',
        earned: 8,
        total: 8,
        groupName: 'Quizzes',
      },
      {
        title: 'Quiz 2',
        earned: 7.5,
        total: 8,
        groupName: 'Quizzes',
      },
      {
        title: 'Midterm 1',
        earned: 26.5,
        total: 30,
        groupName: 'Midterm 1',
      },
    ]);
    expect(auto!.preview.matched.map((m) => m.componentName)).toEqual([
      'WebAssign CAs',
      'Quizzes',
      'Midterm 1',
    ]);
  });
});

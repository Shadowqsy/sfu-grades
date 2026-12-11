import { describe, expect, it } from 'vitest';
import type { CourseTemplate } from '../../shared/types';
import type { CanvasPulledCourse } from '../../shared/canvasTypes';
import {
  buildCourseTemplateFromCanvas,
  findMatchingCourseTemplate,
  mapCanvasCourseToScores,
  parseCountedEntry,
} from './canvasImport';

describe('canvasImport', () => {
  it('parses Canvas counted entries including decimals and colons in titles', () => {
    expect(parseCountedEntry('Lab 5: 0.9/1')).toEqual({
      label: 'Lab 5',
      earned: 0.9,
      total: 1,
    });
    expect(parseCountedEntry('CA1 - Sections 1.1-1.5, 2.1: 60/61')).toEqual({
      label: 'CA1 - Sections 1.1-1.5, 2.1',
      earned: 60,
      total: 61,
    });
    expect(parseCountedEntry('Midterm 1: 26.5/30')).toEqual({
      label: 'Midterm 1',
      earned: 26.5,
      total: 30,
    });
    expect(parseCountedEntry('Invalid line')).toBeNull();
  });

  it('maps CMPT 130 aggregated Canvas Quizzes into split preset quiz components', () => {
    const canvasCmpt: CanvasPulledCourse = {
      slug: 'cmpt-130',
      code: 'CMPT 130',
      title: 'Introduction to Computer Programming I',
      term: 'Fall 2026',
      units: 3,
      score: 94.31,
      categories: [
        {
          name: 'Labs',
          weight: 10,
          earned: 11.8,
          possible: 12,
          percent: 98.33,
          counted: ['Lab 1: 1/1', 'Lab 5: 0.9/1'],
        },
        {
          name: 'Quizzes',
          weight: 30,
          earned: 28.6,
          possible: 30,
          percent: 95.33,
          counted: [
            'Quiz 5 (Prj): 13/13',
            'Quiz 1 - Adjusted: 9/10',
            'Quiz 2 - Adjusted: 9/10',
            'Quiz 3 - Adjusted: 9/10',
            'Quiz 4 - Adjusted: 10/10',
          ],
        },
        {
          name: 'Midterm',
          weight: 25,
          earned: 37.5,
          possible: 41,
          percent: 91.46,
          counted: ['Midterm: 37.5/41'],
        },
        {
          name: 'Final Exam',
          weight: 35,
          earned: 0,
          possible: 0,
          percent: null,
          counted: [],
        },
      ],
    };

    const payload = buildCourseTemplateFromCanvas(canvasCmpt);
    const template: CourseTemplate = {
      id: 'course-cmpt-130',
      roomId: 'room-1',
      createdAt: '2026-12-10T00:00:00.000Z',
      ...payload,
    };

    const scores = mapCanvasCourseToScores(template, canvasCmpt);
    const byName = (name: string) =>
      scores[template.components.find((c) => c.name === name)!.id];

    expect(byName('Labs')).toEqual({
      items: [
        {
          id: expect.any(String),
          label: 'Lab 1',
          earned: 1,
          total: 1,
        },
        {
          id: expect.any(String),
          label: 'Lab 5',
          earned: 0.9,
          total: 1,
        },
      ],
    });
    expect(byName('Quiz 1')).toEqual({ earned: 9, total: 10 });
    expect(byName('Quiz 4')).toEqual({ earned: 10, total: 10 });
    expect(byName('Project + Quiz 5')).toEqual({ earned: 13, total: 13 });
    expect(byName('Midterm')).toEqual({ earned: 37.5, total: 41 });
    expect(byName('Final Exam')).toBeUndefined();
  });

  it('matches math-150 Canvas course to an existing MATH 151 room template', () => {
    const math151: CourseTemplate = {
      id: 'course-math-151',
      roomId: 'room-1',
      code: 'MATH 151',
      title: 'Calculus I',
      term: 'Fall 2026',
      units: 3,
      cutoffPreset: 'standard',
      customCutoffs: buildCourseTemplateFromCanvas({
        slug: 'math-150',
        code: 'MATH 151',
        title: 'Calculus I',
        term: 'Fall 2026',
        units: 3,
        score: 92.45,
        categories: [],
      }).customCutoffs,
      components: [],
      createdAt: '2026-12-10T00:00:00.000Z',
    };

    const matched = findMatchingCourseTemplate([math151], {
      slug: 'math-150',
      code: 'MATH 150',
      title: 'Calculus I with Review',
      term: 'Fall 2026',
      units: 4,
      score: 92.45,
      categories: [],
    });
    expect(matched?.id).toBe('course-math-151');
  });
});

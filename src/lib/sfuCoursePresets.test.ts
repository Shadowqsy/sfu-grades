import { describe, expect, it } from 'vitest';
import {
  SFU_COURSE_PRESETS,
  buildPresetCoursePayload,
} from './sfuCoursePresets';

describe('SFU_COURSE_PRESETS', () => {
  it('includes MATH 151, CMPT 130, CHEM 120, and MSE 103 with 100% total weights', () => {
    const codes = SFU_COURSE_PRESETS.map((p) => p.code);
    expect(codes).toEqual(['MATH 151', 'CMPT 130', 'CHEM 120', 'MSE 103']);

    for (const preset of SFU_COURSE_PRESETS) {
      const totalWeight = preset.components.reduce(
        (sum, c) => sum + c.weight,
        0,
      );
      expect(totalWeight).toBe(100);
      expect(preset.units).toBeGreaterThan(0);
    }
  });

  it('matches the exact syllabus breakdowns from All Classes ANTI', () => {
    const byCode = new Map(SFU_COURSE_PRESETS.map((p) => [p.code, p]));

    const math = byCode.get('MATH 151')!;
    expect(math.components).toEqual([
      { name: 'Seminar Attendance', weight: 3 },
      { name: 'Seminar Assignments', weight: 2 },
      { name: 'WebAssign CAs', weight: 10 },
      { name: 'Quizzes', weight: 10, dropLowest: 1 },
      { name: 'Midterm 1', weight: 15 },
      { name: 'Midterm 2', weight: 20 },
      { name: 'Final Exam', weight: 40 },
    ]);

    const cmpt = byCode.get('CMPT 130')!;
    expect(cmpt.components).toEqual([
      { name: 'Labs', weight: 10 },
      { name: 'Quiz 1', weight: 3 },
      { name: 'Quiz 2', weight: 5 },
      { name: 'Quiz 3', weight: 6 },
      { name: 'Quiz 4', weight: 6 },
      { name: 'Project + Quiz 5', weight: 10 },
      { name: 'Midterm', weight: 25 },
      { name: 'Final Exam', weight: 35 },
    ]);

    const chem = byCode.get('CHEM 120')!;
    expect(chem.components).toEqual([
      { name: 'Midterm', weight: 35 },
      { name: 'Final Exam', weight: 65 },
    ]);

    const mse = byCode.get('MSE 103')!;
    expect(mse.components).toEqual([
      { name: 'Assignments', weight: 15 },
      { name: 'Lab Reports', weight: 10 },
      { name: 'Midterm', weight: 35 },
      { name: 'Final Exam', weight: 40 },
    ]);
  });

  it('builds valid CourseTemplate payloads with unique component IDs', () => {
    const payload = buildPresetCoursePayload(SFU_COURSE_PRESETS[0]);
    expect(payload.code).toBe('MATH 151');
    expect(payload.customCutoffs['A+']).toBe(95);
    expect(payload.customCutoffs.F).toBe(0);
    const ids = new Set(payload.components.map((c) => c.id));
    expect(ids.size).toBe(payload.components.length);
    const quizzes = payload.components.find((c) => c.name === 'Quizzes');
    expect(quizzes?.dropLowest).toBe(1);
  });
});

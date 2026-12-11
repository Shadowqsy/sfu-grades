import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CUTOFF_PRESETS } from '../../shared/sfuGrading';
import type { RoomSnapshot } from '../../shared/types';
import { createSampleRoomSnapshot } from '../lib/storage';
import { CourseLibraryView } from './CourseLibraryView';
import { ShareModal } from './ShareModal';

describe('CourseLibraryView dropLowest rendering', () => {
  it('omits drop-lowest badge and literal "0" when dropLowest is 0', () => {
    const snapshot: RoomSnapshot = {
      room: {
        id: 'room-1',
        code: 'SFU-TEST',
        name: 'Test Room',
        createdAt: '2026-09-01T00:00:00.000Z',
      },
      members: [
        {
          id: 'member-1',
          roomId: 'room-1',
          displayName: 'Alex',
          color: '#CC0633',
          createdAt: '2026-09-01T00:00:00.000Z',
        },
      ],
      courses: [
        {
          id: 'course-1',
          roomId: 'room-1',
          code: 'CMPT 225',
          title: 'Data Structures',
          term: 'Fall 2026',
          units: 3,
          cutoffPreset: 'fas',
          customCutoffs: { ...CUTOFF_PRESETS.fas.cutoffs },
          components: [
            { id: 'c-labs', name: 'Labs', weight: 15, dropLowest: 0 },
            { id: 'c-quizzes', name: 'Quizzes', weight: 25, dropLowest: 2 },
          ],
          createdAt: '2026-09-01T00:00:00.000Z',
        },
      ],
      enrollments: [],
    };

    const html = renderToStaticMarkup(
      <CourseLibraryView
        snapshot={snapshot}
        activeMemberId="member-1"
        onJoinCourse={() => {}}
        onOpenCourse={() => {}}
        onAddCourse={() => {}}
      />,
    );

    expect(html).toContain('Labs');
    expect(html).toContain('15%');
    expect(html).not.toContain('15%</span>0<');
    expect(html).not.toContain('drop 0');
    expect(html).toContain('Quizzes');
    expect(html).toContain('drop 2');
  });
});

describe('ShareModal fail-closed export', () => {
  it('fails closed instead of widening to room export when activeMemberId is missing from snapshot', () => {
    const sample = createSampleRoomSnapshot('SFU-DEMO');

    const html = renderToStaticMarkup(
      <ShareModal
        isOpen
        snapshot={sample}
        activeMemberId="missing-member-id"
        onClose={() => {}}
        onImportSnapshot={() => {}}
      />,
    );

    expect(html).toContain('Member &quot;missing-member-id&quot; not found in room snapshot');
    expect(html).not.toContain('Copy Link');
    expect(html).not.toContain('Copy Code');
  });
});

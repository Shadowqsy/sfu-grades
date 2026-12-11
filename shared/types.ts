export type LetterGrade =
  | 'A+'
  | 'A'
  | 'A-'
  | 'B+'
  | 'B'
  | 'B-'
  | 'C+'
  | 'C'
  | 'C-'
  | 'D'
  | 'F';

export type SpecialGrade = 'N' | 'FD' | 'P' | 'CR' | 'W' | 'AU';

export type AnyGrade = LetterGrade | SpecialGrade;

export type Visibility = 'components' | 'final_only' | 'private';

export type CutoffTable = Record<LetterGrade, number>;

export type CutoffPresetId = 'standard' | 'fas' | 'siat' | 'beedie';

export interface CutoffPreset {
  id: CutoffPresetId;
  label: string;
  cutoffs: CutoffTable;
}

export interface SubItemScore {
  id: string;
  label: string;
  earned: number;
  total: number;
}

export interface ComponentDefinition {
  id: string;
  name: string;
  weight: number;
  dropLowest?: number;
}

export type ComponentScore =
  | { earned: number; total: number }
  | { items: SubItemScore[] };

export interface CourseTemplate {
  id: string;
  roomId: string;
  code: string;
  title: string;
  term: string;
  units: number;
  cutoffPreset: string;
  customCutoffs: CutoffTable;
  components: ComponentDefinition[];
  createdAt: string;
}

export interface Enrollment {
  id: string;
  memberId: string;
  courseTemplateId: string;
  mode: 'components' | 'direct_grade';
  directGrade?: AnyGrade;
  directPercentage?: number;
  scores: Record<string, ComponentScore | null>;
  visibility: Visibility;
  updatedAt: string;
}

export interface Member {
  id: string;
  roomId: string;
  displayName: string;
  color: string;
  createdAt: string;
}

export interface Room {
  id: string;
  code: string;
  name: string;
  createdAt: string;
}

export interface RoomSnapshot {
  room: Room;
  members: Member[];
  courses: CourseTemplate[];
  enrollments: Enrollment[];
}

export interface CourseStanding {
  currentPercentage: number | null;
  completedWeight: number;
  totalConfiguredWeight: number;
  guaranteedMinimum: number | null;
  letterGrade: AnyGrade | null;
  gpaPoints: number | null;
  componentPercentages: Record<string, number | null>;
}

export interface NeededForTargetResult {
  neededPercentage: number | null;
  remainingWeight: number;
  achievable: boolean;
}

export interface GpaResult {
  gpa: number | null;
  gpaUnits: number;
  totalUnits: number;
}

export interface PublicEnrollmentSummary {
  enrollment: Enrollment;
  standing: CourseStanding;
  hiddenComponents: boolean;
}

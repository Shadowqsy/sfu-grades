export interface CanvasPulledCategory {
  name: string;
  weight: number;
  dropLowest?: number;
  earned: number;
  possible: number;
  percent: number | null;
  counted: string[];
}

export interface CanvasPulledCourse {
  slug: string;
  code: string;
  title: string;
  term: string;
  units: number;
  score: number | null;
  notes?: string;
  categories: CanvasPulledCategory[];
}

export interface CanvasStatusResponse {
  available: boolean;
  hasCachedGrades: boolean;
  lastSyncedAt: string | null;
  sourceDir: string;
}

export interface CanvasPullResponse {
  generatedAt: string;
  sourceDir: string;
  refreshed: boolean;
  courses: CanvasPulledCourse[];
}

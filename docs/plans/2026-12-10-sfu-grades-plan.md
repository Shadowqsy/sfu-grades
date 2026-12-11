# SFU Grade Tracker & Friend Comparison App — Execution Plan

Spec: `/Users/echingfung/.gemini/antigravity-cli/brain/e61530bc-1649-44a1-882e-f4af54552ef1/implementation_plan.md`

## Global Constraints

- **SFU 4.33 GPA Scale (exact values):**
  - `A+`: `4.33`, `A`: `4.00`, `A-`: `3.67`, `B+`: `3.33`, `B`: `3.00`, `B-`: `2.67`, `C+`: `2.33`, `C`: `2.00`, `C-`: `1.67`, `D`: `1.00`, `F`: `0.00`
  - Special GPA-0 grades: `N`: `0.00`, `FD`: `0.00`
  - GPA-excluded grades: `P`, `CR`, `W`, `AU` (excluded from both grade points and GPA units denominator)
- **Dual-mode architecture (Option 1 + Option 2):**
  - **Option 1 (Local Mode):** Persists in `localStorage` + export/import shareable base64url state codes/URLs (`?share=...`), works completely offline with no server.
  - **Option 2 (Shared Room Server Mode):** Express REST API + Node built-in `node:sqlite` (`DatabaseSync`) storing rooms, members, shared course templates, and enrollments.
  - Both modes implement the same `GradeStore` interface so all UI components are storage-agnostic.
- **Per-course visibility control:** Every enrollment has `visibility: 'components' | 'final_only' | 'private'` (default `'components'`).
  - `'components'`: friends see full component scores + overall standing + letter grade.
  - `'final_only'`: friends see overall standing % and letter grade, NOT individual component scores.
  - `'private'`: course is hidden from friend comparisons (still included in the owner's own GPA unless hidden, and never leaks component scores or course details to others).
- **TypeScript strictness:** `tsc -b` (`noEmit: true` or build check) and `vite build` must pass with zero errors; Vitest test output must be pristine.
- **Shared types:** All shared domain types live in `shared/types.ts` and are imported by both `src/` and `server/`.

---

### Task 1: Shared Types & SFU 4.33 Grading Engine

Create `shared/types.ts`, `shared/sfuGrading.ts`, and `shared/sfuGrading.test.ts` using TDD.

**Files to create:**
- `shared/types.ts` — All shared domain types:
  - `LetterGrade`: `'A+' | 'A' | 'A-' | 'B+' | 'B' | 'B-' | 'C+' | 'C' | 'C-' | 'D' | 'F'`
  - `SpecialGrade`: `'N' | 'FD' | 'P' | 'CR' | 'W' | 'AU'`
  - `AnyGrade`: `LetterGrade | SpecialGrade`
  - `Visibility`: `'components' | 'final_only' | 'private'`
  - `CutoffTable`: `Record<LetterGrade, number>` (minimum percentage for each letter grade, where `F` is `0`)
  - `SubItemScore`: `{ id: string; label: string; earned: number; total: number }`
  - `ComponentDefinition`: `{ id: string; name: string; weight: number; dropLowest?: number }`
  - `ComponentScore`: `{ earned: number; total: number } | { items: SubItemScore[] }`
  - `CourseTemplate`: `{ id: string; roomId: string; code: string; title: string; term: string; units: number; cutoffPreset: string; customCutoffs: CutoffTable; components: ComponentDefinition[]; createdAt: string }`
  - `Enrollment`: `{ id: string; memberId: string; courseTemplateId: string; mode: 'components' | 'direct_grade'; directGrade?: AnyGrade; directPercentage?: number; scores: Record<string, ComponentScore | null>; visibility: Visibility; updatedAt: string }`
  - `Member`: `{ id: string; roomId: string; displayName: string; color: string; createdAt: string }`
  - `Room`: `{ id: string; code: string; name: string; createdAt: string }`
  - `RoomSnapshot`: `{ room: Room; members: Member[]; courses: CourseTemplate[]; enrollments: Enrollment[] }`
- `shared/sfuGrading.ts` — Pure SFU grading math:
  - `SFU_GPA_POINTS`: exact 4.33 scale mapping + `N: 0`, `FD: 0`, `P/CR/W/AU: null`.
  - `CUTOFF_PRESETS`: `'standard'` (Standard SFU: A+ 95, A 90, A- 85, B+ 80, B 75, B- 70, C+ 65, C 60, C- 55, D 50, F 0), `'fas'` (FAS/CMPT: A+ 95, A 90, A- 85, B+ 80, B 75, B- 70, C+ 65, C 60, C- 55, D 50, F 0 — or realistic FAS curve: A+ 90, A 85, A- 80, B+ 75, B 70, B- 65, C+ 60, C 55, C- 50, D 45, F 0), `'siat'` (A+ 95, A 90, A- 85, B+ 80, B 75, B- 70, C+ 65, C 60, C- 55, D 50, F 0), `'beedie'` (A+ 95, A 90, A- 85, B+ 82, B 78, B- 74, C+ 70, C 66, C- 62, D 50, F 0).
  - `percentageToLetter(pct: number, cutoffs?: CutoffTable): LetterGrade`
  - `gradeToPoints(grade: AnyGrade): number | null`
  - `computeComponentPercentage(score: ComponentScore | null | undefined, dropLowest?: number): number | null` — supports flat `{ earned, total }` and grouped `{ items }` with optional `dropLowest` (drops N lowest-percentage items when `items.length > dropLowest`; handles `total <= 0` safely by returning `null`).
  - `computeCourseStanding(course: CourseTemplate, enrollment: Enrollment)` returning:
    - `currentPercentage: number | null` (weighted average of graded components, or `directPercentage` in `direct_grade` mode)
    - `completedWeight: number` (sum of weights of graded components, or 100 in `direct_grade` mode)
    - `totalConfiguredWeight: number` (sum of all component weights)
    - `guaranteedMinimum: number | null` (weighted earned contribution assuming 0% on ungraded components, scaled to `totalConfiguredWeight` or 100)
    - `letterGrade: AnyGrade | null`
    - `gpaPoints: number | null`
    - `componentPercentages: Record<string, number | null>`
  - `neededForTarget(course: CourseTemplate, enrollment: Enrollment, targetPercentage: number): { neededPercentage: number | null; remainingWeight: number; achievable: boolean }` — calculates exact percentage required across remaining ungraded weight to reach `targetPercentage`.
  - `computeGpa(entries: Array<{ units: number; grade: AnyGrade | null }>): { gpa: number | null; gpaUnits: number; totalUnits: number }` — unit-weighted SFU 4.33 GPA excluding `P`/`CR`/`W`/`AU`/`null`.
  - `sanitizeEnrollmentForViewer(enrollment: Enrollment, viewerMemberId: string): Enrollment | null` — enforces visibility rules:
    - If `enrollment.memberId === viewerMemberId`, returns full enrollment.
    - If `visibility === 'private'`, returns `null`.
    - If `visibility === 'final_only'`, returns enrollment with `scores: {}` (and keeps computed/direct final standing available via a helper `sanitizeRoomForViewer` or keeps `directPercentage`/`directGrade` computed before stripping `scores`). Better: provide `computePublicEnrollmentSummary(course, enrollment, viewerMemberId)` that returns `{ enrollment, standing, hiddenComponents: boolean } | null` so `final_only` preserves the overall standing % and letter grade while stripping `componentPercentages` and `scores`!
- `shared/sfuGrading.test.ts` — Unit tests covering:
  - All SFU 4.33 letter grades and special grades (`N`, `FD`, `P`, `CR`, `W`, `AU`)
  - Custom percentage cutoffs and presets
  - Flat component weighted averages, partial weights, bonus marks (>100%)
  - Grouped sub-items with `dropLowest` (including edge cases where `items.length <= dropLowest` or `total === 0`)
  - `neededForTarget` (achievable, impossible >100%, already guaranteed <=0%, no remaining weight)
  - Unit-weighted Term GPA & CGPA
  - Visibility sanitization (`components`, `final_only`, `private`, owner vs friend)

**Verification:** `npm test` passes with zero warnings.

---

### Task 2: Express + SQLite Backend API (Option 2)

Build the self-hosted Express + `node:sqlite` backend in `server/` with full API integration tests.

**Files to create:**
- `server/db.ts` — Uses Node's built-in `DatabaseSync` from `node:sqlite`. Creates tables `rooms`, `members`, `course_templates`, `enrollments` if not exist. Accepts a `dbPath` parameter (defaults to `./sfu-grades.db`, supports `':memory:'` for tests). Exposes typed CRUD helpers for rooms, members, course templates, and enrollments.
- `server/app.ts` — Exports `createApp(dbPath?: string)` returning `{ app, db }` (separated from `listen()` so Supertest can test it cleanly without port conflicts). Endpoints:
  - `GET /api/health` -> `{ ok: true, mode: 'server' }`
  - `POST /api/rooms` `{ name, code? }` -> creates room (auto-generates readable code like `SFU-XXXX` if omitted), returns `201` with `RoomSnapshot`.
  - `GET /api/rooms/:code` (optional `?viewerId=...`) -> fetches `RoomSnapshot` (with visibility filtering applied for non-owner enrollments if `viewerId` is provided, or returns full snapshot with privacy applied cleanly per viewer).
  - `POST /api/rooms/:code/members` `{ displayName, color? }` -> adds member to room.
  - `POST /api/rooms/:code/courses` -> creates a shared `CourseTemplate` in the room.
  - `PUT /api/rooms/:code/courses/:courseId` -> updates a `CourseTemplate` (title, units, cutoffs, components).
  - `DELETE /api/rooms/:code/courses/:courseId` -> deletes a `CourseTemplate` and its enrollments.
  - `PUT /api/rooms/:code/enrollments` -> upserts an `Enrollment` for `(memberId, courseTemplateId)`.
  - `DELETE /api/rooms/:code/enrollments/:enrollmentId` -> deletes an enrollment.
- `server/index.ts` — Calls `createApp(process.env.DB_PATH || './sfu-grades.db')` and listens on `process.env.PORT || 3001`.
- `server/app.test.ts` — Integration tests using `supertest` and `:memory:` SQLite verifying:
  - Health endpoint
  - Creating & joining a room by code (404 for unknown code)
  - Adding multiple friends (members)
  - Creating a shared course template and enrolling two friends in it
  - Updating component scores and direct grades
  - Visibility enforcement when fetching with `viewerId` (`private` omitted for other members, `final_only` strips component scores while keeping final summary, owner sees own private courses)

**Verification:** `npm test` passes all grading + server tests cleanly.

---

### Task 3: Dual-Mode Storage Adapter & Share Link Codec (Option 1 + Option 2)

Build the frontend data layer supporting seamless switching between **Local Mode (Option 1)** and **Shared Room Server Mode (Option 2)**, plus URL/code sharing for Local Mode.

**Files to create:**
- `src/lib/shareCodec.ts` — Encodes/decodes a `RoomSnapshot` (or a single member's exported data) into a compact base64url string for sharing via URL (`?share=...`) or copy-pasteable share code. Also includes `mergeImportedSnapshot(current: RoomSnapshot, incoming: RoomSnapshot): RoomSnapshot` so when a friend sends you their Local Mode share link/code, their member profile, courses (matched by normalized course code + term), and enrollments (respecting their visibility!) merge cleanly into your local room without overwriting your own grades.
- `src/lib/shareCodec.test.ts` — Unit tests for round-trip encode/decode, invalid/corrupt code handling, and merging a friend's snapshot into an existing room (including matching shared courses like `CMPT 225` and respecting `private` / `final_only` visibility on export).
- `src/lib/storage.ts` — Defines `GradeStore` interface and two implementations:
  - `LocalGradeStore`: persists rooms in `localStorage` (`sfu_grades_local_v1`), comes with a helper to create a default local room or seed a realistic SFU sample room (optional one-click "Load Sample Data" button).
  - `ServerGradeStore`: talks to `/api/...` endpoints on the Express backend.
  - `checkServerHealth(): Promise<boolean>`: pings `/api/health` with a short timeout so the UI knows whether Option 2 server is online.

**Verification:** `npm test` passes all unit & integration tests.

---

### Task 4: Core UI Shell, Room Gate, My Grades & Component Editor

Build the React entry point, navigation shell, mode switcher (Option 1 Local vs Option 2 Server), Room/Member switcher, My Grades dashboard, and interactive Component Editor.

**Files to create:**
- `src/main.tsx` — React 19 root mount importing `index.css` and `App`.
- `src/components/RoomGate.tsx` — Clean onboarding & room switcher:
  - Mode selector pill: **Local Mode (Browser + Share Links)** vs **Shared Room Server (Live Sync)** with live server status badge.
  - In Server Mode: Create a Room or Join by Room Code.
  - In Local Mode: Open local workspace, import a friend's Share Code/Link, or load sample SFU data.
  - Member picker / "Add Friend" form so you can switch active profile or add friends.
- `src/components/CourseModal.tsx` — Modal to create or edit an SFU `CourseTemplate` (course code e.g. `CMPT 225`, title, term e.g. `Fall 2026`, units `1-6`, SFU cutoff preset + custom percentage cutoff editor, and component weights list with optional `dropLowest`).
- `src/components/ComponentEditor.tsx` — Expanded course view:
  - Toggle between **Component Breakdown** mode and **Direct Final Grade** mode (letter grade or percentage, including SFU special grades `P`, `CR`, `W`, `AU`, `N`, `FD`).
  - Per-course **Visibility Selector**: `Share components` | `Share final grade only` | `Private`.
  - Add/edit scores for each component (`earned / total` or `%`, plus multi-item mode for Labs/Assignments with `dropLowest` indicator).
  - **What-If Simulator** toggle (preview hypothetical scores without saving until applied).
  - **"What Do I Need?"** target calculator showing exact % needed on remaining ungraded weight for each SFU letter grade (`A+`, `A`, `A-`, `B+`, `B`, etc.).
- `src/components/MyGradesView.tsx` — Dashboard with Term GPA, Cumulative GPA (4.33), Total Units, Term filter tabs, Course Cards, and button to add a new course or join a friend's course.
- `src/components/ShareModal.tsx` — For Local Mode (Option 1): copyable Share Link & Share Code (with privacy notice showing how `private` and `final_only` courses are protected on export) + paste box to import a friend's share code and merge them into your room.

**Verification:** `npx tsc --noEmit` and `npm run build` succeed cleanly.

---

### Task 5: Friend Comparison Dashboard, Course Library & App Wiring

Build the Friend Comparison views (GPA leaderboard + side-by-side shared course component breakdown + Recharts bar charts), the shared Course Library, and wire everything together in `src/App.tsx`.

**Files to create:**
- `src/components/CompareView.tsx` —
  - **Friend GPA Comparison:** Cards & bar chart comparing Cumulative GPA and selected Term GPA across all members in the room.
  - **Shared Course Component Comparison:** Dropdown/tabs of courses taken by members in the room. Shows a side-by-side comparison table AND a grouped Recharts bar chart comparing each friend's score on **every component** (e.g., Assignments, Midterm 1, Final) plus overall standing, SFU letter grade, and group average.
  - Properly respects visibility: `private` courses are hidden from other members; `final_only` courses show overall standing/letter grade with a lock badge (`Components hidden`) instead of component scores.
- `src/components/CourseLibraryView.tsx` — Lists all course templates in the current room (e.g., `CMPT 225`, `MATH 152`, `STAT 270`) with their syllabus weights, enrolled friends, and a one-click **"Join Course"** button so friends don't have to re-enter grading weights.
- `src/App.tsx` — Top-level state management connecting `LocalGradeStore` / `ServerGradeStore`, automatic `?share=...` URL import detection, mode switcher, active room & member state, header navigation (**My Grades**, **Compare Friends**, **Course Library**), and share/room code copy actions.

**Verification:** `npm test` and `npm run build` pass with zero errors and zero warnings.

---

### Task 6: SFU Grade Wrapped (Spotify Wrapped-Style Interactive Story)

Add a Spotify Wrapped-style interactive story experience ("Grade Wrapped") that turns your SFU grades, component breakdowns, and friend comparisons into a vibrant, navigable slide deck.

**Files to create / modify:**
- `src/lib/wrappedStats.ts` — Pure TypeScript computation of Wrapped highlights for a given `RoomSnapshot`, `memberId`, and optional `term` filter:
  - `gpa`, `totalUnits`, `courseCount`, `standingLabel` (e.g., `Dean's Honour Roll` >= 3.50, `Good Standing` >= 2.00, etc.)
  - `topCourse`: highest-percentage course with letter grade
  - `bestComponent`: highest-scoring individual component across all courses (e.g., `CMPT 225 — Midterm 1: 96%`)
  - `closestCall` / `toughestBattle`: lowest-scoring graded component or tightest cutoff margin
  - `persona`: computed academic archetype (`{ title, tagline, badge }`) derived from actual component/course patterns (e.g., *The Straight-A Machine*, *The Clutch Finisher*, *The Assignment Grinder*, *The Steady Climber*, *The Balanced Scholar*)
  - `crewHighlights`: friend comparison highlights respecting per-course visibility (`private` omitted, `final_only` never exposes component scores): crew GPA rank, shared course showdown (closest or biggest lead on a shared course/component), crew average GPA.
- `src/lib/wrappedStats.test.ts` — Unit tests verifying Wrapped stats, persona assignment, empty-state handling, and strict visibility enforcement in `crewHighlights`.
- `src/components/WrappedView.tsx` — Interactive Spotify Wrapped-style story viewer:
  - Segmented top progress bars with click-to-jump, keyboard navigation (`ArrowLeft`/`ArrowRight`), next/prev tap zones, and optional auto-advance play/pause toggle.
  - Term selector (`All Terms` or any specific SFU term like `Fall 2026`).
  - 6 vibrant, high-contrast gradient story slides with smooth CSS transitions:
    1. **Intro Slide** ("Your SFU Wrapped", term, total courses & units)
    2. **GPA Reveal Slide** (giant 4.33 GPA typography, standing badge, letter grade distribution pills)
    3. **Top Course & MVP Component Slide** (best course + highest individual component score)
    4. **Your Academic Persona Slide** (computed archetype, tagline, and grade breakdown insight)
    5. **Crew Showdown Slide** (friend leaderboard rank, shared-course face-off, crew average — respecting visibility)
    6. **Wrapped Summary Poster Slide** (compact shareable summary card with top courses, GPA, persona, and "Copy Wrapped Summary" button)
- `src/App.tsx` — Add **"Grade Wrapped"** tab (with sparkle icon) to the top navigation and render `WrappedView`.

**Verification:** `npm test` and `npm run build` pass with zero errors and zero warnings.

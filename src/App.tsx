import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
} from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  BookOpen,
  Check,
  Copy,
  Download,
  GraduationCap,
  HardDrive,
  Palette,
  RefreshCw,
  Server,
  Share2,
  Sparkles,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  ComponentScore,
  CourseTemplate,
  Enrollment,
  RoomSnapshot,
} from '../shared/types';
import type { CanvasPullResponse } from '../shared/canvasTypes';
import {
  LocalGradeStore,
  ServerGradeStore,
  checkServerHealth,
} from './lib/storage';
import {
  ShareCodecError,
  decodeSharePayload,
  mergeImportedSnapshot,
} from './lib/shareCodec';
import {
  buildPresetCoursePayload,
  type PresetCoursePayload,
  type SfuCoursePreset,
} from './lib/sfuCoursePresets';
import {
  buildCourseTemplateFromCanvas,
  findMatchingCourseTemplate,
  mapCanvasCourseToScores,
} from './lib/canvasImport';
import { RoomGate } from './components/RoomGate';
import { MyGradesView } from './components/MyGradesView';
import {
  ComponentEditor,
  type EnrollmentUpdatePayload,
} from './components/ComponentEditor';
import { CourseModal, type CourseFormData } from './components/CourseModal';
import { ShareModal, extractShareCode } from './components/ShareModal';
import { CanvasImportModal } from './components/CanvasImportModal';
import { CourseLibraryView } from './components/CourseLibraryView';
import { WrappedView } from './components/WrappedView';
import { ShareCardView } from './components/ShareCardView';

const CompareView = lazy(() =>
  import('./components/CompareView').then((mod) => ({
    default: mod.CompareView,
  })),
);

const UI_STATE_STORAGE_KEY = 'sfu_grades_ui_state_v1';

type StoreMode = 'local' | 'server';
type AppTab = 'grades' | 'compare' | 'wrapped' | 'share' | 'library';

interface PersistedUiState {
  mode: StoreMode;
  localRoomCode: string | null;
  localMemberId: string | null;
  serverRoomCode: string | null;
  serverMemberId: string | null;
}

interface PendingShareOffer {
  incoming: RoomSnapshot;
  memberNames: string;
}

interface BannerNotification {
  id: number;
  tone: 'success' | 'info' | 'error';
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

const NAV_TABS: Array<{
  id: AppTab;
  label: string;
  icon: ComponentType<{ className?: string }>;
}> = [
  { id: 'grades', label: 'My Grades', icon: GraduationCap },
  { id: 'compare', label: 'Compare Friends', icon: Users },
  { id: 'wrapped', label: 'Grade Wrapped', icon: Sparkles },
  { id: 'share', label: 'Share Card', icon: Palette },
  { id: 'library', label: 'Course Library', icon: BookOpen },
];

function readPersistedUiState(): PersistedUiState {
  const fallback: PersistedUiState = {
    mode: 'local',
    localRoomCode: null,
    localMemberId: null,
    serverRoomCode: null,
    serverMemberId: null,
  };
  try {
    const raw = window.localStorage.getItem(UI_STATE_STORAGE_KEY);
    if (!raw) {
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<PersistedUiState>;
    return {
      mode: parsed.mode === 'server' ? 'server' : 'local',
      localRoomCode:
        typeof parsed.localRoomCode === 'string' ? parsed.localRoomCode : null,
      localMemberId:
        typeof parsed.localMemberId === 'string' ? parsed.localMemberId : null,
      serverRoomCode:
        typeof parsed.serverRoomCode === 'string'
          ? parsed.serverRoomCode
          : null,
      serverMemberId:
        typeof parsed.serverMemberId === 'string'
          ? parsed.serverMemberId
          : null,
    };
  } catch {
    return fallback;
  }
}

function writePersistedUiState(state: PersistedUiState): void {
  try {
    window.localStorage.setItem(UI_STATE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage write failures in private/restricted browsers
  }
}

function clearShareQueryParam(): void {
  if (typeof window === 'undefined') {
    return;
  }
  const url = new URL(window.location.href);
  if (!url.searchParams.has('share')) {
    return;
  }
  url.searchParams.delete('share');
  const search = url.searchParams.toString();
  const nextUrl = `${url.pathname}${search ? `?${search}` : ''}${url.hash}`;
  window.history.replaceState(null, '', nextUrl);
}

function resolveMemberId(
  snapshot: RoomSnapshot,
  preferredId: string | null,
): string | null {
  if (preferredId && snapshot.members.some((m) => m.id === preferredId)) {
    return preferredId;
  }
  return snapshot.members[0]?.id ?? null;
}

function upsertEnrollmentInList(
  enrollments: Enrollment[],
  saved: Enrollment,
): Enrollment[] {
  const exists = enrollments.some(
    (e) =>
      e.memberId === saved.memberId &&
      e.courseTemplateId === saved.courseTemplateId,
  );
  return exists
    ? enrollments.map((e) =>
        e.memberId === saved.memberId &&
        e.courseTemplateId === saved.courseTemplateId
          ? saved
          : e,
      )
    : [...enrollments, saved];
}

export default function App() {
  const localStore = useMemo(() => new LocalGradeStore(), []);
  const serverStore = useMemo(() => new ServerGradeStore(), []);

  const initialPersisted = useMemo(() => readPersistedUiState(), []);

  const [mode, setMode] = useState<StoreMode>(initialPersisted.mode);
  const [serverOnline, setServerOnline] = useState<boolean | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [activeMemberId, setActiveMemberId] = useState<string | null>(null);
  const [localRooms, setLocalRooms] = useState<RoomSnapshot[]>(() =>
    localStore.listRooms(),
  );

  const [activeTab, setActiveTab] = useState<AppTab>('grades');
  const [selectedTerm, setSelectedTerm] = useState<string>('ALL');
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);

  const [showRoomGate, setShowRoomGate] = useState<boolean>(false);
  const [showShareModal, setShowShareModal] = useState<boolean>(false);
  const [showCanvasImportModal, setShowCanvasImportModal] =
    useState<boolean>(false);
  const [courseModalOpen, setCourseModalOpen] = useState<boolean>(false);
  const [courseModalTarget, setCourseModalTarget] =
    useState<CourseTemplate | null>(null);

  const [bootstrapping, setBootstrapping] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [pullingCanvas, setPullingCanvas] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [gateError, setGateError] = useState<string | null>(null);
  const [copiedRoomCode, setCopiedRoomCode] = useState<boolean>(false);

  const [pendingShareOffer, setPendingShareOffer] =
    useState<PendingShareOffer | null>(null);
  const [banner, setBanner] = useState<BannerNotification | null>(null);

  const persistedRef = useRef<PersistedUiState>(initialPersisted);
  const bootStartedRef = useRef<boolean>(false);
  const bannerTimerRef = useRef<number | null>(null);
  const roomRequestSeqRef = useRef<number>(0);
  const roomCodeRef = useRef<string | null>(snapshot?.room.code ?? null);
  roomCodeRef.current = snapshot?.room.code ?? null;
  const activeMemberIdRef = useRef<string | null>(activeMemberId);
  activeMemberIdRef.current = activeMemberId;
  const editingCourseIdRef = useRef<string | null>(editingCourseId);
  editingCourseIdRef.current = editingCourseId;

  const activeStore = mode === 'local' ? localStore : serverStore;

  const showBanner = useCallback(
    (
      tone: BannerNotification['tone'],
      message: string,
      options?: {
        actionLabel?: string;
        onAction?: () => void;
        durationMs?: number;
      },
    ) => {
      if (bannerTimerRef.current !== null) {
        window.clearTimeout(bannerTimerRef.current);
        bannerTimerRef.current = null;
      }
      const id = Date.now();
      setBanner({
        id,
        tone,
        message,
        actionLabel: options?.actionLabel,
        onAction: options?.onAction,
      });
      const duration = options?.durationMs ?? 6000;
      if (duration > 0) {
        bannerTimerRef.current = window.setTimeout(() => {
          setBanner((prev) => (prev?.id === id ? null : prev));
        }, duration);
      }
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current !== null) {
        window.clearTimeout(bannerTimerRef.current);
      }
    };
  }, []);

  const syncLocalRoomsList = useCallback(() => {
    setLocalRooms(localStore.listRooms());
  }, [localStore]);

  const updatePersistedState = useCallback(
    (patch: Partial<PersistedUiState>) => {
      const next: PersistedUiState = {
        ...persistedRef.current,
        ...patch,
      };
      persistedRef.current = next;
      writePersistedUiState(next);
    },
    [],
  );

  const handleCheckServerHealth = useCallback(async () => {
    setServerOnline(null);
    const online = await checkServerHealth();
    setServerOnline(online);
  }, []);

  const importSnapshotIntoLocalRoom = useCallback(
    async (
      incoming: RoomSnapshot,
      preferredTargetCode?: string | null,
    ): Promise<{ saved: RoomSnapshot; mergedWithExisting: boolean }> => {
      const rooms = localStore.listRooms();
      const normalizedPreferred = preferredTargetCode?.trim().toUpperCase();
      const preferredRoom = normalizedPreferred
        ? rooms.find((r) => r.room.code === normalizedPreferred)
        : undefined;
      const nonDemoRoom = rooms.find((r) => r.room.code !== 'SFU-DEMO');
      const targetRoom =
        preferredRoom && preferredRoom.room.code !== 'SFU-DEMO'
          ? preferredRoom
          : nonDemoRoom;

      if (targetRoom) {
        const merged = mergeImportedSnapshot(targetRoom, incoming);
        const saved = localStore.saveSnapshot(merged);
        syncLocalRoomsList();
        return { saved, mergedWithExisting: true };
      }

      const existingSameCode = await localStore.getRoom(incoming.room.code);
      const saved = existingSameCode
        ? localStore.saveSnapshot(
            mergeImportedSnapshot(existingSameCode, incoming),
          )
        : localStore.saveSnapshot(incoming);
      syncLocalRoomsList();
      return {
        saved,
        mergedWithExisting: Boolean(existingSameCode),
      };
    },
    [localStore, syncLocalRoomsList],
  );

  const applyLocalShareImport = useCallback(
    async (incoming: RoomSnapshot, preferredRoomCode?: string | null) => {
      roomRequestSeqRef.current += 1;
      const { saved, mergedWithExisting } = await importSnapshotIntoLocalRoom(
        incoming,
        preferredRoomCode,
      );
      const nextMemberId = resolveMemberId(
        saved,
        persistedRef.current.localMemberId,
      );
      setMode('local');
      setSnapshot(saved);
      setActiveMemberId(nextMemberId);
      setEditingCourseId(null);
      setShowRoomGate(false);
      updatePersistedState({
        mode: 'local',
        localRoomCode: saved.room.code,
        localMemberId: nextMemberId,
      });

      const names =
        incoming.members.map((m) => m.displayName).join(', ') || 'your friend';
      if (saved.members.length > 1) {
        setActiveTab('compare');
      }
      showBanner(
        'success',
        mergedWithExisting
          ? `Merged ${names}'s grades into ${saved.room.name}.`
          : `Imported ${names}'s grades into Local Mode (${saved.room.name}).`,
        saved.members.length === 1
          ? {
              actionLabel: 'Add Yourself',
              onAction: () => setShowRoomGate(true),
            }
          : {
              actionLabel: 'Compare Friends',
              onAction: () => {
                setEditingCourseId(null);
                setActiveTab('compare');
              },
            },
      );
    },
    [importSnapshotIntoLocalRoom, showBanner, updatePersistedState],
  );

  // Initial boot: check server health, detect ?share=... link, and restore active room
  useEffect(() => {
    if (bootStartedRef.current) {
      return;
    }
    bootStartedRef.current = true;

    const bootstrap = async () => {
      void checkServerHealth().then((online) => {
        setServerOnline(online);
      });

      const rawShare =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search).get('share')
          : null;

      if (rawShare) {
        try {
          const decoded = decodeSharePayload(rawShare);
          const names =
            decoded.members.map((m) => m.displayName).join(', ') ||
            'your friend';

          if (
            initialPersisted.mode === 'server' &&
            initialPersisted.serverRoomCode
          ) {
            setPendingShareOffer({
              incoming: decoded,
              memberNames: names,
            });
          } else {
            await applyLocalShareImport(
              decoded,
              initialPersisted.localRoomCode,
            );
            clearShareQueryParam();
            setBootstrapping(false);
            return;
          }
        } catch (err) {
          clearShareQueryParam();
          showBanner(
            'error',
            err instanceof ShareCodecError
              ? `Could not import share link: ${err.message}`
              : 'Could not import share link from URL.',
          );
        }
      }

      try {
        if (
          initialPersisted.mode === 'server' &&
          initialPersisted.serverRoomCode
        ) {
          const room = await serverStore.getRoom(
            initialPersisted.serverRoomCode,
            initialPersisted.serverMemberId ?? '__guest__',
          );
          if (room) {
            const memberId = resolveMemberId(
              room,
              initialPersisted.serverMemberId,
            );
            // If member selection changed on restore, re-fetch sanitized view for that viewer
            const finalRoom =
              memberId && memberId !== initialPersisted.serverMemberId
                ? ((await serverStore.getRoom(room.room.code, memberId)) ??
                  room)
                : room;
            setSnapshot(finalRoom);
            setActiveMemberId(memberId);
          } else {
            updatePersistedState({
              serverRoomCode: null,
              serverMemberId: null,
            });
          }
        } else if (initialPersisted.localRoomCode) {
          const room = await localStore.getRoom(initialPersisted.localRoomCode);
          if (room) {
            const memberId = resolveMemberId(
              room,
              initialPersisted.localMemberId,
            );
            setSnapshot(room);
            setActiveMemberId(memberId);
          } else {
            updatePersistedState({ localRoomCode: null, localMemberId: null });
          }
        }
      } catch (err) {
        setGateError(
          err instanceof Error
            ? err.message
            : 'Unable to reconnect to previous room.',
        );
      } finally {
        setBootstrapping(false);
      }
    };

    void bootstrap();
  }, [
    applyLocalShareImport,
    initialPersisted,
    localStore,
    serverStore,
    showBanner,
    updatePersistedState,
  ]);

  const refreshActiveRoom = useCallback(
    async (options?: {
      silent?: boolean;
      viewerIdOverride?: string | null;
    }) => {
      if (!snapshot) {
        return;
      }
      const reqSeq = ++roomRequestSeqRef.current;
      const viewerId =
        options?.viewerIdOverride !== undefined
          ? options.viewerIdOverride
          : activeMemberId;
      if (!options?.silent) {
        setRefreshing(true);
      }
      try {
        const fresh = await activeStore.getRoom(
          snapshot.room.code,
          mode === 'server' ? (viewerId ?? '__guest__') : undefined,
        );
        if (reqSeq !== roomRequestSeqRef.current) {
          return;
        }
        if (fresh) {
          setSnapshot(fresh);
          if (mode === 'local') {
            syncLocalRoomsList();
          }
        }
      } catch (err) {
        if (!options?.silent && reqSeq === roomRequestSeqRef.current) {
          showBanner(
            'error',
            err instanceof Error ? err.message : 'Failed to refresh room.',
          );
        }
      } finally {
        if (!options?.silent) {
          setRefreshing(false);
        }
      }
    },
    [
      activeMemberId,
      activeStore,
      mode,
      showBanner,
      snapshot,
      syncLocalRoomsList,
    ],
  );

  // Gentle sync when returning to the browser tab in Server Mode
  useEffect(() => {
    if (mode !== 'server' || !snapshot) {
      return;
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refreshActiveRoom({ silent: true });
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [mode, snapshot, refreshActiveRoom]);

  const handleModeChange = useCallback(
    (nextMode: StoreMode) => {
      if (nextMode === mode) {
        return;
      }
      roomRequestSeqRef.current += 1;
      setGateError(null);
      setMode(nextMode);
      setSnapshot(null);
      setActiveMemberId(null);
      setEditingCourseId(null);
      setSelectedTerm('ALL');
      updatePersistedState({ mode: nextMode });
      if (nextMode === 'local') {
        syncLocalRoomsList();
      } else {
        void handleCheckServerHealth();
      }
    },
    [handleCheckServerHealth, mode, syncLocalRoomsList, updatePersistedState],
  );

  const handleOpenLocalWorkspace = useCallback(
    async (params: { roomName: string; memberName: string }) => {
      roomRequestSeqRef.current += 1;
      setGateError(null);
      const created = await localStore.createDefaultLocalRoom(
        params.memberName,
        params.roomName,
      );
      const memberId = created.members[0]?.id ?? null;
      syncLocalRoomsList();
      setMode('local');
      setSnapshot(created);
      setActiveMemberId(memberId);
      setEditingCourseId(null);
      setActiveTab('grades');
      setShowRoomGate(false);
      updatePersistedState({
        mode: 'local',
        localRoomCode: created.room.code,
        localMemberId: memberId,
      });
    },
    [localStore, syncLocalRoomsList, updatePersistedState],
  );

  const handleCreateRoom = useCallback(
    async (params: { name: string; code?: string; creatorName?: string }) => {
      roomRequestSeqRef.current += 1;
      setGateError(null);
      const created = await activeStore.createRoom({
        name: params.name,
        code: params.code,
      });

      let nextSnapshot = created;
      let nextMemberId: string | null = null;

      if (params.creatorName?.trim()) {
        const member = await activeStore.addMember(created.room.code, {
          displayName: params.creatorName.trim(),
        });
        nextMemberId = member.id;
        nextSnapshot =
          (await activeStore.getRoom(
            created.room.code,
            mode === 'server' ? member.id : undefined,
          )) ?? {
            ...created,
            members: [member],
          };
      }

      if (mode === 'local') {
        syncLocalRoomsList();
      }
      setSnapshot(nextSnapshot);
      setActiveMemberId(nextMemberId);
      setEditingCourseId(null);
      setActiveTab('grades');
      if (nextMemberId) {
        setShowRoomGate(false);
      }

      if (mode === 'local') {
        updatePersistedState({
          mode: 'local',
          localRoomCode: nextSnapshot.room.code,
          localMemberId: nextMemberId,
        });
      } else {
        updatePersistedState({
          mode: 'server',
          serverRoomCode: nextSnapshot.room.code,
          serverMemberId: nextMemberId,
        });
      }
    },
    [activeStore, mode, syncLocalRoomsList, updatePersistedState],
  );

  const handleJoinRoom = useCallback(
    async (roomCode: string) => {
      setGateError(null);
      const reqSeq = ++roomRequestSeqRef.current;
      const normalized = roomCode.trim().toUpperCase();
      const found = await activeStore.getRoom(
        normalized,
        mode === 'server' ? '__guest__' : undefined,
      );
      if (reqSeq !== roomRequestSeqRef.current) {
        return;
      }
      if (!found) {
        throw new Error(
          `Room "${normalized}" not found. Check the code and try again.`,
        );
      }

      if (mode === 'local') {
        const memberId = resolveMemberId(
          found,
          persistedRef.current.localMemberId,
        );
        setSnapshot(found);
        setActiveMemberId(memberId);
        setEditingCourseId(null);
        setActiveTab('grades');
        if (memberId) {
          setShowRoomGate(false);
        }
        updatePersistedState({
          mode: 'local',
          localRoomCode: found.room.code,
          localMemberId: memberId,
        });
      } else {
        setSnapshot(found);
        setActiveMemberId(null);
        setEditingCourseId(null);
        setActiveTab('grades');
        updatePersistedState({
          mode: 'server',
          serverRoomCode: found.room.code,
          serverMemberId: null,
        });
      }
    },
    [activeStore, mode, updatePersistedState],
  );

  const handleLoadSampleData = useCallback(async () => {
    roomRequestSeqRef.current += 1;
    setGateError(null);
    const sample = localStore.seedSampleRoom('SFU-DEMO');
    const firstMemberId = sample.members[0]?.id ?? null;
    syncLocalRoomsList();
    setMode('local');
    setSnapshot(sample);
    setActiveMemberId(firstMemberId);
    setEditingCourseId(null);
    setActiveTab('grades');
    setShowRoomGate(false);
    updatePersistedState({
      mode: 'local',
      localRoomCode: sample.room.code,
      localMemberId: firstMemberId,
    });
    showBanner(
      'info',
      'Loaded SFU sample room (CMPT 225, MATH 152, STAT 270, CMPT 125 with Alex, Maya & Jordan).',
    );
  }, [localStore, showBanner, syncLocalRoomsList, updatePersistedState]);

  const handleImportShareCodeInGate = useCallback(
    async (codeOrUrl: string) => {
      setGateError(null);
      const extracted = extractShareCode(codeOrUrl);
      const decoded = decodeSharePayload(extracted);
      await applyLocalShareImport(decoded, snapshot?.room.code);
    },
    [applyLocalShareImport, snapshot],
  );

  const handleLeaveRoom = useCallback(() => {
    roomRequestSeqRef.current += 1;
    setGateError(null);
    setSnapshot(null);
    setActiveMemberId(null);
    setEditingCourseId(null);
    setShowRoomGate(true);
    if (mode === 'local') {
      syncLocalRoomsList();
      updatePersistedState({ localRoomCode: null, localMemberId: null });
    } else {
      updatePersistedState({ serverRoomCode: null, serverMemberId: null });
    }
  }, [mode, syncLocalRoomsList, updatePersistedState]);

  const handleSelectMember = useCallback(
    async (memberId: string) => {
      if (!snapshot) {
        return;
      }
      activeMemberIdRef.current = memberId;
      editingCourseIdRef.current = null;
      setActiveMemberId(memberId);
      setEditingCourseId(null);

      if (mode === 'local') {
        updatePersistedState({ localMemberId: memberId });
      } else {
        const reqSeq = ++roomRequestSeqRef.current;
        updatePersistedState({ serverMemberId: memberId });
        try {
          const fresh = await serverStore.getRoom(snapshot.room.code, memberId);
          if (reqSeq !== roomRequestSeqRef.current) {
            return;
          }
          if (fresh) {
            setSnapshot(fresh);
          }
        } catch (err) {
          if (reqSeq === roomRequestSeqRef.current) {
            showBanner(
              'error',
              err instanceof Error
                ? err.message
                : 'Failed to switch viewer profile.',
            );
          }
        }
      }
    },
    [mode, serverStore, showBanner, snapshot, updatePersistedState],
  );

  const handleAddMember = useCallback(
    async (params: { displayName: string; color?: string }) => {
      if (!snapshot) {
        return;
      }
      const reqSeq = ++roomRequestSeqRef.current;
      const created = await activeStore.addMember(snapshot.room.code, params);
      const nextMemberId = activeMemberId ?? created.id;
      const fresh = await activeStore.getRoom(
        snapshot.room.code,
        mode === 'server' ? nextMemberId : undefined,
      );
      if (reqSeq !== roomRequestSeqRef.current) {
        return;
      }
      if (fresh) {
        setSnapshot(fresh);
      } else {
        setSnapshot((prev) =>
          prev ? { ...prev, members: [...prev.members, created] } : prev,
        );
      }
      if (!activeMemberId) {
        setActiveMemberId(created.id);
      }
      if (mode === 'local') {
        syncLocalRoomsList();
        updatePersistedState({
          localMemberId: nextMemberId,
        });
      } else {
        updatePersistedState({
          serverMemberId: nextMemberId,
        });
      }
      showBanner('success', `Added ${created.displayName} to ${snapshot.room.name}.`);
    },
    [
      activeMemberId,
      activeStore,
      mode,
      showBanner,
      snapshot,
      syncLocalRoomsList,
      updatePersistedState,
    ],
  );

  const handleTabSwitch = useCallback(
    (nextTab: AppTab) => {
      editingCourseIdRef.current = null;
      setEditingCourseId(null);
      setActiveTab(nextTab);
      if (mode === 'server' && snapshot) {
        void refreshActiveRoom({ silent: true });
      }
    },
    [mode, refreshActiveRoom, snapshot],
  );

  const handleCopyRoomCode = useCallback(async () => {
    if (!snapshot) {
      return;
    }
    try {
      await navigator.clipboard.writeText(snapshot.room.code);
      setCopiedRoomCode(true);
      window.setTimeout(() => setCopiedRoomCode(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  }, [snapshot]);

  // Course & Enrollment CRUD
  const handleSaveCourseModal = useCallback(
    async (data: CourseFormData) => {
      if (!snapshot || !activeMemberId) {
        return;
      }
      const targetRoomCode = snapshot.room.code;
      setBusy(true);
      roomRequestSeqRef.current += 1;
      try {
        if (courseModalTarget) {
          const updated = await activeStore.updateCourse(
            targetRoomCode,
            courseModalTarget.id,
            data,
          );
          roomRequestSeqRef.current += 1;
          setSnapshot((prev) =>
            prev && prev.room.code === targetRoomCode
              ? {
                  ...prev,
                  courses: prev.courses.map((c) =>
                    c.id === updated.id ? updated : c,
                  ),
                }
              : prev,
          );
          await refreshActiveRoom({ silent: true });
          showBanner('success', `Updated ${data.code} syllabus.`);
        } else {
          const created = await activeStore.createCourse(targetRoomCode, data);
          const savedEnrollment = await activeStore.upsertEnrollment(
            targetRoomCode,
            {
              memberId: activeMemberId,
              courseTemplateId: created.id,
              mode: 'components',
              scores: {},
              visibility: 'components',
            },
          );
          roomRequestSeqRef.current += 1;
          setSnapshot((prev) =>
            prev && prev.room.code === targetRoomCode
              ? {
                  ...prev,
                  courses: [...prev.courses, created],
                  enrollments: [...prev.enrollments, savedEnrollment],
                }
              : prev,
          );
          await refreshActiveRoom({ silent: true });
          showBanner('success', `Added ${created.code} to your courses.`);
        }
      } finally {
        setBusy(false);
      }
    },
    [
      activeMemberId,
      activeStore,
      courseModalTarget,
      refreshActiveRoom,
      showBanner,
      snapshot,
    ],
  );

  const handleDeleteCourseModal = useCallback(
    async (courseId: string) => {
      if (!snapshot) {
        return;
      }
      const targetRoomCode = snapshot.room.code;
      setBusy(true);
      roomRequestSeqRef.current += 1;
      try {
        await activeStore.deleteCourse(targetRoomCode, courseId);
        roomRequestSeqRef.current += 1;
        setSnapshot((prev) =>
          prev && prev.room.code === targetRoomCode
            ? {
                ...prev,
                courses: prev.courses.filter((c) => c.id !== courseId),
                enrollments: prev.enrollments.filter(
                  (e) => e.courseTemplateId !== courseId,
                ),
              }
            : prev,
        );
        if (editingCourseId === courseId) {
          editingCourseIdRef.current = null;
          setEditingCourseId(null);
        }
        await refreshActiveRoom({ silent: true });
        showBanner('info', 'Course deleted from room.');
      } finally {
        setBusy(false);
      }
    },
    [activeStore, editingCourseId, refreshActiveRoom, showBanner, snapshot],
  );

  const handleImportPresetCourses = useCallback(
    async (presets: SfuCoursePreset[]) => {
      if (!snapshot || !activeMemberId || presets.length === 0) {
        return;
      }
      const targetRoomCode = snapshot.room.code;
      const existingKeys = new Set(
        snapshot.courses.map(
          (c) => `${c.code.trim().toUpperCase()}::${c.term.trim().toLowerCase()}`,
        ),
      );
      const toCreate = presets.filter(
        (p) =>
          !existingKeys.has(
            `${p.code.trim().toUpperCase()}::${p.term.trim().toLowerCase()}`,
          ),
      );
      if (toCreate.length === 0) {
        showBanner('info', 'Those course templates are already in your room.');
        return;
      }

      setBusy(true);
      roomRequestSeqRef.current += 1;
      const createdCourses: CourseTemplate[] = [];
      const createdEnrollments: Enrollment[] = [];
      try {
        for (const preset of toCreate) {
          const payload = buildPresetCoursePayload(preset);
          const created = await activeStore.createCourse(targetRoomCode, payload);
          const enrollment = await activeStore.upsertEnrollment(targetRoomCode, {
            memberId: activeMemberId,
            courseTemplateId: created.id,
            mode: 'components',
            scores: {},
            visibility: 'components',
          });
          createdCourses.push(created);
          createdEnrollments.push(enrollment);
        }

        roomRequestSeqRef.current += 1;
        setSnapshot((prev) =>
          prev && prev.room.code === targetRoomCode
            ? {
                ...prev,
                courses: [...prev.courses, ...createdCourses],
                enrollments: [...prev.enrollments, ...createdEnrollments],
              }
            : prev,
        );
        await refreshActiveRoom({ silent: true });
        showBanner(
          'success',
          createdCourses.length === 1
            ? `Added ${createdCourses[0].code} template to your room.`
            : `Added ${createdCourses.length} SFU course templates (${createdCourses.map((c) => c.code).join(', ')}).`,
        );
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Failed to add course template.';
        showBanner('error', msg);
        throw err;
      } finally {
        setBusy(false);
      }
    },
    [activeMemberId, activeStore, refreshActiveRoom, showBanner, snapshot],
  );

  const applyPulledCanvasCourses = useCallback(
    async (pulled: CanvasPullResponse, verb: string) => {
      if (!snapshot || !activeMemberId) {
        return;
      }
      if (!pulled.courses || pulled.courses.length === 0) {
        showBanner('info', 'No graded courses were returned from Canvas.');
        return;
      }

      const targetRoomCode = snapshot.room.code;
      roomRequestSeqRef.current += 1;
      const workingCourses = [...snapshot.courses];
      const workingEnrollments = [...snapshot.enrollments];
      const syncedCodes: string[] = [];

      for (const canvasCourse of pulled.courses) {
        let courseTemplate = findMatchingCourseTemplate(
          workingCourses,
          canvasCourse,
        );
        if (!courseTemplate) {
          const createPayload = buildCourseTemplateFromCanvas(canvasCourse);
          courseTemplate = await activeStore.createCourse(
            targetRoomCode,
            createPayload,
          );
          workingCourses.push(courseTemplate);
        }

        const existingEnrollment = workingEnrollments.find(
          (e) =>
            e.memberId === activeMemberId &&
            e.courseTemplateId === courseTemplate.id,
        );
        const mergedScores = mapCanvasCourseToScores(
          courseTemplate,
          canvasCourse,
          existingEnrollment?.scores ?? {},
        );

        const savedEnrollment = await activeStore.upsertEnrollment(
          targetRoomCode,
          {
            memberId: activeMemberId,
            courseTemplateId: courseTemplate.id,
            mode: 'components',
            scores: mergedScores,
            visibility: existingEnrollment?.visibility ?? 'components',
          },
        );

        const idx = workingEnrollments.findIndex(
          (e) => e.id === savedEnrollment.id,
        );
        if (idx >= 0) {
          workingEnrollments[idx] = savedEnrollment;
        } else {
          workingEnrollments.push(savedEnrollment);
        }
        syncedCodes.push(courseTemplate.code);
      }

      roomRequestSeqRef.current += 1;
      setSnapshot((prev) =>
        prev && prev.room.code === targetRoomCode
          ? {
              ...prev,
              courses: workingCourses,
              enrollments: workingEnrollments,
            }
          : prev,
      );
      await refreshActiveRoom({ silent: true });
      showBanner(
        'success',
        `${verb} Canvas grades for ${syncedCodes.length} course${syncedCodes.length === 1 ? '' : 's'} (${syncedCodes.join(', ')}).`,
      );
    },
    [activeMemberId, activeStore, refreshActiveRoom, showBanner, snapshot],
  );

  const handleImportPastedCanvasScores = useCallback(
    async (
      courseId: string,
      scores: Record<string, ComponentScore | null>,
      matchedCount: number,
    ) => {
      if (!snapshot || !activeMemberId) {
        return;
      }
      const targetRoomCode = snapshot.room.code;
      const existingEnrollment = snapshot.enrollments.find(
        (e) =>
          e.memberId === activeMemberId && e.courseTemplateId === courseId,
      );
      const course = snapshot.courses.find((c) => c.id === courseId);
      roomRequestSeqRef.current += 1;
      const saved = await activeStore.upsertEnrollment(targetRoomCode, {
        memberId: activeMemberId,
        courseTemplateId: courseId,
        mode: 'components',
        scores,
        visibility: existingEnrollment?.visibility ?? 'components',
      });
      roomRequestSeqRef.current += 1;
      setSnapshot((prev) => {
        if (!prev || prev.room.code !== targetRoomCode) {
          return prev;
        }
        const exists = prev.enrollments.some((e) => e.id === saved.id);
        return {
          ...prev,
          enrollments: exists
            ? prev.enrollments.map((e) => (e.id === saved.id ? saved : e))
            : [...prev.enrollments, saved],
        };
      });
      await refreshActiveRoom({ silent: true });
      showBanner(
        'success',
        `Imported ${matchedCount} component${matchedCount === 1 ? '' : 's'} into ${course?.code ?? 'your course'} from Canvas.`,
      );
    },
    [activeMemberId, activeStore, refreshActiveRoom, showBanner, snapshot],
  );

  const handleCreateCourseAndImportScores = useCallback(
    async (
      templatePayload: PresetCoursePayload,
      scores: Record<string, ComponentScore | null>,
      matchedCount: number,
    ) => {
      if (!snapshot || !activeMemberId) {
        return;
      }
      const targetRoomCode = snapshot.room.code;
      roomRequestSeqRef.current += 1;
      const created = await activeStore.createCourse(
        targetRoomCode,
        templatePayload,
      );

      // Remap temporary auto-generated component IDs to the created course's IDs if needed
      const remappedScores: Record<string, ComponentScore | null> = {};
      templatePayload.components.forEach((origComp, idx) => {
        const finalComp = created.components[idx] ?? origComp;
        if (origComp.id in scores) {
          remappedScores[finalComp.id] = scores[origComp.id];
        }
      });

      const savedEnrollment = await activeStore.upsertEnrollment(
        targetRoomCode,
        {
          memberId: activeMemberId,
          courseTemplateId: created.id,
          mode: 'components',
          scores: remappedScores,
          visibility: 'components',
        },
      );

      roomRequestSeqRef.current += 1;
      setSnapshot((prev) =>
        prev && prev.room.code === targetRoomCode
          ? {
              ...prev,
              courses: [...prev.courses, created],
              enrollments: [...prev.enrollments, savedEnrollment],
            }
          : prev,
      );
      await refreshActiveRoom({ silent: true });
      showBanner(
        'success',
        `Created ${created.code} template (${created.components.length} components) and imported ${matchedCount} graded component${matchedCount === 1 ? '' : 's'}.`,
      );
    },
    [activeMemberId, activeStore, refreshActiveRoom, showBanner, snapshot],
  );

  const handlePullCanvasWithToken = useCallback(
    async (token: string) => {
      if (!snapshot || !activeMemberId || pullingCanvas) {
        return;
      }
      setPullingCanvas(true);
      try {
        const res = await fetch('/api/canvas/token-pull', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });
        const payload = (await res.json().catch(() => null)) as
          | CanvasPullResponse
          | { error?: string }
          | null;
        if (!res.ok) {
          throw new Error(
            payload && 'error' in payload && typeof payload.error === 'string'
              ? payload.error
              : `Canvas API pull failed (HTTP ${res.status}).`,
          );
        }
        await applyPulledCanvasCourses(
          payload as CanvasPullResponse,
          'Pulled',
        );
      } finally {
        setPullingCanvas(false);
      }
    },
    [activeMemberId, applyPulledCanvasCourses, pullingCanvas, snapshot],
  );

  const handlePullCanvasGrades = useCallback(
    async (refresh: boolean) => {
      if (!snapshot || !activeMemberId || pullingCanvas) {
        return;
      }
      setPullingCanvas(true);
      try {
        const res = await fetch('/api/canvas/pull', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh }),
        });
        const payload = (await res.json().catch(() => null)) as
          | CanvasPullResponse
          | { error?: string }
          | null;
        if (!res.ok) {
          throw new Error(
            payload && 'error' in payload && typeof payload.error === 'string'
              ? payload.error
              : `Canvas pull failed (HTTP ${res.status}).`,
          );
        }
        await applyPulledCanvasCourses(
          payload as CanvasPullResponse,
          refresh ? 'Live-scraped & pulled' : 'Pulled',
        );
      } finally {
        setPullingCanvas(false);
      }
    },
    [activeMemberId, applyPulledCanvasCourses, pullingCanvas, snapshot],
  );

  const handleJoinCourse = useCallback(
    async (courseId: string, openImmediately = false) => {
      if (!snapshot || !activeMemberId) {
        throw new Error('Select a room and profile before joining a course.');
      }
      const targetRoomCode = snapshot.room.code;
      const course = snapshot.courses.find((c) => c.id === courseId);
      roomRequestSeqRef.current += 1;
      try {
        const saved = await activeStore.upsertEnrollment(targetRoomCode, {
          memberId: activeMemberId,
          courseTemplateId: courseId,
          mode: 'components',
          scores: {},
          visibility: 'components',
        });
        roomRequestSeqRef.current += 1;
        setSnapshot((prev) => {
          if (!prev || prev.room.code !== targetRoomCode) {
            return prev;
          }
          return {
            ...prev,
            enrollments: upsertEnrollmentInList(prev.enrollments, saved),
          };
        });
        if (mode === 'local') {
          syncLocalRoomsList();
        }
        await refreshActiveRoom({ silent: true });

        if (openImmediately) {
          setActiveTab('grades');
          editingCourseIdRef.current = courseId;
          setEditingCourseId(courseId);
        } else if (course) {
          showBanner('success', `Joined ${course.code} — ready to enter scores.`, {
            actionLabel: 'Open Course',
            onAction: () => {
              setActiveTab('grades');
              editingCourseIdRef.current = courseId;
              setEditingCourseId(courseId);
            },
          });
        }
      } catch (err) {
        throw err instanceof Error ? err : new Error('Failed to join course.');
      }
    },
    [
      activeMemberId,
      activeStore,
      mode,
      refreshActiveRoom,
      showBanner,
      snapshot,
      syncLocalRoomsList,
    ],
  );

  const handleSaveEnrollment = useCallback(
    async (courseId: string, updates: EnrollmentUpdatePayload) => {
      if (!snapshot || !activeMemberId) {
        return;
      }
      const targetRoomCode = snapshot.room.code;
      roomRequestSeqRef.current += 1;
      try {
        const saved = await activeStore.upsertEnrollment(targetRoomCode, {
          memberId: activeMemberId,
          courseTemplateId: courseId,
          mode: updates.mode,
          directGrade: updates.directGrade,
          directPercentage: updates.directPercentage,
          scores: updates.scores,
          visibility: updates.visibility,
        });

        roomRequestSeqRef.current += 1;
        setSnapshot((prev) => {
          if (!prev || prev.room.code !== targetRoomCode) {
            return prev;
          }
          const viewerId = activeMemberIdRef.current;
          if (
            mode === 'server' &&
            viewerId &&
            viewerId !== saved.memberId &&
            saved.visibility === 'private'
          ) {
            return {
              ...prev,
              enrollments: prev.enrollments.filter(
                (e) =>
                  !(
                    e.memberId === saved.memberId &&
                    e.courseTemplateId === saved.courseTemplateId
                  ),
              ),
            };
          }
          return {
            ...prev,
            enrollments: upsertEnrollmentInList(prev.enrollments, saved),
          };
        });

        if (mode === 'local') {
          syncLocalRoomsList();
        } else if (
          roomCodeRef.current === targetRoomCode &&
          activeMemberIdRef.current &&
          activeMemberIdRef.current !== activeMemberId
        ) {
          void refreshActiveRoom({
            silent: true,
            viewerIdOverride: activeMemberIdRef.current,
          });
        }
      } catch (err) {
        if (editingCourseIdRef.current !== courseId) {
          showBanner(
            'error',
            err instanceof Error ? err.message : 'Failed to save grades.',
          );
        }
        throw err instanceof Error ? err : new Error('Failed to save grades.');
      }
    },
    [
      activeMemberId,
      activeStore,
      mode,
      refreshActiveRoom,
      showBanner,
      snapshot,
      syncLocalRoomsList,
    ],
  );

  const handleDropEnrollment = useCallback(
    async (enrollmentId: string) => {
      if (!snapshot) {
        throw new Error('No active room selected.');
      }
      const targetRoomCode = snapshot.room.code;
      roomRequestSeqRef.current += 1;
      try {
        await activeStore.deleteEnrollment(targetRoomCode, enrollmentId);
        roomRequestSeqRef.current += 1;
        setSnapshot((prev) =>
          prev && prev.room.code === targetRoomCode
            ? {
                ...prev,
                enrollments: prev.enrollments.filter(
                  (e) => e.id !== enrollmentId,
                ),
              }
            : prev,
        );
        if (mode === 'local') {
          syncLocalRoomsList();
        }
        editingCourseIdRef.current = null;
        setEditingCourseId(null);
        await refreshActiveRoom({ silent: true });
        showBanner('info', 'Dropped course from your schedule.');
      } catch (err) {
        throw err instanceof Error ? err : new Error('Failed to drop course.');
      }
    },
    [
      activeStore,
      mode,
      refreshActiveRoom,
      showBanner,
      snapshot,
      syncLocalRoomsList,
    ],
  );

  const handleImportInShareModal = useCallback(
    async (incoming: RoomSnapshot) => {
      if (!snapshot) {
        return;
      }
      roomRequestSeqRef.current += 1;
      const merged = mergeImportedSnapshot(snapshot, incoming);
      const saved = localStore.saveSnapshot(merged);
      syncLocalRoomsList();
      setSnapshot(saved);
    },
    [localStore, snapshot, syncLocalRoomsList],
  );

  const handleAcceptPendingShare = useCallback(async () => {
    if (!pendingShareOffer) {
      return;
    }
    const { incoming } = pendingShareOffer;
    setPendingShareOffer(null);
    clearShareQueryParam();
    await applyLocalShareImport(incoming, persistedRef.current.localRoomCode);
  }, [applyLocalShareImport, pendingShareOffer]);

  const handleDismissPendingShare = useCallback(() => {
    setPendingShareOffer(null);
    clearShareQueryParam();
  }, []);

  const activeMember = useMemo(
    () => snapshot?.members.find((m) => m.id === activeMemberId) ?? null,
    [snapshot, activeMemberId],
  );

  const editingCourse = useMemo(
    () =>
      editingCourseId && snapshot
        ? (snapshot.courses.find((c) => c.id === editingCourseId) ?? null)
        : null,
    [editingCourseId, snapshot],
  );

  const editingEnrollment = useMemo(() => {
    if (!editingCourse || !snapshot || !activeMemberId) {
      return null;
    }
    return (
      snapshot.enrollments.find(
        (e) =>
          e.memberId === activeMemberId &&
          e.courseTemplateId === editingCourse.id,
      ) ?? null
    );
  }, [editingCourse, snapshot, activeMemberId]);

  const isRoomGateVisible = showRoomGate || !snapshot || !activeMemberId;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Navigation Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-900/85 backdrop-blur-md">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            {/* Brand & Mode Pill */}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  if (snapshot && activeMemberId) {
                    setShowRoomGate(false);
                    setEditingCourseId(null);
                    setActiveTab('grades');
                  }
                }}
                className="flex items-center gap-2.5 text-left"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-rose-600 to-rose-700 text-white shadow-md shadow-rose-600/25">
                  <GraduationCap className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-bold tracking-tight text-white">
                      SFU Grade Tracker
                    </span>
                    <span className="rounded-md bg-rose-600/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-300 ring-1 ring-rose-500/30">
                      4.33
                    </span>
                  </div>
                </div>
              </button>

              {/* Mode & Live Server Health Indicator */}
              <button
                type="button"
                onClick={() => setShowRoomGate(true)}
                title="Switch storage mode or room"
                className="inline-flex items-center gap-2 rounded-full border border-slate-700/80 bg-slate-950/90 px-3 py-1 text-[11px] font-medium text-slate-300 transition hover:border-slate-600 hover:text-white"
              >
                {mode === 'local' ? (
                  <>
                    <HardDrive className="h-3 w-3 text-sky-400" />
                    <span>Local Mode</span>
                  </>
                ) : (
                  <>
                    <Server className="h-3 w-3 text-emerald-400" />
                    <span>Server Sync</span>
                  </>
                )}
                <span className="text-slate-600">·</span>
                {serverOnline === true ? (
                  <span className="inline-flex items-center gap-1 text-emerald-300">
                    <Wifi className="h-3 w-3" />
                    <span className="hidden sm:inline">Server Online</span>
                  </span>
                ) : serverOnline === false ? (
                  <span className="inline-flex items-center gap-1 text-slate-400">
                    <WifiOff className="h-3 w-3" />
                    <span className="hidden sm:inline">Server Offline</span>
                  </span>
                ) : (
                  <span className="text-amber-300">Checking...</span>
                )}
              </button>
            </div>

            {/* Active Room Controls */}
            {snapshot && (
              <div className="flex flex-wrap items-center gap-2">
                {/* Room Badge + Share/Copy Action */}
                <div className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950/90 px-2.5 py-1.5 text-xs">
                  <span className="hidden max-w-[140px] truncate font-medium text-slate-300 md:inline">
                    {snapshot.room.name}
                  </span>
                  <span className="font-mono font-bold text-rose-300">
                    {snapshot.room.code}
                  </span>
                  {mode === 'server' && (
                    <button
                      type="button"
                      onClick={() => void handleCopyRoomCode()}
                      title="Copy Room Code"
                      aria-label="Copy Room Code"
                      className="ml-0.5 inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-200 transition hover:bg-slate-700"
                    >
                      {copiedRoomCode ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-400" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span className="hidden sm:inline">Copy</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {mode === 'local' ? (
                  <button
                    type="button"
                    onClick={() => setShowShareModal(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm shadow-rose-600/20 transition hover:bg-rose-500"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    <span>Share</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={refreshing}
                    onClick={() => void refreshActiveRoom()}
                    title="Sync latest updates from friends"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
                    />
                    <span className="hidden sm:inline">Refresh</span>
                  </button>
                )}

                {/* Member Switcher Dropdown */}
                {snapshot.members.length > 0 && (
                  <div className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{
                        backgroundColor: activeMember?.color ?? '#CC0633',
                      }}
                    />
                    <select
                      aria-label="Active member profile"
                      value={activeMemberId ?? ''}
                      onChange={(e) => {
                        if (e.target.value) {
                          void handleSelectMember(e.target.value);
                        }
                      }}
                      className="max-w-[130px] bg-transparent text-xs font-semibold text-slate-100 focus:outline-none"
                    >
                      {!activeMemberId && (
                        <option value="" disabled className="bg-slate-900">
                          Select profile...
                        </option>
                      )}
                      {snapshot.members.map((member) => (
                        <option
                          key={member.id}
                          value={member.id}
                          className="bg-slate-900 text-slate-100"
                        >
                          {member.displayName}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Switch Room Button */}
                <button
                  type="button"
                  onClick={() => setShowRoomGate((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    showRoomGate
                      ? 'border-rose-500/50 bg-rose-600/20 text-rose-200'
                      : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  <span>Switch Room</span>
                </button>
              </div>
            )}
          </div>

          {/* Primary Navigation Tabs */}
          {snapshot && activeMemberId && !isRoomGateVisible && (
            <nav
              aria-label="Primary sections"
              className="flex items-center gap-1 overflow-x-auto border-t border-slate-800/70 pt-1"
            >
              {NAV_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleTabSwitch(tab.id)}
                    className={`relative inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
                      active
                        ? 'border-rose-500 text-white'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 ${
                        active ? 'text-rose-400' : 'text-slate-500'
                      }`}
                    />
                    <span>{tab.label}</span>
                    {tab.id === 'library' && snapshot.courses.length > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                          active
                            ? 'bg-rose-600/25 text-rose-200'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {snapshot.courses.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {/* Pending Share Offer Banner (when user was in Server Mode on ?share= load) */}
        {pendingShareOffer && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-sky-500/40 bg-sky-950/35 px-5 py-4">
            <div className="flex items-start gap-3">
              <Download className="mt-0.5 h-5 w-5 shrink-0 text-sky-400" />
              <div>
                <h2 className="text-sm font-semibold text-sky-100">
                  Friend Share Link Detected ({pendingShareOffer.memberNames})
                </h2>
                <p className="mt-0.5 text-xs text-sky-200/80">
                  Switch to Local Mode and merge{' '}
                  {pendingShareOffer.incoming.courses.length} shared course(s)
                  into your browser workspace without touching your server room.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDismissPendingShare}
                className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Dismiss
              </button>
              <button
                type="button"
                onClick={() => void handleAcceptPendingShare()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
              >
                <Download className="h-3.5 w-3.5" />
                Switch &amp; Merge Locally
              </button>
            </div>
          </div>
        )}

        {/* Toast / Status Banner */}
        {banner && (
          <div
            className={`mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs ${
              banner.tone === 'success'
                ? 'border-emerald-500/35 bg-emerald-950/30 text-emerald-200'
                : banner.tone === 'error'
                  ? 'border-rose-500/35 bg-rose-950/40 text-rose-200'
                  : 'border-sky-500/35 bg-sky-950/30 text-sky-200'
            }`}
          >
            <div className="flex items-center gap-2">
              {banner.tone === 'success' ? (
                <Check className="h-4 w-4 shrink-0 text-emerald-400" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{banner.message}</span>
            </div>

            <div className="flex items-center gap-2">
              {banner.actionLabel && banner.onAction && (
                <button
                  type="button"
                  onClick={() => {
                    const fn = banner.onAction;
                    setBanner(null);
                    fn?.();
                  }}
                  className="rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-white/20"
                >
                  {banner.actionLabel}
                </button>
              )}
              <button
                type="button"
                onClick={() => setBanner(null)}
                aria-label="Dismiss notification"
                className="rounded-lg p-1 opacity-70 transition hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {bootstrapping ? (
          <div className="flex min-h-[320px] items-center justify-center">
            <div className="flex items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 px-5 py-3.5 text-sm text-slate-300">
              <RefreshCw className="h-4 w-4 animate-spin text-rose-400" />
              <span>Loading your SFU workspace...</span>
            </div>
          </div>
        ) : isRoomGateVisible ? (
          <RoomGate
            mode={mode}
            onModeChange={handleModeChange}
            serverOnline={serverOnline === true}
            onCheckServerHealth={handleCheckServerHealth}
            snapshot={snapshot}
            activeMemberId={activeMemberId}
            localRooms={localRooms}
            onOpenLocalWorkspace={handleOpenLocalWorkspace}
            onCreateRoom={handleCreateRoom}
            onJoinRoom={handleJoinRoom}
            onLoadSampleData={handleLoadSampleData}
            onImportShareCode={handleImportShareCodeInGate}
            onLeaveRoom={handleLeaveRoom}
            onSelectMember={(memberId) => void handleSelectMember(memberId)}
            onAddMember={handleAddMember}
            onClose={
              snapshot && activeMemberId
                ? () => setShowRoomGate(false)
                : undefined
            }
            busy={busy}
            error={gateError}
          />
        ) : activeTab === 'grades' ? (
          editingCourse && editingEnrollment ? (
            <ComponentEditor
              course={editingCourse}
              enrollment={editingEnrollment}
              onSaveEnrollment={(updates) =>
                handleSaveEnrollment(editingCourse.id, updates)
              }
              onEditCourse={(course) => {
                setCourseModalTarget(course);
                setCourseModalOpen(true);
              }}
              onDropCourse={handleDropEnrollment}
              onBack={() => {
                setEditingCourseId(null);
                if (mode === 'server') {
                  void refreshActiveRoom({ silent: true });
                }
              }}
              saving={busy}
            />
          ) : (
            <MyGradesView
              snapshot={snapshot}
              activeMemberId={activeMemberId}
              selectedTerm={selectedTerm}
              onSelectTerm={setSelectedTerm}
              onOpenCourse={(courseId) => setEditingCourseId(courseId)}
              onAddCourse={() => {
                setCourseModalTarget(null);
                setCourseModalOpen(true);
              }}
              onJoinCourse={() => handleTabSwitch('library')}
              onQuickJoinCourse={(courseId) => handleJoinCourse(courseId, true)}
              onEditCourse={(course) => {
                setCourseModalTarget(course);
                setCourseModalOpen(true);
              }}
              onOpenCanvasImport={() => setShowCanvasImportModal(true)}
            />
          )
        ) : activeTab === 'compare' ? (
          <Suspense
            fallback={
              <div className="flex min-h-[280px] items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/60 text-xs text-slate-400">
                Loading comparison charts...
              </div>
            }
          >
            <CompareView
              snapshot={snapshot}
              activeMemberId={activeMemberId}
              onOpenCourseLibrary={() => handleTabSwitch('library')}
              onOpenMyCourse={(courseId) => {
                setActiveTab('grades');
                setEditingCourseId(courseId);
              }}
              onJoinCourse={(courseId) => handleJoinCourse(courseId, false)}
            />
          </Suspense>
        ) : activeTab === 'wrapped' ? (
          <WrappedView
            snapshot={snapshot}
            activeMemberId={activeMemberId}
            onAddCourse={() => {
              setCourseModalTarget(null);
              setCourseModalOpen(true);
            }}
            onOpenMyGrades={() => handleTabSwitch('grades')}
            onOpenCourseLibrary={() => handleTabSwitch('library')}
            onLoadSampleData={handleLoadSampleData}
          />
        ) : activeTab === 'share' ? (
          <ShareCardView
            snapshot={snapshot}
            activeMemberId={activeMemberId}
          />
        ) : (
          <CourseLibraryView
            snapshot={snapshot}
            activeMemberId={activeMemberId}
            onJoinCourse={(courseId) => handleJoinCourse(courseId, false)}
            onOpenCourse={(courseId) => {
              setActiveTab('grades');
              setEditingCourseId(courseId);
            }}
            onAddCourse={() => {
              setCourseModalTarget(null);
              setCourseModalOpen(true);
            }}
            onEditCourse={(course) => {
              setCourseModalTarget(course);
              setCourseModalOpen(true);
            }}
            onImportPresets={handleImportPresetCourses}
          />
        )}
      </main>

      {/* Course Create / Edit Modal */}
      <CourseModal
        isOpen={courseModalOpen}
        initialCourse={courseModalTarget}
        defaultTerm={selectedTerm !== 'ALL' ? selectedTerm : 'Fall 2026'}
        onClose={() => {
          setCourseModalOpen(false);
          setCourseModalTarget(null);
        }}
        onSave={handleSaveCourseModal}
        onDelete={courseModalTarget ? handleDeleteCourseModal : undefined}
        saving={busy}
      />

      {/* Local Mode Share / Import Modal */}
      {snapshot && activeMemberId && mode === 'local' && (
        <ShareModal
          isOpen={showShareModal}
          snapshot={snapshot}
          activeMemberId={activeMemberId}
          onClose={() => setShowShareModal(false)}
          onImportSnapshot={handleImportInShareModal}
        />
      )}

      {/* Friend-Friendly Canvas Import Modal (Paste / API Token / Local Scraper) */}
      {snapshot && activeMemberId && (
        <CanvasImportModal
          isOpen={showCanvasImportModal}
          snapshot={snapshot}
          activeMemberId={activeMemberId}
          serverOnline={serverOnline === true}
          onClose={() => setShowCanvasImportModal(false)}
          onImportPastedScores={handleImportPastedCanvasScores}
          onCreateCourseAndImportScores={handleCreateCourseAndImportScores}
          onPullWithToken={handlePullCanvasWithToken}
          onPullLocalScraper={handlePullCanvasGrades}
        />
      )}
    </div>
  );
}

import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Copy,
  Database,
  Download,
  GraduationCap,
  HardDrive,
  LogOut,
  Plus,
  RefreshCw,
  Server,
  Sparkles,
  UserPlus,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type { RoomSnapshot } from '../../shared/types';
import { ShareCodecError, decodeSharePayload } from '../lib/shareCodec';
import { extractShareCode } from './ShareModal';

const MEMBER_COLOR_SWATCHES = [
  '#CC0633',
  '#2563EB',
  '#059669',
  '#D97706',
  '#7C3AED',
  '#0891B2',
  '#DB2777',
  '#4F46E5',
];

export interface RoomGateProps {
  mode: 'local' | 'server';
  onModeChange: (mode: 'local' | 'server') => void;
  serverOnline: boolean | null;
  onCheckServerHealth?: () => Promise<void> | void;

  snapshot: RoomSnapshot | null;
  activeMemberId: string | null;
  localRooms?: RoomSnapshot[];

  onCreateRoom: (params: {
    name: string;
    code?: string;
    creatorName?: string;
  }) => Promise<void> | void;
  onJoinRoom: (roomCode: string) => Promise<void> | void;
  onOpenLocalWorkspace?: (params: {
    roomName: string;
    memberName: string;
  }) => Promise<void> | void;
  onLoadSampleData: () => Promise<void> | void;
  onImportShareCode: (codeOrUrl: string) => Promise<void> | void;
  onLeaveRoom?: () => void;

  onSelectMember: (memberId: string) => void;
  onAddMember: (params: {
    displayName: string;
    color?: string;
  }) => Promise<void> | void;

  onClose?: () => void;
  busy?: boolean;
  error?: string | null;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0 || !parts[0]) {
    return '?';
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function RoomGate({
  mode,
  onModeChange,
  serverOnline,
  onCheckServerHealth,
  snapshot,
  activeMemberId,
  localRooms = [],
  onCreateRoom,
  onJoinRoom,
  onOpenLocalWorkspace,
  onLoadSampleData,
  onImportShareCode,
  onLeaveRoom,
  onSelectMember,
  onAddMember,
  onClose,
  busy = false,
  error: externalError = null,
}: RoomGateProps) {
  // Local onboarding form state
  const [localMemberName, setLocalMemberName] = useState('Me');
  const [localRoomName, setLocalRoomName] = useState('My SFU Grades');
  const [shareInput, setShareInput] = useState('');

  // Server onboarding form state
  const [serverRoomName, setServerRoomName] = useState('');
  const [serverCustomCode, setServerCustomCode] = useState('');
  const [serverCreatorName, setServerCreatorName] = useState('');
  const [joinCode, setJoinCode] = useState('');

  // Member add form state
  const [newFriendName, setNewFriendName] = useState('');
  const [newFriendColor, setNewFriendColor] = useState(
    MEMBER_COLOR_SWATCHES[0],
  );

  // Action feedback
  const [localBusy, setLocalBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [copiedRoomCode, setCopiedRoomCode] = useState(false);

  const isBusy = busy || localBusy;
  const displayError = localError || externalError;

  const runAction = async (fn: () => Promise<void> | void) => {
    setLocalError(null);
    setLocalBusy(true);
    try {
      await fn();
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Something went wrong.',
      );
    } finally {
      setLocalBusy(false);
    }
  };

  const handleOpenLocal = async (event: FormEvent) => {
    event.preventDefault();
    const memberName = localMemberName.trim() || 'Me';
    const roomName = localRoomName.trim() || 'My SFU Grades';

    await runAction(async () => {
      if (onOpenLocalWorkspace) {
        await onOpenLocalWorkspace({ roomName, memberName });
      } else {
        await onCreateRoom({ name: roomName, creatorName: memberName });
      }
    });
  };

  const handleImportShare = async (event: FormEvent) => {
    event.preventDefault();
    const extracted = extractShareCode(shareInput);
    if (!extracted) {
      setLocalError('Paste a share link or share code from a friend.');
      return;
    }

    try {
      decodeSharePayload(extracted);
    } catch (err) {
      setLocalError(
        err instanceof ShareCodecError
          ? err.message
          : 'Invalid share link or code.',
      );
      return;
    }

    await runAction(async () => {
      await onImportShareCode(extracted);
      setShareInput('');
    });
  };

  const handleCreateServerRoom = async (event: FormEvent) => {
    event.preventDefault();
    const name = serverRoomName.trim();
    if (!name) {
      setLocalError('Please enter a room name.');
      return;
    }
    const code = serverCustomCode.trim().toUpperCase() || undefined;
    const creatorName = serverCreatorName.trim() || undefined;

    await runAction(async () => {
      await onCreateRoom({ name, code, creatorName });
    });
  };

  const handleJoinServerRoom = async (event: FormEvent) => {
    event.preventDefault();
    const normalized = joinCode.trim().toUpperCase();
    if (!normalized) {
      setLocalError('Enter a room code to join.');
      return;
    }

    await runAction(async () => {
      await onJoinRoom(normalized);
    });
  };

  const handleAddFriend = async (event: FormEvent) => {
    event.preventDefault();
    const displayName = newFriendName.trim();
    if (!displayName) {
      setLocalError('Enter a name for the profile or friend.');
      return;
    }

    await runAction(async () => {
      await onAddMember({ displayName, color: newFriendColor });
      setNewFriendName('');
      const nextColorIdx =
        ((snapshot?.members.length ?? 0) + 1) % MEMBER_COLOR_SWATCHES.length;
      setNewFriendColor(MEMBER_COLOR_SWATCHES[nextColorIdx]);
    });
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedRoomCode(true);
      window.setTimeout(() => setCopiedRoomCode(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      {/* Header & Mode Switcher */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-xl">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-600 to-rose-700 text-white shadow-lg shadow-rose-600/25">
              <GraduationCap className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-white">
                  SFU Grade Tracker
                </h1>
                <span className="rounded-md bg-rose-600/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-rose-300 ring-1 ring-rose-500/30">
                  4.33 Scale
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-400">
                Track courses, simulate finals, and compare grades with SFU
                friends privately.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Live Server Status Badge */}
            <div
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium ${
                serverOnline === true
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : serverOnline === false
                    ? 'border-slate-700 bg-slate-950 text-slate-400'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
              }`}
            >
              {serverOnline === true ? (
                <Wifi className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <WifiOff className="h-3.5 w-3.5 text-slate-500" />
              )}
              <span>
                {serverOnline === true
                  ? 'Server Online'
                  : serverOnline === false
                    ? 'Server Offline'
                    : 'Checking Server...'}
              </span>
              {onCheckServerHealth && (
                <button
                  type="button"
                  onClick={() => void onCheckServerHealth()}
                  aria-label="Refresh server status"
                  className="ml-1 rounded-full p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <RefreshCw className="h-3 w-3" />
                </button>
              )}
            </div>

            {onClose && snapshot && activeMemberId && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close room switcher"
                className="rounded-xl border border-slate-800 bg-slate-950 p-2 text-slate-400 transition hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Mode Selector Pill */}
        <div className="mt-5">
          <div className="grid grid-cols-1 gap-2 rounded-2xl border border-slate-800 bg-slate-950 p-1.5 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                setLocalError(null);
                onModeChange('local');
              }}
              className={`flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition ${
                mode === 'local'
                  ? 'bg-rose-600 text-white shadow-md shadow-rose-600/20'
                  : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
              }`}
            >
              <HardDrive className="h-4 w-4" />
              <span>Local Mode (Browser + Share Links)</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setLocalError(null);
                onModeChange('server');
              }}
              className={`flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition ${
                mode === 'server'
                  ? 'bg-rose-600 text-white shadow-md shadow-rose-600/20'
                  : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
              }`}
            >
              <Server className="h-4 w-4" />
              <span>Shared Room Server (Live Sync)</span>
            </button>
          </div>
        </div>
      </div>

      {displayError && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-rose-500/30 bg-rose-950/40 px-4 py-3 text-xs text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{displayError}</span>
        </div>
      )}

      {/* Active Room View (Member Picker + Add Friend) */}
      {snapshot ? (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5">
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Active Room
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyCode(snapshot.room.code)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-xs font-bold text-rose-300 transition hover:border-rose-500/40"
                    title="Copy room code"
                  >
                    <span>{snapshot.room.code}</span>
                    {copiedRoomCode ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3 text-slate-400" />
                    )}
                  </button>
                </div>
                <h2 className="mt-1 text-lg font-bold text-white">
                  {snapshot.room.name}
                </h2>
                <p className="text-xs text-slate-400">
                  {snapshot.members.length} member
                  {snapshot.members.length === 1 ? '' : 's'} ·{' '}
                  {snapshot.courses.length} course
                  {snapshot.courses.length === 1 ? '' : 's'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {onLeaveRoom && (
                  <button
                    type="button"
                    onClick={onLeaveRoom}
                    disabled={isBusy}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:bg-slate-800 hover:text-white"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Switch Room
                  </button>
                )}
                {onClose && activeMemberId && (
                  <button
                    type="button"
                    onClick={onClose}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-500"
                  >
                    <span>Continue to Grades</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Member Picker */}
            <div className="mt-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <Users className="h-4 w-4 text-rose-400" />
                  <span>Select Your Profile</span>
                </h3>
                <span className="text-[11px] text-slate-400">
                  Switch active profile or add friends below
                </span>
              </div>

              {snapshot.members.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/60 p-5 text-center text-xs text-slate-400">
                  No profiles in this room yet. Add yourself below to start
                  tracking grades.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3">
                  {snapshot.members.map((member) => {
                    const active = member.id === activeMemberId;
                    const count = snapshot.enrollments.filter(
                      (e) => e.memberId === member.id,
                    ).length;

                    return (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() => onSelectMember(member.id)}
                        className={`flex items-center justify-between rounded-xl border p-3 text-left transition ${
                          active
                            ? 'border-rose-500 bg-rose-600/15 shadow-sm'
                            : 'border-slate-800 bg-slate-950/80 hover:border-slate-700 hover:bg-slate-800/70'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white shadow-inner"
                            style={{ backgroundColor: member.color }}
                          >
                            {getInitials(member.displayName)}
                          </div>
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-slate-100">
                              {member.displayName}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {count} course{count === 1 ? '' : 's'}
                            </div>
                          </div>
                        </div>
                        {active && (
                          <span className="ml-2 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-rose-600 text-white">
                            <Check className="h-3 w-3" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Add Friend Form */}
              <form
                onSubmit={handleAddFriend}
                className="mt-4 rounded-xl border border-slate-800 bg-slate-950/70 p-4"
              >
                <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-slate-200">
                  <UserPlus className="h-3.5 w-3.5 text-rose-400" />
                  <span>Add Friend or Profile</span>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    type="text"
                    value={newFriendName}
                    onChange={(e) => setNewFriendName(e.target.value)}
                    placeholder="Display name (e.g. Maya)"
                    className="min-w-[180px] flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-rose-500 focus:outline-none"
                  />

                  <div className="flex items-center gap-1.5">
                    {MEMBER_COLOR_SWATCHES.map((swatch) => (
                      <button
                        key={swatch}
                        type="button"
                        onClick={() => setNewFriendColor(swatch)}
                        aria-label={`Select color ${swatch}`}
                        className={`h-6 w-6 rounded-full transition ${
                          newFriendColor === swatch
                            ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-950 scale-110'
                            : 'opacity-70 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: swatch }}
                      />
                    ))}
                  </div>

                  <button
                    type="submit"
                    disabled={isBusy}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Member
                  </button>
                </div>
              </form>
            </div>
          </div>

          {mode === 'local' && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <form
                onSubmit={handleImportShare}
                className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-3"
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <Download className="h-4 w-4 text-sky-400" />
                  <span>Import Friend&apos;s Share Link/Code</span>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={shareInput}
                    onChange={(e) => setShareInput(e.target.value)}
                    placeholder="Paste ?share=... link or code"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-rose-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isBusy}
                    className="shrink-0 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-700"
                  >
                    Import
                  </button>
                </div>
              </form>

              <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
                <div>
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                    <Sparkles className="h-4 w-4 text-amber-400" />
                    <span>Explore Demo Data</span>
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Load SFU sample room with CMPT 225, MATH 152, STAT 270 &amp;
                    3 friends.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void runAction(onLoadSampleData)}
                  className="shrink-0 rounded-xl border border-amber-500/30 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25"
                >
                  Load Sample
                </button>
              </div>
            </div>
          )}
        </div>
      ) : mode === 'local' ? (
        /* Local Mode Onboarding */
        <div className="space-y-6">
          {localRooms.length > 0 && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-100">
                <Database className="h-4 w-4 text-rose-400" />
                <span>Saved Browser Workspaces</span>
              </h2>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {localRooms.map((item) => (
                  <button
                    key={item.room.code}
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      void runAction(() => onJoinRoom(item.room.code))
                    }
                    className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-left transition hover:border-rose-500/40 hover:bg-slate-800/80"
                  >
                    <div>
                      <div className="text-sm font-semibold text-slate-100">
                        {item.room.name}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-400">
                        <span className="font-mono text-rose-300">
                          {item.room.code}
                        </span>{' '}
                        · {item.members.length} member(s) ·{' '}
                        {item.courses.length} course(s)
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 text-slate-400" />
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {/* Open New Local Workspace */}
            <form
              onSubmit={handleOpenLocal}
              className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/80 p-6"
            >
              <div className="space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-100">
                    Open Local Workspace
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Saved privately in your browser. Share grades anytime via
                    encoded links.
                  </p>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Your Name
                  </label>
                  <input
                    type="text"
                    value={localMemberName}
                    onChange={(e) => setLocalMemberName(e.target.value)}
                    placeholder="e.g. Alex"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 focus:border-rose-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Workspace Name
                  </label>
                  <input
                    type="text"
                    value={localRoomName}
                    onChange={(e) => setLocalRoomName(e.target.value)}
                    placeholder="e.g. My SFU Grades"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 focus:border-rose-500 focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isBusy}
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-rose-600/20 transition hover:bg-rose-500 disabled:opacity-50"
              >
                <HardDrive className="h-4 w-4" />
                Open Local Workspace
              </button>
            </form>

            {/* Import Share Link or Load Sample Data */}
            <div className="flex flex-col justify-between gap-5">
              <form
                onSubmit={handleImportShare}
                className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-3"
              >
                <div>
                  <h2 className="text-base font-semibold text-slate-100">
                    Import Friend&apos;s Share Code / Link
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Paste a `?share=...` URL or share code from a friend to view
                    and compare immediately.
                  </p>
                </div>
                <textarea
                  rows={2}
                  value={shareInput}
                  onChange={(e) => setShareInput(e.target.value)}
                  placeholder="Paste share URL or base64url code..."
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-rose-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isBusy}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-700 disabled:opacity-50"
                >
                  <Download className="h-4 w-4 text-sky-400" />
                  Import &amp; Open Room
                </button>
              </form>

              <div className="flex items-center justify-between gap-4 rounded-2xl border border-amber-500/25 bg-gradient-to-r from-slate-900 to-amber-950/20 p-5">
                <div>
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-amber-100">
                    <Sparkles className="h-4 w-4 text-amber-400" />
                    <span>Try Sample SFU Data</span>
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Seeds CMPT 225, MATH 152, STAT 270, CMPT 125 with 3 friends.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void runAction(onLoadSampleData)}
                  className="shrink-0 rounded-xl bg-amber-500/20 px-4 py-2 text-xs font-semibold text-amber-200 ring-1 ring-amber-500/40 transition hover:bg-amber-500/30"
                >
                  Load Sample
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Server Mode Onboarding */
        <div className="space-y-5">
          {serverOnline === false && (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-950/30 p-4 text-xs text-amber-200">
              <p className="font-semibold">
                Shared Room Server appears offline
              </p>
              <p className="mt-1 text-amber-200/80">
                Start the Express + SQLite backend (`npm run dev` or `npm run
                start:server`), or switch back to{' '}
                <button
                  type="button"
                  onClick={() => onModeChange('local')}
                  className="font-semibold underline hover:text-white"
                >
                  Local Mode
                </button>{' '}
                to work offline with share links.
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {/* Create Server Room */}
            <form
              onSubmit={handleCreateServerRoom}
              className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/80 p-6"
            >
              <div className="space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-100">
                    Create a Shared Room
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Generates a room code your SFU friends can join for live
                    sync.
                  </p>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Room Name
                  </label>
                  <input
                    type="text"
                    value={serverRoomName}
                    onChange={(e) => setServerRoomName(e.target.value)}
                    placeholder="e.g. SFU Fall 2026 Crew"
                    required
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-rose-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Your Display Name (Optional)
                  </label>
                  <input
                    type="text"
                    value={serverCreatorName}
                    onChange={(e) => setServerCreatorName(e.target.value)}
                    placeholder="e.g. Alex"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-rose-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Custom Room Code (Optional)
                  </label>
                  <input
                    type="text"
                    value={serverCustomCode}
                    onChange={(e) =>
                      setServerCustomCode(e.target.value.toUpperCase())
                    }
                    placeholder="Auto-generated e.g. SFU-7X9K"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-sm uppercase text-slate-100 placeholder:font-sans placeholder:normal-case placeholder:text-slate-500 focus:border-rose-500 focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isBusy}
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-rose-600/20 transition hover:bg-rose-500 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                Create Shared Room
              </button>
            </form>

            {/* Join Server Room by Code */}
            <form
              onSubmit={handleJoinServerRoom}
              className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/80 p-6"
            >
              <div className="space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-100">
                    Join by Room Code
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Enter the room code shared by a friend (e.g. SFU-A1B2).
                  </p>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Room Code
                  </label>
                  <input
                    type="text"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="e.g. SFU-A1B2"
                    required
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 font-mono text-base font-bold uppercase tracking-wider text-slate-100 placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-500 focus:border-rose-500 focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isBusy}
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-700 disabled:opacity-50"
              >
                <Server className="h-4 w-4 text-emerald-400" />
                Join Room
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

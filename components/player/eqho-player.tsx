"use client";

import { useState, useRef, useEffect, useLayoutEffect, useCallback } from "react";
import Image from "next/image";
import {
  DndContext,
  closestCenter,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  SUPPORTED_AUDIO_ACCEPT,
  createLegacyMatcher,
  dedupeByContent,
  formatUpdateResult,
  hashAudioFile,
  isSupportedAudioFile,
  type ExistingTrackIdentity,
} from "@/lib/playlist-update";
import { clearCachedPlaylist, saveSavedPlaylistsWithTracks, getSavedPlaylistsWithTracks, saveCurrentPlaylistWithFiles, getCurrentPlaylistWithFiles, getAllLocalAudioFiles, clearSavedPlaylists } from "@/lib/eqho-db";
import { isNativePlatform, isNativeIOS, toPlayableUrl, peekPlayableUrl, firstBytesHex, buildCorrectedPlayableUrl, peekPlayableBuild, NOT_AUDIO_MESSAGE } from "@/lib/native-audio";
import { useNativeSession } from "@/lib/use-native-session";
import {
  applyNativeEvent,
  createCompletionLatch,
  decideSkipBack,
  type NativeSessionEvent,
  type PlaybackViewState,
} from "@/lib/playback/sequencer";
import {
  clearCompletedPlays,
  createPlayEndGuard,
  expandForNativeQueue,
  findFirstPlayableIndex,
  getCompletedPlays,
  getEffectiveTargetPlays,
  getTargetPlays,
  getTrackRowStatus,
  playReachesTarget,
  pruneToTrackIds,
  recordCompletedPlay,
  resolveSkipForward,
  resolveTrackEnd,
  setTargetPlays,
} from "@/lib/playback/track-plays";
import { TrackPlaysControl } from "@/components/player/track-plays-control";
import { QueueTrackRow } from "@/components/player/queue-track-row";
import { heldDisplayValue, holdRemainingMs, remainingVisibleSteps, resumeDeadline } from "@/lib/gap-hold";
import { derivePlaybackPhase } from "@/lib/playback/session-machine";
import { demoTrackUrl, parseDemoSnapshot } from "@/lib/playback/demo-session";
import { markOnboarding, readOnboarding, shouldShowGuide, shouldShowSessionTip, type GuideAction } from "@/lib/onboarding";
import { FirstUseSteps, SessionTip } from "@/components/player/first-use-guide";
import { OnboardingGuide } from "@/components/player/onboarding-guide";
import { DiagnosticsCard } from "@/components/player/diagnostics-card";
import { CurrentSessionCard, HelpSettingsCard, OfflineStatusCard, SettingsGroup } from "@/components/player/settings-sections";
import { DeviceLockNotice } from "@/components/player/device-lock-notice";
import { getQueueColour } from "@/lib/queue-position"
import { HelpGuideSections } from "@/components/player/help-guide-sections";
  import { createClient } from "@/lib/supabase/client";
  import { apiFetch, getApiBase } from "@/lib/api-client";
import { isV0Preview, mockUser } from "@/lib/utils/preview";
import { trackEvent } from "@/lib/analytics/track-event";
import { resetUser as resetAnalyticsUser } from "@/lib/analytics/posthog-client";
import { categorizeError } from "@/lib/analytics/error-category";
import { clearEntitlementVerified, recordEntitlementVerified, isWithinOfflineGrace, isOnline } from "@/lib/access";
import { makeReferenceCode, navigateOnce, routeFor, STARTUP_TIMEOUT_SENTINEL, withTimeout } from "@/lib/startup";
import { getSavedPlaylists } from "@/lib/eqho-db";
import { 
  fetchCloudPlaylists, 
  fetchPlaylistWithFiles, 
  fetchPlaylistWithFilesDetailed, 
  syncPlaylistToCloud, 
  deleteCloudPlaylist,
  deleteCloudAccount,
  updateCloudPlaylist,
  isCloudSyncAvailable,
  checkProStatus,
  uploadPlaylistToCloud,
  syncAllPlaylistsToCloud,
  downloadAllPlaylistsFromCloud,
  isCloudStorageAvailable,
  fetchCloudPlaylistSignatures,
  localTrackKey,
  deleteTrackFromCloudDirect,
  fetchCloudPlaylistsStrict,
  type CloudPlaylist,
  type CloudPlaylistTrack,
  type SyncStatus 
} from "@/lib/cloud-sync";
import { useRouter } from "next/navigation";
import type { User } from "@supabase/supabase-js";
  import { ProBadge } from "@/components/pro-badge";
  import { PlayCountBadge } from "@/components/play-count-badge";
  import { SharedGapCountdown } from "@/components/player/shared-gap-countdown";
import { useSubscription } from "@/lib/subscription-context";
import { formatTrialEndDate, getDaysUntil, getCountdownTarget, TRIAL_LENGTH_DAYS, hasActiveSubscription, SUBSCRIPTION_LAUNCH_LABEL } from "@/lib/subscription-types";

import { cancelSubscription, resumeSubscription } from "@/app/actions/subscription";
import { SortableTrackList, SortableTrackItem, TrackDragHandle } from "@/components/sortable-track-list";
import {
  PlaylistCloudPanel,
  PlaylistConflictDialog,
  type CloudPlaylistRow,
  type ConflictResolution,
  type LocalPlaylistRow,
  type PanelNotice,
  type PlaylistPanelTab,
} from "@/components/player/playlist-cloud-panel";
import {
  CLOUD_LINKS_STORAGE_KEY,
  deriveCloudDeviceStatus,
  deriveLocalCloudStatus,
  isNewerTimestamp,
  parseCloudLinks,
  resolveCloudForLocal,
  resolveLocalForCloud,
  type CloudConflictKind,
  type CloudLinks,
} from "@/lib/playlist-cloud-links";
import {
  PENDING_TRACKS_STORAGE_KEY,
  checkStorageForDownload,
  describeFailureReason,
  estimateDeviceStorage,
  isQuotaError,
  mergeRetriedTracks,
  parsePendingTracks,
  type PendingTracks,
  type TrackFailure,
} from "@/lib/cloud-library";
import { formatBytes } from "@/lib/playlist-cloud-links";
import { mergeName, mergeTrackKeys, planLibrarySync, signatureFromKeys } from "@/lib/library-sync";
import { canMoveHiddenToBottom, moveHiddenToBottom } from "@/lib/queue-grouping";
import { ContactPage } from "@/components/contact-page";
import Link from "next/link";
import {
  SETTINGS_STORAGE_KEY,
  createDefaultSettings,
  loadStoredSettings,
  shouldApplyDefaultToLiveState,
  type PlayerSettings,
  type SettingKey,
} from "@/lib/player-settings";
import {
  Home,
  ListMusic,
  Music,
  Music2,
  WifiOff,
  Timer,
  Settings,
  UploadCloud,
  Info,
  Folder,
  Users,
  RefreshCw,
  Clock,
  Minus,
  Plus,
  Volume2,
  VolumeX,
  X,
  StepBack,
  StepForward,
  Pause,
  Play,
  MoreVertical,
  GripVertical,
  ChevronUp,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Search,
  Upload,
  SlidersHorizontal,
  AlertTriangle,
  AlertCircle,
  Headphones,
  Repeat,
  Maximize2,
  Minimize2,
  LogOut,
  ExternalLink,
  Cloud,
  CloudOff,
  Trash2,
  Download,
  Monitor,
  Check,
  Loader2,
  RotateCcw,
  ArrowDownToLine,
  Bell,
  Crown,
  CreditCard,
  HelpCircle,
  BookOpen,
  
  Move,
  Fullscreen,
  Smartphone,
  Send,
  CloudUpload,
  CloudDownload,
  FileDown,
  Shield,
  Mail,
  KeyRound,
} from "lucide-react";
import { ADD_MUSIC_BTN } from "@/lib/action-button-styles";
import { PlayerVolumeControl } from "@/components/player/volume-visuals";

type SignatureTrack = { title: string; fileName: string; file?: { name: string; size?: number } | null };

// Cloud track keys come from the R2 storage path, which is named after the real
// File (file.name). Keying local tracks by the same name keeps a pushed playlist
// from being reported as "modified" forever when its display fileName differs.
const syncTrackKey = (t: SignatureTrack) => localTrackKey(t.title, t.file?.name || t.fileName);

const uploads = [
  ["NDP Group Warm Up.mp3", "02:18", "Just now"],
  ["Tumble Pass 2.mp3", "01:47", "1 min ago"],
  ["Full Out Music.mp3", "02:32", "3 min ago"],
  ["Dance Section.mp3", "01:56", "5 min ago"],
  ["Competition Intro.mp3", "00:45", "8 min ago"],
  ["British Champs 2024.mp3", "02:04", "12 min ago"],
  ["Fast Paced Track.mp3", "01:59", "15 min ago"],
  ["Ending Pose.mp3", "00:32", "18 min ago"],
];



const tracks = [
  ["Josh and Grace", "Grade 3 Mix Pair", "01:58", "30s", "00:00", "Playing"],
  ["Henry and Ben", "Grade 2 Men’s Pair", "02:01", "30s", "02:28", "Up Next"],
  ["Harriet, Ava and Lily", "Grade 4 Women’s Group", "01:55", "30s", "05:29", "Pending"],
  ["Mia and Ella", "Grade 3 Women’s Pair", "01:53", "30s", "07:54", "Pending"],
  ["Jack and Luke", "Grade 4 Men’s Individual", "02:00", "30s", "10:17", "Pending"],
  ["Sophie, Ava and Ruby", "Grade 3 Women’s Group", "01:59", "—", "12:47", "Pending"],
];

const queue = [
  ["1", "Josh and Grace", "Grade 3 Mix Pair", "00:00", "01:58", "text-pink-500"],
  ["2", "Henry and Ben", "Grade 2 Men's Pair", "02:28", "02:01", "text-blue-500"],
  ["3", "Harriet, Ava and Lily", "Grade 4 Women's Group", "05:29", "01:55", "text-orange-500"],
  ["4", "Mia and Ella", "Grade 3 Women's Pair", "07:54", "01:53", "text-cyan-500"],
  ["5", "Jack and Luke", "Grade 4 Men's Individual", "10:17", "02:00", "text-pink-500"],
  ["6", "Sophie, Ava and Ruby", "Grade 3 Women's Group", "12:47", "01:59", "text-blue-500"],
];






function SettingsSection({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-3xl border border-white/10 bg-[rgba(9,15,28,0.96)] p-6 shadow-[0_18px_45px_rgba(0,0,0,0.35)]">
      <div className="flex items-center gap-3 mb-5">
        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#ff4fa3] to-[#ff8a00] flex items-center justify-center">
          {icon}
        </div>
        <h2 className="text-xl font-black">{title}</h2>
      </div>
      <div className="space-y-4">{children}</div>
    </div>
  );
}

function NumberSetting({ 
  label, 
  value, 
  suffix, 
  min, 
  max, 
  step, 
  onChange 
}: { 
  label: string; 
  value: number; 
  suffix: string; 
  min: number; 
  max: number; 
  step: number; 
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex items-center justify-between rounded-2xl bg-white/[0.03] border border-white/10 p-4 backdrop-blur-sm">
      <span className="text-white/70">{label}</span>
      <div className="flex items-center gap-3">
        <button
          onClick={() => onChange(Math.max(min, value - step))}
          className="w-9 h-9 rounded-xl bg-white/[0.05] border border-white/10 flex items-center justify-center hover:bg-white/10 hover:border-[#ff8a00]/30 transition-all"
        >
          −
        </button>
        <span className="w-20 text-center font-bold">
          {value} {suffix}
        </span>
        <button
          onClick={() => onChange(Math.min(max, value + step))}
          className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center hover:bg-white/10"
        >
          +
        </button>
      </div>
    </div>
  );
}

function ToggleSetting({ 
  label, 
  value, 
  onChange 
}: { 
  label: string; 
  value: boolean; 
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between rounded-2xl bg-white/[0.03] border border-white/10 p-4">
      <span className="text-white/70">{label}</span>
      <button
        onClick={() => onChange(!value)}
        className={`w-16 h-8 rounded-full p-1 transition ${
          value ? "bg-cyan-400" : "bg-white/15"
        }`}
      >
        <div
          className={`w-6 h-6 rounded-full bg-white transition ${
            value ? "translate-x-8" : "translate-x-0"
          }`}
        />
      </button>
    </div>
  );
}

function TextSetting({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between rounded-2xl bg-white/[0.03] border border-white/10 p-4">
      <span className="text-white/70">{label}</span>
      <span className="font-bold text-cyan-300">{value}</span>
    </div>
  );
}

// iPad diagnostic overlay is kept for future device debugging but disabled.
const IPAD_DIAG_OVERLAY_ENABLED: boolean = false;

interface Track {
  id: string;
  title: string;
  sub: string;
  duration: string;
  fileName: string;
  url: string;
  durationSeconds: number;
  uploadedAt: string;
  file?: File;
}

interface GapItem {
  type: "gap";
  duration: number;
}

type QueueItem = Track | GapItem;

const buildSessionQueue = ({
  playlist,
  playlistRepeats,
  backToBack,
  gapSeconds,
}: {
  playlist: Track[];
  playlistRepeats: number;
  backToBack: boolean;
  gapSeconds: number;
}): QueueItem[] => {
  const queue: QueueItem[] = [];

  for (let repeat = 0; repeat < playlistRepeats; repeat++) {
    playlist.forEach((track) => {
      queue.push(track);

      if (backToBack) {
        queue.push(track);
      }

      queue.push({
        type: "gap",
        duration: gapSeconds,
      });
    });
  }

  // remove final gap
  if (queue.length > 0 && (queue[queue.length - 1] as GapItem).type === "gap") {
    queue.pop();
  }

  return queue;
};

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-xl border border-white/10 bg-[#090f1c]/85 shadow-[0_0_35px_rgba(0,180,255,0.05)] ${className}`}>
      {children}
    </div>
  );
}

// Expandable track list for a playlist card, with a permanent-delete button on
// every track row. Collapsed by default (shows 2 tracks); expanding reveals the
// full, scrollable list. Used in both the desktop grid and the compact library
// views so per-track deletion is available everywhere a playlist is shown.
function PlaylistTrackRows({
  tracks,
  expanded,
  onToggleExpand,
  onSaveRemovals,
  deletingTrackId,
  formatDuration,
  compact = false,
}: {
  tracks: Array<{ id: string; title: string; durationSeconds?: number }>;
  expanded: boolean;
  onToggleExpand: () => void;
  onSaveRemovals: (trackIds: string[]) => Promise<void>;
  deletingTrackId: string | null;
  formatDuration: (seconds?: number) => string;
  compact?: boolean;
}) {
  const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const rowText = compact ? "text-[10px]" : "text-[11px]";
  const moreText = compact ? "text-[9px]" : "text-[10px]";
  const visible = expanded ? tracks : tracks.slice(0, 2);
  const hiddenCount = tracks.length - 2;
  const pendingCount = tracks.filter((t) => pendingIds.has(t.id)).length;

  const togglePending = (trackId: string) => {
    setPendingIds((prev) => {
      const next = new Set(prev);
      if (next.has(trackId)) next.delete(trackId);
      else next.add(trackId);
      return next;
    });
  };

  const handleSave = async () => {
    const ids = tracks.filter((t) => pendingIds.has(t.id)).map((t) => t.id);
    if (ids.length === 0) return;
    setSaving(true);
    try {
      await onSaveRemovals(ids);
    } finally {
      setSaving(false);
      setPendingIds(new Set());
    }
  };

  return (
    <div className="mb-2">
      <div className={expanded ? "space-y-0.5 max-h-52 overflow-y-auto pr-1" : "space-y-0.5"}>
        {visible.map((track, idx) => {
          const isDeleting = deletingTrackId === track.id;
          const isPending = pendingIds.has(track.id);
          return (
            <div
              key={track.id}
              className={`group/track flex items-center gap-1.5 ${rowText} rounded px-1 py-0.5 transition ${
                isPending ? "bg-red-500/10 text-red-300/70" : "text-white/40 hover:bg-white/5"
              }`}
            >
              <span className="w-3 text-white/25 shrink-0">{idx + 1}.</span>
              <button
                type="button"
                // Stop pointer/touch before it reaches the row or a drag/scroll sensor.
                // Do NOT preventDefault here: it would cancel the click on iOS WKWebView.
                onPointerDown={(e) => { e.stopPropagation(); }}
                onTouchStart={(e) => { e.stopPropagation(); }}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  togglePending(track.id);
                }}
                disabled={isDeleting || saving}
                aria-pressed={isPending}
                title={isPending ? "Keep this track" : "Mark track for removal"}
                aria-label={isPending ? `Keep ${track.title}` : `Remove ${track.title}`}
                className={`w-5 h-5 rounded flex items-center justify-center transition shrink-0 disabled:opacity-50 disabled:cursor-not-allowed ${
                  isPending
                    ? "bg-white/10 text-white/70 hover:bg-white/15"
                    : "text-red-500 hover:text-red-400 hover:bg-red-500/15"
                }`}
              >
                {isDeleting ? (
                  <Loader2 size={11} className="animate-spin" />
                ) : isPending ? (
                  <RotateCcw size={11} />
                ) : (
                  <X size={13} strokeWidth={3} />
                )}
              </button>
              <span className={`truncate flex-1 ${isPending ? "line-through" : ""}`}>{track.title}</span>
              <span className="text-white/25 shrink-0">{formatDuration(track.durationSeconds || 0)}</span>
            </div>
          );
        })}
      </div>
      {pendingCount > 0 && (
        <div className="mt-1.5 flex items-center gap-1.5 rounded-lg border border-red-500/25 bg-red-500/10 px-2 py-1.5">
          <span className={`flex-1 ${moreText} text-red-200/80`}>
            {pendingCount} {pendingCount === 1 ? "track" : "tracks"} will be deleted permanently
          </span>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setPendingIds(new Set()); }}
            disabled={saving}
            className={`rounded-md px-2 py-1 ${moreText} font-semibold text-white/70 hover:bg-white/10 transition disabled:opacity-50`}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); void handleSave(); }}
            disabled={saving}
            className={`flex items-center gap-1 rounded-md bg-gradient-to-r from-pink-500 to-orange-500 px-2.5 py-1 ${moreText} font-semibold text-white hover:brightness-110 transition disabled:opacity-60`}
          >
            {saving ? <Loader2 size={10} className="animate-spin" /> : <Check size={10} />}
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      )}
      {tracks.length > 2 && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onToggleExpand(); }}
          className={`mt-0.5 pl-4 flex items-center gap-1 ${moreText} text-cyan-400/70 hover:text-cyan-300 transition`}
        >
          {expanded ? (
            <><ChevronUp size={10} /> Show less</>
          ) : (
            <><ChevronDown size={10} /> +{hiddenCount} more {hiddenCount === 1 ? "track" : "tracks"}</>
          )}
        </button>
      )}
    </div>
  );
}

function DraggableTrackRow({ 
  track, 
  index, 
  children,
  onDragStart,
  onDragOver,
  onDrop,
  isDragging,
}: { 
  track: any;
  index: number;
  children: React.ReactNode;
  onDragStart: (index: number) => void;
  onDragOver: (event: React.DragEvent) => void;
  onDrop: (index: number) => void;
  isDragging: boolean;
}) {
  return (
    <div
      draggable
      onDragStart={() => onDragStart(index)}
      onDragOver={onDragOver}
      onDrop={() => onDrop(index)}
      className={`border-t border-white/10 py-8 px-6 flex items-center gap-6 cursor-grab active:cursor-grabbing transition ${
        isDragging ? "opacity-50 bg-white/5" : "hover:bg-white/[0.02]"
      }`}
    >
      {children}
    </div>
  );
}

// Selectable countdown beep styles. All three are generated with the Web Audio
// API and driven by the SAME last-N-seconds countdown logic, so they have
// identical timing and only differ in timbre. "classic" is the restored original
// working beep and the default (and the fallback if a style can't be produced).
type BeepSoundId = "classic" | "digital" | "competition";
// Named simply Beep 1/2/3 per branding — no descriptions. The `id` values are kept
// stable so previously-saved preferences still map correctly: Beep 1 = the restored
// original ("classic", default), Beep 2 = "digital", Beep 3 = "competition".
const BEEP_SOUNDS: { id: BeepSoundId; label: string }[] = [
  { id: "classic", label: "Beep 1" },
  { id: "digital", label: "Beep 2" },
  { id: "competition", label: "Beep 3" },
];
const DEFAULT_BEEP_SOUND: BeepSoundId = "classic";
// Scales every beep tone's peak so that, at the same slider level, the default
// beep (~-16 dBFS RMS) sits close to a typically mastered track (~-14 dBFS RMS)
// instead of ~8 dB above it. The track volume itself is applied separately by
// the beep bus gain, so this constant must not include any volume scaling.
const BEEP_BASE_GAIN = 0.3;

export interface EqhoPlayerProps {
  /**
   * When true, the player runs as the public interactive demo:
   * no Supabase auth / login redirect, playlists are seeded from the read-only
   * /api/demo snapshot, and every cloud/account/upload/offline path is disabled
   * so nothing touches customer data. Defaults to false = full production player.
   */
  demoMode?: boolean;
  /**
   * How the player is mounted:
   * - "standalone" (default): the player owns the full viewport (h-[100dvh]
   *   w-screen) exactly as the authenticated /app player always has.
   * - "embedded": the player fills its PARENT container instead of the viewport.
   *   The root becomes a CSS size container (container-type: size), so every
   *   viewport-height calc resolves to the embed box (via --eqho-vh = 100cqh) and
   *   all `fixed` descendants (glow, countdown, coach fallback, the bottom
   *   controls bar, modals) are trapped inside the box — with NO scaling/zoom
   *   transform. Used by the public /features demo embed. Deliberate fullscreen
   *   still uses the Fullscreen API, which escapes the container as intended.
   */
  presentation?: "standalone" | "embedded";
}

export function EqhoPlayer({ demoMode = false, presentation = "standalone" }: EqhoPlayerProps) {
  const embedded = presentation === "embedded";
  const audioRef = useRef<HTMLAudioElement | null>(null);
  // One "session finished" per session, whether web or native ended it.
  const completionLatchRef = useRef(createCompletionLatch());
  // Debounce timer for pushing a reordered playlist's track_order to the cloud.
  const reorderCloudPushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Web Audio volume control. iOS/iPadOS WKWebView makes HTMLMediaElement.volume
  // READ-ONLY (writes are silently ignored), so the slider changed state/visuals
  // but never the actual loudness. Routing the <audio> element through a GainNode
  // lets us control real output level on ALL platforms, since GainNode.gain IS
  // honored on iOS. Created lazily on the first play gesture (AudioContext must be
  // resumed from a user gesture on iOS). createMediaElementSource can only run
  // once per element, hence the refs/guard.
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mediaSourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  // SINGLE persistent AudioContext dedicated to countdown/notification beeps.
  // Created once and reused for every beep (never `new AudioContext()` per beep):
  // on iOS a context created outside a user gesture starts "suspended" and stays
  // silent, and Safari caps the number of live contexts — both of which silenced
  // fresh-per-beep contexts. This one is unlocked on the play gesture (safePlay)
  // and resumed before each beep, so beeps are audible on all four platforms
  // (iPhone/iPad, app + Safari) and overlay the music without touching playback.
  const beepCtxRef = useRef<AudioContext | null>(null);
  // Cached result of "does writing element.volume actually change loudness?".
  // Desktop + Android honor element.volume (and it routes correctly to Bluetooth/
  // AirPlay); iOS/iPadOS WKWebView silently ignores it. We ONLY fall back to the
  // Web Audio GainNode when element.volume is proven ineffective, because routing
  // audio through createMediaElementSource breaks Bluetooth/AirPlay output — which
  // was the cause of the "no volume over Bluetooth" regression. null = untested.
  const volumeWritableRef = useRef<boolean | null>(null);
  // Mirror of currentTrack for use inside stable event listeners / diagnostics.
  const currentTrackRef = useRef<Track | null>(null);

  // --- TEMPORARY on-device audio diagnostics ---------------------------------
  // Internal audio diagnostics state. The on-screen debug panel was removed; the
  // refreshAudioDiag() calls throughout playback remain as harmless no-op updates
  // (kept to avoid a large, risky refactor of ~20 call sites).
  const [audioDiag, setAudioDiag] = useState({
    hasCurrentTrack: false,
    hasAudioEl: false,
    hasSrc: false,
    srcType: "none" as "none" | "blob" | "https" | "http" | "data" | "file" | "capacitor" | "other",
    readyState: -1,
    networkState: -1,
    paused: null as boolean | null,
    isNative: false,
    lastEvent: "-",
    playError: "-",
    mediaError: "-",
    blobType: "-",
    blobSize: -1,
    filename: "-",
    ext: "-",
    detectedFormat: "-",
    originalMime: "-",
    correctedMime: "-",
    first16Hex: "-",
    updatedAt: "-",
  });

  // Update just the blob probe fields (called from safePlay after fetching the
  // bytes behind the current audio source).
  const setBlobDiag = (blobType: string, blobSize: number) => {
    setAudioDiag((prev) => ({ ...prev, blobType, blobSize }));
  };

  // Update the format-detection fields (called after byte-sniffing a track's
  // File in buildCorrectedPlayableUrl).
  const setFormatDiag = (info: {
    filename: string; ext: string; detectedFormat: string;
    originalMime: string; correctedMime: string; size: number; first16Hex: string;
  }) => {
    setAudioDiag((prev) => ({
      ...prev,
      filename: info.filename,
      ext: info.ext || "(none)",
      detectedFormat: info.detectedFormat,
      originalMime: info.originalMime,
      correctedMime: info.correctedMime,
      blobType: info.correctedMime,
      blobSize: info.size,
      first16Hex: info.first16Hex,
    }));
  };

  // Classify the current audio source so we can see (on device) whether we're
  // feeding the element a blob:, data:, https: or capacitor: URL.
  const classifySrc = (src: string): typeof audioDiag.srcType => {
    if (!src) return "none";
    if (src.startsWith("blob:")) return "blob";
    if (src.startsWith("data:")) return "data";
    if (src.startsWith("https:")) return "https";
    if (src.startsWith("http:")) return "http";
    if (src.startsWith("file:")) return "file";
    if (src.startsWith("capacitor:")) return "capacitor";
    return "other";
  };

  // Snapshot the live <audio> element + current track into the diagnostics panel.
  const refreshAudioDiag = (event?: string, playError?: string) => {
    const audio = audioRef.current;
    const src = audio ? (audio.currentSrc || audio.src || "") : "";
    const mediaErr = audio?.error
      ? `code ${audio.error.code}: ${audio.error.message || "(no message)"}`
      : "-";
    setAudioDiag((prev) => ({
      ...prev,
      hasCurrentTrack: !!currentTrackRef.current,
      hasAudioEl: !!audio,
      hasSrc: !!src,
      srcType: classifySrc(src),
      readyState: audio ? audio.readyState : -1,
      networkState: audio ? audio.networkState : -1,
      paused: audio ? audio.paused : null,
      isNative: isNativePlatform(),
      lastEvent: event ?? prev.lastEvent,
      playError: playError ?? prev.playError,
      mediaError: mediaErr,
      updatedAt: new Date().toLocaleTimeString(),
    }));
  };

  const [activePage, setActivePage] = useState("player");
  const { isPro, isTrialing, profile, isLoading: isSubscriptionLoading, refetch: refetchSubscription } = useSubscription();

  // Sidebar navigation items (desktop only). In demo mode the account-only
  // "EQHO Cloud" area is hidden (it requires login and touches customer data).
  const sidebarItems = (
    [
      { icon: Home, page: "player", label: "Player", color: "pink" },
      { icon: ListMusic, page: "playlists", label: "Playlists", color: "pink" },
      { icon: Cloud, page: "cloud", label: "Cloud", color: "pink" },
      { icon: Settings, page: "settings", label: "Settings", color: "pink" },
      { icon: HelpCircle, page: "help", label: "Help", color: "pink" },
      { icon: Mail, page: "contact", label: "Contact", color: "pink" },
    ] as const
  ).filter((item) => !(demoMode && item.page === "cloud"));

  const activeColors: Record<string, string> = {
    pink: "text-[#ff4fa3] bg-gradient-to-r from-[#ff4fa3]/15 to-[#ff8a00]/10",
  };

  // Mobile tab state
  const [mobileTab, setMobileTab] = useState<"nowplaying" | "playlists" | "settings">("nowplaying");
  // Full-screen mobile contact/feedback overlay (opened from the mobile Settings tab).
  const [showContactMobile, setShowContactMobile] = useState(false);

  const [playlistRepeats, setPlaylistRepeats] = useState(1);
  const [gapSeconds, setGapSeconds] = useState(10);
  const [backToBack, setBackToBack] = useState(false);
  const [backToBackPlayed, setBackToBackPlayed] = useState(false); // true if current track already played its b2b repeat
  const [playlistRound, setPlaylistRound] = useState(1); // which repeat round we're on (1-based)
  const [finishedTracks, setFinishedTracks] = useState<Set<string>>(new Set()); // track IDs fully finished across all repeats
  const [isGapPaused, setIsGapPaused] = useState(false);
  // User pressed Pause during the inter-track countdown. While held, the gap
  // deadline is cleared and the exact remaining time is kept in the ref below so
  // Play resumes the countdown from where it stopped.
  const [isGapHeld, setIsGapHeld] = useState(false);
  // Freezes every `.countdown-flash` number (inline, button, overlay) at its
  // current frame while the countdown is held, and resumes it from there.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("eqho-gap-held", isGapHeld);
    return () => root.classList.remove("eqho-gap-held");
  }, [isGapHeld]);
  const gapHeldRemainingMsRef = useRef<number | null>(null);
  const [gapCountdown, setGapCountdown] = useState(0);
  const gapCallbackRef = useRef<(() => void) | null>(null);
  // Absolute wall-clock time (ms, Date.now()) at which the next track must start.
  // The gap countdown is DERIVED from this timestamp rather than decremented once
  // per second, so it stays correct even when iOS suspends/throttles JS timers
  // while the app is backgrounded or the phone is locked. null = no gap pending.
  const nextTrackStartAtRef = useRef<number | null>(null);
  // ── Single-transition guards (fixes the countdown/next-track race) ───────────�����������
  // Every gap countdown gets a unique monotonic id. The ticker captures the id it
  // was started for and passes it back to fireNextTrack; any callback whose id no
  // longer matches the active gap (a stale rAF/timeout from a previous gap, a skip,
  // a manual play, an unmount) is rejected. nextTrackFiredRef guarantees the next
  // track is started AT MOST ONCE per gap. This is the ONE authorised transition
  // path after a natural track end.
  const gapIdCounterRef = useRef(0);
  const activeGapIdRef = useRef(0);
  const nextTrackFiredRef = useRef(false);
  // Last countdown value we logged as displayed, so the dev COUNTDOWN DISPLAY log
  // prints once per second (not once per animation frame).
  const lastDisplayedCountdownRef = useRef<number>(-1);
  // One absolute setTimeout per visible countdown number (5,4,3,2,1), scheduled
  // ONCE when a gap begins. This replaced the repeating setInterval/rAF publisher,
  // which iPad Safari throttled so badly the number jumped 5 -> 2. Each timeout is
  // an independent one-shot at a fixed offset from gap start, so a single delayed
  // callback can't swallow the others. Lives in a ref so it survives re-renders and
  // is never tied to the countdown value changing.
  const visualCountdownTimeoutsRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  // iPad/iOS Safari SUSPENDS JS timers (setTimeout/setInterval) whenever no audio
  // is actively playing. During the inter-track gap the <audio> element is
  // paused/ended, so the gap ticker's setTimeout chain froze after one tick — the
  // countdown appeared stuck on its first number, only one beep fired, and the
  // next track started late (when iOS finally woke the timer). This holds a SILENT
  // Web Audio keepalive source open for the duration of the gap so WebKit keeps
  // the page "playing audio" and never suspends the timers. Cleared when the gap
  // ends. { ctx, src } so we can stop/disconnect it precisely.
  const gapKeepAliveRef = useRef<{ ctx: AudioContext; src: AudioBufferSourceNode; gain: GainNode } | null>(null);
  // Silent looping <audio> element played for the duration of the gap. The Web
  // Audio keepalive above is not always enough on iPad Safari — WebKit's "is this
  // page playing media" heuristic that governs timer throttling is tied to actual
  // MEDIA ELEMENTS, not Web Audio graphs. Playing a genuinely-silent <audio> loop
  // makes Safari treat the page as actively playing, so setTimeout keeps ticking
  // at full rate and the countdown/beeps run every second. Unlocked on the session
  // start gesture so it is allowed to auto-play later during the gap.
  const silentKeepAliveRef = useRef<HTMLAudioElement | null>(null);
  // Mirror of isGapPaused for the Capacitor app-state listener closure.
  const isGapPausedRef = useRef(false);
  isGapPausedRef.current = isGapPaused;
  // Title of the track that will actually play after the current gap.
  // Captured at the moment the gap is scheduled so back-to-back repeats
  // display the correct (same) track instead of skipping ahead.
  const [nextUpTitle, setNextUpTitle] = useState<string | null>(null);
  // ID of the track that will actually play after the current gap. Captured
  // at gap-scheduling time so the track number stays in sync with the title
  // (critical for back-to-back, where the same track plays again).
  const [nextUpTrackId, setNextUpTrackId] = useState<string | null>(null);
  const [currentPlaylistName, setCurrentPlaylistName] = useState("Untitled Playlist");
  const [dropMessage, setDropMessage] = useState("");
  const [uploadedTracks, setUploadedTracks] = useState<Track[]>([]);
  const [playlist, setPlaylist] = useState<Track[]>([]);
  const [originalPlaylistOrder, setOriginalPlaylistOrder] = useState<Track[]>([]); // Store original order when first loaded
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackErrorTrackId, setPlaybackErrorTrackId] = useState<string | null>(null);
  const [volume, setVolume] = useState(80);
  const [isMuted, setIsMuted] = useState(false);
  // Live mirrors of volume/mute for async play paths (e.g. gap-timer callbacks),
  // whose render closures can hold a level the user has since changed.
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;
  const applyVolume = (pct: number) => {
    setVolume(pct);
    setIsMuted(pct === 0);
  };
  // True on iPadOS/iOS, where JS cannot control playback loudness (iOS routes it
  // to the hardware volume buttons) — this now covers BOTH the Capacitor app and
  // iPad Safari, since the web page has the same limitation. Set after mount to
  // avoid an SSR/hydration mismatch. When true, the in-app percentage volume
  // slider is replaced by guidance to use the device volume buttons. iPhone Safari
  // keeps the working slider (its narrow layout relies on it) and desktop / macOS
  // wrapper are unchanged.
  const [iosVolumeControl, setIosVolumeControl] = useState(false);
  // Single source of truth for "this is the iPad Safari WEB player" (not the native
  // build, not iPhone, not desktop). Used for the on-device diagnostic/build marker
  // so we can confirm the deployed iPad is actually running this revision.
  const [isIPadWeb, setIsIPadWeb] = useState(false);
  // True ONLY on a real desktop device (mouse-class, not iPad in either
  // orientation, not iPhone/Android). Drives the top promo banner, which is
  // desktop-only. Starts false so the banner is never shown (and never flashes)
  // on mobile or iPad before device detection runs on mount.
  const [isDesktopDevice, setIsDesktopDevice] = useState(false);
  // Collapsed by default so the temporary diagnostics can NEVER block player taps.
  const [diagCollapsed, setDiagCollapsed] = useState(true);
  // ── TEMPORARY iPad diagnostics (diagnose-only) ────────────────�������───���────────────
  // One authoritative device-class result + the actually-visible responsive branch,
  // so the physical iPad shows consistent, non-contradictory values. Recomputed on
  // resize / orientation / visualViewport changes.
  //
  // Device-class invariant (fixes the reported contradiction): a detected iPad is
  // ALWAYS a tablet, regardless of its (often desktop-width) viewport. So
  //   isTablet = isIPad || tabletViewportMatch
  // and isPhone / isDesktop are mutually exclusive with it.
  const [diag, setDiag] = useState<{
    isIPad: boolean;
    isTablet: boolean;
    isPhone: boolean;
    isDesktop: boolean;
    finePointer: boolean;
    desktopBranchActive: boolean;
    innerW: number;
    innerH: number;
    vvW: number;
    vvH: number;
    platform: string;
    maxTouchPoints: number;
    ua: string;
  } | null>(null);
  useEffect(() => {
    // iPad detection mirrors app/layout.tsx: real iPads plus iPadOS masquerading
    // as "Macintosh"/"MacIntel" with multi-touch (covers Safari's default
    // desktop-site mode). iPhone is intentionally excluded here (handled by its own
    // slider layout) and only picks up the message via the native-app check below.
    const ua = navigator.userAgent || "";
    const isIPad =
      /iPad/.test(ua) ||
      (navigator.platform === "MacIntel" && (navigator.maxTouchPoints || 0) > 1);
    setIosVolumeControl(isNativeIOS() || isIPad);
    const isMobileBuildLocal = process.env.NEXT_PUBLIC_BUILD_TARGET === "mobile";
    setIsIPadWeb(isIPad && !isMobileBuildLocal);

    const measure = () => {
      const finePointer = document.documentElement.hasAttribute("data-fine-pointer");
      // The visible top-level layout is governed by the `desktop:` CSS variant,
      // which is EXACTLY `(width >= 1024px) AND [data-fine-pointer]` (see globals.css).
      // iPads never get data-fine-pointer, so this resolves false on iPad => the
      // shared mobile/tablet stack (flex desktop:hidden) is the visible player.
      const desktopBranchActive =
        window.matchMedia("(min-width: 1024px)").matches && finePointer;
      const tabletViewportMatch = window.matchMedia(
        "(min-width: 768px) and (max-width: 1279px)",
      ).matches;
      // Single mutually-exclusive device class. iPad ALWAYS implies tablet.
      const isTablet = isIPad || (tabletViewportMatch && !finePointer);
      const isPhone = !isIPad && window.matchMedia("(max-width: 767px)").matches;
      const isDesktop = !isIPad && !isTablet && !isPhone;
      // Feed the desktop-only promo banner (kept in sync on resize/orientation).
      setIsDesktopDevice(isDesktop);
      const vv = window.visualViewport;
      const next = {
        isIPad,
        isTablet,
        isPhone,
        isDesktop,
        finePointer,
        desktopBranchActive,
        innerW: window.innerWidth,
        innerH: window.innerHeight,
        vvW: vv ? Math.round(vv.width) : window.innerWidth,
        vvH: vv ? Math.round(vv.height) : window.innerHeight,
        platform: navigator.platform || "",
        maxTouchPoints: navigator.maxTouchPoints || 0,
        ua,
      };
      setDiag(next);
      console.log("[v0] IPAD-DIAG", {
        activeBranch: desktopBranchActive ? "Desktop" : isIPad ? "iPad (shared mobile stack)" : "Mobile",
        isIPad,
        isTablet,
        isPhone,
        isDesktop,
        finePointer,
        innerW: next.innerW,
        innerH: next.innerH,
        visualViewport: `${next.vvW}x${next.vvH}`,
        platform: next.platform,
        maxTouchPoints: next.maxTouchPoints,
      });
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("orientationchange", measure);
    window.visualViewport?.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("orientationchange", measure);
      window.visualViewport?.removeEventListener("resize", measure);
    };
  }, []);
  const [sessionRunning, setSessionRunning] = useState(false);
  // "Got it" hides the device-lock notice for the rest of this session only;
  // it's cleared when the session ends so the next session shows it again.
  const [lockNoticeDismissed, setLockNoticeDismissed] = useState(false);
  const [lockNoticeSession, setLockNoticeSession] = useState(sessionRunning);
  if (lockNoticeSession !== sessionRunning) {
    setLockNoticeSession(sessionRunning);
    if (!sessionRunning) setLockNoticeDismissed(false);
  }
  const [currentTime, setCurrentTime] = useState(0);
  const [trackDuration, setTrackDuration] = useState(0);
  const [savedPlaylists, setSavedPlaylists] = useState<{
    id: string;
    name: string;
    tracks: Track[];
  }[]>([]);
  const [showPlaylistModal, setShowPlaylistModal] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  // True once the initial Supabase auth check has completed (so we can tell
  // "logged out" apart from "still loading").
  const [authChecked, setAuthChecked] = useState(false);
  // Free access, but login is required. The gate starts "checking" until the
  // Supabase auth check resolves: logged-in users are "granted", logged-out users
  // are redirected to /login. (No subscription/trial check - login alone is enough.)
  const [gate, setGate] = useState<"checking" | "granted" | "blocked-offline" | "error">(
    isV0Preview || demoMode ? "granted" : "checking"
  );
  // Server-authoritative offer phase from /api/entitlement, used ONLY to pick the
  // correct promo-banner wording (never to grant access — that's `gate`). Null
  // until verified; the banner stays neutral until we know the real phase so we
  // never flash "30-day free trial" at a user who is in the free period.
  const [entitlementPhase, setEntitlementPhase] = useState<"free" | "paywall" | null>(null);
  const [entitlementReason, setEntitlementReason] = useState<string | null>(null);
  // Bumped by "Try Again" on the recoverable-error screen to re-run the auth
  // bootstrap without a full page reload (a reload can re-hang on iPad Capacitor).
  const [accessRetryToken, setAccessRetryToken] = useState(0);
  // Non-sensitive support code shown on the startup error screen, plus whether
  // this device holds downloaded playlists (enables "Continue offline").
  const [gateReference, setGateReference] = useState<string | null>(null);
  const [hasOfflineData, setHasOfflineData] = useState(false);
  const router = useRouter();
  const supabase = createClient();
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  // Keep the ref in lockstep so stable listeners / diagnostics see the latest track.
  currentTrackRef.current = currentTrack;
  const [isFullscreen, setIsFullscreen] = useState(false);
  // One event per real open/close transition, whatever triggered it (button,
  // Escape, OS exit). Main and fullscreen views share the same session handlers,
  // so session/track events use identical names in both.
  const fullscreenTrackedRef = useRef(false);
  useEffect(() => {
    if (isFullscreen === fullscreenTrackedRef.current) return;
    fullscreenTrackedRef.current = isFullscreen;
    trackEvent(isFullscreen ? "fullscreen_opened" : "fullscreen_closed");
  }, [isFullscreen]);
  const trackTrackPlayStarted = () => {
    trackEvent("track_play_started");
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      trackEvent("offline_playback_started");
    }
  };
  const fullscreenRef = useRef<HTMLDivElement>(null);
  const [showPauseConfirm, setShowPauseConfirm] = useState(false);
  const [showMuteConfirm, setShowMuteConfirm] = useState(false);
  const [showSkipBackConfirm, setShowSkipBackConfirm] = useState(false);
  const [showSkipForwardConfirm, setShowSkipForwardConfirm] = useState(false);
  const [showSessionFinished, setShowSessionFinished] = useState(false);
  const [showFullscreenQueuePlaylist, setShowFullscreenQueuePlaylist] = useState(false);
  const [showClearPlaylistConfirm, setShowClearPlaylistConfirm] = useState(false);
  // Saved-playlist removal confirmation (guards accidental clicks on the "Clear" link).
  const [playlistToRemove, setPlaylistToRemove] = useState<{ id: string; name: string } | null>(null);
  const [showClearLibraryConfirm, setShowClearLibraryConfirm] = useState(false);
  const [showDeleteAccountConfirm, setShowDeleteAccountConfirm] = useState(false);
  const [deleteAccountLoading, setDeleteAccountLoading] = useState(false);
  // Subscription cancel/resume (unsubscribe) state — shared by the desktop and
  // mobile settings UIs. Cancellation runs through the Stripe-connected server
  // action (cancel_at_period_end), and the Stripe webhook syncs Supabase.
  const [showCancelSubConfirm, setShowCancelSubConfirm] = useState(false);
  const [cancelSubLoading, setCancelSubLoading] = useState(false);
  const [resumeSubLoading, setResumeSubLoading] = useState(false);
  const [subActionError, setSubActionError] = useState<string | null>(null);
  // Tracks that the user has scheduled cancellation this session (mirrors the
  // /billing page's client-side tracking, since `profiles` does not expose the
  // Stripe cancel_at_period_end flag directly).
  const [subCancelPending, setSubCancelPending] = useState(false);
  // Sign-out UI state: drives the "Signing out…" loading label and the
  // "Sign out failed" error message on the Sign Out buttons.
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  // Change Password (Settings): email-confirmed flow. Tapping "Change Password"
  // never edits the password directly — it sends a Supabase recovery link to the
  // signed-in user's own email (proving email ownership), and the actual update
  // happens on /reset-password. 'confirm' shows the "send link?" dialog, 'sent'
  // shows the "check your email" state. A resend cooldown throttles repeat sends.
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
  const [changePwStep, setChangePwStep] = useState<'confirm' | 'sent'>('confirm');
  const [changePwEmail, setChangePwEmail] = useState<string | null>(null);
  const [changePwLoading, setChangePwLoading] = useState(false);
  const [changePwError, setChangePwError] = useState<string | null>(null);
  const [changePwCooldown, setChangePwCooldown] = useState(0);
  const [showSendToSessionConfirm, setShowSendToSessionConfirm] = useState<{ name: string; tracks: Track[] } | null>(null);
  const [showRemoveTrackConfirm, setShowRemoveTrackConfirm] = useState<{ track: Track; originalIndex: number } | null>(null);

  // Cloud sync state
  const isMobileBuild = process.env.NEXT_PUBLIC_BUILD_TARGET === 'mobile';
  const [cloudPlaylists, setCloudPlaylists] = useState<CloudPlaylist[]>([]);
  // Per-cloud-playlist ordered track identity keys, used to detect whether a local
  // playlist is new, modified, or fully synced against its cloud version.
  const [cloudSignatures, setCloudSignatures] = useState<Record<string, string[]>>({});
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncingPlaylistId, setSyncingPlaylistId] = useState<string | null>(null);
  const [showDeletePlaylistConfirm, setShowDeletePlaylistConfirm] = useState<{ id: string; name: string } | null>(null);
  // Pending "permanently delete this playlist from the cloud?" confirmation, shown
  // from the EQHO Cloud page's "Manage Cloud Playlists" list. Kept separate from the
  // local-library delete confirm above so the cloud flow (authoritative Supabase +
  // R2 delete) never changes the existing local-only delete behaviour.
  const [showDeleteCloudPlaylistConfirm, setShowDeleteCloudPlaylistConfirm] = useState<{ id: string; name: string } | null>(null);
  // Cloud playlist id currently being deleted from the cloud (drives its spinner).
  const [deletingCloudPlaylistId, setDeletingCloudPlaylistId] = useState<string | null>(null);
  // Which playlist cards have their full track list expanded (by playlist id).
  const [expandedPlaylistIds, setExpandedPlaylistIds] = useState<Set<string>>(new Set());
  // Pending "delete this track permanently?" confirmation.
  const [confirmDeleteTrack, setConfirmDeleteTrack] = useState<{ playlistId: string; track: Track } | null>(null);
  // The track id currently being deleted (drives the per-row spinner).
  const [deletingTrackId, setDeletingTrackId] = useState<string | null>(null);
  const [downloadingPlaylistId, setDownloadingPlaylistId] = useState<string | null>(null);
  // Per-playlist "Download to Device" status for the main left playlist list.
  // Keyed by local playlist id -> { signature of the downloaded tracks, status }.
  // Used to drive the small Download button states (Downloaded / Update / Failed).
  const [deviceDownloads, setDeviceDownloads] = useState<Record<string, { signature: string; status: 'downloaded' | 'failed' }>>({});
  // Inline result feedback for the cloud "Download to Device" buttons. The global
  // cloudSaveMessage toast only renders on the Cloud page, so a download started
  // from the Playlists page showed no success/error there. Keyed by cloud playlist
  // id -> { ok, message } so each button can show its own green/red result inline.
  const [cloudDownloadResult, setCloudDownloadResult] = useState<Record<string, { ok: boolean; message: string }>>({});
  // Download queue + live progress for the compact offline-download status icon.
  const [downloadQueue, setDownloadQueue] = useState<string[]>([]); // local playlist ids waiting to download
  const [downloadProgress, setDownloadProgress] = useState<Record<string, number>>({}); // local playlist id -> 0..100
  const [showFullscreenMobilePlayer, setShowFullscreenMobilePlayer] = useState(false);
  
  // Cloud sync state
  const [isExporting, setIsExporting] = useState(false);
  const [isPushingToApps, setIsPushingToApps] = useState(false);
  // "Sync All" progress + result state.
  const [isSyncingAll, setIsSyncingAll] = useState(false);
  const [syncAllProgress, setSyncAllProgress] = useState<{ current: number; total: number } | null>(null);
  // Per-playlist push/sync button status. No entry = default (blue "Push Updates").
  //  - 'pushing' => disabled "Pushing..."
  //  - 'success' => green "Push Successful" (auto-reverts to the Synced pill)
  //  - 'failed'  => red "Push Unsuccessful" (clickable to retry; persists)
  const [pushStatus, setPushStatus] = useState<Record<string, 'pushing' | 'success' | 'failed'>>({});
  // Playlist panel: device/cloud tabs, persistent local<->cloud links, and real
  // per-playlist upload/download progress.
  const [playlistPanelTab, setPlaylistPanelTab] = useState<PlaylistPanelTab>('device');
  const [cloudLinks, setCloudLinks] = useState<CloudLinks>({});
  const cloudLinksLoadedRef = useRef(false);
  // Automatic sync reads these refs, which are assigned during render so they
  // only flip to "ready" in the same render that holds the loaded data. A run
  // against a half-loaded library would read every playlist as deleted.
  const cloudLinksRef = useRef<CloudLinks>({});
  cloudLinksRef.current = cloudLinks;
  const [cloudLinksReady, setCloudLinksReady] = useState(false);
  const cloudLinksReadyRef = useRef(false);
  cloudLinksReadyRef.current = cloudLinksReady;
  const [libraryLoaded, setLibraryLoaded] = useState(false);
  const libraryLoadedRef = useRef(false);
  libraryLoadedRef.current = libraryLoaded;
  const [autoSyncState, setAutoSyncState] = useState<Record<string, 'syncing' | 'waiting'>>({});
  const [uploadProgressById, setUploadProgressById] = useState<Record<string, number>>({});
  const [cloudDeviceDownloads, setCloudDeviceDownloads] = useState<Record<string, { state: 'downloading' | 'failed'; progress: number }>>({});
  // Failed-track metadata per local playlist (or per cloud id when nothing was
  // saved locally yet). Device-local by nature, so it lives beside cloudLinks.
  const [pendingTracks, setPendingTracks] = useState<PendingTracks>({});
  const pendingTracksLoadedRef = useRef(false);
  const [cloudDownloadFailures, setCloudDownloadFailures] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!pendingTracksLoadedRef.current) {
      pendingTracksLoadedRef.current = true;
      try {
        setPendingTracks(parsePendingTracks(localStorage.getItem(PENDING_TRACKS_STORAGE_KEY)));
      } catch { /* storage unavailable */ }
      return;
    }
    try {
      localStorage.setItem(PENDING_TRACKS_STORAGE_KEY, JSON.stringify(pendingTracks));
    } catch { /* storage unavailable */ }
  }, [pendingTracks]);
  const setPendingFor = (key: string, record: PendingTracks[string] | null) =>
    setPendingTracks((prev) => {
      const next = { ...prev };
      if (record && record.failures.length > 0) next[key] = record;
      else delete next[key];
      return next;
    });
  const [cloudConflict, setCloudConflict] = useState<{ cloudId: string; localId: string; name: string; kind: CloudConflictKind } | null>(null);
  const [panelNotice, setPanelNotice] = useState<PanelNotice | null>(null);
  const [updatingPlaylistId, setUpdatingPlaylistId] = useState<string | null>(null);
  const [cloudRefreshing, setCloudRefreshing] = useState(false);
  const [deviceOnline, setDeviceOnline] = useState(true);
  const [cloudSaveMessage, setCloudSaveMessage] = useState<string | null>(null);
  // Drives the cloud status banner colour: true => green (full success), false => pink/red (partial/error).
  const [cloudSaveSuccess, setCloudSaveSuccess] = useState<boolean>(false);

  // Session-only hidden tracks (does not affect saved playlists or cloud)
  const [hiddenTrackIds, setHiddenTrackIds] = useState<Set<string>>(new Set());

  // Session-only per-track "Plays" (see lib/playback/track-plays). Targets are
  // how many consecutive plays each track gets per cycle; cyclePlays counts the
  // natural completions so far this cycle. Both keyed by track id. The ref is
  // written synchronously so a second `ended` in the same tick sees the update.
  const [trackPlayTargets, setTrackPlayTargets] = useState<Record<string, number>>({});
  const trackPlayTargetsRef = useRef(trackPlayTargets);
  trackPlayTargetsRef.current = trackPlayTargets;
  const [cyclePlays, setCyclePlaysState] = useState<Record<string, number>>({});
  const cyclePlaysRef = useRef<Record<string, number>>({});
  const setCyclePlays = useCallback((next: Record<string, number>) => {
    cyclePlaysRef.current = next;
    setCyclePlaysState(next);
  }, []);
  const playEndGuardRef = useRef(createPlayEndGuard());
  const playlistIdsKey = playlist.map((t) => t.id).join("|");
  useEffect(() => {
    // Removing a track drops its settings so they can't leak onto another track.
    const ids = playlistIdsKey ? playlistIdsKey.split("|") : [];
    setTrackPlayTargets((prev) => pruneToTrackIds(prev, ids));
    const pruned = pruneToTrackIds(cyclePlaysRef.current, ids);
    if (pruned !== cyclePlaysRef.current) setCyclePlays(pruned);
  }, [playlistIdsKey, setCyclePlays]);
  // Maps each native-queue entry (one per play) back to its playlist index.
  const nativeQueueIndexesRef = useRef<number[]>([]);
  const lastNativeQueueIndexRef = useRef(0);
  
  // Computed: visible tracks in current session (filters out hidden)
  const visiblePlaylist = playlist.filter(track => !hiddenTrackIds.has(track.id));
  
  // Get the visible index for a track (for display numbering)
  const getVisibleIndex = (trackId: string) => visiblePlaylist.findIndex(t => t.id === trackId);

  // Fetch user on mount.
  //
  // iPad Capacitor fix: this MUST be finite. The old code awaited
  // supabase.auth.getUser() (a NETWORK call with no timeout) before anything
  // else; on a static export with flaky network or a broken stored refresh
  // token that await could hang forever, so `setAuthChecked(true)` never ran and
  // the app was stuck on "Checking your access…". We now:
  //   1. Read the LOCAL session first (getSession — reliable, storage-based).
  //   2. Race everything against an 8s timeout so startup can never hang.
  //   3. Recover from invalid/expired stored sessions by signing out locally.
  //   4. Always resolve loading in `finally`; show a recoverable error screen
  //      (Try Again / Sign Out) instead of an endless spinner if we time out.
  useEffect(() => {
    // Demo mode (public /features): run the player fully logged-out. We never
    // call Supabase, never redirect to /login, and deliberately leave `user`
    // null so EVERY cloud/account path (all gated on `user`) stays inert and
    // no customer data is ever touched. Access is already "granted" above.
    if (demoMode) {
      setAuthChecked(true);
      return;
    }
    // V0 Preview: use mock user, do not call Supabase
    if (isV0Preview) {
      setUser(mockUser as unknown as User);
      setAuthChecked(true);
      return;
    }

    if (!supabase) {
      setAuthChecked(true);
      return;
    }

    let cancelled = false;
    const STARTUP_TIMEOUT_MS = 8000;

    // Stored session is unusable (expired / revoked / not found). We must clear it
    // locally and treat the user as logged out rather than retrying forever.
    const isInvalidSessionError = (msg: string | undefined | null): boolean => {
      if (!msg) return false;
      const m = msg.toLowerCase();
      return (
        m.includes("refresh token") ||
        m.includes("session") && m.includes("expired") ||
        m.includes("invalid") && m.includes("token") ||
        m.includes("jwt expired") ||
        m.includes("user not found")
      );
    };

    const bootstrapAccess = async () => {
      console.log("[v0] ACCESS CHECK STARTED");
      console.log("[v0] PLATFORM", isMobileBuild ? "native" : "web");
      try {
        // 1. Local session read first (no hard network dependency).
        const { data: { session }, error: sessionError } = await withTimeout(
          supabase.auth.getSession(),
          STARTUP_TIMEOUT_MS
        );

        if (cancelled) return;

        // 2. Recover from a broken stored session -> normal logged-out state.
        if (sessionError && isInvalidSessionError(sessionError.message)) {
          console.log("[v0] ACCESS CHECK ERROR invalid stored session; clearing");
          try { await supabase.auth.signOut({ scope: "local" }); } catch {}
          if (cancelled) return;
          setUser(null);
          return;
        }

        console.log("[v0] SESSION FOUND", !!session);

        // 3. No session -> logged out (the gate effect sends them to /login).
        if (!session) {
          setUser(null);
          return;
        }

        // 4. Valid local session -> logged in. Render the shell immediately and
        //    record that we verified access while we had connectivity.
        setUser(session.user);
        recordEntitlementVerified();
      } catch (err) {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : String(err);
        const isTimeout = message === STARTUP_TIMEOUT_SENTINEL;
        console.warn(isTimeout ? "[startup] session check timed out" : "[startup] session check failed", isTimeout ? "" : message);
        // If we can't confirm anything, show a recoverable error (not a white
        // screen / infinite spinner). authChecked is still set in `finally`;
        // the gate effect below leaves "error" untouched.
        setGateReference(makeReferenceCode(isTimeout ? "session-timeout" : "session-error"));
        setGate("error");
      } finally {
        if (!cancelled) setAuthChecked(true);
        console.log("[v0] ACCESS CHECK COMPLETE");
      }
    };

    bootstrapAccess();

    // React to later auth changes (sign in/out, token refresh) so the gate stays
    // correct after the initial bootstrap. This is event-driven, never awaited.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (cancelled) return;
      if (event === "SIGNED_OUT") {
        setUser(null);
      } else {
        setUser(session?.user ?? null);
      }
      setAuthChecked(true);
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [supabase, accessRetryToken]);

  // -------------------------------------------------------------------------
  // Client-side login + entitlement gate.
  // Web is also covered by middleware, but mobile/desktop (Capacitor) builds use
  // static export with no middleware, so the player enforces access here too.
  //
  // The decision is delegated to the server authority (`/api/entitlement`) so
  // the client never trusts its own clock: before the 1 Oct 2026 changeover any
  // logged-in user is allowed (free phase); after it, a valid Stripe entitlement
  // (or grace window) is required. Re-checking here on load means a session left
  // open across the changeover, or a lapsed subscription, flips to /upgrade.
  // Offline, we honour the existing grace window so downloads keep playing.
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (isV0Preview) {
      setGate("granted");
      return;
    }
    // Wait for the initial auth check to settle before deciding.
    if (!authChecked) return;

    // Only decide from the loading state. Once we've resolved to granted /
    // blocked-offline / error we stop, so this never loops on its own state
    // change. Retry paths (error "Try Again", offline reload) reset gate back
    // to "checking", which re-runs this verification.
    if (gate !== "checking") return;

    // Single hard navigation per page lifetime. Previously this fired BOTH
    // router.replace and window.location.replace, and on the Capacitor static
    // export a bare "/login" (no trailing slash) could resolve to the root
    // index.html, which bounced back to /app/ — a WebView reload loop on iPad.
    // navigateOnce adds the trailing slash on mobile and refuses repeat calls.
    const hardRedirect = (path: string) => {
      navigateOnce(path, isMobileBuild);
    };

    if (!user) {
      hardRedirect("/login");
      return;
    }

    let cancelled = false;

    const verifyEntitlement = async () => {
      // Offline: can't reach the authority. Honour the grace window so
      // downloaded playlists keep working; otherwise block until reconnected.
      if (!isOnline()) {
        if (!cancelled) setGate(isWithinOfflineGrace() ? "granted" : "blocked-offline");
        return;
      }

      try {
        // Route through the shared API client: same-origin on web (cookie
        // session), deployed HTTPS origin + Supabase Bearer token on the mobile
        // static export. Without this, a relative /api/entitlement on Capacitor
        // resolves to the WebView origin and returns the SPA index.html.
        // Bounded: a stalled request on a captive / flaky network previously
        // left "Checking your access…" spinning forever.
        const res = await withTimeout(apiFetch("/api/entitlement", { cache: "no-store" }), 10000);
        if (cancelled) return;

        const contentType = (res.headers.get("content-type") || "").toLowerCase();
        const isJson = contentType.includes("application/json");

        if (process.env.NODE_ENV !== "production") {
          // Diagnostics only (never the token): where the request went + what
          // came back, so a misrouted mobile call is obvious in the logs.
          console.log("[v0][entitlement] verify response", {
            buildTarget: process.env.NEXT_PUBLIC_BUILD_TARGET || "web",
            apiBase: getApiBase() || "(same-origin)",
            status: res.status,
            contentType,
          });
        }

        // Only trust a real JSON body. An HTML body means the request resolved
        // to the wrong origin / was redirected — never parse it as entitlement.
        if (res.ok && isJson) {
          const data = await res.json();
          if (data.allowed) {
            recordEntitlementVerified();
            // Remember the server's phase/reason so the promo banner shows the
            // truthful message (free-period vs individual trial vs subscribed).
            if (data.phase === "free" || data.phase === "paywall") setEntitlementPhase(data.phase);
            if (typeof data.reason === "string") setEntitlementReason(data.reason);
            setGate("granted");
          } else {
            // Server says no valid entitlement (paywall phase). Send them to the
            // upgrade / subscribe screen; keep the loader visible while we go.
            clearEntitlementVerified();
            hardRedirect("/upgrade");
          }
          return;
        }

        if (res.status === 401) {
          // Session no longer valid — treat as logged out.
          hardRedirect("/login");
          return;
        }

        if (!isJson) {
          console.error(
            "[v0][entitlement] received non-JSON response (likely wrong origin or a redirect to a page) — treating as transient error",
          );
        }

        // Other server error / non-JSON body: fail OPEN if we verified online
        // recently (never lock out a paying user over a blip), else show the
        // recoverable error.
        if (isWithinOfflineGrace()) {
          setGate("granted");
        } else {
          setGateReference(makeReferenceCode(`entitlement-${res.status}`));
          setGate("error");
        }
      } catch (err) {
        if (cancelled) return;
        // Network/unexpected error: fall back to the offline grace window.
        if (isWithinOfflineGrace()) {
          setGate("granted");
        } else if (err instanceof Error && err.message === STARTUP_TIMEOUT_SENTINEL) {
          setGateReference(makeReferenceCode("entitlement-timeout"));
          setGate("error");
        } else {
          setGate("blocked-offline");
        }
      }
    };

    verifyEntitlement();

    return () => {
      cancelled = true;
    };
  }, [authChecked, user, gate, supabase]);

  // On the startup error screen, look for downloaded playlists so we can offer
  // "Continue offline". Only offered inside the existing offline grace window,
  // which requires a prior online verification on this device and is cleared on
  // sign-out — so this never widens who can access the player.
  useEffect(() => {
    if (gate !== "error") return;
    if (!isWithinOfflineGrace()) {
      setHasOfflineData(false);
      return;
    }
    let cancelled = false;
    withTimeout(getSavedPlaylists(), 3000)
      .then((lists) => {
        if (!cancelled) setHasOfflineData(lists.length > 0);
      })
      .catch(() => {
        if (!cancelled) setHasOfflineData(false);
      });
    return () => {
      cancelled = true;
    };
  }, [gate]);

  // STRIPE TEMPORARILY DISABLED - Allow direct access to player
  // const STRIPE_PAYMENT_LINK = 'https://buy.stripe.com/4gMfZbfZDbPW33Fbop3F603';

  const handleLogout = async () => {
    if (isSigningOut) return; // guard against double taps
    setSignOutError(null);
    setIsSigningOut(true);

    try {
      // 1. Sign out of Supabase (scope: 'local' clears this device's session
      //    reliably, including offline, without needing a valid refresh token).
      if (supabase) {
        const { error } = await supabase.auth.signOut({ scope: 'local' });
        if (error) throw error;
      }

      // 2. Clear app auth state.
      setUser(null);
      trackEvent("logout_completed");
      resetAnalyticsUser();

      // 3. Clear cached local/session auth data + the offline grace window so a
      //    signed-out device can't keep playing or auto-restore the session.
      clearEntitlementVerified();
      if (typeof window !== 'undefined') {
        const keysToRemove = [
          'userEmail', 'email', 'user_email', 'user', 'profile',
          'subscription', 'stripe', 'trial', 'account', 'session',
        ];
        keysToRemove.forEach((key) => {
          try { localStorage.removeItem(key); } catch {}
          try { sessionStorage.removeItem(key); } catch {}
        });
      }

      // 4. Hard-redirect to /login. Using location.replace (not router.push)
      //    drops the player from history so Back can't return to it, and fully
      //    tears down cached player state. Works in the browser, Capacitor
      //    (iPhone/iPad) and the desktop wrapper, which all run a web view.
      if (typeof window !== 'undefined') {
        window.location.replace(routeFor('/login', isMobileBuild));
      } else {
        router.replace('/login');
      }
      // Note: we intentionally do NOT clear isSigningOut here - the page is
      // navigating away, so the button stays in its "Signing out…" state.
    } catch (err) {
      console.error('[v0] sign out failed:', err);
      setSignOutError('Sign out failed. Please try again.');
      setIsSigningOut(false);
    }
  };

  // Mask an email for display, e.g. "chris@example.com" -> "c***@example.com".
  const maskEmail = (email: string) => {
    const [local, domain] = email.split('@');
    if (!domain) return email;
    const first = local.slice(0, 1);
    return `${first}${'*'.repeat(Math.max(1, local.length - 1))}@${domain}`;
  };

  // Open the Change Password dialog. We resolve the authenticated email fresh
  // from Supabase (never trust only cached state) so the confirmation shows the
  // real account address the link will be sent to.
  const openChangePassword = async () => {
    setChangePwError(null);
    setChangePwStep('confirm');

    if (isV0Preview) {
      setChangePwEmail(user?.email ?? 'you@example.com');
      setShowChangePasswordModal(true);
      return;
    }

    if (!supabase) {
      setChangePwEmail(user?.email ?? null);
      setShowChangePasswordModal(true);
      return;
    }

    try {
      const { data: { user: authUser } } = await supabase.auth.getUser();
      const email = authUser?.email ?? user?.email ?? null;
      setChangePwEmail(email);
    } catch {
      setChangePwEmail(user?.email ?? null);
    }
    setShowChangePasswordModal(true);
  };

  // Send the email-ownership confirmation link. This is the SAME Supabase
  // recovery mechanism as Forgot Password (no custom token system); the actual
  // password change only happens on /reset-password. `?source=settings` lets the
  // reset page tailor its copy. A 60s cooldown throttles repeated sends.
  const sendChangePasswordEmail = async () => {
    if (changePwCooldown > 0 || changePwLoading) return;
    setChangePwError(null);
    setChangePwLoading(true);

    const email = changePwEmail;
    if (!email) {
      setChangePwError('Unable to send the confirmation email. Please try again.');
      setChangePwLoading(false);
      return;
    }

    if (isV0Preview) {
      setChangePwStep('sent');
      setChangePwLoading(false);
      setChangePwCooldown(60);
      return;
    }

    if (!supabase) {
      setChangePwError('Unable to send the confirmation email. Please try again.');
      setChangePwLoading(false);
      return;
    }

    // Inside Capacitor, window.location.origin is capacitor://localhost (not a
    // valid redirect), so the mobile build always points at the production web
    // reset page. On web we use the current origin so local + prod both work.
    const isMobileBuildLocal = process.env.NEXT_PUBLIC_BUILD_TARGET === 'mobile';
    const redirectTo = isMobileBuildLocal
      ? 'https://www.eqho-player.com/reset-password?source=settings'
      : `${window.location.origin}/reset-password?source=settings`;

    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
      if (resetError) {
        const message = (resetError.message || '').toLowerCase();
        if (message.includes('rate') || message.includes('too many') || (resetError as { status?: number }).status === 429) {
          setChangePwError('Too many attempts. Please wait a few minutes before requesting another email.');
        } else {
          setChangePwError('Unable to send the confirmation email. Please try again.');
        }
        setChangePwLoading(false);
        return;
      }
      setChangePwStep('sent');
      setChangePwLoading(false);
      setChangePwCooldown(60);
    } catch {
      setChangePwError('Unable to send the confirmation email. Please try again.');
      setChangePwLoading(false);
    }
  };

  // Resend cooldown ticker.
  useEffect(() => {
    if (changePwCooldown <= 0) return;
    const t = setTimeout(() => setChangePwCooldown((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [changePwCooldown]);

  const handleDeleteAccount = async () => {
    // Guard against duplicate requests (double-tap / re-entry while in flight).
    if (deleteAccountLoading) return;
    setDeleteAccountLoading(true);
    try {
      // Bearer-token API route (works on web AND the mobile static export). The
      // old cookie-based server action silently no-op'd inside Capacitor, which
      // is why the button appeared to do nothing on the iPad app.
      const result = await deleteCloudAccount();
      if (result.success) {
        // The account no longer exists on the server, so wipe every trace of it
        // from THIS device before leaving: offline audio/playlists (IndexedDB),
        // cached prefs and the Supabase session token (localStorage). Best-effort
        // — never block the redirect on a storage error.
        try {
          if (typeof indexedDB !== 'undefined') {
            indexedDB.deleteDatabase('eqho-player-db');
          }
        } catch (e) {
          console.warn('[v0] deleteAccount: IndexedDB clear failed', e);
        }
        try {
          if (typeof localStorage !== 'undefined') {
            // Remove EQHO-scoped keys (playlists, downloads, prefs, auth session).
            for (const key of Object.keys(localStorage)) {
              if (key.startsWith('eqho-') || key === 'currentPlaylistName') {
                localStorage.removeItem(key);
              }
            }
          }
          if (typeof sessionStorage !== 'undefined') sessionStorage.clear();
        } catch (e) {
          console.warn('[v0] deleteAccount: local storage clear failed', e);
        }
        // Hard navigation (not router.push) so no in-memory React/subscription
        // state survives. The login page shows the confirmation via ?deleted=1.
        window.location.href = routeFor('/login?deleted=1', isMobileBuild);
        return;
      }
      alert(result.error || 'Failed to delete account');
      setDeleteAccountLoading(false);
      setShowDeleteAccountConfirm(false);
    } catch (error) {
      console.error('Delete account error:', error);
      alert('An error occurred while deleting your account. Please try again or contact support.');
      setDeleteAccountLoading(false);
      setShowDeleteAccountConfirm(false);
    }
  };

  // Cancel the subscription at period end via the Stripe-connected server action.
  // Stripe sets cancel_at_period_end=true and its webhook updates Supabase; we
  // refetch the subscription so the UI reflects the new state.
  const handleCancelSubscription = async () => {
    if (cancelSubLoading) return;
    setSubActionError(null);
    setCancelSubLoading(true);
    try {
      const result = await cancelSubscription();
      if (result.error) {
        console.log("[v0] cancel subscription error:", result.error);
        setSubActionError(result.error);
      } else {
        setSubCancelPending(true);
        await refetchSubscription();
        setShowCancelSubConfirm(false);
      }
    } catch (err) {
      console.error("[v0] cancel subscription failed:", err);
      setSubActionError("Failed to cancel subscription. Please try again.");
    } finally {
      setCancelSubLoading(false);
    }
  };

  // Resume a subscription that was scheduled to cancel (Stripe
  // cancel_at_period_end=false), then refetch so the UI updates.
  const handleResumeSubscription = async () => {
    if (resumeSubLoading) return;
    setSubActionError(null);
    setResumeSubLoading(true);
    try {
      const result = await resumeSubscription();
      if (result.error) {
        console.log("[v0] resume subscription error:", result.error);
        setSubActionError(result.error);
      } else {
        setSubCancelPending(false);
        await refetchSubscription();
      }
    } catch (err) {
      console.error("[v0] resume subscription failed:", err);
      setSubActionError("Failed to resume subscription. Please try again.");
    } finally {
      setResumeSubLoading(false);
    }
  };

  // Keep currentIndex in sync with the track that is ACTUALLY loaded/playing.
  // currentTrack is the source of truth (it's what the <audio> element has loaded).
  // When the playlist is reordered, the playing track moves to a new array slot,
  // so we re-derive currentIndex from currentTrack rather than overwriting
  // currentTrack from a possibly-stale currentIndex (which caused the title/audio desync).
  useEffect(() => {
    if (playlist.length === 0) return;
    if (currentTrack) {
      const realIndex = playlist.findIndex((t) => t.id === currentTrack.id);
      if (realIndex >= 0) {
        if (realIndex !== currentIndex) setCurrentIndex(realIndex);
      } else {
        // The playing track is no longer in the playlist (e.g. removed) -
        // fall back to whatever currently sits at currentIndex.
        if (currentIndex >= 0 && currentIndex < playlist.length) {
          setCurrentTrack(playlist[currentIndex]);
        }
      }
    } else if (currentIndex >= 0 && currentIndex < playlist.length) {
      // No track selected yet - seed from the index.
      setCurrentTrack(playlist[currentIndex]);
    }
  }, [currentIndex, currentTrack, playlist]);

  // Track if initial load has completed
  const [playlistLoaded, setPlaylistLoaded] = useState(false);

  // Load current playlist from IndexedDB on mount (before save effect runs)
  useEffect(() => {
    // Demo mode is in-memory only: never read the visitor's IndexedDB. Mark the
    // load complete so the rest of the player behaves normally with an empty
    // starting session (the demo playlists are seeded separately below).
    if (demoMode) {
      setPlaylistLoaded(true);
      return;
    }
    const loadCurrentPlaylist = async () => {
      try {
        console.log("[PLAYER-BOOT] (1) current-queue restore: reading IndexedDB…");
        const cached = await getCurrentPlaylistWithFiles();
        // Measure the memory we are about to materialize into React state. A very
        // large total here (many/large offline tracks) is the renderer OOM that
        // crashes authenticated /app while the file-free demo player never does.
        const queueBytes = cached.reduce((sum, t) => sum + (t.file?.size ?? 0), 0);
        console.log(
          `[PLAYER-BOOT] (2) current-queue restore: ${cached.length} track(s), ` +
            `${(queueBytes / 1048576).toFixed(1)} MB about to load into memory`
        );
        if (cached.length > 0) {
          const restored = cached.map((t) => ({
            id: t.id,
            title: t.title,
            sub: "Uploaded Track",
            duration: formatDuration(t.durationSeconds),
            fileName: t.fileName,
            url: URL.createObjectURL(t.file),
            durationSeconds: t.durationSeconds,
            uploadedAt: t.uploadedAt,
            file: t.file,
          }));
          setPlaylist(restored);
          // Restore the saved playlist name so the session card shows the correct title
          try {
            const savedName = localStorage.getItem("currentPlaylistName");
            if (savedName) setCurrentPlaylistName(savedName);
          } catch {}
        }
      } catch (error) {
        console.error("Failed to load current playlist:", error);
      } finally {
        setPlaylistLoaded(true);
      }
    };

    loadCurrentPlaylist();
  }, []);

  // Save current playlist to IndexedDB when it changes (only after initial load)
  useEffect(() => {
    if (demoMode) return; // Demo mode is in-memory only: never write IndexedDB.
    if (!playlistLoaded) return; // Don't save until initial load completes
    
    if (playlist.length > 0) {
      saveCurrentPlaylistWithFiles(
        playlist.map((t) => ({
          id: t.id,
          title: t.title,
          fileName: t.fileName,
          durationSeconds: t.durationSeconds,
          uploadedAt: t.uploadedAt,
          file: t.file!,
        }))
      );
    } else {
      clearCachedPlaylist();
    }
  }, [playlist, playlistLoaded]);

  // Persist the current playlist name so the session title survives reloads
  useEffect(() => {
    if (demoMode) return; // Demo mode is in-memory only: never write localStorage.
    if (!playlistLoaded) return;
    try {
      if (playlist.length > 0) {
        localStorage.setItem("currentPlaylistName", currentPlaylistName);
      } else {
        localStorage.removeItem("currentPlaylistName");
      }
    } catch {}
  }, [currentPlaylistName, playlist.length, playlistLoaded]);

  // Keep the SAVED playlist's track order in sync with the active session queue.
  // Reordering (drag on desktop, up/down buttons on mobile) only mutates the
  // active `playlist`; the upload/sync flow reads `savedPlaylists`, so without
  // this the new order never reached the cloud and reverted on the next upload.
  // We only rewrite when the matching saved playlist has the EXACT same set of
  // tracks in a DIFFERENT order (a pure reorder) — never when tracks were
  // added/removed/hidden, so this can't clobber those flows (they manage
  // savedPlaylists themselves). The savedPlaylists persist effect then writes the
  // new order to IndexedDB automatically.
  useEffect(() => {
    if (!playlistLoaded) return;
    if (playlist.length === 0) return;
    const activeIds = playlist.map((t) => t.id);
    const activeKey = [...activeIds].sort().join("|");
    setSavedPlaylists((prev) => {
      const idx = prev.findIndex((p) => p.name === currentPlaylistName);
      if (idx === -1) return prev; // active session isn't a saved playlist
      const saved = prev[idx];
      if (saved.tracks.length !== activeIds.length) return prev; // membership changed
      const savedKey = [...saved.tracks.map((t) => t.id)].sort().join("|");
      if (savedKey !== activeKey) return prev; // different tracks, not a reorder
      const currentOrder = saved.tracks.map((t) => t.id).join("|");
      if (currentOrder === activeIds.join("|")) return prev; // already in this order
      // Pure reorder: reorder the saved entry's tracks to match the active order.
      const byId = new Map(saved.tracks.map((t) => [t.id, t]));
      const reordered = activeIds.map((id) => byId.get(id)!).filter(Boolean);
      const nextSaved = { ...saved, tracks: reordered };
      const next = [...prev];
      next[idx] = nextSaved;
      console.log("[v0] REORDER synced to saved playlist", currentPlaylistName);
      return next;
    });
  }, [playlist, currentPlaylistName, playlistLoaded]);

  // Persist a session REORDER to the CLOUD so the order survives refresh / logout.
  // The local sync effect above only writes IndexedDB; on login the app reloads
  // from the cloud via fetchCloudPlaylists, which orders tracks by the playlist's
  // `track_order`. That column was never updated when a user dragged tracks, so the
  // playlist always reverted to its original order. Here we detect a pure reorder,
  // map the new session order to the matching cloud playlist's track ids (matched
  // by the shared title+fileName identity key), and push `track_order` to the
  // authoritative /api/playlists/update route (debounced so a drag doesn't spam it).
  useEffect(() => {
    if (!playlistLoaded) return;
    if (playlist.length === 0) return;
    if (!currentPlaylistName) return;

    // Find this session's cloud playlist by name.
    const cloud = cloudPlaylists.find((cp) => cp.name === currentPlaylistName);
    if (!cloud) return; // local-only playlist: nothing in the cloud to update

    // Only persist a PURE reorder — identical track membership, different order.
    // (Add/remove is handled by the upload/sync + per-track cloud delete flows.)
    const cloudByKey = new Map(cloud.tracks.map((ct) => [localTrackKey(ct.title, ct.fileName), ct.id]));
    if (cloudByKey.size !== cloud.tracks.length) return; // duplicate keys: bail, ambiguous

    const newOrder: string[] = [];
    for (const t of playlist) {
      const cloudId = cloudByKey.get(localTrackKey(t.title, t.fileName));
      if (!cloudId) return; // a session track has no cloud match → not a pure reorder
      newOrder.push(cloudId);
    }
    if (newOrder.length !== cloud.tracks.length) return; // membership changed

    const currentCloudOrder = cloud.tracks.map((ct) => ct.id);
    if (currentCloudOrder.join("|") === newOrder.join("|")) return; // already in this order

    // Debounce so dragging several positions results in a single cloud write.
    if (reorderCloudPushTimer.current) clearTimeout(reorderCloudPushTimer.current);
    reorderCloudPushTimer.current = setTimeout(() => {
      console.log("[v0] REORDER pushing new track_order to cloud", { playlist: currentPlaylistName, count: newOrder.length });
      void updateCloudPlaylist(cloud.id, { track_order: newOrder })
        .then((ok) => {
          console.log("[v0] REORDER cloud track_order persisted:", ok);
          if (ok) {
            // Reflect the saved order in the in-memory cloud copy so we don't
            // re-push and so it stays correct until the next fetch.
            setCloudPlaylists((prev) =>
              prev.map((cp) => {
                if (cp.id !== cloud.id) return cp;
                const byId = new Map(cp.tracks.map((ct) => [ct.id, ct]));
                const reordered = newOrder.map((id) => byId.get(id)!).filter(Boolean);
                return { ...cp, tracks: reordered };
              }),
            );
          }
        })
        .catch((err) => console.error("[v0] REORDER cloud persist failed", (err as Error)?.message || String(err)));
    }, 1000);

    return () => {
      if (reorderCloudPushTimer.current) clearTimeout(reorderCloudPushTimer.current);
    };
  }, [playlist, currentPlaylistName, playlistLoaded, cloudPlaylists]);

  // Fullscreen toggle function
  const toggleFullscreen = useCallback(async () => {
    if (!isFullscreen) {
      // Enter fullscreen
      setIsFullscreen(true);
      // Try browser fullscreen API if available
      if (fullscreenRef.current && document.fullscreenEnabled) {
        try {
          await fullscreenRef.current.requestFullscreen();
        } catch {
          // Browser fullscreen failed, but we still show our fullscreen view
        }
      }
    } else {
      // Exit fullscreen
      setIsFullscreen(false);
      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen();
        } catch {
          // Ignore exit errors
        }
      }
    }
  }, [isFullscreen]);

  // Listen for fullscreen changes (e.g., user presses Escape)
  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  // iPad Safari Coach View height (section 6). `100dvh` is unreliable across iPadOS
  // Safari versions as the toolbar shows/hides: the Coach overlay could grow taller
  // than the visible viewport, pushing its own bottom controls off-screen. While a
  // Coach view is active we publish the REAL visual-viewport height as
  // `--coach-viewport-height` and recompute it on resize / orientationchange /
  // visualViewport resize+scroll. The overlay uses this var (falling back to 100dvh),
  // so its bottom controls always sit inside the visible area. Scoped to Coach only.
  useEffect(() => {
    const coachActive = isFullscreen || showFullscreenMobilePlayer;
    if (!coachActive || typeof window === "undefined") return;
    const vv = window.visualViewport;
    const setVH = () => {
      const h = vv?.height ?? window.innerHeight;
      document.documentElement.style.setProperty(
        "--coach-viewport-height",
        `${Math.round(h)}px`,
      );
    };
    setVH();
    window.addEventListener("resize", setVH);
    window.addEventListener("orientationchange", setVH);
    vv?.addEventListener("resize", setVH);
    vv?.addEventListener("scroll", setVH);
    return () => {
      window.removeEventListener("resize", setVH);
      window.removeEventListener("orientationchange", setVH);
      vv?.removeEventListener("resize", setVH);
      vv?.removeEventListener("scroll", setVH);
      document.documentElement.style.removeProperty("--coach-viewport-height");
    };
  }, [isFullscreen, showFullscreenMobilePlayer]);

  // Coach Mode body scroll-lock. When either the mobile/iPad Coach overlay
  // (showFullscreenMobilePlayer) or the desktop Coach overlay (isFullscreen) is
  // active we lock the underlying document so the hidden Playing page cannot be
  // scrolled or "peek" behind the overlay on iPad Safari, then restore the exact
  // prior scroll position on close. This does NOT touch the <audio> element or any
  // playback state — it only freezes the background document.
  useEffect(() => {
    const coachActive = isFullscreen || showFullscreenMobilePlayer;
    if (!coachActive) return;

    const scrollY = window.scrollY;
    const { body } = document;
    const prev = {
      overflow: body.style.overflow,
      position: body.style.position,
      top: body.style.top,
      width: body.style.width,
    };
    // Fully immobilise the background document (belt-and-braces for iOS Safari,
    // where `overflow: hidden` alone does not always stop touch scrolling).
    body.style.overflow = 'hidden';
    body.style.position = 'fixed';
    body.style.top = `-${scrollY}px`;
    body.style.width = '100%';

    let raf = 0;
    if (process.env.NODE_ENV !== 'production') {
      const vv = typeof window !== 'undefined' ? window.visualViewport : null;
      console.log('[v0] IPAD COACH MODE OPEN', {
        coachModeActive: coachActive,
        isFullscreen,
        showFullscreenMobilePlayer,
        viewportW: window.innerWidth,
        viewportH: window.innerHeight,
        visualViewportW: vv?.width,
        visualViewportH: vv?.height,
        orientation:
          window.innerWidth >= window.innerHeight ? 'landscape' : 'portrait',
      });
      // Count VISIBLE (not display:none) coach overlays vs normal layouts after
      // paint. When Coach Mode is active this must be exactly 1 coach root and 0
      // visible normal layouts — proving the "replace, don't overlay" behaviour.
      raf = requestAnimationFrame(() => {
        const isVisible = (el: Element) => (el as HTMLElement).offsetParent !== null
          || getComputedStyle(el as HTMLElement).position === 'fixed';
        const coachRoots = [...document.querySelectorAll('[data-coach-overlay]')]
          .filter((el) => getComputedStyle(el as HTMLElement).display !== 'none');
        const normalVisible = [...document.querySelectorAll('[data-normal-layout]')]
          .filter(isVisible);
        console.log('[v0] IPAD COACH MODE DOM COUNTS', {
          coachRootsMounted: coachRoots.length,
          normalLayoutsVisible: normalVisible.length,
          expected: 'coachRootsMounted=1, normalLayoutsVisible=0',
        });
      });
    }

    // Single unified cleanup: cancel any pending diagnostic frame AND restore the
    // background document exactly as it was, including the prior scroll position.
    return () => {
      if (raf) cancelAnimationFrame(raf);
      body.style.overflow = prev.overflow;
      body.style.position = prev.position;
      body.style.top = prev.top;
      body.style.width = prev.width;
      window.scrollTo(0, scrollY);
      if (process.env.NODE_ENV !== 'production') {
        console.log('[v0] IPAD COACH MODE CLOSE', { restoredScrollY: scrollY });
      }
    };
  }, [isFullscreen, showFullscreenMobilePlayer]);

  const trackProgress =
    Number.isFinite(trackDuration) && trackDuration > 0
      ? Math.min(Math.max((currentTime / trackDuration) * 100, 0), 100)
      : 0;

  const remainingTime = Math.max(trackDuration - currentTime, 0);

  const formatDuration = (seconds = 0) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  const formatSessionTime = (seconds = 0) => {
    const hours = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    if (hours >= 1) {
      return `${hours}h ${mins}min`;
    }
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  // Current Playlist computed values (full playlist - unchanged for saved playlist display)
  const trackCount = playlist.length;

  const totalRoutineSeconds = playlist.reduce(
    (total, track) => total + (track.durationSeconds),
    0
  );

  // Session-only computed values (visible tracks only - excludes hidden)
  const visibleTrackCount = visiblePlaylist.length;
  const visibleRoutineSeconds = visiblePlaylist.reduce(
    (total, track) => total + track.durationSeconds * getTargetPlays(trackPlayTargets, track.id),
    0
  );
  const visiblePlaysPerRound = visiblePlaylist.reduce(
    (total, track) => total + getTargetPlays(trackPlayTargets, track.id),
    0
  );
  const visibleGapSeconds = visibleTrackCount > 1 ? (visibleTrackCount - 1) * gapSeconds : 0;
  const visibleSessionSeconds = visibleRoutineSeconds + visibleGapSeconds;

  const totalGapSeconds = trackCount > 1 ? (trackCount - 1) * gapSeconds : 0;

  const estimatedSessionSeconds = totalRoutineSeconds + totalGapSeconds;

  // Calculate full session time including repeats and back-to-back (using visible tracks only)
  const totalVisibleTracksWithRepeats = visiblePlaysPerRound * playlistRepeats * (backToBack ? 2 : 1);
  const fullSessionSeconds = 
    visibleRoutineSeconds * playlistRepeats * (backToBack ? 2 : 1) +
    Math.max(0, totalVisibleTracksWithRepeats - 1) * gapSeconds;

  // Calculate completed tracks across all rounds (using visible playlist)
  const currentRoundIndex = playlistRound - 1;
  const tracksCompletedInPreviousRounds = currentRoundIndex * visibleTrackCount * (backToBack ? 2 : 1);
  
  // Find current track's position in visible playlist
  const currentVisibleIndex = currentTrack ? visiblePlaylist.findIndex(t => t.id === currentTrack.id) : -1;
  const visibleTracksCompleted = tracksCompletedInPreviousRounds + Math.max(0, currentVisibleIndex);

  // Real-time progress: sum of completed visible tracks' durations + current track elapsed time
  const completedSeconds = visiblePlaylist
    .slice(0, Math.max(0, currentVisibleIndex))
    .reduce((sum, t) => sum + t.durationSeconds, 0);
  const previousRoundsSeconds = currentRoundIndex * visibleRoutineSeconds * (backToBack ? 2 : 1);
  const completedGapSeconds = visibleTracksCompleted > 0 ? visibleTracksCompleted * gapSeconds : 0;
  const elapsedSeconds = previousRoundsSeconds + completedSeconds + completedGapSeconds + currentTime;

  const progressPercent = fullSessionSeconds > 0
    ? Math.min(100, Math.round((elapsedSeconds / fullSessionSeconds) * 100))
    : 0;

  const remainingSeconds = Math.max(0, fullSessionSeconds - elapsedSeconds);
  
  // Track completion count for display
  const completedTracks = currentIndex;

  // Display labels - use visible playlist for accurate session data
  const currentPlaylistDisplayName =
    playlist.length > 0 ? currentPlaylistName : "No playlist selected";

  const trackCountLabel =
    `${visibleTrackCount} ${visibleTrackCount === 1 ? "track" : "tracks"}`;

  const routineTimeLabel = formatSessionTime(visibleRoutineSeconds);

  const estimatedSessionLabel = formatSessionTime(fullSessionSeconds);

  const remainingTimeLabel = formatDuration(remainingSeconds);

  const handleFiles = (fileList: FileList | null) => {
    const files = Array.from(fileList || []).filter((file) =>
      file.type.startsWith("audio/")
    );

    files.forEach((file) => {
      const url = URL.createObjectURL(file);
      const audio = new Audio(url);

      audio.onloadedmetadata = async () => {
        const newTrack: Track = {
          id: crypto.randomUUID(),
          title: file.name.replace(/\.[^/.]+$/, ""),
          sub: "Uploaded Track",
          duration: formatDuration(Math.round(audio.duration)),
          fileName: file.name,
          url,
          durationSeconds: Math.round(audio.duration),
          uploadedAt: new Date().toISOString(),
          file,
        };

        setUploadedTracks((current) => [...current, newTrack]);
      };
    });
  };

  const handleTrackUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    handleFiles(event.target.files);
    event.target.value = "";
  };

  const [isDraggingUpload, setIsDraggingUpload] = useState(false);
  const [showStopConfirm, setShowStopConfirm] = useState(false);
  // Mobile-only: whether the bottom control bar settings (Gap/B2B/Time/Reps)
  // grid is expanded. When collapsed, only the session button remains, and the
  // orange divider line acts as the collapse/expand handle.
  const [bottomBarExpanded, setBottomBarExpanded] = useState(true);
  // Fullscreen mobile Coach view ONLY: its own collapse state for the
  // Gap/B2B/Time/Reps controls, independent of the normal player's
  // `bottomBarExpanded`. Defaults to COLLAPSED so the Up Next queue is the
  // dominant, space-filling area on open (more tracks visible), matching the
  // standalone player layout. Still fully expandable via the handle.
  const [coachControlsExpanded, setCoachControlsExpanded] = useState(false);
  // Ref to the fixed mobile session-controls bar. We MEASURE its real rendered
  // height (which varies by device safe-area and expanded/collapsed state) and
  // publish it as the CSS var `--mobile-controls-height`, so the scrollable
  // page content can reserve exactly the right amount of space instead of a
  // hardcoded guess that let the bar cover the final playlist on iPhone.
  const mobileControlsRef = useRef<HTMLDivElement>(null);
  // useLayoutEffect (not useEffect) so the bar's REAL height is published to
  // `--mobile-controls-height` BEFORE the first paint. Otherwise the scrollable
  // content region falls back to the 112px default while the expanded bar is
  // ~230px, leaving the region ~118px too tall so its final Up Next rows sit
  // behind the fixed controls and cannot be scrolled into view until a later
  // relayout (e.g. reordering a track) happened to fire after the measurement.
  // Measuring synchronously on open makes the complete scrollable height correct
  // immediately, with no reorder required. (Player is client-only, so there is
  // no SSR useLayoutEffect warning.)
  useLayoutEffect(() => {
    if (typeof window === "undefined") return;
    const el = mobileControlsRef.current;
    if (!el) return;
    const setVar = () => {
      const h = el.offsetHeight;
      if (h > 0) {
        document.documentElement.style.setProperty("--mobile-controls-height", `${h}px`);
      }
    };
    setVar();
    // Re-measure on the next frame to catch the iOS safe-area inset settling.
    const raf = window.requestAnimationFrame(setVar);
    // Re-measure whenever the bar itself resizes (expand/collapse, font scaling).
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(setVar) : null;
    ro?.observe(el);
    window.addEventListener("resize", setVar);
    window.addEventListener("orientationchange", setVar);
    // A late relayout (safe-area insets settle after first paint on iOS) — remeasure.
    const t = window.setTimeout(setVar, 300);
    return () => {
      ro?.disconnect();
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", setVar);
      window.removeEventListener("orientationchange", setVar);
      window.clearTimeout(t);
    };
  }, [bottomBarExpanded]);
  const [draggedTrackIndex, setDraggedTrackIndex] = useState<number | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);
  const [dropPosition, setDropPosition] = useState<"above" | "below">("below");
  const dropPositionRef = useRef<"above" | "below">("below");

  // Save saved playlists to IndexedDB when they change (with full track data).
  // Skip the very first render (before the on-mount load effect has restored the
  // cache) so we never clobber stored playlists with the initial empty array.
  const savedPlaylistsHydrated = useRef(false);
  useEffect(() => {
    if (demoMode) return; // Demo playlists are ephemeral: never write IndexedDB.
    // Ignore the initial empty state until the load effect has run once; after
    // that, ALWAYS persist — including the empty array. Previously this was
    // guarded by `savedPlaylists.length > 0`, which meant deleting your LAST
    // playlist never wrote through, so IndexedDB kept the stale copy and the
    // deletion "came back" on refresh/app restart.
    if (!savedPlaylistsHydrated.current) {
      savedPlaylistsHydrated.current = true;
      if (savedPlaylists.length === 0) return; // nothing loaded yet — don't wipe
    }
    if (savedPlaylists.length === 0) {
      // Deleted the last playlist: empty the store so it stays deleted.
      clearSavedPlaylists().catch((err) =>
        console.error("[v0] DELETE persist: failed clearing saved playlists store", err)
      );
      return;
    }
    saveSavedPlaylistsWithTracks(
      savedPlaylists.map((pl) => ({
        id: pl.id,
        name: pl.name,
        tracks: pl.tracks.map((t) => ({
          id: t.id,
          title: t.title,
          fileName: t.fileName,
          durationSeconds: t.durationSeconds,
          uploadedAt: t.uploadedAt,
          file: t.file!,
        })),
      }))
    );
  }, [savedPlaylists]);

  // Demo mode: seed the library from the public, read-only /api/demo snapshot
  // instead of the visitor's IndexedDB. Each track streams by opaque id from the
  // demo audio endpoint (no File, no blob, no customer storage). This is the only
  // source of playlists in demo mode.
  const [demoLoadState, setDemoLoadState] = useState<"loading" | "ready" | "empty" | "error">(
    demoMode ? "loading" : "ready"
  );
  // Bumping this re-runs the loader — used by the error state's Retry button.
  const [demoLoadAttempt, setDemoLoadAttempt] = useState(0);
  useEffect(() => {
    if (!demoMode) return;
    let cancelled = false;
    setDemoLoadState("loading");
    (async () => {
      try {
        // Same-origin, so on the deployed site this hits eqho-player.com/api/demo
        // (which serves the published R2 snapshot). cache:no-store avoids a stale
        // "not yet published" response being reused.
        const res = await fetch("/api/demo", {
          headers: { accept: "application/json" },
          cache: "no-store",
        });
        if (!res.ok) throw new Error(`demo fetch ${res.status}`);
        const data = await res.json();
        if (cancelled) return;
        const playlistsIn = parseDemoSnapshot(data);
        if (playlistsIn.length === 0) {
          setDemoLoadState("empty");
          return;
        }
        const seeded = playlistsIn.map((p) => ({
          id: p.id,
          name: p.name,
          tracks: p.tracks.map((t) => ({
            id: t.id,
            title: t.name,
            sub: p.name,
            duration: formatDuration(t.durationSeconds),
            fileName: `${t.name}.mp3`,
            // Streams from the public demo endpoint; resolved to an R2 demo/ key
            // server-side. Same-origin URL plays directly in the <audio> element.
            url: demoTrackUrl(t.id),
            durationSeconds: t.durationSeconds,
            uploadedAt: new Date().toISOString(),
          })),
        }));
        setSavedPlaylists(seeded);
        // Seeding only the library left the demo on "No track playing" /
        // "UP NEXT (0)". Load the first non-empty playlist into the session —
        // the same state the Playlists tab sets when a visitor opens one — so
        // the demo opens with a current track and a populated queue.
        const firstPlaylist = seeded.find((p) => p.tracks.length > 0);
        if (firstPlaylist) {
          setPlaylist(firstPlaylist.tracks);
          setOriginalPlaylistOrder([...firstPlaylist.tracks]);
          setCurrentPlaylistName(firstPlaylist.name);
          setCurrentIndex(0);
          setCurrentTrack(firstPlaylist.tracks[0]);
        }
        setDemoLoadState("ready");
      } catch {
        if (!cancelled) setDemoLoadState("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [demoMode, demoLoadAttempt]);

  // Load saved playlists from IndexedDB on mount
  useEffect(() => {
    if (demoMode) return; // Seeded from /api/demo above; never read visitor IndexedDB.
    const loadSavedPlaylistsData = async () => {
      try {
        console.log("[PLAYER-BOOT] (3) saved-playlists (offline library) restore: reading IndexedDB…");
        const cached = await getSavedPlaylistsWithTracks();
        // The whole offline library is materialized here at once (every track's
        // audio bytes + an object URL, all retained in React state for the session).
        // This is the prime renderer-OOM suspect — demo mode skips this effect
        // entirely, which is exactly why the public /features player never crashes.
        const trackCount = cached.reduce((sum, pl) => sum + pl.tracks.length, 0);
        const libraryBytes = cached.reduce(
          (sum, pl) => sum + pl.tracks.reduce((s, t) => s + (t.file?.size ?? 0), 0),
          0
        );
        console.log(
          `[PLAYER-BOOT] (4) saved-playlists restore: ${cached.length} playlist(s), ` +
            `${trackCount} track(s), ${(libraryBytes / 1048576).toFixed(1)} MB about to load into memory`
        );
        if (cached.length > 0) {
          const restored = cached.map((pl) => ({
            id: pl.id,
            name: pl.name,
            tracks: pl.tracks.map((t) => ({
              id: t.id,
              title: t.title,
              sub: "Uploaded Track",
              duration: formatDuration(t.durationSeconds),
              fileName: t.fileName,
              url: URL.createObjectURL(t.file),
              durationSeconds: t.durationSeconds,
              uploadedAt: t.uploadedAt,
              file: t.file,
            })),
          }));
          setSavedPlaylists(restored);
        }
        // Only after a successful read: if IndexedDB failed, syncing would treat
        // the empty in-memory library as "everything deleted on this device".
        setLibraryLoaded(true);
      } catch (error) {
        console.error("Failed to load saved playlists:", error);
      }
    };

    loadSavedPlaylistsData();
  }, []);

  // Restore the small "Download to Device" status map (lightweight UI metadata only;
  // the actual offline audio lives in IndexedDB via savedPlaylists).
  useEffect(() => {
    if (demoMode) return; // No device-download metadata in demo mode.
    try {
      const raw = localStorage.getItem('eqho-device-downloads');
      if (raw) setDeviceDownloads(JSON.parse(raw));
    } catch {
      /* ignore */
    }
  }, []);

  // Persist the status map whenever it changes.
  useEffect(() => {
    if (demoMode) return; // Demo mode is in-memory only: never write localStorage.
    try {
      localStorage.setItem('eqho-device-downloads', JSON.stringify(deviceDownloads));
    } catch {
      /* ignore */
    }
  }, [deviceDownloads]);

  // On launch, verify downloaded playlists still have valid local audio files.
  // If a playlist marked "downloaded" is missing/corrupted locally, flip it to
  // failed (red icon) so the user knows to re-download.
  const verifiedDownloadsRef = useRef(false);
  useEffect(() => {
    if (verifiedDownloadsRef.current) return;
    if (savedPlaylists.length === 0 && Object.keys(deviceDownloads).length === 0) return;
    verifiedDownloadsRef.current = true;

    setDeviceDownloads(prev => {
      let changed = false;
      const next = { ...prev };
      for (const [plId, record] of Object.entries(prev)) {
        if (record.status !== 'downloaded') continue;
        const local = savedPlaylists.find(p => p.id === plId);
        // Valid if the playlist exists locally with at least one real, non-empty file.
        const valid =
          !!local &&
          local.tracks.length > 0 &&
          local.tracks.every(t => t.file instanceof File && t.file.size > 0);
        if (!valid) {
          console.log(`[v0][device-download] Launch verify: "${local?.name ?? plId}" missing/corrupted — marking failed`);
          next[plId] = { signature: '', status: 'failed' };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedPlaylists]);

  // Cloud sync: Fetch cloud playlists on mount (for logged-in users)
  useEffect(() => {
    const loadCloudPlaylists = async () => {
      if (!user || !isCloudSyncAvailable()) return;
      
      try {
        const playlists = await fetchCloudPlaylists();
        setCloudPlaylists(playlists);
      } catch (error) {
        console.error("Failed to load cloud playlists:", error);
      }
    };

    loadCloudPlaylists();
  }, [user]);

  // Cloud sync handlers
  // Refresh per-playlist cloud signatures whenever the set of cloud playlists changes
  // so each card can show an accurate "Upload to Cloud" / "Push Updates" / "Synced" state.
  useEffect(() => {
    if (isMobileBuild) return;
    if (cloudPlaylists.length === 0) {
      setCloudSignatures({});
      return;
    }
    let cancelled = false;
    fetchCloudPlaylistSignatures()
      .then((sigs) => { if (!cancelled) setCloudSignatures(sigs); })
      .catch(() => { /* non-fatal: cards just fall back to default state */ });
    return () => { cancelled = true; };
  }, [cloudPlaylists, isMobileBuild]);

  // Find the cloud playlist that corresponds to a local one. After upload the cloud
  // id may be a server-generated UUID (different from the local id), so match by id
  // first and fall back to matching by name.
  // A persistent link (recorded on upload/download) always wins, so renamed
  // playlists stay paired with the same cloud row.
  const findCloudPlaylistFor = (localPlaylist: { id: string; name: string }) =>
    resolveCloudForLocal(localPlaylist, cloudPlaylists, cloudLinks);

  // "Cloud Available" playlists: exist in the cloud but are NOT present on this
  // device yet, so a synced local playlist never also appears as a duplicate card.
  const cloudOnlyPlaylists = cloudPlaylists.filter(
    cp => !resolveLocalForCloud(cp, savedPlaylists, cloudLinks)
  );

  // Per-playlist cloud sync status:
  //  - 'new'      => never uploaded                 => "Upload to Cloud"
  //  - 'modified' => in cloud but tracks differ     => "Push Updates"
  //  - 'synced'   => playlist + tracks match cloud   => blue "Synced", no upload button
  const getPlaylistCloudStatus = (localPlaylist: { id: string; name: string; tracks: Array<SignatureTrack> }): 'new' | 'modified' | 'synced' => {
    const cloud = findCloudPlaylistFor(localPlaylist);
    if (!cloud) return 'new';
    const localKeys = localPlaylist.tracks.map(syncTrackKey);
    const cloudKeys = cloudSignatures[cloud.id] || [];
    const matches =
      localKeys.length === cloudKeys.length &&
      localKeys.every((k, i) => k === cloudKeys[i]);
    if (!matches) return 'modified';
    // Same title + file name but different bytes means the song was replaced
    // here. Skip when the cloud is newer than this device's last sync: then the
    // cloud holds the new edit and the auto-sync pull will bring it down.
    const cloudChangedElsewhere = isNewerTimestamp(cloud.updated_at, cloudLinks[localPlaylist.id]?.cloudUpdatedAt);
    if (!cloudChangedElsewhere && cloud.tracks.length === localPlaylist.tracks.length) {
      const audioReplaced = localPlaylist.tracks.some((t, i) => {
        const localSize = t.file?.size;
        const cloudSize = cloud.tracks[i]?.fileSize;
        return !!localSize && !!cloudSize && localSize !== cloudSize;
      });
      if (audioReplaced) return 'modified';
    }
    return 'synced';
  };

  const handleSyncPlaylistToCloud = async (playlistId: string) => {
    if (isMobileBuild) return; // Read-only on mobile

    // Prevent duplicate submissions: rapid repeated clicks (or clicking while a
    // push is already in flight for this or another playlist) must create only one
    // request. The failed state stays clickable so a real retry is still allowed.
    if (syncingPlaylistId || pushStatus[playlistId] === 'pushing') return;

    const localPlaylist = savedPlaylists.find(p => p.id === playlistId);
    if (!localPlaylist) return;

    // Capture whether this playlist already exists in the cloud so we can show the
    // correct success message: pushing updates vs a first-time upload.
    const wasModified = getPlaylistCloudStatus(localPlaylist) === 'modified';

    setSyncingPlaylistId(playlistId);
    setSyncStatus('syncing');
    setPushStatus((prev) => ({ ...prev, [playlistId]: 'pushing' }));
    setCloudSaveSuccess(false);
    setCloudSaveMessage(`Syncing ${localPlaylist.name}...`);
    setPanelNotice(null);
    setUploadProgressById((prev) => ({ ...prev, [playlistId]: 0 }));
    const linkedCloudId = cloudLinks[playlistId]?.cloudId ?? findCloudPlaylistFor(localPlaylist)?.id;
    const clearUploadProgress = () =>
      setUploadProgressById((prev) => {
        const next = { ...prev };
        delete next[playlistId];
        return next;
      });

    trackEvent("playlist_upload_started");
    try {
      const result = await syncPlaylistToCloud({
        id: localPlaylist.id,
        name: localPlaylist.name,
        tracks: await resolveTracksForPush(localPlaylist.tracks),
      }, {
        cloudPlaylistId: linkedCloudId,
        onProgress: (completed, total) => {
          const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
          setUploadProgressById((prev) => ({ ...prev, [playlistId]: pct }));
        },
      });
      clearUploadProgress();

      // Requirement #5: a partial failure (some tracks failed) is treated as
      // unsuccessful and must NOT be marked as fully synced.
      const partialFailure = result.success && (result.failedTracks ?? 0) > 0;

      if (result.success && !partialFailure) {
        if (result.cloudPlaylist) {
          const cloudRow = result.cloudPlaylist;
          setCloudLinks((prev) => ({
            ...prev,
            [playlistId]: {
              cloudId: cloudRow.id,
              cloudUpdatedAt: cloudRow.updated_at,
              localSignature: playlistSignature(localPlaylist),
            },
          }));
        }
        trackEvent("playlist_upload_completed");
        if (pendingTracks[playlistId]?.direction === 'upload') setPendingFor(playlistId, null);
        setPanelNotice({ tone: 'success', text: `${localPlaylist.name} is synced to EQHO Cloud.` });
        setSyncStatus('success');
        setPushStatus((prev) => ({ ...prev, [playlistId]: 'success' }));
        // Single-playlist success messages (green banner via cloudSaveSuccess).
        setCloudSaveMessage(
          wasModified
            ? 'Changes saved to EQHO Cloud'
            : `Uploaded ${localPlaylist.name} successfully`
        );
        setCloudSaveSuccess(true);
        // Refresh cloud playlists so the card flips to the blue "Synced" state.
        const playlists = await fetchCloudPlaylists();
        setCloudPlaylists(playlists);
        // Auto-clear the green "Push Successful" state so the card returns to the
        // "Synced" pill shortly after.
        setTimeout(() => {
          setPushStatus((prev) => {
            if (prev[playlistId] !== 'success') return prev;
            const next = { ...prev };
            delete next[playlistId];
            return next;
          });
        }, 2500);
      } else {
        const uploadErrorCategory = partialFailure ? "network" : categorizeError(result.error);
        if (uploadErrorCategory) trackEvent("cloud_sync_failed", { direction: "upload", error_category: uploadErrorCategory });
        setSyncStatus('error');
        setPushStatus((prev) => ({ ...prev, [playlistId]: 'failed' }));
        setCloudSaveSuccess(false);
        if (result.failures && result.failures.length > 0) {
          setPendingFor(playlistId, {
            direction: 'upload',
            cloudId: result.cloudPlaylist?.id ?? linkedCloudId ?? '',
            failures: result.failures,
            updatedAt: new Date().toISOString(),
          });
        }
        setPanelNotice({
          tone: 'error',
          text: partialFailure
            ? `${result.failures?.length ?? result.failedTracks} tracks in ${localPlaylist.name} failed to upload. The rest are saved; your local playlist is unchanged.`
            : `Upload failed for ${localPlaylist.name}${result.error ? `: ${result.error}` : ''}. Your local playlist is unchanged.`,
        });
        // Show the ACTUAL reason returned by the server/uploader (now propagated
        // through syncPlaylistToCloud) instead of a generic message. Falls back to
        // a safe default if none was provided.
        setCloudSaveMessage(
          partialFailure
            ? `Some tracks failed to upload for ${localPlaylist.name}`
            : result.error
              ? `${localPlaylist.name}: ${result.error}`
              : `Failed to sync ${localPlaylist.name}`
        );
        // Refresh cloud state so partially-synced playlists keep a non-synced status.
        if (partialFailure) {
          try {
            const playlists = await fetchCloudPlaylists();
            setCloudPlaylists(playlists);
          } catch { /* non-fatal */ }
        }
      }
    } catch (error) {
      console.error("Sync failed:", error);
      const uploadErrorCategory = categorizeError(error);
      if (uploadErrorCategory) trackEvent("cloud_sync_failed", { direction: "upload", error_category: uploadErrorCategory });
      clearUploadProgress();
      setPanelNotice({ tone: 'error', text: `Upload failed for ${localPlaylist.name}. Your local playlist is unchanged.` });
      setSyncStatus('error');
      setPushStatus((prev) => ({ ...prev, [playlistId]: 'failed' }));
      setCloudSaveSuccess(false);
      setCloudSaveMessage(
        error instanceof Error
          ? `${localPlaylist.name}: ${error.message}`
          : `Failed to sync ${localPlaylist.name}. Please try again.`
      );
    } finally {
      setTimeout(() => {
        setSyncingPlaylistId(null);
        setSyncStatus('idle');
      }, 2000);
    }
  };

  // "Sync All": upload/sync every local playlist that is not fully synced.
  // Covers new playlists, playlists with new tracks, changed track order, and
  // renamed/updated metadata. Already-synced/unchanged tracks are skipped by the
  // uploader (it matches by title + fileName), so nothing is re-uploaded needlessly.
  const handleSyncAll = async () => {
    if (isMobileBuild || isSyncingAll) return;

    // Only sync playlists that aren't already fully synced ('new' or 'modified').
    const playlistsToSync = savedPlaylists.filter(
      (pl) => getPlaylistCloudStatus(pl) !== 'synced'
    );

    if (playlistsToSync.length === 0) {
      setCloudSaveSuccess(true);
      setCloudSaveMessage('All playlists already synced');
      setTimeout(() => setCloudSaveMessage(null), 4000);
      return;
    }

    setIsSyncingAll(true);
    setCloudSaveSuccess(false);
    // Reset push status only for the playlists we're about to (re)sync.
    setPushStatus((prev) => {
      const next = { ...prev };
      for (const pl of playlistsToSync) next[pl.id] = 'pushing';
      return next;
    });

    const total = playlistsToSync.length;
    let syncedCount = 0;
    const failed: { id: string; name: string }[] = [];
    const succeeded: string[] = [];

    for (let i = 0; i < total; i++) {
      const pl = playlistsToSync[i];
      // Show clear progress ("Syncing 1 of 4", ...).
      setSyncAllProgress({ current: i + 1, total });
      setCloudSaveMessage(`Syncing ${i + 1} of ${total}...`);

      try {
        const result = await syncPlaylistToCloud({
          id: pl.id,
          name: pl.name,
          tracks: await resolveTracksForPush(pl.tracks),
        });

        // Requirement #5: partial failure counts as unsuccessful.
        const partialFailure = result.success && (result.failedTracks ?? 0) > 0;

        if (result.success && !partialFailure) {
          // Requirement #7: mark this card green "Push Successful".
          syncedCount++;
          succeeded.push(pl.id);
          setPushStatus((prev) => ({ ...prev, [pl.id]: 'success' }));
        } else {
          // Requirement #8: one failure must not stop the whole sync.
          // Requirement #7: mark this card red "Push Unsuccessful".
          failed.push({ id: pl.id, name: pl.name });
          setPushStatus((prev) => ({ ...prev, [pl.id]: 'failed' }));
          console.error(`[v0][sync-all] Failed to sync "${pl.name}"`);
        }
      } catch (error) {
        failed.push({ id: pl.id, name: pl.name });
        setPushStatus((prev) => ({ ...prev, [pl.id]: 'failed' }));
        console.error(`[v0][sync-all] Error syncing "${pl.name}":`, error);
      }
    }

    // Refresh cloud status/count so cards reflect the synced state.
    try {
      const playlists = await fetchCloudPlaylists();
      setCloudPlaylists(playlists);
    } catch {
      /* non-fatal: signatures effect will retry on next change */
    }

    // Auto-clear the green "Push Successful" states so successful cards revert to the
    // "Synced" pill. Failed cards stay red until the user retries.
    setTimeout(() => {
      setPushStatus((prev) => {
        const next = { ...prev };
        for (const id of succeeded) {
          if (next[id] === 'success') delete next[id];
        }
        return next;
      });
    }, 2500);

    if (failed.length === 0) {
      // Requirement #7: green success summary.
      setCloudSaveSuccess(true);
      setCloudSaveMessage(`${syncedCount} / ${total} playlists synced`);
    } else {
      setCloudSaveSuccess(false);
      const failedNames = failed.map((f) => f.name).join(', ');
      setCloudSaveMessage(
        `${syncedCount} / ${total} synced — failed: ${failedNames}`
      );
    }

    setIsSyncingAll(false);
    setSyncAllProgress(null);
    setTimeout(() => setCloudSaveMessage(null), 6000);
  };

  // Toggle a playlist card's full track list (collapsed shows 2 tracks).
  const togglePlaylistExpanded = (playlistId: string) => {
    setExpandedPlaylistIds((prev) => {
      const next = new Set(prev);
      if (next.has(playlistId)) next.delete(playlistId);
      else next.add(playlistId);
      return next;
    });
  };

  // Permanently delete ONE track from a playlist. Order matters:
  //   1. If the track exists in the cloud, delete it there first (authoritative
  //      Supabase metadata delete via supabase-js + best-effort R2 object delete).
  //      If that Supabase delete fails, we DO NOT remove it locally and surface
  //      an error — so the two never drift out of sync.
  //   2. Local-only tracks (never uploaded) skip the cloud step entirely.
  //   3. On success, remove it from local state (the savedPlaylists effect
  //      re-persists IndexedDB) and refresh cloud playlists.
  const handleSavePlaylistRemovals = async (playlistId: string, trackIds: string[]) => {
    const playlistTracks = savedPlaylists.find((p) => p.id === playlistId)?.tracks ?? [];
    const toDelete = playlistTracks.filter((t) => trackIds.includes(t.id));
    let deleted = 0;
    for (const track of toDelete) {
      if (await handleDeleteTrackPermanently(playlistId, track, { silent: true })) deleted += 1;
    }
    try {
      setCloudPlaylists(await fetchCloudPlaylists());
    } catch (err) {
      console.warn('handleSavePlaylistRemovals: failed to refresh cloud playlists', err);
    }
    const failed = toDelete.length - deleted;
    setCloudSaveSuccess(failed === 0);
    setCloudSaveMessage(
      failed === 0
        ? `Playlist saved. Deleted ${deleted} ${deleted === 1 ? "track" : "tracks"}.`
        : `Deleted ${deleted} of ${toDelete.length} tracks. ${failed} couldn't be removed. Please try again.`
    );
    setTimeout(() => setCloudSaveMessage(null), failed === 0 ? 3000 : 6000);
  };

  const handleDeleteTrackPermanently = async (
    playlistId: string,
    track: Track,
    options: { silent?: boolean } = {}
  ): Promise<boolean> => {
    const { silent = false } = options;
    console.log("[v0] DELETE request started", { trackId: track.id, title: track.title, playlistId });
    setDeletingTrackId(track.id);
    // Stable identity key so we can also purge copies in the active session queue
    // / library that may carry a different generated id than the saved-playlist row.
    const wantKey = localTrackKey(track.title, track.fileName);
    try {
      const localPlaylist = savedPlaylists.find((p) => p.id === playlistId);
      const cloud = localPlaylist ? findCloudPlaylistFor(localPlaylist) : undefined;

      // Match the local track to its cloud row by id, else by title::fileName.
      let cloudTrack: CloudPlaylistTrack | undefined;
      if (cloud) {
        cloudTrack =
          cloud.tracks.find((ct) => ct.id === track.id) ||
          cloud.tracks.find((ct) => localTrackKey(ct.title, ct.fileName) === wantKey);
      }

      if (cloudTrack) {
        // Authoritative cloud delete (Supabase metadata) + best-effort R2 object.
        const { supabaseOk, r2Ok } = await deleteTrackFromCloudDirect(cloudTrack.id, cloudTrack.storage_path);
        console.log("[v0] DELETE storage records (cloud) result", { supabaseOk, r2Ok, storage_path: cloudTrack.storage_path });
        if (!supabaseOk) {
          // D.11: cloud deletion failed for an uploaded track — keep it everywhere
          // and surface the exact failure. Do NOT pretend it succeeded.
          setCloudSaveMessage(`Couldn't delete "${track.title}" from the cloud. It was NOT removed. Please try again.`);
          setCloudSaveSuccess(false);
          setTimeout(() => setCloudSaveMessage(null), 6000);
          console.error("[v0] DELETE aborted: cloud metadata delete failed; track kept intact");
          return false;
        }
        if (!r2Ok) {
          console.warn(`[v0] DELETE: track "${track.title}" metadata deleted; R2 object delete was best-effort and did not confirm`);
        }
      } else {
        console.log("[v0] DELETE: no cloud copy found — treating as local/offline-only track");
      }

      // Remove from the SAVED playlist (state change triggers the IndexedDB persist
      // effect, which drops the stored File = offline copy for this track).
      setSavedPlaylists((prev) =>
        prev.map((p) =>
          p.id === playlistId ? { ...p, tracks: p.tracks.filter((t) => t.id !== track.id) } : p
        )
      );

      // Remove any copy from the ACTIVE session queue and the uploaded-library, so
      // it disappears from Now Playing / Up Next and the numbering recalculates
      // (indices are derived from array position at render time).
      const matches = (t: Track) => t.id === track.id || localTrackKey(t.title, t.fileName) === wantKey;
      setPlaylist((prev) => prev.filter((t) => !matches(t)));
      setOriginalPlaylistOrder((prev) => prev.filter((t) => !matches(t)));
      setUploadedTracks((prev) => prev.filter((t) => !matches(t)));
      // If the deleted track is the one loaded in the player, clear it.
      if (currentTrack && matches(currentTrack)) {
        const audio = audioRef.current;
        if (audio) { try { audio.pause(); } catch {} }
        setIsPlaying(false);
        setCurrentTrack(null);
      }

      // Batch saves refresh cloud playlists and report once, after every track.
      if (!silent) {
        try {
          const playlists = await fetchCloudPlaylists();
          setCloudPlaylists(playlists);
        } catch (err) {
          console.warn('[v0] handleDeleteTrackPermanently: failed to refresh cloud playlists', err);
        }
        setCloudSaveMessage(`Deleted "${track.title}"`);
        setCloudSaveSuccess(true);
        setTimeout(() => setCloudSaveMessage(null), 3000);
      }
      return true;
    } catch (err) {
      console.error('[v0] DELETE failed:', (err as Error)?.message || String(err));
      if (!silent) {
        setCloudSaveMessage(`Couldn't delete "${track.title}". Please try again.`);
        setCloudSaveSuccess(false);
        setTimeout(() => setCloudSaveMessage(null), 6000);
      }
      return false;
    } finally {
      setDeletingTrackId(null);
      setConfirmDeleteTrack(null);
    }
  };

  const handleDownloadCloudPlaylist = async (playlistId: string) => {
    console.log("[v0] DOWNLOAD handler started", { playlistId });
    setDownloadingPlaylistId(playlistId);
    // Clear any previous inline result for this button so the spinner shows cleanly.
    setCloudDownloadResult((prev) => {
      if (!prev[playlistId]) return prev;
      const next = { ...prev };
      delete next[playlistId];
      return next;
    });

    trackEvent("playlist_download_started");
    try {
      const { playlist: localPlaylist, failedTracks, reason } = await fetchPlaylistWithFilesDetailed(playlistId);
      if (localPlaylist) {
        // Convert to the format expected by savedPlaylists. The object URL makes
        // the restored audio immediately playable; the savedPlaylists effect
        // persists the files into IndexedDB.
        const newPlaylist = {
          id: localPlaylist.id,
          name: localPlaylist.name,
          tracks: localPlaylist.tracks.map(t => ({
            id: t.id,
            title: t.title,
            sub: "Cloud Track",
            duration: formatDuration(t.durationSeconds),
            fileName: t.fileName,
            url: URL.createObjectURL(t.file),
            durationSeconds: t.durationSeconds,
            uploadedAt: t.uploadedAt,
            file: t.file,
          })),
        };

        // Add to savedPlaylists (or update if exists)
        setSavedPlaylists(prev => {
          const exists = prev.find(p => p.id === playlistId);
          if (exists) {
            return prev.map(p => p.id === playlistId ? newPlaylist : p);
          }
          return [...prev, newPlaylist];
        });

        console.log(`[v0][cloud-restore] Final restored playlist count: 1 ("${newPlaylist.name}")`);
        if (failedTracks.length > 0) {
          trackEvent("cloud_sync_failed", { direction: "download", error_category: "network" });
        } else {
          trackEvent("playlist_download_completed");
        }
        if (failedTracks.length > 0) {
          console.log('[v0][cloud-restore] Failed tracks:', failedTracks);
          const msg = `Restored ${newPlaylist.name} (${failedTracks.length} track${failedTracks.length === 1 ? '' : 's'} failed)`;
          setCloudSaveMessage(msg);
          setCloudSaveSuccess(false);
          setCloudDownloadResult((prev) => ({ ...prev, [playlistId]: { ok: false, message: msg } }));
        } else {
          const msg = `Downloaded ${newPlaylist.name} to this device`;
          setCloudSaveMessage(msg);
          setCloudSaveSuccess(true);
          setCloudDownloadResult((prev) => ({ ...prev, [playlistId]: { ok: true, message: msg } }));
        }
        console.log("[v0] DOWNLOAD handler completed", { playlistId, failed: failedTracks.length });
        setTimeout(() => setCloudSaveMessage(null), 5000);
      } else {
        // No audio could be downloaded — do not create an empty playlist folder.
        // Show WHY, using the reason classified during the download attempt.
        console.log('[v0][cloud-restore] Failed tracks:', failedTracks, 'reason:', reason);
        trackEvent("cloud_sync_failed", { direction: "download",
          error_category:
            reason === 'access-denied' ? 'permission'
              : reason === 'offline' ? 'network'
              : reason === 'missing' ? 'storage'
              : 'unknown',
        });
        const reasonMessage: Record<string, string> = {
          'access-denied': "Can't download — this playlist was uploaded by a different account.",
          'not-configured': 'Cloud storage is not configured. Please contact support.',
          'missing': 'The audio files for this playlist are no longer in cloud storage.',
          'offline': 'Download failed. Check your connection and try again.',
        };
        const failMsg =
          (reason && reasonMessage[reason]) ||
          (failedTracks.length > 0
            ? `Could not restore playlist — ${failedTracks.length} track(s) failed to download`
            : 'Could not restore playlist from cloud');
        setCloudSaveMessage(failMsg);
        setCloudSaveSuccess(false);
        setCloudDownloadResult((prev) => ({ ...prev, [playlistId]: { ok: false, message: failMsg } }));
        console.log("[v0] DOWNLOAD handler completed (no audio downloaded)", { playlistId, reason });
        setTimeout(() => setCloudSaveMessage(null), 6000);
      }
    } catch (error) {
      const detail = (error as Error)?.message || String(error);
      console.error("[v0] DOWNLOAD handler error:", detail);
      const restoreErrorCategory = categorizeError(error);
      if (restoreErrorCategory) trackEvent("cloud_sync_failed", { direction: "download", error_category: restoreErrorCategory });
      const failMsg = `Download failed: ${detail}`;
      setCloudSaveMessage(failMsg);
      setCloudSaveSuccess(false);
      setCloudDownloadResult((prev) => ({ ...prev, [playlistId]: { ok: false, message: failMsg } }));
      setTimeout(() => setCloudSaveMessage(null), 6000);
    } finally {
      setDownloadingPlaylistId(null);
    }
  };

  // Permanently delete a playlist from the cloud (EQHO Cloud page → Manage Cloud
  // Playlists). deleteCloudPlaylist is authoritative: it removes the tracks from
  // Cloudflare R2 and the playlist + track rows from Supabase. On success we also
  // strip the playlist from every in-memory list (cloudPlaylists AND the local
  // savedPlaylists library) so the card disappears everywhere at once, and stop
  // playback if that playlist is the one currently loaded. Confirmed via the
  // safety dialog before this ever runs.
  const handleDeleteCloudPlaylist = async (playlistId: string, playlistName: string) => {
    if (deletingCloudPlaylistId) return; // a delete is already running
    console.log("[v0] CLOUD DELETE start", { playlistId, playlistName });
    setDeletingCloudPlaylistId(playlistId);
    setCloudSaveSuccess(false);
    setCloudSaveMessage(`Deleting "${playlistName}" from the cloud...`);
    try {
      const result = await deleteCloudPlaylist(playlistId);
      if (!result.success) {
        console.error("[v0] CLOUD DELETE failed", { playlistId, error: result.error });
        setCloudSaveSuccess(false);
        setCloudSaveMessage(`Couldn't delete "${playlistName}": ${result.error || "unknown error"}. It was NOT removed.`);
        setTimeout(() => setCloudSaveMessage(null), 7000);
        return;
      }
      // Remove from cloud + local library state so it vanishes from every view.
      setCloudPlaylists((prev) => prev.filter((p) => p.id !== playlistId));
      setSavedPlaylists((prev) => prev.filter((p) => p.id !== playlistId));
      trackEvent("playlist_deleted");
      // If this playlist is loaded in the current session, stop and clear it.
      if (currentPlaylistName === playlistName && savedPlaylists.filter((p) => p.name === playlistName).length === 1 && !sessionRunning && !isPlaying) {
        const audio = audioRef.current;
        if (audio) { try { audio.pause(); } catch {} }
        setIsPlaying(false);
      }
      console.log("[v0] CLOUD DELETE success", { playlistId });
      setCloudSaveSuccess(true);
      setCloudSaveMessage(`Deleted "${playlistName}" from the cloud`);
      setTimeout(() => setCloudSaveMessage(null), 4000);
    } catch (error) {
      const detail = (error as Error)?.message || String(error);
      console.error("[v0] CLOUD DELETE error", detail);
      setCloudSaveSuccess(false);
      setCloudSaveMessage(`Couldn't delete "${playlistName}" from the cloud. Please try again.`);
      setTimeout(() => setCloudSaveMessage(null), 6000);
    } finally {
      setDeletingCloudPlaylistId(null);
      setShowDeleteCloudPlaylistConfirm(null);
    }
  };

  // Signature of a local playlist's track identity + order, used to detect whether
  // a device download is still current ("Downloaded") or stale ("Update").
  const playlistSignature = (pl: { tracks: Array<SignatureTrack> }) =>
    pl.tracks.map(syncTrackKey).join('|');

  // Returns the Download-to-Device status for a left-list playlist.
  const getDeviceDownloadState = (
    localPlaylist: { id: string; name: string; tracks: Array<{ title: string; fileName: string }> }
  ): 'download' | 'downloading' | 'queued' | 'downloaded' | 'update' | 'failed' => {
    if (downloadingPlaylistId === localPlaylist.id) return 'downloading';
    if (downloadQueue.includes(localPlaylist.id)) return 'queued';
    const record = deviceDownloads[localPlaylist.id];
    if (!record) return 'download';
    if (record.status === 'failed') return 'failed';
    // Downloaded previously — if the playlist's tracks changed, offer an Update.
    return record.signature === playlistSignature(localPlaylist) ? 'downloaded' : 'update';
  };

  // "Download to Device": fetch the exact playlist's tracks from Supabase, download
  // the real audio from Cloudflare R2, and store everything locally (IndexedDB via
  // savedPlaylists) so the playlist plays offline from local files first.
  const handleDownloadToDevice = async (localPlaylist: { id: string; name: string; tracks: Array<{ title: string; fileName: string }> }) => {
    if (downloadingPlaylistId) return;

    // 1. Find that exact playlist's cloud record.
    const cloud = findCloudPlaylistFor(localPlaylist);
    if (!cloud) {
      setDeviceDownloads(prev => ({ ...prev, [localPlaylist.id]: { signature: '', status: 'failed' } }));
      setCloudSaveMessage(`"${localPlaylist.name}" is not in the cloud yet — upload it first`);
      setCloudSaveSuccess(false);
      setTimeout(() => setCloudSaveMessage(null), 4000);
      return;
    }

    setDownloadingPlaylistId(localPlaylist.id);
    setDownloadProgress(prev => ({ ...prev, [localPlaylist.id]: 0 }));
    try {
      // 2 + 3. Fetch tracks from Supabase and download real audio files from R2,
      // reporting per-track progress so the icon tooltip can show a percentage.
      const { playlist: restored, failedTracks } = await fetchPlaylistWithFilesDetailed(
        cloud.id,
        (completed, total) => {
          const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
          setDownloadProgress(prev => ({ ...prev, [localPlaylist.id]: pct }));
        }
      );

      if (restored && restored.tracks.length > 0) {
        // 4 + 5. Save audio + metadata locally with the same order/title/duration.
        // The savedPlaylists effect persists the File objects into IndexedDB.
        const downloaded = {
          id: localPlaylist.id,
          name: restored.name,
          tracks: restored.tracks.map(t => ({
            id: t.id,
            title: t.title,
            sub: "Downloaded Track",
            duration: formatDuration(t.durationSeconds),
            fileName: t.fileName,
            url: URL.createObjectURL(t.file),
            durationSeconds: t.durationSeconds,
            uploadedAt: t.uploadedAt,
            file: t.file,
          })),
        };

        // 6. Replace the local playlist so playback uses the local downloaded file first.
        setSavedPlaylists(prev => {
          const exists = prev.some(p => p.id === localPlaylist.id);
          return exists
            ? prev.map(p => p.id === localPlaylist.id ? downloaded : p)
            : [...prev, downloaded];
        });

        const allOk = failedTracks.length === 0;
        setDeviceDownloads(prev => ({
          ...prev,
          [localPlaylist.id]: {
            signature: playlistSignature(downloaded),
            status: allOk ? 'downloaded' : 'failed',
          },
        }));
        setCloudSaveMessage(
          allOk
            ? `Downloaded "${downloaded.name}" to this device`
            : `Downloaded "${downloaded.name}" (${failedTracks.length} track${failedTracks.length === 1 ? '' : 's'} failed)`
        );
        setCloudSaveSuccess(allOk);
        setTimeout(() => setCloudSaveMessage(null), 5000);
        // 10. Do not autoplay anything after download.
      } else {
        setDeviceDownloads(prev => ({ ...prev, [localPlaylist.id]: { signature: '', status: 'failed' } }));
        setCloudSaveMessage(`Failed to download "${localPlaylist.name}" to this device`);
        setCloudSaveSuccess(false);
        setTimeout(() => setCloudSaveMessage(null), 5000);
      }
    } catch (error) {
      console.error("[v0][device-download] Failed:", error);
      setDeviceDownloads(prev => ({ ...prev, [localPlaylist.id]: { signature: '', status: 'failed' } }));
      setCloudSaveMessage(`Failed to download "${localPlaylist.name}" to this device`);
      setCloudSaveSuccess(false);
      setTimeout(() => setCloudSaveMessage(null), 4000);
    } finally {
      setDownloadingPlaylistId(null);
      setDownloadProgress(prev => {
        const next = { ...prev };
        delete next[localPlaylist.id];
        return next;
      });
      // Remove from the queue and start the next queued playlist, if any.
      setDownloadQueue(prev => prev.filter(id => id !== localPlaylist.id));
    }
  };

  // Drain the download queue one playlist at a time (serial downloads).
  useEffect(() => {
    if (downloadingPlaylistId) return; // a download is already running
    if (downloadQueue.length === 0) return;
    const nextId = downloadQueue[0];
    const pl = savedPlaylists.find(p => p.id === nextId);
    if (pl) {
      void handleDownloadToDevice(pl);
    } else {
      // Playlist no longer exists; drop it from the queue.
      setDownloadQueue(prev => prev.filter(id => id !== nextId));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [downloadQueue, downloadingPlaylistId]);

  // Enqueue a playlist for offline download (used by the compact status icon).
  const enqueueDeviceDownload = (localPlaylist: { id: string }) => {
    setDownloadQueue(prev => (prev.includes(localPlaylist.id) ? prev : [...prev, localPlaylist.id]));
  };

  // ---- Playlist panel: persistent links, online state, cloud downloads ----

  useEffect(() => {
    if (demoMode) return;
    try {
      setCloudLinks(parseCloudLinks(window.localStorage.getItem(CLOUD_LINKS_STORAGE_KEY)));
    } catch { /* storage unavailable: links stay in memory only */ }
    cloudLinksLoadedRef.current = true;
    setCloudLinksReady(true);
  }, [demoMode]);

  useEffect(() => {
    if (demoMode || !cloudLinksLoadedRef.current) return;
    try {
      window.localStorage.setItem(CLOUD_LINKS_STORAGE_KEY, JSON.stringify(cloudLinks));
    } catch { /* non-fatal */ }
  }, [cloudLinks, demoMode]);

  useEffect(() => {
    const update = () => setDeviceOnline(navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  const savedPlaylistsRef = useRef(savedPlaylists);
  savedPlaylistsRef.current = savedPlaylists;

  const cloudPanelAvailable = !demoMode && !!user && isCloudSyncAvailable();

  const refreshCloudPlaylists = async () => {
    if (!cloudPanelAvailable || !navigator.onLine || cloudRefreshing) return;
    setCloudRefreshing(true);
    try {
      setCloudPlaylists(await fetchCloudPlaylists());
    } catch (error) {
      console.error('[v0] Failed to refresh cloud playlists:', error);
      setPanelNotice({ tone: 'error', text: 'Could not refresh EQHO Cloud. Please try again.' });
    } finally {
      setCloudRefreshing(false);
    }
  };

  // Pick up playlists uploaded from another device when the user returns to this
  // tab/window, instead of relying on a manual tab switch to refresh.
  const refreshCloudPlaylistsRef = useRef(refreshCloudPlaylists);
  refreshCloudPlaylistsRef.current = refreshCloudPlaylists;
  useEffect(() => {
    if (playlistPanelTab !== 'cloud') return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshCloudPlaylistsRef.current();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [playlistPanelTab]);

  const handlePlaylistPanelTabChange = (tab: PlaylistPanelTab) => {
    setPlaylistPanelTab(tab);
    setPanelNotice(null);
    if (tab === 'cloud') void refreshCloudPlaylists();
  };

  // Download a cloud playlist (metadata + every audio file via the signed R2
  // route) into the existing savedPlaylists/IndexedDB storage. Nothing is
  // written locally unless every track downloaded and the IndexedDB write succeeded.
  // `silent` is used by automatic sync: no success banner, and a replace is
  // abandoned if the local playlist was edited while the download ran
  // (`expectedSignature`), so a background pull never discards a fresh edit.
  const downloadCloudPlaylistToDevice = async (
    cloudId: string,
    mode: 'new' | 'replace' | 'save-both',
    opts: { cloud?: CloudPlaylist; silent?: boolean; expectedSignature?: string } = {},
  ): Promise<boolean> => {
    if (cloudDeviceDownloads[cloudId]?.state === 'downloading') return false;
    const cloud = opts.cloud ?? cloudPlaylists.find((c) => c.id === cloudId);
    if (!cloud) return false;
    if (!navigator.onLine) {
      if (!opts.silent) setPanelNotice({ tone: 'error', text: "You're offline. Reconnect to download from EQHO Cloud." });
      return false;
    }

    const markFailed = (message: string) => {
      setCloudDeviceDownloads((prev) => ({ ...prev, [cloudId]: { state: 'failed', progress: 0 } }));
      setCloudDownloadFailures((prev) => ({ ...prev, [cloudId]: message }));
    };

    const requiredBytes = cloud.tracks.reduce((sum, t) => sum + (t.fileSize || 0), 0);
    const storage = checkStorageForDownload(requiredBytes, await estimateDeviceStorage());
    if (!storage.ok) {
      const message = `Not enough space on this device. ${cloud.name} needs about ${formatBytes(storage.requiredBytes)}, ${formatBytes(storage.availableBytes) ?? '0 B'} is free. Free up space, then try again.`;
      markFailed(message);
      setPanelNotice({ tone: 'error', text: message });
      return false;
    }

    if (!opts.silent) setPanelNotice(null);
    setCloudDownloadFailures((prev) => {
      const next = { ...prev };
      delete next[cloudId];
      return next;
    });
    setCloudDeviceDownloads((prev) => ({ ...prev, [cloudId]: { state: 'downloading', progress: 0 } }));
    trackEvent("playlist_download_started");

    try {
      const { playlist: restored, failedTracks, failures, totalTracks, reason } = await fetchPlaylistWithFilesDetailed(cloudId, (completed, total) => {
        const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
        setCloudDeviceDownloads((prev) => ({ ...prev, [cloudId]: { state: 'downloading', progress: pct } }));
      });

      // Keep whatever downloaded: one unreachable track used to block the entire
      // playlist from ever reaching this device. Failed tracks are kept as
      // pending metadata so they can be retried individually.
      if (!restored || restored.tracks.length === 0) {
        const firstReason = reason ?? failures[0]?.reason;
        throw new Error(
          firstReason
            ? describeFailureReason(firstReason)
            : failedTracks.length > 0
              ? `${failedTracks.length} of ${totalTracks} tracks could not be downloaded.`
              : 'The playlist could not be downloaded.',
        );
      }

      const existingLocal = resolveLocalForCloud(cloud, savedPlaylistsRef.current, cloudLinksRef.current);
      if (
        mode === 'replace' &&
        existingLocal &&
        opts.expectedSignature !== undefined &&
        playlistSignature(existingLocal) !== opts.expectedSignature
      ) {
        setCloudDeviceDownloads((prev) => {
          const next = { ...prev };
          delete next[cloudId];
          return next;
        });
        return false;
      }
      const takenIds = new Set(savedPlaylistsRef.current.map((p) => p.id));
      const targetId =
        mode === 'replace' && existingLocal
          ? existingLocal.id
          : !takenIds.has(cloudId)
            ? cloudId
            : crypto.randomUUID();
      const renamedLocalId = mode === 'save-both' && existingLocal ? crypto.randomUUID() : null;

      const downloaded = {
        id: targetId,
        name: restored.name,
        tracks: restored.tracks.map((t) => ({
          id: t.id,
          title: t.title,
          sub: "Downloaded Track",
          duration: formatDuration(t.durationSeconds),
          fileName: t.fileName,
          url: URL.createObjectURL(t.file),
          durationSeconds: t.durationSeconds,
          uploadedAt: t.uploadedAt,
          file: t.file,
        })),
      };

      const apply = (list: typeof savedPlaylists) => {
        if (mode === 'replace' && existingLocal) {
          return list.map((p) => (p.id === existingLocal.id ? downloaded : p));
        }
        const base = renamedLocalId && existingLocal
          ? list.map((p) => (p.id === existingLocal.id ? { ...p, id: renamedLocalId, name: `${p.name} (this device)` } : p))
          : list;
        return [...base, downloaded];
      };

      // Persist to IndexedDB first so "Downloaded" is only shown once the audio is
      // genuinely stored and available offline.
      try {
        await saveSavedPlaylistsWithTracks(
          apply(savedPlaylistsRef.current).map((p) => ({
            id: p.id,
            name: p.name,
            tracks: p.tracks.map((t) => ({
              id: t.id,
              title: t.title,
              fileName: t.fileName,
              durationSeconds: t.durationSeconds,
              uploadedAt: t.uploadedAt,
              file: t.file,
            })),
          })) as Parameters<typeof saveSavedPlaylistsWithTracks>[0],
        );
      } catch (saveError) {
        throw isQuotaError(saveError) ? new Error(describeFailureReason('storage-full')) : saveError;
      }

      setSavedPlaylists((prev) => apply(prev));
      setCloudLinks((prev) => {
        const next = { ...prev };
        if (existingLocal && mode === 'save-both') delete next[existingLocal.id];
        next[targetId] = {
          cloudId,
          cloudUpdatedAt: cloud.updated_at,
          localSignature: playlistSignature(downloaded),
          name: downloaded.name,
        };
        return next;
      });
      setCloudDeviceDownloads((prev) => {
        const next = { ...prev };
        delete next[cloudId];
        return next;
      });
      if (existingLocal && mode !== 'save-both') setPendingFor(existingLocal.id, null);
      setPendingFor(
        targetId,
        failures.length > 0
          ? { direction: 'download', cloudId, failures, updatedAt: new Date().toISOString() }
          : null,
      );
      trackEvent("playlist_download_completed");
      if (opts.silent && failures.length === 0) return true;
      setPanelNotice(
        failures.length > 0
          ? {
              tone: 'error',
              text: `Downloaded ${restored.tracks.length} of ${totalTracks} tracks of ${restored.name}. ${failures.length === 1 ? '1 track needs' : `${failures.length} tracks need`} attention — see the playlist card to retry.`,
            }
          : { tone: 'success', text: `${restored.name} is downloaded and offline ready.` },
      );
      return failures.length === 0;
    } catch (error) {
      console.error('[v0] Cloud playlist download failed:', error);
      const downloadErrorCategory = categorizeError(error);
      if (downloadErrorCategory) trackEvent("cloud_sync_failed", { direction: "download", error_category: downloadErrorCategory });
      const reasonText = error instanceof Error ? error.message : 'The playlist could not be downloaded.';
      markFailed(reasonText);
      if (!opts.silent) {
        setPanelNotice({
          tone: 'error',
          text: `Download failed for ${cloud.name}: ${reasonText} Nothing was changed on this device.`,
        });
      }
      return false;
    }
  };

  // ---- Automatic library sync ----
  // Keeps every signed-in device's library in step with EQHO Cloud with no sync
  // button: edits here are pushed, edits elsewhere are pulled, deletions
  // propagate. What to do is decided by planLibrarySync (lib/library-sync).
  const autoSyncEnabled = cloudPanelAvailable;
  const autoSyncRunningRef = useRef(false);
  const autoSyncAgainRef = useRef(false);
  // A cloud version that failed to download is not retried on every pass.
  const autoPullBackoffRef = useRef<Record<string, { version: string; at: number }>>({});

  const setAutoSyncFor = (ids: string[], state: 'syncing' | 'waiting' | null) =>
    setAutoSyncState((prev) => {
      const next = { ...prev };
      for (const id of ids) {
        if (state) next[id] = state;
        else delete next[id];
      }
      return next;
    });

  // Updates both the ref (read by the rest of this pass) and React state.
  const updateLinks = (fn: (prev: CloudLinks) => CloudLinks) => {
    cloudLinksRef.current = fn(cloudLinksRef.current);
    setCloudLinks((prev) => fn(prev));
  };

  const autoPushPlaylist = async (localId: string): Promise<boolean> => {
    const local = savedPlaylistsRef.current.find((p) => p.id === localId);
    if (!local) return true;
    // A track with no audio on this device can't be uploaded; pushing would drop it from the cloud copy.
    const resolvedTracks = await resolveTracksForPush(local.tracks);
    if (resolvedTracks.some((t) => !t.file)) return false;
    const signature = playlistSignature(local);
    const linkedCloudId = cloudLinksRef.current[localId]?.cloudId;
    setAutoSyncFor([localId], 'syncing');
    setUploadProgressById((prev) => ({ ...prev, [localId]: 0 }));
    try {
      const result = await syncPlaylistToCloud({
        id: local.id,
        name: local.name,
        tracks: resolvedTracks,
      }, {
        cloudPlaylistId: linkedCloudId,
        onProgress: (completed, total) => {
          const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
          setUploadProgressById((prev) => ({ ...prev, [localId]: pct }));
        },
      });
      const row = result.cloudPlaylist;
      if (result.success && (result.failedTracks ?? 0) === 0 && row) {
        // The signature captured at the start: an edit made during the upload
        // still differs from it, so the next pass pushes that edit too.
        updateLinks((prev) => ({
          ...prev,
          [localId]: { cloudId: row.id, cloudUpdatedAt: row.updated_at, localSignature: signature, name: local.name },
        }));
        setPendingFor(localId, null);
        return true;
      }
      if (result.failures && result.failures.length > 0) {
        setPendingFor(localId, {
          direction: 'upload',
          cloudId: row?.id ?? linkedCloudId ?? '',
          failures: result.failures,
          updatedAt: new Date().toISOString(),
        });
      }
      return false;
    } catch (error) {
      console.error('[v0] Automatic playlist upload failed:', error);
      return false;
    } finally {
      setUploadProgressById((prev) => {
        const next = { ...prev };
        delete next[localId];
        return next;
      });
    }
  };

  // Both sides changed since the last sync: combine them (removals on either
  // side win, additions from both are kept), save locally, then push.
  const autoMergePlaylist = async (localId: string, cloud: CloudPlaylist, baselineKeys: string[]): Promise<boolean> => {
    const local = savedPlaylistsRef.current.find((p) => p.id === localId);
    if (!local) return true;
    const startSignature = playlistSignature(local);
    const localKeyOf = syncTrackKey;
    const cloudKeyOf = (t: CloudPlaylistTrack) => localTrackKey(t.title, t.storage_path || '');
    const localByKey = new Map(local.tracks.map((t) => [localKeyOf(t), t]));
    const cloudByKey = new Map(cloud.tracks.map((t) => [cloudKeyOf(t), t]));
    const cloudKeys = cloud.tracks.map(cloudKeyOf);
    const mergedKeys = mergeTrackKeys(baselineKeys, local.tracks.map(localKeyOf), cloudKeys);

    const missing = mergedKeys.filter((k) => !localByKey.has(k)).map((k) => cloudByKey.get(k)!).filter(Boolean);
    const downloadedById = new Map<string, Track>();
    if (missing.length > 0) {
      setAutoSyncFor([localId], 'syncing');
      const { playlist: restored, failures } = await fetchPlaylistWithFilesDetailed(cloud.id, undefined, {
        onlyTrackIds: missing.map((t) => t.id),
      });
      if (!restored || failures.length > 0) return false;
      for (const t of restored.tracks) {
        downloadedById.set(t.id, {
          id: t.id,
          title: t.title,
          sub: "Downloaded Track",
          duration: formatDuration(t.durationSeconds),
          fileName: t.fileName,
          url: URL.createObjectURL(t.file),
          durationSeconds: t.durationSeconds,
          uploadedAt: t.uploadedAt,
          file: t.file,
        } as Track);
      }
    }

    const latest = savedPlaylistsRef.current.find((p) => p.id === localId);
    if (!latest || playlistSignature(latest) !== startSignature) return false;
    const mergedTracks = mergedKeys
      .map((k) => localByKey.get(k) ?? downloadedById.get(cloudByKey.get(k)?.id ?? ''))
      .filter((t): t is Track => !!t);
    if (mergedTracks.length !== mergedKeys.length) return false;

    const merged = {
      ...latest,
      name: mergeName(latest.name, cloud.name, cloudLinksRef.current[localId]?.name),
      tracks: mergedTracks,
    };
    savedPlaylistsRef.current = savedPlaylistsRef.current.map((p) => (p.id === localId ? merged : p));
    setSavedPlaylists((prev) => prev.map((p) => (p.id === localId ? merged : p)));
    // The cloud version becomes the baseline, so the merged result reads as this
    // device's change and is pushed next.
    updateLinks((prev) => ({
      ...prev,
      [localId]: { cloudId: cloud.id, cloudUpdatedAt: cloud.updated_at, localSignature: signatureFromKeys(cloudKeys), name: cloud.name },
    }));
    return autoPushPlaylist(localId);
  };

  const runLibrarySync = async () => {
    if (!autoSyncEnabled || !libraryLoadedRef.current || !cloudLinksReadyRef.current) return;
    if (!navigator.onLine) return;
    if (autoSyncRunningRef.current) {
      autoSyncAgainRef.current = true;
      return;
    }
    autoSyncRunningRef.current = true;
    try {
      do {
        autoSyncAgainRef.current = false;
        const clouds = await fetchCloudPlaylistsStrict();
        if (!clouds) break;
        setCloudPlaylists(clouds);
        const cloudById = new Map(clouds.map((c) => [c.id, c]));
        const actions = planLibrarySync({
          locals: savedPlaylistsRef.current.map((p) => ({
            id: p.id,
            name: p.name,
            trackKeys: p.tracks.map(syncTrackKey),
          })),
          clouds: clouds.map((c) => ({
            id: c.id,
            name: c.name,
            updated_at: c.updated_at,
            trackKeys: c.tracks.map((t) => localTrackKey(t.title, t.storage_path || '')),
          })),
          links: cloudLinksRef.current,
          canPush: !isMobileBuild,
        });

        for (const action of actions) {
          if (!navigator.onLine) break;
          switch (action.type) {
            case 'push': {
              const ok = await autoPushPlaylist(action.localId);
              setAutoSyncFor([action.localId], ok ? null : 'waiting');
              break;
            }
            case 'merge': {
              const cloud = cloudById.get(action.cloudId);
              if (!cloud) break;
              const ok = await autoMergePlaylist(action.localId, cloud, action.baselineKeys);
              setAutoSyncFor([action.localId], ok ? null : 'waiting');
              break;
            }
            case 'pull-replace':
            case 'pull-new': {
              const cloud = cloudById.get(action.cloudId);
              if (!cloud) break;
              const backoff = autoPullBackoffRef.current[cloud.id];
              if (backoff && backoff.version === cloud.updated_at && Date.now() - backoff.at < 5 * 60_000) break;
              const local = action.type === 'pull-replace'
                ? savedPlaylistsRef.current.find((p) => p.id === action.localId)
                : undefined;
              if (local) setAutoSyncFor([local.id], 'syncing');
              const ok = await downloadCloudPlaylistToDevice(cloud.id, action.type === 'pull-replace' ? 'replace' : 'new', {
                cloud,
                silent: true,
                expectedSignature: local ? playlistSignature(local) : undefined,
              });
              if (local) setAutoSyncFor([local.id], ok ? null : 'waiting');
              if (ok) delete autoPullBackoffRef.current[cloud.id];
              else autoPullBackoffRef.current[cloud.id] = { version: cloud.updated_at, at: Date.now() };
              break;
            }
            case 'remove-local': {
              savedPlaylistsRef.current = savedPlaylistsRef.current.filter((p) => p.id !== action.localId);
              setSavedPlaylists((prev) => prev.filter((p) => p.id !== action.localId));
              updateLinks((prev) => {
                const next = { ...prev };
                delete next[action.localId];
                return next;
              });
              setPendingFor(action.localId, null);
              setAutoSyncFor([action.localId], null);
              break;
            }
            case 'delete-cloud': {
              const result = await deleteCloudPlaylist(action.cloudId);
              if (result.success) {
                updateLinks((prev) => {
                  const next = { ...prev };
                  delete next[action.localId];
                  return next;
                });
                setCloudPlaylists((prev) => prev.filter((c) => c.id !== action.cloudId));
              }
              break;
            }
            case 'review-conflict': {
              setAutoSyncFor([action.localId], 'waiting');
              setPanelNotice({ tone: 'error', text: 'Playlist versions need review. Your local music has been kept; no automatic deletion or overwrite was made.' });
              break;
            }
            case 'drop-link': {
              updateLinks((prev) => {
                const next = { ...prev };
                delete next[action.localId];
                return next;
              });
              break;
            }
          }
        }
      } while (autoSyncAgainRef.current);
    } catch (error) {
      console.error('[v0] Automatic library sync failed:', error);
    } finally {
      autoSyncRunningRef.current = false;
    }
  };

  const runLibrarySyncRef = useRef(runLibrarySync);
  runLibrarySyncRef.current = runLibrarySync;
  const autoSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleLibrarySync = (delayMs: number) => {
    if (autoSyncTimerRef.current) clearTimeout(autoSyncTimerRef.current);
    autoSyncTimerRef.current = setTimeout(() => {
      autoSyncTimerRef.current = null;
      void runLibrarySyncRef.current();
    }, delayMs);
  };

  // Every local edit (create, rename, add, remove, reorder, delete) changes
  // savedPlaylists; a short debounce batches bursts such as a drag reorder.
  useEffect(() => {
    if (!autoSyncEnabled || !libraryLoaded || !cloudLinksReady) return;
    scheduleLibrarySync(1500);
  }, [autoSyncEnabled, libraryLoaded, cloudLinksReady, savedPlaylists]);

  // Pick up other devices' changes: on return to the app, on reconnect, via
  // Supabase Realtime when it is enabled, and a periodic poll as the fallback.
  useEffect(() => {
    if (!autoSyncEnabled || !user) return;
    const kick = () => scheduleLibrarySync(300);
    const onVisible = () => {
      if (document.visibilityState === 'visible') kick();
    };
    window.addEventListener('online', kick);
    window.addEventListener('focus', kick);
    document.addEventListener('visibilitychange', onVisible);
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') kick();
    }, 30_000);
    const client = createClient();
    const channel = client
      ?.channel(`library-sync-${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'playlists', filter: `user_id=eq.${user.id}` }, kick)
      .subscribe();
    return () => {
      window.removeEventListener('online', kick);
      window.removeEventListener('focus', kick);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(poll);
      if (client && channel) void client.removeChannel(channel);
    };
  }, [autoSyncEnabled, user?.id]);

  // Re-downloads only the tracks that failed last time and slots them back
  // into their original positions; tracks already on the device are untouched.
  const retryFailedDownloadTracks = async (localId: string) => {
    const record = pendingTracks[localId];
    const local = savedPlaylistsRef.current.find((p) => p.id === localId);
    if (!record || record.direction !== 'download' || !local) return;
    const cloudId = record.cloudId;
    if (cloudDeviceDownloads[cloudId]?.state === 'downloading') return;
    if (!navigator.onLine) {
      setPanelNotice({ tone: 'error', text: "You're offline. Reconnect to retry the failed tracks." });
      return;
    }

    setPanelNotice(null);
    setCloudDeviceDownloads((prev) => ({ ...prev, [cloudId]: { state: 'downloading', progress: 0 } }));
    try {
      const { playlist: restored, failures, trackOrder, cloudUpdatedAt } = await fetchPlaylistWithFilesDetailed(
        cloudId,
        (completed, total) => {
          const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
          setCloudDeviceDownloads((prev) => ({ ...prev, [cloudId]: { state: 'downloading', progress: pct } }));
        },
        { onlyTrackIds: record.failures.map((f) => f.trackId) },
      );
      const recovered = (restored?.tracks ?? []).map((t) => ({
        id: t.id,
        title: t.title,
        sub: "Downloaded Track",
        duration: formatDuration(t.durationSeconds),
        fileName: t.fileName,
        url: URL.createObjectURL(t.file),
        durationSeconds: t.durationSeconds,
        uploadedAt: t.uploadedAt,
        file: t.file,
      }));

      if (recovered.length > 0) {
        const updated = { ...local, tracks: mergeRetriedTracks(local.tracks, recovered, trackOrder) };
        const nextList = savedPlaylistsRef.current.map((p) => (p.id === localId ? updated : p));
        try {
          await saveSavedPlaylistsWithTracks(
            nextList.map((p) => ({
              id: p.id,
              name: p.name,
              tracks: p.tracks.map((t) => ({
                id: t.id,
                title: t.title,
                fileName: t.fileName,
                durationSeconds: t.durationSeconds,
                uploadedAt: t.uploadedAt,
                file: t.file,
              })),
            })) as Parameters<typeof saveSavedPlaylistsWithTracks>[0],
          );
        } catch (saveError) {
          throw isQuotaError(saveError) ? new Error(describeFailureReason('storage-full')) : saveError;
        }
        setSavedPlaylists((prev) => prev.map((p) => (p.id === localId ? updated : p)));
        setCloudLinks((prev) => ({
          ...prev,
          [localId]: {
            cloudId,
            cloudUpdatedAt: cloudUpdatedAt ?? prev[localId]?.cloudUpdatedAt ?? new Date().toISOString(),
            localSignature: playlistSignature(updated),
          },
        }));
      }

      setPendingFor(
        localId,
        failures.length > 0 ? { ...record, failures, updatedAt: new Date().toISOString() } : null,
      );
      setPanelNotice(
        failures.length === 0
          ? { tone: 'success', text: `All tracks of ${local.name} are now offline ready.` }
          : {
              tone: 'error',
              text: `${recovered.length} recovered, ${failures.length} still failing in ${local.name}.`,
            },
      );
    } catch (error) {
      console.error('[v0] Retry of failed tracks failed:', error);
      setPanelNotice({
        tone: 'error',
        text: `Retry failed for ${local.name}: ${error instanceof Error ? error.message : 'unknown error'}`,
      });
    } finally {
      setCloudDeviceDownloads((prev) => {
        const next = { ...prev };
        delete next[cloudId];
        return next;
      });
    }
  };

  const retryFailedTracks = (localId: string) => {
    const record = pendingTracks[localId];
    if (record?.direction === 'download') void retryFailedDownloadTracks(localId);
    // Uploads skip tracks already in the cloud, so re-running only sends the failed ones.
    else void handleSyncPlaylistToCloud(localId);
  };

  const resolveCloudConflict = (resolution: ConflictResolution) => {
    const conflict = cloudConflict;
    setCloudConflict(null);
    if (!conflict) return;
    const cloud = cloudPlaylists.find((c) => c.id === conflict.cloudId);
    switch (resolution) {
      case 'download-update':
      case 'replace-with-cloud':
        void downloadCloudPlaylistToDevice(conflict.cloudId, 'replace');
        break;
      case 'save-both':
        void downloadCloudPlaylistToDevice(conflict.cloudId, 'save-both');
        break;
      case 'keep-current':
        if (cloud) {
          setCloudLinks((prev) =>
            prev[conflict.localId]
              ? { ...prev, [conflict.localId]: { ...prev[conflict.localId], dismissedCloudUpdatedAt: cloud.updated_at } }
              : prev,
          );
        }
        break;
      case 'keep-local-upload':
        void handleSyncPlaylistToCloud(conflict.localId);
        break;
    }
  };

  const [showSessionTip, setShowSessionTip] = useState(false);

  const maybeShowSessionTip = (addedTrackCount: number) => {
    if (shouldShowSessionTip({ state: readOnboarding(), previousQueueLength: playlist.length, addedTrackCount })) {
      setShowSessionTip(true);
    }
  };

  const dismissSessionTip = () => {
    setShowSessionTip(false);
    markOnboarding("sessionTipDismissed");
  };

  // First-run guide: auto-opens once for signed-in coaches; replayable from Settings > Help.
  const [showGuide, setShowGuide] = useState(() => !demoMode && shouldShowGuide(readOnboarding()));
  const replayGuide = () => setShowGuide(true);
  const skipGuide = useCallback(() => {
    setShowGuide(false);
    markOnboarding("guideSkipped");
  }, []);
  const completeGuide = () => {
    setShowGuide(false);
    markOnboarding("guideCompleted");
    trackEvent("onboarding_completed");
  };
  const diagnosticsAuth = demoMode ? "demo" : user ? "signed-in" : "signed-out";

  const handleGuideAction = (action: GuideAction) => {
    const desktopLayout =
      typeof window !== "undefined" &&
      window.innerWidth >= 1024 &&
      !!document.querySelector("[data-desktop-layout]");
    switch (action) {
      case "openPlaylists":
        if (desktopLayout) setActivePage("playlists");
        else setMobileTab("playlists");
        break;
      case "openCloud":
        openEqhoCloud();
        break;
      case "openQueue":
      case "openSessionControls":
        if (desktopLayout) setActivePage("player");
        else setMobileTab("nowplaying");
        setBottomBarExpanded(true);
        break;
      case "openCountdownSettings":
        if (desktopLayout) setActivePage("settings");
        else setMobileTab("settings");
        break;
      case "openFullscreen":
        if (desktopLayout) {
          setActivePage("player");
          void toggleFullscreen();
        } else {
          setMobileTab("nowplaying");
          setShowFullscreenMobilePlayer(true);
        }
        break;
    }
  };

  const addSavedPlaylistToQueue = (id: string) => {
    const pl = savedPlaylists.find((p) => p.id === id);
    if (!pl || pl.tracks.length === 0) return;
    maybeShowSessionTip(pl.tracks.length);
    // Append this playlist's tracks to the existing queue to build one master playlist
    setPlaylist((prev) => {
      const next = [...prev, ...pl.tracks];
      if (prev.length === 0) {
        setCurrentPlaylistName(pl.name);
        setCurrentIndex(0);
        setCurrentTrack(next[0]);
      }
      return next;
    });
  };

  const localPanelRows: LocalPlaylistRow[] = savedPlaylists.map((pl) => {
    const push = pushStatus[pl.id];
    const status = deriveLocalCloudStatus({
      uploadState:
        push === 'pushing' || syncingPlaylistId === pl.id || autoSyncState[pl.id] === 'syncing'
          ? 'uploading'
          : push === 'failed'
            ? 'failed'
            : undefined,
      cloudMatched: !!findCloudPlaylistFor(pl),
      link: cloudLinks[pl.id],
      localSignature: playlistSignature(pl),
      fallbackInSync: getPlaylistCloudStatus(pl) === 'synced',
    });
    return {
      id: pl.id,
      name: pl.name,
      trackCount: pl.tracks.length,
      status,
      uploadProgress: uploadProgressById[pl.id] ?? null,
      failures: pendingTracks[pl.id]?.failures ?? [],
      failureDirection: pendingTracks[pl.id]?.direction,
      retrying: !!pendingTracks[pl.id] && cloudDeviceDownloads[pendingTracks[pl.id].cloudId]?.state === 'downloading',
      audioComplete: pl.tracks.length > 0 && pl.tracks.every((t) => !!t.file || !!t.url),
    };
  });

  const cloudPanelRows: CloudPlaylistRow[] = cloudPlaylists.map((cp) => {
    const local = resolveLocalForCloud(cp, savedPlaylists, cloudLinks);
    const dl = cloudDeviceDownloads[cp.id];
    const { status, conflict } = deriveCloudDeviceStatus({
      downloadState: dl?.state,
      localCopy: local ? { signature: playlistSignature(local) } : undefined,
      link: local ? cloudLinks[local.id] : undefined,
      cloudUpdatedAt: cp.updated_at,
    });
    const sizeBytes = cp.tracks.reduce((sum, t) => sum + (t.fileSize || 0), 0);
    return {
      id: cp.id,
      name: cp.name,
      trackCount: cp.tracks.length,
      updatedAt: cp.updated_at,
      sizeBytes: sizeBytes > 0 ? sizeBytes : undefined,
      status,
      downloadProgress: dl?.state === 'downloading' ? dl.progress : null,
      conflict,
      localPlayable: !!local && local.tracks.length > 0,
      localId: local?.id,
      failures: local ? pendingTracks[local.id]?.failures ?? [] : [],
      failureMessage: cloudDownloadFailures[cp.id],
    };
  });

  const addCloudPlaylistToSession = (cloudId: string) => {
    const cloud = cloudPlaylists.find((c) => c.id === cloudId);
    const local = cloud ? resolveLocalForCloud(cloud, savedPlaylists, cloudLinks) : undefined;
    if (local) addSavedPlaylistToQueue(local.id);
  };

  const openEqhoCloud = () => {
    setActivePage("player");
    setMobileTab("playlists");
    handlePlaylistPanelTabChange("cloud");
  };

  const reviewCloudUpdate = (cloudId: string) => {
    const row = cloudPanelRows.find((r) => r.id === cloudId);
    const cloud = cloudPlaylists.find((c) => c.id === cloudId);
    const local = cloud ? resolveLocalForCloud(cloud, savedPlaylists, cloudLinks) : undefined;
    if (!row || !local) return;
    setCloudConflict({ cloudId, localId: local.id, name: row.name, kind: row.conflict ?? 'cloud-newer' });
  };

  const loadAudioDuration = (url: string) =>
    new Promise<number>((resolve, reject) => {
      const audio = new Audio(url);
      audio.onloadedmetadata = () => resolve(Math.round(audio.duration));
      audio.onerror = () => reject(new Error("Unreadable audio"));
    });

  const updatePlaylistFromFiles = async (playlistId: string, files: File[]) => {
    const target = savedPlaylists.find((p) => p.id === playlistId);
    if (!target || files.length === 0) return;
    setUpdatingPlaylistId(playlistId);
    setPanelNotice({ tone: "success", text: `Checking ${files.length} ${files.length === 1 ? "file" : "files"} against ${target.name}…` });

    try {
      const idbFiles = await buildIndexedDbFileMap();
      const existing: ExistingTrackIdentity[] = await Promise.all(
        target.tracks.map(async (track) => {
          let hash: string | null = null;
          try {
            const file = await resolveTrackFileForSync(track, idbFiles);
            if (file && file.size > 0) hash = await hashAudioFile(file);
          } catch {
            hash = null;
          }
          return { hash, fileName: track.fileName, durationSeconds: track.durationSeconds };
        }),
      );

      const selected = await Promise.all(files.map(async (file) => ({ hash: await hashAudioFile(file), fileName: file.name })));
      const { candidates, alreadyInPlaylist } = dedupeByContent(existing, selected);
      const isLegacyMatch = createLegacyMatcher(existing);

      const newTracks: Track[] = [];
      const failedNames: string[] = [];
      let legacyMatches = 0;
      const ordered = [...candidates].sort((a, b) => files[a].name.localeCompare(files[b].name));
      for (let i = 0; i < ordered.length; i++) {
        const file = files[ordered[i]];
        setPanelNotice({ tone: "success", text: `Adding to ${target.name}: ${i + 1} of ${ordered.length}…` });
        const url = URL.createObjectURL(file);
        try {
          const durationSeconds = await loadAudioDuration(url);
          if (isLegacyMatch(file.name, durationSeconds)) {
            URL.revokeObjectURL(url);
            legacyMatches++;
            continue;
          }
          newTracks.push({
            id: crypto.randomUUID(),
            title: file.name.replace(/\.[^/.]+$/, ""),
            sub: target.name,
            duration: formatDuration(durationSeconds),
            fileName: file.name,
            url,
            durationSeconds,
            uploadedAt: new Date().toISOString(),
            file,
          });
        } catch {
          URL.revokeObjectURL(url);
          failedNames.push(file.name);
        }
      }

      if (newTracks.length > 0) {
        setSavedPlaylists((prev) =>
          prev.map((p) => (p.id === playlistId ? { ...p, tracks: [...p.tracks, ...newTracks] } : p)),
        );
        trackEvent("playlist_updated");
      }

      const summary = formatUpdateResult(newTracks.length, alreadyInPlaylist + legacyMatches, failedNames.length);
      setPanelNotice(
        failedNames.length > 0
          ? { tone: "error", text: `${target.name}: ${summary}. Couldn't read ${failedNames.join(", ")}. Choose Update playlist again to retry.` }
          : { tone: "success", text: `${target.name}: ${summary}.` },
      );
    } catch (err) {
      console.log("[v0] updatePlaylistFromFiles failed", err);
      setPanelNotice({ tone: "error", text: `Couldn't update ${target.name}. The playlist is unchanged.` });
    } finally {
      setUpdatingPlaylistId(null);
    }
  };

  const openUpdatePlaylistPicker = (playlistId: string) => {
    if (updatingPlaylistId) return;
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.accept = SUPPORTED_AUDIO_ACCEPT;
    input.style.display = "none";
    const cleanup = () => input.remove();
    input.addEventListener("change", () => {
      const files = Array.from(input.files || []).filter(isSupportedAudioFile);
      cleanup();
      if (files.length > 0) void updatePlaylistFromFiles(playlistId, files);
    });
    input.addEventListener("cancel", cleanup);
    document.body.appendChild(input);
    input.click();
  };

  const sharedPanelProps = {
    onUpdatePlaylist: openUpdatePlaylistPicker,
    updatingPlaylistId,
    tab: playlistPanelTab,
    onTabChange: handlePlaylistPanelTabChange,
    localRows: localPanelRows,
    cloudRows: cloudPanelRows,
    cloudAvailable: cloudPanelAvailable,
    uploadSupported: !isMobileBuild,
    isOnline: deviceOnline,
    cloudLoading: cloudRefreshing,
    notice: panelNotice,
    onUpload: (id: string) => { void handleSyncPlaylistToCloud(id); },
    onAddToQueue: addSavedPlaylistToQueue,
    onDownload: (cloudId: string) => { void downloadCloudPlaylistToDevice(cloudId, 'new'); },
    onReviewUpdate: reviewCloudUpdate,
    onRetryFailedTracks: retryFailedTracks,
    onAddCloudToSession: addCloudPlaylistToSession,
    onDeleteCloud: (cloudId: string) => {
      const cloud = cloudPlaylists.find((c) => c.id === cloudId);
      if (cloud) setShowDeleteCloudPlaylistConfirm({ id: cloud.id, name: cloud.name });
    },
    onRefreshCloud: () => { void refreshCloudPlaylists(); },
  };
  const handleDownloadAllPlaylists = async () => {
    if (isExporting) return;

    if (savedPlaylists.length === 0) {
      setCloudSaveMessage('No playlists to download');
      setTimeout(() => setCloudSaveMessage(null), 3000);
      return;
    }

    setIsExporting(true);
    setCloudSaveMessage('Preparing playlist...');

    try {
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();

      // Sanitize a string so it is safe to use as a file/folder name in the ZIP
      const sanitize = (name: string) =>
        (name || 'Untitled').replace(/[\/\\?%*:|"<>]/g, '-').trim();

      // Derive a file extension from the original fileName (default to mp3)
      const getExt = (fileName: string) => {
        const match = /\.([a-zA-Z0-9]+)$/.exec(fileName || '');
        return match ? match[1].toLowerCase() : 'mp3';
      };

      // When there is more than one saved playlist, nest each in its own folder.
      const multiple = savedPlaylists.length > 1;

      // Count total tracks for progress reporting
      const totalTracks = savedPlaylists.reduce((sum, pl) => sum + pl.tracks.length, 0);
      let processed = 0;
      const missingTracks: string[] = [];

      for (const playlist of savedPlaylists) {
        const folder = multiple ? zip.folder(sanitize(playlist.name)) : zip;
        if (!folder) continue;

        // playlist_info.json (metadata only) inside each playlist
        folder.file(
          'playlist_info.json',
          JSON.stringify(
            {
              name: playlist.name,
              trackCount: playlist.tracks.length,
              exportedAt: new Date().toISOString(),
              tracks: playlist.tracks.map((t, i) => ({
                order: i + 1,
                title: t.title,
                fileName: t.fileName,
                durationSeconds: t.durationSeconds,
              })),
            },
            null,
            2
          )
        );

        for (let i = 0; i < playlist.tracks.length; i++) {
          const track = playlist.tracks[i];
          processed++;
          setCloudSaveMessage(`Adding ${processed} of ${totalTracks} tracks...`);

          let blob: Blob | null = null;

          // 1) Prefer the locally stored File/Blob reference if available
          if (track.file instanceof Blob) {
            blob = track.file;
          } else if (track.url) {
            // 2) Otherwise fetch from its storage URL (cloud or object URL) and convert to Blob
            try {
              const res = await fetch(track.url);
              if (res.ok) {
                blob = await res.blob();
              }
            } catch (err) {
              console.log('[v0] Failed to fetch track for ZIP:', track.title, err);
            }
          }

          if (!blob) {
            missingTracks.push(track.title || track.fileName);
            continue;
          }

          const order = String(i + 1).padStart(2, '0');
          const ext = getExt(track.fileName);
          folder.file(`${order} - ${sanitize(track.title)}.${ext}`, blob);
        }
      }

      // If nothing could be added, stop and warn
      if (processed > 0 && missingTracks.length === totalTracks) {
        setCloudSaveMessage('Some audio files could not be found. Please re-upload missing tracks before downloading.');
        setTimeout(() => setCloudSaveMessage(null), 6000);
        setIsExporting(false);
        return;
      }

      setCloudSaveMessage('Creating ZIP...');
      const content = await zip.generateAsync({ type: 'blob' });

      const date = new Date().toISOString().split('T')[0];
      const zipName = multiple
        ? `EQHO-Playlists-${date}.zip`
        : `EQHO-Playlist-${sanitize(savedPlaylists[0].name)}-${date}.zip`;

      const url = URL.createObjectURL(content);
      const a = document.createElement('a');
      a.href = url;
      a.download = zipName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      if (missingTracks.length > 0) {
        setCloudSaveMessage('Some audio files could not be found. Please re-upload missing tracks before downloading.');
        setTimeout(() => setCloudSaveMessage(null), 6000);
      } else {
        setCloudSaveMessage('Download ready');
        setTimeout(() => setCloudSaveMessage(null), 3000);
      }
    } catch (error) {
      console.error("Export failed:", error);
      setCloudSaveMessage('Export failed');
      setTimeout(() => setCloudSaveMessage(null), 3000);
    } finally {
      setIsExporting(false);
    }
  };

  // Build a lookup of original audio File objects straight from IndexedDB, which is
  // the authoritative local store. Files are keyed by track id AND by fileName so we
  // can resolve them even when the in-memory React state has lost its live File
  // reference or its blob: URL has been revoked.
  const buildIndexedDbFileMap = async (): Promise<{
    byId: Map<string, File>;
    byName: Map<string, File>;
  }> => {
    const byId = new Map<string, File>();
    const byName = new Map<string, File>();

    try {
      // Robustly read the raw records from the eqho-player-db savedPlaylists and
      // currentQueue stores and extract a File from whatever audio representation
      // each track holds (File / Blob / ArrayBuffer / audioData / url). This also
      // emits the detailed [v0] logging (db opened, store counts, per-track source).
      const localFiles = await getAllLocalAudioFiles();
      for (const lf of localFiles) {
        if (lf.id) byId.set(lf.id, lf.file);
        if (lf.fileName) byName.set(lf.fileName, lf.file);
      }
    } catch (err) {
      console.log('[v0] buildIndexedDbFileMap: failed reading audio from IndexedDB', err);
    }

    return { byId, byName };
  };

  // Resolve a usable File for a track from any available audio source, in priority:
  // 1) a live File/Blob reference, 2) the original File in IndexedDB (by id/fileName),
  // 3) a fetchable URL (blob:/object URL/cloud). This ensures cloud sync uploads the
  // actual local audio and never skips a track just because file_url/url is missing.
  const resolveTrackFileForSync = async (
    track: any,
    idbFiles: { byId: Map<string, File>; byName: Map<string, File> }
  ): Promise<File | undefined> => {
    // 1) Prefer an existing File/Blob reference held in memory
    if (track.file instanceof File) return track.file;
    if (track.file instanceof Blob) {
      return new File([track.file], track.fileName || 'audio', {
        type: track.file.type || 'audio/mpeg',
      });
    }

    // 2) Look up the original File in IndexedDB (authoritative local store)
    const fromIdb =
      (track.id && idbFiles.byId.get(track.id)) ||
      (track.fileName && idbFiles.byName.get(track.fileName));
    if (fromIdb) return fromIdb;

    // 3) Otherwise fetch from its URL (blob:/object URL/cloud) and convert to a File
    if (track.url) {
      try {
        const res = await fetch(track.url);
        if (res.ok) {
          const blob = await res.blob();
          return new File([blob], track.fileName || 'audio', {
            type: blob.type || 'audio/mpeg',
          });
        }
      } catch (err) {
        console.log('[v0] resolveTrackFileForSync: failed to fetch track audio', track.title, err);
      }
    }
    return undefined;
  };

  // Every push path must resolve audio this way. Passing `t.file` straight from
  // React state sent no audio whenever the live File reference was lost (after a
  // reload, or when the track is stored as a Blob), so those pushes failed.
  const resolveTracksForPush = async (tracks: any[]) => {
    const needsLookup = tracks.some((t) => !(t.file instanceof File));
    const idbFiles = needsLookup
      ? await buildIndexedDbFileMap()
      : { byId: new Map<string, File>(), byName: new Map<string, File>() };
    return Promise.all(
      tracks.map(async (t) => ({
        id: t.id,
        title: t.title,
        fileName: t.fileName,
        durationSeconds: t.durationSeconds,
        uploadedAt: t.uploadedAt,
        // May be undefined at runtime; the uploader reports such tracks as failed.
        file: (await resolveTrackFileForSync(t, idbFiles)) as File,
      })),
    );
  };

  // Build sync-ready playlists using EXACTLY the same source that renders the
  // visible Playlists sidebar: the `savedPlaylists` state array. We never scan
  // IndexedDB for arbitrary objects, so the current queue, session state, player
  // settings, coach settings, profiles, cloud manifests, and metadata-only/old
  // playlists are all excluded. IndexedDB is only consulted to resolve each
  // visible track's audio File (never to discover playlists).
  const buildPlaylistsToSync = async () => {
    // The sidebar renders `savedPlaylists.map(...)` directly, so these names are
    // exactly what the user sees.
    console.log(
      `[v0] buildPlaylistsToSync: visible sidebar playlists (${savedPlaylists.length}):`,
      savedPlaylists.map((p) => p.name)
    );

    // Audio is resolved from IndexedDB only for tracks that belong to visible playlists.
    const idbFiles = await buildIndexedDbFileMap();

    const resolved = await Promise.all(
      savedPlaylists.map(async (pl) => {
        const hasName = typeof pl.name === 'string' && pl.name.trim().length > 0;
        const hasTracksArray = Array.isArray(pl.tracks);
        const tracks = hasTracksArray
          ? await Promise.all(
              pl.tracks.map(async (track: any) => ({
                id: track.id,
                title: track.title,
                fileName: track.fileName,
                durationSeconds: track.durationSeconds,
                uploadedAt: track.uploadedAt,
                file: await resolveTrackFileForSync(track, idbFiles),
              }))
            )
          : [];
        const tracksWithAudio = tracks.filter((t) => t.file);
        return { pl, hasName, hasTracksArray, tracks, tracksWithAudio };
      })
    );

    const playlistsToUpload: { id: string; name: string; tracks: any[] }[] = [];

    for (const { pl, hasName, hasTracksArray, tracks, tracksWithAudio } of resolved) {
      // Only upload objects that are real, visible playlist folders with audio.
      if (!hasName) {
        console.log(`[v0] buildPlaylistsToSync: SKIP playlist id=${pl.id} — reason: no playlist name`);
        continue;
      }
      if (!hasTracksArray) {
        console.log(`[v0] buildPlaylistsToSync: SKIP "${pl.name}" — reason: no real tracks array`);
        continue;
      }
      if (tracksWithAudio.length === 0) {
        console.log(`[v0] buildPlaylistsToSync: SKIP "${pl.name}" — reason: no track with audio data (${tracks.length} track(s), 0 with audio)`);
        continue;
      }
      // Upload only the tracks that actually have audio.
      playlistsToUpload.push({ id: pl.id, name: pl.name, tracks: tracksWithAudio });
    }

    const totalTracks = playlistsToUpload.reduce((n, p) => n + p.tracks.length, 0);
    console.log(
      `[v0] buildPlaylistsToSync: selected ${playlistsToUpload.length} playlist(s) for upload with ${totalTracks} audio track(s):`,
      playlistsToUpload.map((p) => `${p.name} (${p.tracks.length})`)
    );
    return playlistsToUpload;
  };

  // Handler for Push to Apps button (Desktop only) - Uses R2 + Supabase
  const handlePushToApps = async () => {
    if (isPushingToApps || isMobileBuild) return;
    
    setIsPushingToApps(true);
    setCloudSaveSuccess(false);
    setCloudSaveMessage('Uploading playlists to cloud...');
    
    try {
      // Check if cloud storage is available
      if (!isCloudStorageAvailable()) {
        setCloudSaveMessage('Cloud storage not configured. Please check your R2 settings.');
        setTimeout(() => setCloudSaveMessage(null), 4000);
        return;
      }

      // Prepare playlists for sync, resolving each track's audio from any
      // playable source (File, blob URL, object URL, cloud URL, or IndexedDB)
      // so the same tracks the player can queue are eligible for cloud sync.
      const playlistsToSync = await buildPlaylistsToSync();

      // Prepare coach settings
      const coachSettingsToSync = {
        gapSeconds: settings.gapSeconds,
        countdownEnabled: settings.showCountdown,
        countdownSeconds: settings.countdownSeconds,
        autoplayNext: settings.autoplayNext,
        backToBackDefault: settings.backToBack,
        showPauseWarning: settings.showPauseWarning,
        showSkipWarning: settings.showSkipWarning,
        playlistRepeats: settings.playlistRepeats,
      };

      // Sync all playlists to cloud (R2 for files, Supabase for metadata)
      const result = await syncAllPlaylistsToCloud(playlistsToSync, coachSettingsToSync);
      
      if (result.success) {
        setCloudSaveMessage(`${result.syncedPlaylists} playlist${result.syncedPlaylists !== 1 ? 's' : ''} synced (${result.totalUploaded} new tracks uploaded)`);
        // Refresh cloud playlists
        const playlists = await fetchCloudPlaylists();
        setCloudPlaylists(playlists);
      } else if (result.syncedPlaylists > 0) {
        setCloudSaveMessage(`${result.syncedPlaylists} playlist${result.syncedPlaylists !== 1 ? 's' : ''} synced with some errors`);
        const playlists = await fetchCloudPlaylists();
        setCloudPlaylists(playlists);
      } else {
        setCloudSaveMessage('No playlists to sync. Add tracks with audio files first.');
      }
      
      setTimeout(() => setCloudSaveMessage(null), 4000);
    } catch (error) {
      console.error("Push to apps failed:", error);
      setCloudSaveMessage('Unable to push playlists. Check your internet connection and try again.');
      setTimeout(() => setCloudSaveMessage(null), 4000);
    } finally {
      setIsPushingToApps(false);
    }
  };

  useEffect(() => {
    const preventBrowserFileOpen = (event: DragEvent) => {
      // Only prevent default behavior, don't stop propagation
      // so that our component's onDrop handlers still receive the event
      event.preventDefault();
    };
    
    window.addEventListener("dragover", preventBrowserFileOpen);
    window.addEventListener("drop", preventBrowserFileOpen);

    return () => {
      window.removeEventListener("dragover", preventBrowserFileOpen);
      window.removeEventListener("drop", preventBrowserFileOpen);
    };
  }, []);

  const handleDropUpload = async (event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDraggingUpload(false);
    
    const items = event.dataTransfer?.items;
    const files = event.dataTransfer?.files;
    
    if (!items || items.length === 0) {
      // Fallback to files if items not available
      if (files && files.length > 0) {
        const audioFiles = Array.from(files).filter(file => 
          file.type.startsWith("audio/") || /\.(mp3|wav|m4a|flac|ogg|aac)$/i.test(file.name)
        );
        if (audioFiles.length > 0) {
          const playlistName = `Playlist ${savedPlaylists.length + 1}`;
          await createPlaylistFromFiles(playlistName, audioFiles);
        }
      }
      return;
    }

    // Check if any item is a directory (folder/playlist)
    const entries: FileSystemEntry[] = [];
    for (let i = 0; i < items.length; i++) {
      const entry = items[i].webkitGetAsEntry?.();
      if (entry) {
        entries.push(entry);
      }
    }

    // Process entries - separate folders from individual files
    const individualFiles: File[] = [];
    const folderEntries: { name: string; entry: FileSystemDirectoryEntry }[] = [];

    for (const entry of entries) {
      if (entry.isDirectory) {
        folderEntries.push({ name: entry.name, entry: entry as FileSystemDirectoryEntry });
      } else if (entry.isFile) {
        const fileEntry = entry as FileSystemFileEntry;
        const file = await new Promise<File>((resolve, reject) => {
          fileEntry.file(resolve, reject);
        });
        if (file.type.startsWith("audio/") || /\.(mp3|wav|m4a|flac|ogg|aac)$/i.test(file.name)) {
          individualFiles.push(file);
        }
      }
    }

    // Process individual files - add to uploadedTracks
    if (individualFiles.length > 0) {
      processFilesToUploadedTracks(individualFiles);
    }

    // Process folders as playlists - add to savedPlaylists.
    // A dropped folder that itself contains subfolders becomes ONE playlist per
    // subfolder (matching the folder picker behaviour), so a parent folder of
    // playlists no longer merges into a single giant playlist.
    for (const folder of folderEntries) {
      const groups = await getPlaylistGroupsFromDirectory(folder.entry, folder.name);
      console.log(`[v0][folder-upload] Dropped "${folder.name}" -> ${groups.length} playlist(s):`, groups.map(g => g.name));
      for (const group of groups) {
        if (group.files.length > 0) {
          await createPlaylistFromFiles(group.name, group.files);
        }
      }
    }
  };

  // Helper function to get all audio files from a directory recursively
  const getAudioFilesFromDirectory = async (dirEntry: FileSystemDirectoryEntry): Promise<File[]> => {
    const audioFiles: File[] = [];
    
    const readEntries = (reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> => {
      return new Promise((resolve, reject) => {
        reader.readEntries(resolve, reject);
      });
    };

    const processEntry = async (entry: FileSystemEntry): Promise<void> => {
      if (entry.isFile) {
        const fileEntry = entry as FileSystemFileEntry;
        const file = await new Promise<File>((resolve, reject) => {
          fileEntry.file(resolve, reject);
        });
        if (file.type.startsWith("audio/") || /\.(mp3|wav|m4a|flac|ogg|aac)$/i.test(file.name)) {
          audioFiles.push(file);
        }
      } else if (entry.isDirectory) {
        const subDirEntry = entry as FileSystemDirectoryEntry;
        const reader = subDirEntry.createReader();
        let subEntries = await readEntries(reader);
        while (subEntries.length > 0) {
          for (const subEntry of subEntries) {
            await processEntry(subEntry);
          }
          subEntries = await readEntries(reader);
        }
      }
    };

    const reader = dirEntry.createReader();
    let entryList = await readEntries(reader);
    while (entryList.length > 0) {
      for (const entry of entryList) {
        await processEntry(entry);
      }
      entryList = await readEntries(reader);
    }

    return audioFiles;
  };

  // Split a dropped directory into playlist groups:
  // - direct audio files in the folder -> one playlist named after the folder
  // - each immediate subfolder -> its own playlist (audio gathered recursively)
  // This handles both "drop a single playlist folder" and "drop a parent folder
  // containing many playlist subfolders".
  const getPlaylistGroupsFromDirectory = async (
    dirEntry: FileSystemDirectoryEntry,
    folderName: string
  ): Promise<{ name: string; files: File[] }[]> => {
    const readEntries = (reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> => {
      return new Promise((resolve, reject) => {
        reader.readEntries(resolve, reject);
      });
    };

    // Read this directory's immediate children.
    const children: FileSystemEntry[] = [];
    const reader = dirEntry.createReader();
    let batch = await readEntries(reader);
    while (batch.length > 0) {
      children.push(...batch);
      batch = await readEntries(reader);
    }

    const groups: { name: string; files: File[] }[] = [];

    // Direct audio files become a playlist named after this folder.
    const directFiles: File[] = [];
    for (const child of children) {
      if (child.isFile) {
        const fileEntry = child as FileSystemFileEntry;
        const file = await new Promise<File>((resolve, reject) => {
          fileEntry.file(resolve, reject);
        });
        if (file.type.startsWith("audio/") || /\.(mp3|wav|m4a|flac|ogg|aac)$/i.test(file.name)) {
          directFiles.push(file);
        }
      }
    }
    if (directFiles.length > 0) {
      groups.push({ name: folderName, files: directFiles });
    }

    // Each immediate subfolder becomes its own playlist (recursively gathering audio).
    for (const child of children) {
      if (child.isDirectory) {
        const subDir = child as FileSystemDirectoryEntry;
        const subFiles = await getAudioFilesFromDirectory(subDir);
        if (subFiles.length > 0) {
          groups.push({ name: child.name, files: subFiles });
        }
      }
    }

    return groups;
  };

  // Helper function to process files into uploadedTracks
  const processFilesToUploadedTracks = (files: File[]) => {
    files.forEach((file) => {
      const url = URL.createObjectURL(file);
      const audio = new Audio(url);

      audio.onloadedmetadata = () => {
        const newTrack: Track = {
          id: crypto.randomUUID(),
          title: file.name.replace(/\.[^/.]+$/, ""),
          sub: "Uploaded Track",
          duration: formatDuration(Math.round(audio.duration)),
          fileName: file.name,
          url,
          durationSeconds: Math.round(audio.duration),
          uploadedAt: new Date().toISOString(),
          file,
        };

        setUploadedTracks((current) => [...current, newTrack]);
      };
    });
  };

  // Helper function to create a playlist from files
  const createPlaylistFromFiles = async (playlistName: string, files: File[]): Promise<void> => {
    const tracks: Track[] = [];
    let processed = 0;

    return new Promise((resolve) => {
      if (files.length === 0) {
        resolve();
        return;
      }

      files.forEach((file) => {
        const url = URL.createObjectURL(file);
        const audio = new Audio(url);

        audio.onloadedmetadata = () => {
          const newTrack: Track = {
            id: crypto.randomUUID(),
            title: file.name.replace(/\.[^/.]+$/, ""),
            sub: playlistName,
            duration: formatDuration(Math.round(audio.duration)),
            fileName: file.name,
            url,
            durationSeconds: Math.round(audio.duration),
            uploadedAt: new Date().toISOString(),
            file,
          };
          tracks.push(newTrack);
          processed++;

          if (processed === files.length) {
            // Sort tracks by filename for consistent ordering
            tracks.sort((a, b) => a.fileName.localeCompare(b.fileName));
            
            const newPlaylist = {
              id: crypto.randomUUID(),
              name: playlistName,
              tracks,
            };
            setSavedPlaylists((prev) => [...prev, newPlaylist]);
            trackEvent("playlist_created");
            resolve();
          }
        };

        audio.onerror = () => {
          processed++;
          if (processed === files.length) {
            if (tracks.length > 0) {
              tracks.sort((a, b) => a.fileName.localeCompare(b.fileName));
              const newPlaylist = {
                id: crypto.randomUUID(),
                name: playlistName,
                tracks,
              };
              setSavedPlaylists((prev) => [...prev, newPlaylist]);
              trackEvent("playlist_created");
            }
            resolve();
          }
        };
      });
    });
  };

  // Group a flat webkitdirectory file list by each file's immediate parent folder,
  // then create ONE playlist per folder. This fixes the bug where selecting a parent
  // folder that contains multiple subfolders merged everything into a single playlist.
  // - "Parent/SubA/track.mp3" -> playlist "SubA"
  // - "Parent/track.mp3"      -> playlist "Parent"
  const createPlaylistsFromFolderSelection = async (files: File[]): Promise<void> => {
    if (files.length === 0) return;

    const groups = new Map<string, File[]>();
    for (const file of files) {
      const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      const segments = relPath.split("/").filter(Boolean);
      // Immediate parent folder of the file (most specific folder name).
      const folderName =
        segments.length >= 2
          ? segments[segments.length - 2]
          : segments[0]?.replace(/\.[^/.]+$/, "") || `Playlist ${savedPlaylists.length + 1}`;
      const arr = groups.get(folderName) || [];
      arr.push(file);
      groups.set(folderName, arr);
    }

    console.log(`[v0][folder-upload] ${files.length} file(s) grouped into ${groups.size} playlist(s):`, Array.from(groups.keys()));

    // Create each folder as its own separate playlist (sequentially so names/order are stable).
    for (const [folderName, folderFiles] of groups) {
      await createPlaylistFromFiles(folderName, folderFiles);
    }
  };

  const handleDragEnterUpload = (event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDraggingUpload(true);
  };

  const handleDragLeaveUpload = (event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDraggingUpload(false);
  };

  const handleDragOverUpload = (event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };

  // True while we programmatically swap the audio source. Changing <audio>.src on a
  // playing element fires a transient `pause` event; this flag lets onPause ignore it
  // so the shared isPlaying state never flickers off during a track transition.
  const isTransitioningRef = useRef(false);
  // The exact URL we last assigned to the <audio> element. Comparing against this
  // is far more reliable than `audio.src === url`: the element's `.src` getter
  // returns a RESOLVED/normalized URL, which on the iOS Capacitor WKWebView does
  // NOT string-match the original blob:/capacitor: URL we stored on the track.
  // That mismatch made "resume" fall through to a full reload (or fail silently),
  // which is why play/pause appeared broken in the iPhone/iPad app.
  const loadedUrlRef = useRef<string>("");

  // Single, reliable way to load a track into the shared <audio> element and play
  // it. Every play path (start, skip, auto-advance, back-to-back, repeat) goes
  // through here.
  //
  // The track.url is ALWAYS a natively-playable source:
  //   • local uploads  -> blob:      (URL.createObjectURL(file))
  //   �� cloud tracks    -> https:     (R2/Supabase)
  //   • offline saves   -> file:/capacitor: (Capacitor Filesystem)
  // We NEVER convert to a data: URL — iOS WKWebView rejects data: audio with
  // NotSupportedError / MediaError code 4 (readyState 0, networkState 3).
  //
  // CRITICAL for iOS/Capacitor: play() MUST be called synchronously inside the
  // user's tap, so we assign src and call play() immediately with no async work.
  const loadAndPlay = (track: Track, fromStart: boolean = true) => {
    const audio = audioRef.current;
    const url = track?.url;
    if (!audio || !url) return;
    playEndGuardRef.current.arm();

    // Inner routine: assign a KNOWN-playable src (never a data: URL) and play.
    // We always key loadedUrlRef on the ORIGINAL track.url so resume/same-track
    // checks stay consistent even when `src` is a converted blob URL.
    const startPlayback = (playableSrc: string) => {
      isTransitioningRef.current = true;
      if (loadedUrlRef.current !== url || audio.src !== playableSrc) {
        audio.src = playableSrc;
        loadedUrlRef.current = url;
        audio.load();
      }
      if (fromStart) {
        try { audio.currentTime = 0; } catch { /* ignore */ }
      }
      // safePlay logs the final src prefix and hard-guards against data: URLs.
      safePlay("loadAndPlay")
        .then(() => {
          console.log("[v0] audio play promise: success (loadAndPlay)");
          setIsPlaying(true);
          refreshAudioDiag("play() ok", "none");
        })
        .catch((error) => {
          const detail = `${error?.name || "Error"}: ${error?.message || String(error)}`;
          console.error("[v0] audio play promise: error (loadAndPlay):", detail);
          setIsPlaying(false);
          refreshAudioDiag("play() rejected", detail);
        })
        .finally(() => {
          isTransitioningRef.current = false;
        });
    };

    // NATIVE FORMAT FIX: on iOS, detect the REAL audio format from the file's
    // magic-number bytes and rebuild the blob URL with the correct MIME. This
    // fixes MediaError code 4 caused by files stored with an empty/generic or
    // mismatched MIME type. Uses a cached byte-sniffed result synchronously when
    // available (keeps the tap gesture); otherwise sniffs asynchronously.
    if (isNativePlatform() && track.file) {
      const cached = peekPlayableBuild(url);
      if (cached) {
        console.log(`[v0] loadAndPlay (cached) detected=${cached.detectedFormat} mime="${cached.correctedMime}" size=${cached.size} name="${cached.filename}"`);
        setFormatDiag(cached);
        startPlayback(cached.url);
      } else {
        buildCorrectedPlayableUrl(track.file, url)
          .then((res) => {
            console.log(`[v0] loadAndPlay sniff: name="${res.filename}" ext=${res.ext} detected=${res.detectedFormat} orig="${res.originalMime}" corrected="${res.correctedMime}" size=${res.size} first16=${res.first16Hex}`);
            setFormatDiag(res);
            startPlayback(res.url);
          })
          .catch((error) => {
            const message = (error as Error)?.message || String(error);
            console.error("[v0] loadAndPlay byte-sniff failed:", message);
            setIsPlaying(false);
            refreshAudioDiag("sniff failed", message);
            // Non-audio content (HTML fallback / corrupted download): prompt the
            // coach to re-download or re-upload instead of failing silently.
            if (message === NOT_AUDIO_MESSAGE) {
              setCloudSaveMessage(NOT_AUDIO_MESSAGE);
              setCloudSaveSuccess(false);
              setTimeout(() => setCloudSaveMessage(null), 6000);
            }
          });
      }
      return;
    }

    // iOS WKWebView cannot play data: URLs. For the normal blob:/https:/file:
    // case peekPlayableUrl returns the URL unchanged (synchronous, keeps the tap
    // gesture intact). For a legacy data: URL we convert it to a blob URL first
    // (async), which is unavoidable but only happens for old base64 tracks.
    const sync = peekPlayableUrl(url);
    if (sync) {
      startPlayback(sync);
    } else {
      toPlayableUrl(url)
        .then((blobUrl) => startPlayback(blobUrl))
        .catch((error) => {
          const detail = `convert failed: ${error?.message || String(error)}`;
          console.error("[v0] loadAndPlay data->blob conversion failed:", detail);
          setIsPlaying(false);
          refreshAudioDiag("convert failed", detail);
        });
    }
  };

  // Assign a natively-playable src to the shared <audio> element WITHOUT playing
  // (used by paused preload paths). Converts a legacy data: URL to a blob URL so
  // a later resume tap never hits an unplayable data: source. loadedUrlRef is
  // always keyed on the ORIGINAL url for resume/same-track consistency.
  const preloadPausedSrc = (url: string, file?: File | null) => {
    const audio = audioRef.current;
    if (!audio || !url) return;
    const assign = (playableSrc: string) => {
      audio.src = playableSrc;
      loadedUrlRef.current = url;
      try { audio.currentTime = 0; } catch { /* ignore */ }
      audio.load();
    };
    // NATIVE FORMAT FIX: prefer a byte-sniffed, MIME-corrected blob URL built
    // from the File so a later resume tap plays a decodable source. Use the
    // cached sniff result synchronously if present; otherwise sniff async.
    if (isNativePlatform() && file) {
      const cached = peekPlayableBuild(url);
      if (cached) {
        assign(cached.url);
      } else {
        buildCorrectedPlayableUrl(file, url)
          .then((res) => { setFormatDiag(res); assign(res.url); })
          .catch(() => { /* ignore */ });
      }
      return;
    }
    const sync = peekPlayableUrl(url);
    if (sync) {
      assign(sync);
    } else {
      toPlayableUrl(url).then(assign).catch(() => { /* ignore */ });
    }
  };

  // HARD SAFETY GUARD — call this INSTEAD of audioRef.current.play() everywhere.
  // Requirement: the final value assigned to HTMLAudioElement.src must NEVER begin
  // with "data:" on iOS (WKWebView rejects data: audio -> NotSupportedError /
  // MediaError code 4, readyState 0, networkState 3). Immediately before playing
  // we (1) log the exact src prefix, and (2) if it is a data: URL, synchronously
  // convert it to a blob: object URL and wait for that before calling play().
  const safePlay = async (context: string): Promise<void> => {
    const audio = audioRef.current;
    if (!audio) return;
    let src = audio.currentSrc || audio.src || "";
    // Log the exact prefix so the on-device panel / console shows what we play.
    console.log(`[v0] safePlay(${context}) final src prefix: "${src.slice(0, 32)}"`);
    if (src.startsWith("data:")) {
      console.warn(`[v0] safePlay(${context}) BLOCKED data: URL — converting to blob: before play`);
      refreshAudioDiag(`converting data: (${context})`);
      const blobUrl = await toPlayableUrl(src); // fetch -> Blob -> object URL
      audio.src = blobUrl;
      audio.load();
      src = blobUrl;
      console.log(`[v0] safePlay(${context}) converted src prefix: "${src.slice(0, 32)}"`);
    }

    // The source bytes are only inspected when play() fails (see catch below).
    // Probing before every play downloaded whole cloud tracks first, delaying the
    // start of playback and pushing play() outside the user's tap on iOS.
    console.log(`[v0] safePlay(${context}) audio.currentSrc: "${(audio.currentSrc || "").slice(0, 48)}"`);
    console.log(`[v0] safePlay(${context}) readyState after load(): ${audio.readyState}`);
    console.log(`[v0] safePlay(${context}) networkState after load(): ${audio.networkState}`);
    console.log(`[v0] safePlay(${context}) audio.error (pre-play):`, audio.error?.code, audio.error?.message);

    // Attach ONE-SHOT lifecycle listeners for THIS load attempt so we can see, on
    // device, exactly how far decoding gets: loadedmetadata -> canplay ->
    // canplaythrough on success, or `error` (with the MediaError code) on failure.
    // Each fires at most once and cleans up the whole group to avoid leaks.
    const lifecycleEvents = ["loadedmetadata", "canplay", "canplaythrough", "error"] as const;
    const onLifecycle = (e: Event) => {
      if (e.type === "error") {
        const code = audio.error?.code ?? "?";
        const msg = audio.error?.message || "(no message)";
        console.log(`[v0] safePlay(${context}) LOAD error — MediaError code ${code}: ${msg}`);
        refreshAudioDiag(`load error code ${code}`, `MediaError ${code}: ${msg}`);
      } else {
        console.log(`[v0] safePlay(${context}) load event: ${e.type} (readyState ${audio.readyState})`);
        refreshAudioDiag(`load: ${e.type}`);
      }
      // canplaythrough or error is terminal for this attempt — tear down.
      if (e.type === "canplaythrough" || e.type === "error") {
        lifecycleEvents.forEach((ev) => audio.removeEventListener(ev, onLifecycle));
      }
    };
    lifecycleEvents.forEach((ev) => audio.addEventListener(ev, onLifecycle));
    // Safety net: remove listeners after 10s even if no terminal event fires.
    setTimeout(() => {
      lifecycleEvents.forEach((ev) => audio.removeEventListener(ev, onLifecycle));
    }, 10000);

    // Requirement: wait for the element to actually be ready to play (metadata
    // decoded) before calling play(), instead of racing play() against a source
    // that has not finished loading. We resolve as soon as readyState reaches
    // HAVE_CURRENT_DATA (>=2) or a canplay/loadedmetadata fires, with a bounded
    // timeout so we never hang if the media stalls. This runs shortly after the
    // user's tap; blob:/file: sources are local so readiness is near-instant.
    if (audio.readyState < 2) {
      await new Promise<void>((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          audio.removeEventListener("canplay", done);
          audio.removeEventListener("loadedmetadata", done);
          audio.removeEventListener("error", done);
          resolve();
        };
        audio.addEventListener("canplay", done, { once: true });
        audio.addEventListener("loadedmetadata", done, { once: true });
        audio.addEventListener("error", done, { once: true });
        setTimeout(done, 3000); // fail-safe: attempt play() regardless after 3s
      });
      console.log(`[v0] safePlay(${context}) readyState before play(): ${audio.readyState}`);
    }

    // Build/resume the Web Audio gain graph now, while we are still inside the
    // user's play gesture (iOS only allows AudioContext to start from a gesture).
    // Apply the current level immediately so the very first playback honors the
    // slider instead of defaulting to unity gain for a frame.
    const gain = ensureGainGraph();
    if (gain && audioCtxRef.current) {
      const normalized = Math.max(0, Math.min(1, volumeRef.current / 100));
      audio.volume = 1;
      gain.gain.setValueAtTime(isMutedRef.current ? 0 : normalized, audioCtxRef.current.currentTime);
    }
    // Unlock the shared beep context in the SAME gesture so countdown beeps are
    // audible later (iOS requires the context to start from a user gesture).
    unlockBeepAudio();

    try {
      await audio.play();
    } catch (playErr) {
      // Surface the MediaError that WKWebView attaches to the element — this is
      // the most useful signal (code 4 = MEDIA_ERR_SRC_NOT_SUPPORTED on iOS).
      const code = audio.error?.code ?? "?";
      const msg = audio.error?.message || "(no message)";
      console.log(`[v0] safePlay(${context}) audio.error (post-play): code ${code}: ${msg}`);
      // Requirement 4: when playback fails, dump the exact MIME + first 32 bytes
      // so we can verify the underlying file is a valid, recognizable audio file
      // (e.g. "49 44 33" = "ID3" for MP3, "...66 74 79 70" = "ftyp" for MP4/M4A).
      try {
        const bytesBlob: Blob = await fetch(src).then((r) => r.blob());
        setBlobDiag(bytesBlob.type || "(empty)", bytesBlob.size);
        const hex = await firstBytesHex(bytesBlob, 32);
        console.log(`[v0] safePlay(${context}) FAILED blob.type="${bytesBlob.type}" size=${bytesBlob.size}`);
        console.log(`[v0] safePlay(${context}) FAILED first 32 bytes: ${hex}`);
        refreshAudioDiag(`play failed code ${code}`, `type=${bytesBlob.type} bytes=${hex.slice(0, 23)}…`);
      } catch (dumpErr) {
        console.log(`[v0] safePlay(${context}) byte dump failed:`, dumpErr);
      }
      throw playErr;
    }
  };

  // Start a brand-new "current" track (manual selection, skip, hide-advance, and
  // auto-advance all use this). Starting a different track ALWAYS begins a fresh
  // back-to-back cycle, so we clear the "already repeated" flag here. This is the
  // core fix for back-to-back: the flag can no longer leak across tracks.
  const playTrackFresh = (track: Track, index: number) => {
    if (!track?.url) return;
    // Abandon any pending gap countdown: a fresh track is starting now, so a
    // leftover ticker/scheduled transition from a previous gap must never fire
    // afterwards. Safe as a no-op when this is called as the gap's own callback
    // (the gap has already fired by then). Covers skip-during-gap and manual play.
    invalidateGap("play-track-fresh");
    // A different track always begins a fresh back-to-back cycle.
    b2bRepeatedTrackIdRef.current = null;
    setBackToBackPlayed(false);
    setCurrentIndex(index);
    setCurrentTrack(track);
    loadAndPlay(track, true);
  };

  // End the session cleanly (used by skip-to-end and auto-advance end-of-playlist).
  const endSession = () => {
    invalidateGap("end-session");
    if (audioRef.current) audioRef.current.pause();
    setFinishedTracks(new Set(playlistRef.current.map((t) => t.id)));
    setIsPlaying(false);
    setSessionRunning(false);
    setPlaylistRound(1);
    b2bRepeatedTrackIdRef.current = null;
    setBackToBackPlayed(false);
    if (completionLatchRef.current.fire()) {
      setShowSessionFinished(true);
      trackEvent("Session Ended");
      trackEvent("session_completed");
    }
  };

  // Synchronous (no async before play()) so the iOS tap gesture is preserved.
  const togglePlayPause = async (track: Track) => {
    // Native locked-screen session active: route controls to the native engine
    // instead of the JS <audio> element. Same track toggles pause/resume; a
    // different track restarts the native queue from that track's index.
    if (nativeSessionRef.current.activeRef.current) {
      if (currentTrack?.id === track.id) {
        if (isPlaying) await nativeSessionRef.current.pause();
        else await nativeSessionRef.current.play();
      } else {
        const idx = playlistRef.current.findIndex((t) => t.id === track.id);
        await startNativeSessionIfPossible(idx >= 0 ? idx : 0);
      }
      return;
    }

    const audio = audioRef.current;
    if (!audio || !track || !track.url) return;

    const sameTrack = currentTrack?.id === track.id;
    // Verify against the URL we actually loaded (tracked in loadedUrlRef), not the
    // element's `.src` getter: state can drift from the loaded source (e.g. after
    // "Send to Session" sets currentTrack without loading audio), and on the iOS
    // Capacitor WKWebView `audio.src` is normalized so it won't string-match the
    // stored blob URL. loadedUrlRef is the reliable source of truth.
    const srcLoaded = !!audio.src && loadedUrlRef.current === track.url;
    // Real element state — not React `isPlaying`, which can drift on mobile.
    const actuallyPlaying = !audio.paused && !audio.ended;

    // Pause toggle: only when the exact track is loaded AND currently playing.
    if (sameTrack && srcLoaded && actuallyPlaying) {
      audio.pause();
      setIsPlaying(false);
      return;
    }

    // Resume the same, already-loaded track from its current position.
    if (sameTrack && srcLoaded && !actuallyPlaying) {
      try {
        await safePlay("togglePlayPause resume");
        console.log("[v0] audio play promise: success (togglePlayPause resume)");
        setIsPlaying(true);
        refreshAudioDiag("resume ok", "none");
      } catch (error) {
        const detail = `${(error as Error)?.name || "Error"}: ${(error as Error)?.message || String(error)}`;
        console.error("[v0] audio play promise: error (togglePlayPause resume):", detail);
        setIsPlaying(false);
        refreshAudioDiag("resume rejected", detail);
      }
      return;
    }

    // A different track (or one not yet loaded): start it fresh.
    const trackIndex = playlist.findIndex((t) => t.id === track.id);
    playTrackFresh(track, trackIndex >= 0 ? trackIndex : currentIndex);
  };

  // Spacebar to toggle play/pause
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Only trigger if spacebar and not typing in an input/textarea
      if (e.code === 'Space' && 
          !(e.target instanceof HTMLInputElement) && 
          !(e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        if (isGapPausedRef.current) {
          void toggleSession();
          return;
        }
        if (currentTrack) {
          if (isPlaying && audioRef.current) {
            audioRef.current.pause();
            setIsPlaying(false);
          } else if (audioRef.current && currentTrack.url) {
            safePlay("spacebar").then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
          }
        }
      }
    };
    
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentTrack, isPlaying]);


  // TEMPORARY: attach diagnostic listeners to the single persistent <audio>
  // element so the on-device debug panel reflects the element's real lifecycle
  // (loadedmetadata, canplay, play, pause, ended, error, stalled, abort).
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const events = [
      "loadedmetadata",
      "canplay",
      "play",
      "pause",
      "ended",
      "error",
      "stalled",
      "abort",
    ] as const;
    const handler = (e: Event) => {
      // For error events, also surface the MediaError detail.
      refreshAudioDiag(e.type);
    };
    events.forEach((ev) => audio.addEventListener(ev, handler));
    // Prime the panel with the current state on mount.
    refreshAudioDiag("mount");
    return () => {
      events.forEach((ev) => audio.removeEventListener(ev, handler));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // NATIVE PRE-WARM: as soon as a track becomes current, byte-sniff its File and
  // build the corrected blob URL in the background so the FIRST play tap can use
  // the cached, decodable source synchronously (inside the iOS tap gesture).
  useEffect(() => {
    if (!isNativePlatform()) return;
    if (!currentTrack?.file || !currentTrack.url) return;
    buildCorrectedPlayableUrl(currentTrack.file, currentTrack.url)
      .then((res) => {
        console.log(`[v0] pre-warm sniff: name="${res.filename}" ext=${res.ext} detected=${res.detectedFormat} orig="${res.originalMime}" corrected="${res.correctedMime}" size=${res.size} first16=${res.first16Hex}`);
        setFormatDiag(res);
      })
      .catch(() => { /* ignore; loadAndPlay will sniff on demand */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTrack?.id]);

  const handleUploadedTrackPlayPause = (track: Track) => {
    if (!audioRef.current || !track?.url) return;

    const audio = audioRef.current;
    const isSameTrack = currentTrack?.id === track.id;
    const actuallyPlaying = !audio.paused && !audio.ended;

    // Same track already playing -> pause.
    if (isSameTrack && actuallyPlaying) {
      audio.pause();
      setIsPlaying(false);
      return;
    }

    // Same track, loaded, paused -> resume from position (element already holds
    // a playable src, so play() works on both web and native).
    if (isSameTrack && loadedUrlRef.current === track.url && !!audio.src) {
      safePlay("uploaded resume")
        .then(() => setIsPlaying(true))
        .catch((error) => {
          console.error("[v0] resume failed:", error);
          setIsPlaying(false);
        });
      return;
    }

    // Different/unloaded track -> load fresh via the native-safe play path.
    setCurrentTrack(track);
    loadAndPlay(track, true);
  };

  const toggleSession = async () => {
    // JS-driven inter-track countdown: Play/Pause holds or resumes the countdown.
    // Without this, the "not playing" branch below called play() on the ENDED
    // element (restarting the finished track) while the countdown kept running.
    if (isGapPausedRef.current && !nativeSessionRef.current.activeRef.current) {
      toggleGapHold();
      return;
    }
    // Native locked-screen session path (iOS/Android shell). Native owns the
    // whole sequence, so Start begins a native session and the button toggles
    // native pause/resume thereafter.
    if (nativeSessionRef.current.available) {
      if (nativeSessionRef.current.activeRef.current) {
        if (isPlaying) {
          // Respect the same pause-warning flow as the JS path.
          if (showPauseWarningRef.current) setShowStopConfirm(true);
          else confirmPauseSession();
        } else {
          await nativeSessionRef.current.play();
          trackEvent("session_resumed");
        }
        return;
      }
      if (playlist.length > 0) {
        const firstVisibleIdx = findFirstPlayableIndex(playlist, hiddenTrackIds, trackPlayTargets, {}, backToBack);
        if (firstVisibleIdx < 0) {
          showToast("Include at least one track to start the session.");
          return;
        }
        setCyclePlays({});
        setPlaylistRound(1);
        setFinishedTracks(new Set());
        setIsGapPaused(false);
        setGapCountdown(0);
        setShowSessionFinished(false);
        completionLatchRef.current.reset(); setSessionRunning(true);
        const started = await startNativeSessionIfPossible(firstVisibleIdx);
        if (started) {
          trackEvent("session_started");
          return;
        }
        // Couldn't materialize any files - fall through to the JS <audio> path.
      }
    }

    if (!audioRef.current) return;

    // Use the real <audio> element as source of truth (React `isPlaying` can
    // drift on mobile WebViews where onPlay/onPause don't fire reliably).
    const actuallyPlaying = !audioRef.current.paused && !audioRef.current.ended;

    // If playing, show confirmation before pausing (only when the pause warning
    // is enabled; otherwise pause immediately).
    if (actuallyPlaying) {
      if (showPauseWarningRef.current) setShowStopConfirm(true);
      else confirmPauseSession();
      return;
    }

    // Check if all tracks are finished - need to restart fresh
    const allTracksFinished = finishedTracks.size === playlist.length && playlist.length > 0;

    // If paused with a current track loaded AND not all finished, resume.
    if (currentTrack && currentTrack.url && !allTracksFinished) {
      // Robust "is this track already loaded?" check: the element must have a src
      // AND the URL we actually loaded (tracked in a ref) must match the current
      // track. Using loadedUrlRef instead of `audio.src === url` avoids the iOS
      // WKWebView src-normalization mismatch that broke resume in the app.
      const srcLoaded =
        !!audioRef.current.src && loadedUrlRef.current === currentTrack.url;
      completionLatchRef.current.reset(); setSessionRunning(true);
      if (srcLoaded) {
        // Same track already loaded - resume from the current position.
        try {
          await safePlay("toggleSession resume");
          console.log("[v0] audio play promise: success (resume)");
          setIsPlaying(true);
          trackEvent("session_resumed");
          refreshAudioDiag("resume ok", "none");
        } catch (error) {
          const detail = `${(error as Error)?.name || "Error"}: ${(error as Error)?.message || String(error)}`;
          console.error("[v0] audio play promise: error (resume):", detail);
          setIsPlaying(false);
          refreshAudioDiag("resume rejected", detail);
        }
      } else {
        // Track changed while paused (e.g. after "Send to Session") - load it fresh.
        b2bRepeatedTrackIdRef.current = null;
        setBackToBackPlayed(false);
        loadAndPlay(currentTrack, true);
      }
      return;
    }

    // No track loaded yet OR all tracks finished - start from first visible track
    if (playlist.length > 0) {
      // Skip hidden tracks so a hidden track never becomes the starting "Now Playing"
      const firstVisibleIdx = findFirstPlayableIndex(playlist, hiddenTrackIds, trackPlayTargets, {}, backToBack);
      if (firstVisibleIdx < 0) {
        showToast("Include at least one track to start the session.");
        return;
      }
      const firstTrack = playlist[firstVisibleIdx];
      if (!firstTrack.url) return;
      // Reset session tracking (per-track plays restart; targets are kept)
      setCyclePlays({});
      setPlaylistRound(1);
      setFinishedTracks(new Set());
      setIsGapPaused(false);
      setGapCountdown(0);
      setShowSessionFinished(false);
      completionLatchRef.current.reset(); setSessionRunning(true);
      // playTrackFresh clears the back-to-back flag and starts the track.
      playTrackFresh(firstTrack, firstVisibleIdx);
      trackEvent("session_started");
    }
  };

  const confirmPauseSession = () => {
    if (nativeSessionRef.current.activeRef.current) {
      void nativeSessionRef.current.pause();
      setIsPlaying(false);
      setShowStopConfirm(false);
      trackEvent("session_paused");
      return;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      setIsPlaying(false);
      trackEvent("session_paused");
    }
    setShowStopConfirm(false);
  };

  const cancelPauseSession = () => {
    setShowStopConfirm(false);
  };

  const stopTrack = () => {
    if (!audioRef.current) return;

    audioRef.current.pause();
    audioRef.current.currentTime = 0;
    setIsPlaying(false);
  };

  const clearPlaylist = async () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current.src = "";
      loadedUrlRef.current = "";
    }

    setPlaylist([]);
    setUploadedTracks([]);
    setCurrentTrack(null);
    setCurrentIndex(0);
    setIsPlaying(false);
    setSessionQueue([]);
    setCurrentQueueIndex(0);
    setSessionRunning(false);
    setFinishedTracks(new Set());
    setPlaylistRound(1);
    setBackToBackPlayed(false);
    setIsGapPaused(false);
    setGapCountdown(0);
    setHiddenTrackIds(new Set());
    setTrackPlayTargets({});
    setCyclePlays({});
    setCurrentPlaylistName("Untitled Playlist");

    // Clear IndexedDB cache (playlists only)
    await clearCachedPlaylist();
  };

  // Stops the session and clears this cycle's per-track progress, keeping each
  // track's Plays target and Included state. Points at the first included track.
  const resetPlayCounts = () => {
    invalidateGap("reset-play-counts");
    if (nativeSessionRef.current.activeRef.current) void nativeSessionRef.current.stop();
    if (audioRef.current) {
      audioRef.current.pause();
      try { audioRef.current.currentTime = 0; } catch { /* ignore */ }
    }
    setCyclePlays({});
    setCompletionCounts({});
    setIsPlaying(false);
    setSessionRunning(false);
    setFinishedTracks(new Set());
    setPlaylistRound(1);
    setIsGapPaused(false);
    setGapCountdown(0);
    setShowSessionFinished(false);
    completionLatchRef.current.reset();
    b2bRepeatedTrackIdRef.current = null;
    setBackToBackPlayed(false);
    const first = findFirstPlayableIndex(playlist, hiddenTrackIds, trackPlayTargets, {}, backToBack);
    if (first >= 0) {
      const track = playlist[first];
      setCurrentIndex(first);
      setCurrentTrack(track);
      if (audioRef.current && track.url) {
        isTransitioningRef.current = true;
        preloadPausedSrc(track.url, track.file);
        isTransitioningRef.current = false;
      }
    }
  };

  const updateTrackPlayTarget = (trackId: string, value: number) => {
    setTrackPlayTargets((prev) => setTargetPlays(prev, trackId, value));
  };

  const toggleTrackIncluded = (trackId: string) => {
    if (hiddenTrackIds.has(trackId)) {
      setHiddenTrackIds((prev) => {
        const next = new Set(prev);
        next.delete(trackId);
        return next;
      });
    } else {
      hideTrackFromSession(trackId);
    }
  };


  const getTrackPlaysStatus = (track: Track, isActive: boolean) =>
    getTrackRowStatus({
      included: !hiddenTrackIds.has(track.id),
      isCurrent: isActive,
      hasAudio: Boolean(track.url),
      hasError: playbackErrorTrackId === track.id,
      completedPlays: getCompletedPlays(cyclePlays, track.id),
      effectiveTarget: getEffectiveTargetPlays(trackPlayTargets, track.id, backToBack),
    });

  const renderTrackPlaysControl = (track: Track, isActive: boolean, layout: "inline" | "stacked") => (
    <TrackPlaysControl
      trackTitle={track.title}
      target={getTargetPlays(trackPlayTargets, track.id)}
      included={!hiddenTrackIds.has(track.id)}
      status={getTrackPlaysStatus(track, isActive)}
      layout={layout}
      onChangeTarget={(value) => updateTrackPlayTarget(track.id, value)}
      onToggleIncluded={() => toggleTrackIncluded(track.id)}
    />
  );

  // Single source for every Up Next row (normal + full-screen queues), so both
  // read the same state and call the same handlers.
  const renderQueueRow = (
    track: Track,
    originalIndex: number,
    visibilityControl: "switch" | "button" = "switch",
  ) => {
    const isActiveTrack = currentTrack?.id === track.id;
    const isHidden = hiddenTrackIds.has(track.id);
    const isFinished = finishedTracks.has(track.id);
    const hasMoreRounds = !isFinished && originalIndex < currentIndex && playlistRound < playlistRepeats;
    const note = isHidden
      ? undefined
      : isActiveTrack && isGapPaused
        ? `Gap ${gapCountdown}s`
        : hasMoreRounds
          ? `Round ${playlistRound} of ${playlistRepeats}`
          : undefined;
    return (
      <QueueTrackRow
        key={track.id}
        id={track.id}
        order={originalIndex + 1}
        title={track.title}
        duration={formatDuration(track.durationSeconds)}
        status={getTrackPlaysStatus(track, isActiveTrack)}
        target={getTargetPlays(trackPlayTargets, track.id)}
        included={!isHidden}
        isCurrent={isActiveTrack}
        isPlaying={isActiveTrack && isPlaying}
        isFinished={isFinished}
        completionCount={completionCounts[track.id] || 0}
        orderColourClass={getQueueColour(originalIndex)}
        note={note}
        onSelect={() => {
          setCurrentIndex(originalIndex);
          togglePlayPause(track);
        }}
        onChangeTarget={(value) => updateTrackPlayTarget(track.id, value)}
        onToggleIncluded={() => toggleTrackIncluded(track.id)}
        visibilityControl={visibilityControl}
      />
    );
  };

  // Reset Session: clears progress only. Order, Plays targets and Included
  // choices stay exactly as the user set them.
  const resetPlaylist = () => {
    if (playlist.length === 0) return;
    resetPlayCounts();
  };

  // Restore defaults: original order, every track included, 1 play each.
  const restoreSessionDefaults = () => {
  if (playlist.length === 0) return;
  invalidateGap("restore-defaults");
  if (nativeSessionRef.current.activeRef.current) void nativeSessionRef.current.stop();
  setCyclePlays({});
  setCompletionCounts({});
  setTrackPlayTargets({});
  setShowSessionFinished(false);
  completionLatchRef.current.reset();
  b2bRepeatedTrackIdRef.current = null;
    
    // Use original order if available, otherwise reset current playlist state
    const orderToRestore = originalPlaylistOrder.length > 0 ? originalPlaylistOrder : playlist;
    
    // Stop current playback
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    
    // Reset playlist to original order (or current order if no original stored)
    setPlaylist([...orderToRestore]);
    setHiddenTrackIds(new Set());
    setCurrentIndex(0);
    setCurrentTrack(orderToRestore[0]);
    setIsPlaying(false);
    setSessionRunning(false);
    setFinishedTracks(new Set());
    setPlaylistRound(1);
    setBackToBackPlayed(false);
    setIsGapPaused(false);
    setGapCountdown(0);
    
    // Store as original if not already stored
    if (originalPlaylistOrder.length === 0) {
      setOriginalPlaylistOrder([...orderToRestore]);
    }
  };

  const addTrackToPlaylist = (track: Track) => {
    if (!track) return;
    
    const alreadyExists = playlist.some(
      (playlistTrack) => playlistTrack.id === track.id
    );

    if (alreadyExists) return;

    setPlaylist((current) => [...current, track]);
    trackEvent("Track Added");
  };

  const moveTrack = (fromIndex: number, toIndex: number) => {
    setPlaylist((tracks) => {
      const updated = [...tracks];
      const [moved] = updated.splice(fromIndex, 1);
      updated.splice(toIndex, 0, moved);
      return updated;
    });
  };

  // Touch-friendly reorder (used by the mobile/tablet up & down buttons).
  // HTML5 drag-and-drop doesn't fire on touch screens, so mobile reordering
  // moves a track by one slot using the same array-splice logic as the web
  // player's drag handler, and keeps currentIndex pointing at the playing track.
  const moveTrackByOne = (fromIndex: number, toIndex: number) => {
    setPlaylist((prev) => {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length
      ) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
    setCurrentIndex((idx) => {
      if (fromIndex === toIndex) return idx;
      if (fromIndex === idx) return toIndex;
      if (fromIndex < idx && toIndex >= idx) return idx - 1;
      if (fromIndex > idx && toIndex <= idx) return idx + 1;
      return idx;
    });
  };

  // Drag-and-drop reorder used by the shared SortableTrackList on both desktop
  // (mouse) and mobile/tablet (touch). Reorders by track id in the canonical
  // `playlist` array (so numbering + playback stay correct regardless of how the
  // list is displayed), keeps currentIndex on the playing track, and the
  // existing save effect persists the new order to IndexedDB automatically.
  const reorderPlaylistByIds = (activeId: string, overId: string) => {
    setPlaylist((prev) => {
      const fromIndex = prev.findIndex((t) => t.id === activeId);
      const toIndex = prev.findIndex((t) => t.id === overId);
      if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      setCurrentIndex((idx) => {
        if (fromIndex === idx) return toIndex;
        if (fromIndex < idx && toIndex >= idx) return idx - 1;
        if (fromIndex > idx && toIndex <= idx) return idx + 1;
        return idx;
      });
      return next;
    });
  };

  const hiddenCanMoveToBottom = canMoveHiddenToBottom(playlist, hiddenTrackIds);

  // Session queue only: the saved library playlist and its cloud order are untouched.
  // Per-track state (plays, targets, finished) is keyed by id, so only the
  // current pointer needs re-aiming at the same queue entry.
  const moveHiddenTracksToBottom = () => {
    const anchorId = currentTrack?.id ?? playlist[currentIndex]?.id;
    const next = moveHiddenToBottom(playlist, hiddenTrackIds);
    if (next === playlist) return;
    setPlaylist(next);
    if (anchorId) {
      const newIndex = next.findIndex((t) => t.id === anchorId);
      if (newIndex >= 0) setCurrentIndex(newIndex);
    }
  };

  // Hide track from current session only (does not affect saved playlist or cloud)
  const hideTrackFromSession = (trackId: string) => {
    const track = playlist.find(t => t.id === trackId);
    if (!track) return;
    
    // If this track is currently playing, stop playback. Hiding a track must
    // NOT auto-play the next track — we pause and move the "Now Playing" pointer
    // to the next visible track loaded but PAUSED, so the user decides when to
    // resume (previously this auto-advanced and played the next track).
    if (currentTrack?.id === trackId) {
      if (audioRef.current) {
        audioRef.current.pause();
      }
      setIsPlaying(false);

      // Find next visible track after current index (excluding the one being hidden)
      const currentIdx = playlist.findIndex(t => t.id === trackId);
      let nextVisibleIdx = -1;
      for (let i = currentIdx + 1; i < playlist.length; i++) {
        if (!hiddenTrackIds.has(playlist[i].id) && playlist[i].id !== trackId) {
          nextVisibleIdx = i;
          break;
        }
      }
      // If none after, wrap and look before the current index.
      if (nextVisibleIdx < 0) {
        for (let i = 0; i < currentIdx; i++) {
          if (!hiddenTrackIds.has(playlist[i].id) && playlist[i].id !== trackId) {
            nextVisibleIdx = i;
            break;
          }
        }
      }

      if (nextVisibleIdx >= 0) {
        // Point at the next visible track and pre-load it PAUSED (no autoplay).
        // Keeping audio.src + loadedUrlRef in sync with currentTrack means the
        // play button / spacebar will resume this exact track from its start.
        const nextTrack = playlist[nextVisibleIdx];
        setCurrentIndex(nextVisibleIdx);
        setCurrentTrack(nextTrack);
        b2bRepeatedTrackIdRef.current = null;
        setBackToBackPlayed(false);
        if (audioRef.current && nextTrack.url) {
          isTransitioningRef.current = true;
          preloadPausedSrc(nextTrack.url, nextTrack.file);
          isTransitioningRef.current = false;
        }
      } else {
        // No visible tracks left, stop session
        if (audioRef.current) audioRef.current.pause();
        setCurrentTrack(null);
        setSessionRunning(false);
      }
    }

    // Add to hidden set
    setHiddenTrackIds(prev => new Set([...prev, trackId]));
  };
  
  // Restore all hidden tracks for current session
  const restoreHiddenTracks = () => {
    setHiddenTrackIds(new Set());
  };

  const goToNextTrack = () => {
    if (playlist.length === 0) return;

    // Native session handles skip + gap/repeat logic itself.
    if (nativeSessionRef.current.activeRef.current) {
      void nativeSessionRef.current.next();
      return;
    }

    // Skipping forward always starts the next track fresh (playTrackFresh clears
    // the back-to-back flag), using the same queue rules as track end.
    // Next abandons the current track's remaining plays (no play is counted)
    // and skips tracks already complete this cycle.
    const { decision, cyclePlays: nextCyclePlays } = resolveSkipForward({
      playlist,
      currentIndex,
      hiddenTrackIds,
      playlistRound,
      playlistRepeats,
      backToBack,
      targets: trackPlayTargetsRef.current,
      cyclePlays: cyclePlaysRef.current,
    });
    if (decision.type === "noop") return;
    setCyclePlays(nextCyclePlays);
    if (decision.type === "play") {
      if (decision.nextRound !== playlistRound) setPlaylistRound(decision.nextRound);
      playTrackFresh(playlist[decision.index], decision.index);
      return;
    }
    endSession();
  };

  const goToPreviousTrack = () => {
    if (playlist.length === 0) return;

    // Native session handles previous/restart logic itself.
    if (nativeSessionRef.current.activeRef.current) {
      void nativeSessionRef.current.previous();
      return;
    }

    if (!audioRef.current) return;

    // Switching track during the inter-track countdown cancels it so the queued
    // next track can't start afterwards. A running countdown counts as playing;
    // a paused (held) countdown stays paused on the newly selected track.
    const wasCountingDown = isGapPausedRef.current && gapHeldRemainingMsRef.current == null;
    invalidateGap("skip-back");

    // Preserve the current playback state before changing track.
    // Only auto-play after skip-back if the player was already playing.
    const wasPlaying = isPlaying || wasCountingDown;

    // Early in a track: go to the previous visible track (fresh back-to-back
    // cycle). Otherwise restart the current one.
    const decision = decideSkipBack(
      { playlist, currentIndex, hiddenTrackIds },
      audioRef.current.currentTime,
    );
    if (decision.type === "previous") {
      const prevVisibleIdx = decision.index;
      const prevTrack = playlist[prevVisibleIdx];
      if (prevTrack) {
        b2bRepeatedTrackIdRef.current = null;
        setBackToBackPlayed(false);
        // Returning to a track gives it a fresh set of plays this cycle.
        setCyclePlays(clearCompletedPlays(cyclePlaysRef.current, prevTrack.id));
        setCurrentIndex(prevVisibleIdx);
        setCurrentTrack(prevTrack);
        if (wasPlaying) {
          loadAndPlay(prevTrack, true);
        } else {
          // Load the track but stay paused at the start. preloadPausedSrc keeps
          // the source natively-playable (converting any legacy data: URL first).
          isTransitioningRef.current = true;
          preloadPausedSrc(prevTrack.url, prevTrack.file);
          isTransitioningRef.current = false;
          setIsPlaying(false);
        }
      }
    } else {
      // Otherwise, restart the current track from the beginning.
      try { audioRef.current.currentTime = 0; } catch { /* ignore */ }
      b2bRepeatedTrackIdRef.current = null;
      setBackToBackPlayed(false);
      if (wasPlaying) {
        safePlay("restart current").then(() => {
          setIsPlaying(true);
        }).catch((err) => {
          console.error('Autoplay failed:', err);
          setIsPlaying(false);
        });
      } else {
        setIsPlaying(false);
      }
    }
  };

  // Refs to hold latest values for the audio ended handler (avoids stale closures)
  const backToBackRef = useRef(backToBack);
  backToBackRef.current = backToBack;
  const backToBackPlayedRef = useRef(backToBackPlayed);
  backToBackPlayedRef.current = backToBackPlayed;
  const gapSecondsRef = useRef(gapSeconds);
  gapSecondsRef.current = gapSeconds;
  const playlistRepeatsRef = useRef(playlistRepeats);
  playlistRepeatsRef.current = playlistRepeats;
  const playlistRoundRef = useRef(playlistRound);
  playlistRoundRef.current = playlistRound;
  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;
  const playlistRef = useRef(playlist);
  playlistRef.current = playlist;

  // Per-track count of COMPLETED routines this session — i.e. how many times each
  // track has been played all the way through to its natural end. Keyed by track
  // id and kept in memory for the session (resets on reload, matching "in a
  // session"). Skipping or restarting a track does NOT increment it; only a full
  // play to the end does (see handleTrackEnded for web and the native onPosition
  // near-end detector below).
  const [completionCounts, setCompletionCounts] = useState<Record<string, number>>({});
  const markTrackCompleted = useCallback((trackId?: string | null) => {
    if (!trackId) return;
    setCompletionCounts((prev) => ({ ...prev, [trackId]: (prev[trackId] || 0) + 1 }));
    // Both engines call this before recording the play into cyclePlays, so the
    // ref still holds the pre-play count here.
    if (playReachesTarget(trackPlayTargetsRef.current, cyclePlaysRef.current, trackId, backToBackRef.current)) {
      trackEvent("track_target_completed", {
        target_plays: getEffectiveTargetPlays(trackPlayTargetsRef.current, trackId, backToBackRef.current),
      });
    }
  }, []);
  // Guards the native completion detector so each full play is counted once.
  const nativeTrackCompletedRef = useRef(false);

  // Native locked-screen sequencer (iOS/Android Capacitor shell only). On web and
  // the desktop wrapper `nativeSession.available` is false and this is fully inert,
  // so the existing JS <audio> + setInterval sequencer below stays in control.
  // When active, NATIVE owns sequencing (advancing tracks, gap timing, countdown
  // beeps) and keeps running while the device is LOCKED; these callbacks only
  // mirror native events back into React state so the UI matches what's playing.
  // Latest shared view state, read by the native mirror below so every native
  // event goes through the same pure reducer (lib/playback/sequencer).
  const playbackViewRef = useRef<PlaybackViewState>({
    currentIndex,
    currentTrackId: null,
    isPlaying,
    currentTime,
    duration: trackDuration,
    isGapPaused,
    gapCountdown,
    sessionFinished: false,
  });
  playbackViewRef.current = {
    currentIndex,
    currentTrackId: playlist[currentIndex]?.id ?? null,
    isPlaying,
    currentTime,
    duration: trackDuration,
    isGapPaused,
    gapCountdown,
    sessionFinished: completionLatchRef.current.fired,
  };
  const mirrorNativeEvent = (event: NativeSessionEvent) => {
    const prev = playbackViewRef.current;
    const next = applyNativeEvent(prev, event);
    playbackViewRef.current = next;
    if (next.currentIndex !== prev.currentIndex || event.type === "trackChanged") {
      setCurrentIndex(next.currentIndex);
      const t = playlistRef.current[next.currentIndex];
      if (t) setCurrentTrack(t);
    }
    if (next.currentTime !== prev.currentTime) setCurrentTime(next.currentTime);
    if (next.duration !== prev.duration) setTrackDuration(next.duration);
    if (next.isPlaying !== prev.isPlaying) setIsPlaying(next.isPlaying);
    if (next.isGapPaused !== prev.isGapPaused) setIsGapPaused(next.isGapPaused);
    if (next.gapCountdown !== prev.gapCountdown) setGapCountdown(next.gapCountdown);
    if (next.sessionFinished && !prev.sessionFinished && completionLatchRef.current.fire()) {
      setShowSessionFinished(true);
      trackEvent("session_completed");
    }
  };

  const nativeSession = useNativeSession({
    onTrackChanged: ({ index: nativeIndex, duration }) => {
      const index = nativeQueueIndexesRef.current[nativeIndex] ?? nativeIndex;
      const lastNative = lastNativeQueueIndexRef.current;
      if (nativeIndex < lastNative) {
        // Wrapping from the end to the start is a new round (progress resets);
        // any other step back is Previous (the destination starts fresh).
        const isNewRound = nativeIndex === 0 && lastNative === nativeQueueIndexesRef.current.length - 1;
        const id = playlistRef.current[index]?.id;
        setCyclePlays(isNewRound || !id ? {} : clearCompletedPlays(cyclePlaysRef.current, id));
      }
      lastNativeQueueIndexRef.current = nativeIndex;
      mirrorNativeEvent({
        type: "trackChanged",
        index,
        duration,
        trackId: playlistRef.current[index]?.id ?? null,
      });
      // New track started - arm the completion detector for it.
      nativeTrackCompletedRef.current = false;
      trackTrackPlayStarted();
    },
    onGapStarted: ({ seconds }) => {
      mirrorNativeEvent({ type: "gapStarted", seconds });
      // The gap begins after a track finishes; re-arm for the upcoming track (also
      // covers back-to-back replays of the same track between gaps).
      nativeTrackCompletedRef.current = false;
    },
    onGapTick: (remaining) => mirrorNativeEvent({ type: "gapTick", remaining }),
    onGapEnded: () => mirrorNativeEvent({ type: "gapEnded" }),
    onPosition: ({ currentTime, duration }) => {
      mirrorNativeEvent({ type: "position", currentTime, duration });
      // Completion detection for the NATIVE sequencer. Counts one full play when
      // playback reaches the track's natural end. A skip advances (onTrackChanged)
      // before reaching the end, so it never false-counts. Re-arm if position
      // drops back to the start (a restart/replay of the same track).
      if (currentTime < 1 && nativeTrackCompletedRef.current) {
        nativeTrackCompletedRef.current = false;
      }
      if (duration > 0 && currentTime >= duration - 1 && !nativeTrackCompletedRef.current) {
        nativeTrackCompletedRef.current = true;
        const completedId = playlistRef.current[currentIndexRef.current]?.id;
        markTrackCompleted(completedId);
        if (completedId) setCyclePlays(recordCompletedPlay(cyclePlaysRef.current, completedId));
        trackEvent("track_play_completed");
      }
    },
    onPlayStateChanged: (playing) => mirrorNativeEvent({ type: "playState", playing }),
    onSessionFinished: (reason) => mirrorNativeEvent({ type: "sessionFinished", reason }),
    onError: (message) => console.log("[v0] native audio error:", message),
  });
  const nativeSessionRef = useRef(nativeSession);
  nativeSessionRef.current = nativeSession;

  // Start a native locked-screen session from the CURRENT playlist, beginning at
  // `startIndex`. Returns true if native took over (caller then skips the JS path),
  // false on web/desktop or if no track files could be materialized. Reads live
  // values (settings/volume) at call time, so it is intentionally not memoized.
  const startNativeSessionIfPossible = async (startIndex: number): Promise<boolean> => {
    if (!nativeSessionRef.current.available) return false;
    // One native entry per play (entries share the same file — nothing is
    // duplicated). Plays settings apply from the start of the native session.
    const { entries, playlistIndexes } = expandForNativeQueue(
      playlistRef.current,
      hiddenTrackIdsRef.current,
      trackPlayTargetsRef.current,
    );
    const keep = entries.map((t) => !!t.file);
    const tracks = entries
      .filter((_, i) => keep[i])
      .map((t) => ({ id: t.id, title: t.title, fileName: t.fileName, file: t.file }));
    nativeQueueIndexesRef.current = playlistIndexes.filter((_, i) => keep[i]);
    if (tracks.length === 0) return false;
    const nativeStart = Math.max(0, nativeQueueIndexesRef.current.findIndex((p) => p >= startIndex));
    lastNativeQueueIndexRef.current = nativeStart;
    return nativeSessionRef.current.start(tracks, nativeStart, {
      gapSeconds,
      repeats: playlistRepeats,
      backToBack,
      countdownBeeps: countdownSoundRef.current,
      countdownSeconds: countdownSecondsRef.current,
      volume: Math.max(0, Math.min(1, volume / 100)),
    });
  };

  // Seek helper shared by every progress-bar scrub handler. Routes to the native
  // engine when a native session is active, otherwise to the JS <audio> element.
  const seekToSeconds = (seconds: number) => {
    const clamped = Math.max(0, Math.min(seconds, trackDuration || 0));
    if (nativeSessionRef.current.activeRef.current) {
      void nativeSessionRef.current.seek(clamped);
      setCurrentTime(clamped);
      return;
    }
    if (audioRef.current) {
      audioRef.current.currentTime = clamped;
      setCurrentTime(clamped);
    }
  };
  // Tracks an in-progress drag on the shared mobile waveform so pointermove only
  // seeks while the finger/mouse is actually down. Purely additive to the existing
  // tap-to-seek; a plain tap is just pointerdown+pointerup with no movement.
  const waveformScrubbingRef = useRef(false);
  const hiddenTrackIdsRef = useRef(hiddenTrackIds);
  hiddenTrackIdsRef.current = hiddenTrackIds;
  // Keeps the "Autoplay Next Track" setting readable inside the onEnded handler
  // (which reads refs, not closures). When false, playback stops when a track ends
  // instead of auto-advancing to the next routine.
  const autoplayNextRef = useRef(true);
  // Countdown settings read by the gap-ticker effect (defined before `settings`),
  // so they must be refs. showCountdownRef gates the audible countdown beeps;
  // countdownSecondsRef sets how many final gap seconds beep as a "get ready" cue.
  const showCountdownRef = useRef(true);
  const countdownSecondsRef = useRef(3);
  // Selected countdown beep style, read inside playBeep (which runs from refs, not
  // closures). Kept in sync with settings.beepSound below.
  const beepSoundRef = useRef<BeepSoundId>(DEFAULT_BEEP_SOUND);
  // Countdown SOUND on/off. Deliberately SEPARATE from showCountdown (the visual
  // toggle): when this is false the beeps are silenced but the on-screen countdown
  // and the next-track transition still run exactly as before. Kept in sync with
  // settings.countdownSound below.
  const countdownSoundRef = useRef(true);
  // Pause-warning on/off, read by toggleSession (defined before `settings`, and
  // captured by long-lived listeners), so it must be a ref to never go stale.
  const showPauseWarningRef = useRef(true);
  // Pending preview beep timers, so a newly-started preview can cancel the one
  // in progress (only one preview may play at a time — spec §3).
  const previewTimersRef = useRef<number[]>([]);
  // Authoritative back-to-back tracker: holds the id of the track that has ALREADY
  // played its back-to-back repeat. This is keyed by the actually-playing track id
  // (read at the moment the track ends), so the decision can never desync the way a
  // separate boolean flag could. null = nothing has consumed its repeat yet.
  const b2bRepeatedTrackIdRef = useRef<string | null>(null);

  // Real-time progress / duration tracking. Bound via JSX props on the single
  // shared <audio> element, so every view (main, fullscreen, mobile, coach) reads
  // the same currentTime / trackDuration state.
  // Opportunistically lock in a reliable, finite duration whenever the element
  // exposes one. Uploaded blob audio often reports duration as Infinity/NaN at
  // `loadedmetadata`, but the browser resolves it shortly after via
  // `durationchange` / during playback (`timeupdate`). We capture it from any of
  // those events. IMPORTANT: we must NOT seek the element to force duration here,
  // because seeking a playing element past its end fires a spurious `ended` event
  // that would consume the back-to-back repeat slot.
  const captureDuration = () => {
    const audio = audioRef.current;
    if (!audio) return;
    const d = audio.duration;
    if (Number.isFinite(d) && d > 0) {
      setTrackDuration((prev) => (prev !== d ? d : prev));
    }
  };

  const handleAudioTimeUpdate = () => {
    const audio = audioRef.current;
    if (!audio) return;
    setCurrentTime(audio.currentTime);
    captureDuration();
    // Self-heal `isPlaying` from the real element. On mobile WebViews the
    // onPlay event is unreliable, so timeupdate (which only fires while the
    // audio is actually progressing) is a dependable signal that we ARE playing.
    // This keeps the Pause/Resume button label correct.
    if (!isPlaying && !audio.paused && !isTransitioningRef.current) {
      setIsPlaying(true);
    }
  };

  const handleAudioLoadedMetadata = () => captureDuration();
  const handleAudioDurationChange = () => captureDuration();
  // Keep the shared isPlaying state in lockstep with the element's real state so
  // every view shows the correct play/pause status (and manual pauses stick).
  const handleAudioPlay = () => {
    setIsPlaying(true);
    setPlaybackErrorTrackId(null);
    trackEvent("Track Played");
    // A play event near position 0 is a fresh track start; later ones are resumes.
    const audio = audioRef.current;
    if (audio && audio.currentTime < 0.5) {
      playEndGuardRef.current.arm();
      trackTrackPlayStarted();
    }
  };
  const handleAudioPause = () => {
    const audio = audioRef.current;
    if (!audio) return;
    // Ignore transient pause events fired while we programmatically swap the source
    // or while the user scrubs the progress bar - these are not real "user paused".
    if (isTransitioningRef.current || audio.seeking) return;
    setIsPlaying(false);
  };

  // Auto-advance engine. Defined in component scope and bound directly to the
  // <audio> element via the onEnded JSX prop, so it is ALWAYS attached to the
  // live audio DOM node (no addEventListener/ref timing or remount fragility).
  // Reads latest values from refs to avoid stale closures.
  const handleTrackEnded = () => {
    // When the native session is driving playback, the JS <audio> element is not
    // the source of truth — native handles end-of-track advance, gaps and repeats.
    if (nativeSessionRef.current.activeRef.current) return;

    const audio = audioRef.current;
    if (!audio) return;
    // One natural end per started play: a re-render, view switch or WebView
    // double-fire must never count a play twice or start a second gap.
    if (!playEndGuardRef.current.consume()) return;

    trackEvent("track_play_completed");
    console.log("[v0] TRACK ENDED index=", currentIndexRef.current, "gapSeconds=", gapSecondsRef.current);

    const _backToBack = backToBackRef.current;
    const _backToBackPlayed = backToBackPlayedRef.current;
    const _gapSeconds = gapSecondsRef.current;
    const _playlistRepeats = playlistRepeatsRef.current;
    const _playlistRound = playlistRoundRef.current;
    const _currentIndex = currentIndexRef.current;
    const _playlist = playlistRef.current;
    const _hiddenTrackIds = hiddenTrackIdsRef.current;

    // Count a COMPLETED routine. This handler fires only when a track reaches its
    // natural end (skips call skip handlers, restarts seek to 0 — neither triggers
    // this), so every call represents exactly one full play. Back-to-back replays
    // end naturally too, so a track played fully N times counts N completions.
    markTrackCompleted(_playlist[_currentIndex]?.id);

    // Runs `playFn` now, or after the inter-track gap countdown when a gap is set.
    const playAfterGap = (playFn: () => void, upcomingTitle: string, upcomingId: string) => {
      setNextUpTitle(upcomingTitle);
      setNextUpTrackId(upcomingId);
      if (_gapSeconds > 0) {
        // Begin ONE new gap countdown. A fresh id supersedes any previous gap's
        // still-pending timers/callbacks, and the fired guard is armed for this gap.
        const gapId = ++gapIdCounterRef.current;
        activeGapIdRef.current = gapId;
        nextTrackFiredRef.current = false;
        gapHeldRemainingMsRef.current = null;
        setIsGapHeld(false);
        setIsPlaying(false);
        setIsGapPaused(true);
        setGapCountdown(_gapSeconds);
        lastBeepedCountdown.current = -1; // Reset beep tracking for new countdown
        lastDisplayedCountdownRef.current = -1;
        gapCallbackRef.current = playFn;
        // Anchor the gap to a real wall-clock instant. The ticker + resume
        // reconciler both derive the remaining time from this, so a suspended
        // timer can never make the next track start late.
        nextTrackStartAtRef.current = Date.now() + _gapSeconds * 1000;
        // Pre-schedule the 3-2-1 beeps on the audio clock (fires even if iPad
        // freezes JS timers during the gap). Single shared beep path.
        scheduleCountdownBeeps(_gapSeconds);
        // Schedule each VISIBLE number (5,4,3,2,1) as its own one-shot timeout from
        // this same gap start. Independent of the beep/transition engine.
        scheduleVisibleCountdown(gapId, _gapSeconds);
        console.log(
          "[v0] BEGIN GAP gapSeconds=", _gapSeconds,
          "GAP ID=", gapId,
          "GAP ENDS AT=", nextTrackStartAtRef.current,
          "upcoming=", upcomingTitle,
        );
      } else {
        // No gap: the next track starts immediately through the single authorised
        // path, tagged so its source is visible in the logs.
        const gapId = ++gapIdCounterRef.current;
        activeGapIdRef.current = gapId;
        nextTrackFiredRef.current = false;
        gapCallbackRef.current = playFn;
        fireNextTrack("no-gap-immediate", gapId);
      }
    };

    // 1) Back-to-back: replay the SAME track once before advancing. The decision is
    //    keyed by the actually-playing track id, so it can't desync. If this track
    //    hasn't consumed its repeat yet, replay it and mark it consumed; when the
    //    repeat ends we'll fall through to the advance path below.
    //    1b) Autoplay OFF holds after the routine. 2) Advance to the next visible
    //    track, 3) repeat a round, or finish. Rules live in lib/playback/sequencer
    //    so skip-forward and track-end always agree on the queue.
    //    Per-track "Plays" (x Back-to-Back) decide the replay: the track repeats
    //    until it has played its target, then is complete for this cycle.
    const { decision, cyclePlays: nextCyclePlays } = resolveTrackEnd({
      playlist: _playlist,
      currentIndex: _currentIndex,
      hiddenTrackIds: _hiddenTrackIds,
      playlistRound: _playlistRound,
      playlistRepeats: _playlistRepeats,
      backToBack: _backToBack,
      autoplayNext: autoplayNextRef.current,
      targets: trackPlayTargetsRef.current,
      cyclePlays: cyclePlaysRef.current,
    });
    setCyclePlays(nextCyclePlays);

    if (decision.type === "replay") {
      const endedTrack = _playlist[decision.index];
      b2bRepeatedTrackIdRef.current = endedTrack.id;
      setBackToBackPlayed(true); // keep UI ("Up Next") state in sync
      playAfterGap(
        () => loadAndPlay(endedTrack, true),
        endedTrack.title || "",
        endedTrack.id || "",
      );
      return;
    }

    if (decision.type === "hold") {
      // Session stays "running" so Resume/Skip still work.
      setIsPlaying(false);
      setIsGapPaused(false);
      setGapCountdown(0);
      return;
    }

    if (decision.type === "play") {
      const nextTrack = _playlist[decision.index];
      const nextIdx = decision.index;
      if (decision.nextRound !== _playlistRound) setPlaylistRound(decision.nextRound);
      playAfterGap(
        () => playTrackFresh(nextTrack, nextIdx),
        nextTrack?.title || "",
        nextTrack?.id || "",
      );
      return;
    }

    endSession();
  };

  // Detect (once) whether writing element.volume actually takes effect. We set a
  // sentinel value and read it back synchronously: platforms that honor it (desktop,
  // Android) report the new value; iOS/iPadOS keep it pinned at 1. Result is cached.
  const isElementVolumeWritable = useCallback(() => {
    if (volumeWritableRef.current !== null) return volumeWritableRef.current;
    const audio = audioRef.current;
    if (!audio) return true; // assume writable until we have an element to test
    let writable = true;
    try {
      const prev = audio.volume;
      audio.volume = 0.123;
      writable = Math.abs(audio.volume - 0.123) < 0.02;
      audio.volume = prev;
    } catch {
      writable = false;
    }
    volumeWritableRef.current = writable;
    console.log(`[v0] element.volume writable: ${writable}`);
    return writable;
  }, []);

  // Lazily build (or reuse) the Web Audio graph: <audio> -> GainNode -> speakers.
  // ONLY used on platforms where element.volume is ineffective (iOS), because
  // routing through createMediaElementSource breaks Bluetooth/AirPlay output.
  // Must be invoked from a user gesture (the play tap) so iOS lets the context run.
  // Safe to call repeatedly; createMediaElementSource is guarded to run only once.
  const ensureGainGraph = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return null;
    // Bluetooth-safe path: if the element honors volume, never touch Web Audio.
    if (isElementVolumeWritable()) return null;
    try {
      if (!audioCtxRef.current) {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return null;
        audioCtxRef.current = new Ctx();
      }
      const ctx = audioCtxRef.current;
      if (!mediaSourceRef.current) {
        mediaSourceRef.current = ctx.createMediaElementSource(audio);
        gainNodeRef.current = ctx.createGain();
        mediaSourceRef.current.connect(gainNodeRef.current);
        gainNodeRef.current.connect(ctx.destination);
      }
      if (ctx.state === "suspended") void ctx.resume();
      return gainNodeRef.current;
    } catch (err) {
      // If the graph can't be built (e.g. unsupported), fall back to element.volume.
      console.log("[v0] ensureGainGraph failed, falling back to element.volume", err);
      return null;
    }
  }, [isElementVolumeWritable]);

  // Sync volume + mute to the actual output. Runs on volume/mute change and on the
  // lifecycle transitions where the level must be re-asserted (track change, play,
  // fullscreen enter/exit). The GainNode is the reliable cross-platform control
  // (iOS ignores element.volume); when the graph exists we drive gain and pin
  // element.volume to 1 to avoid double attenuation. `muted` still uses the element
  // flag (honored everywhere). Falls back to element.volume if no graph yet.
  useEffect(() => {
    const normalized = Math.max(0, Math.min(1, volume / 100));
    // Native session: drive the native player's volume (its AVAudioPlayer owns
    // output). Still fall through to also set the element so state stays coherent.
    if (nativeSessionRef.current.activeRef.current) {
      void nativeSessionRef.current.setVolume(isMuted ? 0 : normalized);
    }
    const audio = audioRef.current;
    if (!audio) return;
    const gain = gainNodeRef.current;
    if (gain && audioCtxRef.current) {
      audio.volume = 1;
      gain.gain.setTargetAtTime(isMuted ? 0 : normalized, audioCtxRef.current.currentTime, 0.01);
    } else {
      audio.volume = isMuted ? 0 : normalized;
    }
    audio.muted = isMuted || normalized === 0;
  }, [volume, isMuted, currentTrack?.id, isPlaying, isFullscreen, showFullscreenMobilePlayer]);

  // Distinctive beep sound for countdown - loud and noticeable
  const lastBeepedCountdown = useRef<number>(-1);

  // Return the AudioContext to synthesize beeps on. PREFER the live playback
  // context (audioCtxRef) when it exists: on iOS a second AudioContext is often
  // left suspended/silent while the media-playback context is the active one, so
  // reusing that proven-running context is the most reliable way to make beeps
  // audible on the mobile web player. Fall back to a dedicated context (created
  // once) when playback hasn't built its graph yet (e.g. previewing in settings).
  const getBeepCtx = useCallback((): AudioContext | null => {
    try {
      if (audioCtxRef.current) {
        const pc = audioCtxRef.current;
        if (pc.state === "suspended") void pc.resume();
        return pc;
      }
      if (!beepCtxRef.current) {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return null;
        beepCtxRef.current = new Ctx();
      }
      const ctx = beepCtxRef.current;
      if (ctx.state === "suspended") void ctx.resume();
      return ctx;
    } catch {
      return null;
    }
  }, []);

  // Unlock the beep context from a user gesture (called in safePlay AND from a
  // one-time global gesture listener below). On mobile Safari (iPhone/iPad web),
  // calling ctx.resume() alone is NOT enough to make a context audible — the
  // context only truly transitions to "running" if an actual source node is
  // started during the gesture. So we play a 1-sample SILENT buffer here. Because
  // the countdown beeps fire later (without a gesture), this gesture-time unlock
  // is what makes them audible on the mobile web player.
  const beepUnlockedRef = useRef(false);
  const silentUnlockedRef = useRef(false);
  const unlockBeepAudio = useCallback(() => {
    // Unlock the silent keepalive <audio> element within this gesture so iOS
    // permits it to auto-play later during the gap (see silentKeepAliveRef).
    if (!silentUnlockedRef.current && silentKeepAliveRef.current) {
      try {
        const el = silentKeepAliveRef.current;
        const p = el.play();
        if (p && typeof p.then === "function") {
          p.then(() => {
            el.pause();
            el.currentTime = 0;
          }).catch(() => {});
        }
        silentUnlockedRef.current = true;
      } catch {
        /* ignore */
      }
    }
    const ctx = getBeepCtx();
    if (!ctx) return;
    if (ctx.state === "suspended") void ctx.resume();
    // Kickstart with a silent buffer once — this is the piece mobile Safari needs.
    if (!beepUnlockedRef.current) {
      try {
        const buffer = ctx.createBuffer(1, 1, 22050);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.start(0);
        beepUnlockedRef.current = true;
      } catch {
        // ignore — resume() above is still applied
      }
    }
  }, [getBeepCtx]);

  // Safety net: unlock the beep context on the FIRST user interaction anywhere in
  // the app, regardless of which play control the mobile web player uses. iOS
  // requires the unlock to happen inside a real gesture; this guarantees it even
  // if a particular play path doesn't route through safePlay.
  useEffect(() => {
    const handler = () => {
      unlockBeepAudio();
      if (beepUnlockedRef.current) {
        window.removeEventListener("touchend", handler);
        window.removeEventListener("pointerdown", handler);
        window.removeEventListener("click", handler);
      }
    };
    window.addEventListener("touchend", handler, { passive: true });
    window.addEventListener("pointerdown", handler, { passive: true });
    window.addEventListener("click", handler);
    return () => {
      window.removeEventListener("touchend", handler);
      window.removeEventListener("pointerdown", handler);
      window.removeEventListener("click", handler);
    };
  }, [unlockBeepAudio]);

  // Master gain for all countdown beeps, kept at the same level as the track
  // volume (and silenced when muted) so beeps match the music's loudness. One
  // node per context; scheduled beeps follow live volume changes mid-gap.
  const beepMasterRef = useRef<{ ctx: AudioContext; gain: GainNode } | null>(null);
  const trackVolumeGain = () =>
    isMutedRef.current ? 0 : Math.max(0, Math.min(1, volumeRef.current / 100));
  const getBeepOutput = useCallback((ctx: AudioContext): AudioNode => {
    const existing = beepMasterRef.current;
    if (existing && existing.ctx === ctx) return existing.gain;
    const gain = ctx.createGain();
    gain.gain.value = trackVolumeGain();
    gain.connect(ctx.destination);
    beepMasterRef.current = { ctx, gain };
    return gain;
  }, []);
  useEffect(() => {
    const master = beepMasterRef.current;
    if (!master) return;
    const level = isMuted ? 0 : Math.max(0, Math.min(1, volume / 100));
    master.gain.gain.setTargetAtTime(level, master.ctx.currentTime, 0.015);
  }, [volume, isMuted]);

  // Core Web Audio beep generator, parameterized by style so all three share the
  // same envelope/scheduling code. `frequency` is the base pitch chosen by the
  // countdown (660/880/1100 for 3/2/1); each style reinterprets it with its own
  // timbre. Reuses the single shared beep context (never allocates per beep).
  const emitBeep = useCallback(
    (
      style: BeepSoundId,
      frequency: number,
      duration: number,
      isFinalBeep: boolean,
      // Absolute AudioContext time (seconds) to start the beep. When provided, the
      // beep is scheduled on the audio thread at that exact instant — immune to JS
      // timer/rAF throttling (this is what lets the iPad countdown beeps fire even
      // while Safari has frozen JS timers during the silent gap). When omitted, the
      // beep plays "now" with a small resume lookahead (used for live/preview beeps).
      whenSec?: number,
      // Optional sink to collect the created oscillators so a scheduled beep can be
      // cancelled (e.g. the user skips/pauses mid-gap).
      collect?: OscillatorNode[],
    ) => {
      try {
        const ctx = getBeepCtx();
        if (!ctx) return;
        if (ctx.state === "suspended") void ctx.resume();
        // Small scheduling lookahead. On mobile Safari (iPhone/iPad web) a context
        // that was just resumed drops oscillators scheduled at the exact current
        // time, so previews and the first countdown beep were silent. Starting ~60ms
        // in the future lands after the resume settles and is imperceptible.
        const now = whenSec != null ? whenSec : ctx.currentTime + 0.06;
        const output = getBeepOutput(ctx);
        // Re-assert the live track level on the bus at emit time, in case a
        // volume/mute change landed before the sync effect ran.
        const master = beepMasterRef.current;
        if (master && master.ctx === ctx) {
          master.gain.gain.setTargetAtTime(trackVolumeGain(), ctx.currentTime, 0.015);
        }

        // Helper: one oscillator + gain envelope, started at `now + offsetMs`.
        const tone = (
          type: OscillatorType,
          freq: number,
          peak: number,
          lenMs: number,
          offsetMs = 0,
        ) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.connect(gain);
          gain.connect(output);
          osc.type = type;
          osc.frequency.value = freq;
          const start = now + offsetMs / 1000;
          const end = start + lenMs / 1000;
          gain.gain.setValueAtTime(0.0001, start);
          gain.gain.exponentialRampToValueAtTime(peak * BEEP_BASE_GAIN, start + 0.008);
          gain.gain.exponentialRampToValueAtTime(0.0001, end);
          osc.start(start);
          osc.stop(end + 0.02);
          if (collect) collect.push(osc);
        };

        if (style === "digital") {
          // Digital Beep: clean modern electronic tone ��� a pure sine with a subtle
          // triangle edge, short and unobtrusive for coaching. Same `len` timing as
          // Classic's non-final beeps so only the timbre differs.
          const len = isFinalBeep ? duration * 1.5 : duration;
          tone("sine", frequency, isFinalBeep ? 0.62 : 0.44, len);
          tone("triangle", frequency, isFinalBeep ? 0.2 : 0.14, len);
          if (isFinalBeep) tone("sine", frequency * 2, 0.3, len);
        } else if (style === "competition") {
          // Competition Beep: sharper warning tone using a sawtooth for bite,
          // pitched slightly higher than Classic. Uses the IDENTICAL `len` formula
          // as Classic so the duration matches exactly — only pitch/timbre differ.
          const len = isFinalBeep ? duration * 1.5 : duration;
          tone("sawtooth", frequency * 1.2, isFinalBeep ? 0.6 : 0.44, len);
          tone("square", frequency * 1.2, isFinalBeep ? 0.3 : 0.2, len);
          if (isFinalBeep) tone("sawtooth", frequency * 2.4, 0.3, len);
        } else {
          // "classic" (default) ��� the restored original EQHO beep: square
          // fundamental + sine fifth harmonic, loud and bright to cut through
          // music, with an octave ping on the final beep. This branch also serves
          // as the FALLBACK (§8) for any unrecognized style id.
          const len = isFinalBeep ? duration * 1.5 : duration;
          tone("square", frequency, isFinalBeep ? 0.7 : 0.5, len);
          tone("sine", frequency * 1.5, isFinalBeep ? 0.4 : 0.25, len);
          if (isFinalBeep) tone("sine", frequency * 2, 0.3, len);
        }
      } catch (e) {
        // Audio context not supported
      }
    },
    [getBeepCtx, getBeepOutput],
  );

  // Live countdown beep — reads the user's selected style from the ref so the
  // gap ticker doesn't need to depend on settings state.
  const playBeep = useCallback(
    (frequency: number = 880, duration: number = 100, isFinalBeep: boolean = false) => {
      emitBeep(beepSoundRef.current, frequency, duration, isFinalBeep);
    },
    [emitBeep],
  );

  // Oscillators for the currently-scheduled countdown beeps, so they can be
  // cancelled if the gap is aborted (skip/pause/next).
  const scheduledBeepsRef = useRef<OscillatorNode[]>([]);
  const cancelScheduledBeeps = useCallback(() => {
    scheduledBeepsRef.current.forEach((osc) => {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        /* already stopped */
      }
    });
    scheduledBeepsRef.current = [];
  }, []);

  // Pre-schedule the entire "get ready" beep sequence on the AudioContext CLOCK the
  // moment a gap starts. Each beep's start time is an absolute audio-thread time, so
  // the beeps fire at exactly the right second EVEN IF iPad/iOS Safari has frozen
  // the JS timers/rAF during the silent gap (the root cause of the iPad countdown
  // only beeping once). This is the single shared beep path for every surface — the
  // per-tick beep was removed from evaluateGap so there is never a double beep.
  //   gap = N seconds, countdown = C seconds  ->  beep at elapsed (N-k) for k=C..1
  //   frequencies match the visual: 3->660, 2->880, 1->1100 (final), none on 4/5.
  const scheduleCountdownBeeps = useCallback(
    (gapSeconds: number) => {
      cancelScheduledBeeps();
      if (!countdownSoundRef.current) return; // sound toggle off
      const c = countdownSecondsRef.current;
      if (!c || c < 1 || gapSeconds < 1) return;
      const ctx = getBeepCtx();
      if (!ctx) return;
      if (ctx.state === "suspended") void ctx.resume();
      const anchor = ctx.currentTime + 0.06; // "now" == full gap remaining
      const style = beepSoundRef.current;
      const collect: OscillatorNode[] = [];
      // floor() keeps integer gaps identical and, when resuming a held countdown
      // with a fractional remainder, skips beeps whose moment has already passed.
      const last = Math.min(c, Math.floor(gapSeconds));
      // Exactly `last` beep EVENTS (e.g. 3 -> counts 3,2,1). Each event may emit more
      // than one oscillator (some styles are chords/double-tones), so oscillator
      // count > event count is expected and NOT a duplicate-beep bug.
      let beepEvents = 0;
      for (let k = last; k >= 1; k--) {
        const whenSec = anchor + (gapSeconds - k); // elapsed seconds when k remain
        const freq = k === 1 ? 1100 : k === 2 ? 880 : 660;
        emitBeep(style, freq, 200, k === 1, whenSec, collect);
        beepEvents++;
        console.log("[v0] COUNTDOWN BEEP scheduled for count", k, "at +", (gapSeconds - k), "s");
      }
      scheduledBeepsRef.current = collect;
      console.log(
        "[v0] scheduleCountdownBeeps: gap=", gapSeconds,
        "countdown=", c,
        "beepEvents=", beepEvents,
        "oscillators=", collect.length,
        "ctxState=", ctx.state,
      );
    },
    [cancelScheduledBeeps, emitBeep, getBeepCtx],
  );

  // Start a SILENT, looping Web Audio source that runs for the whole gap. Its only
  // job is to keep the audio pipeline "active" so iPad/iOS Safari does not suspend
  // JS timers while the <audio> element is paused between tracks (which otherwise
  // froze the countdown ticker). Gain is 0 so it is completely inaudible, and it
  // reuses the shared context (the live media graph on iPad) so it counts as the
  // page producing audio. No-op if already running or Web Audio is unavailable.
  const startGapKeepAlive = useCallback(() => {
    // Media-element keepalive (primary, most reliable on iPad Safari): play the
    // silent loop for the whole gap so WebKit keeps JS timers running.
    const silent = silentKeepAliveRef.current;
    if (silent) {
      try {
        silent.currentTime = 0;
        const p = silent.play();
        if (p && typeof p.catch === "function") p.catch(() => {});
      } catch {
        /* ignore — Web Audio keepalive below is the fallback */
      }
    }
    if (gapKeepAliveRef.current) return;
    try {
      const ctx = getBeepCtx();
      if (!ctx) return;
      if (ctx.state === "suspended") void ctx.resume();
      const buffer = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * 0.5)), ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      const gain = ctx.createGain();
      // ~-100 dB: inaudible to humans but a genuine non-zero output, so iOS treats
      // the context as actively producing audio and keeps JS timers running.
      gain.gain.value = 0.00001;
      src.connect(gain);
      gain.connect(ctx.destination);
      src.start(0);
      gapKeepAliveRef.current = { ctx, src, gain };
    } catch {
      // ignore — the timestamp ticker + resume reconciler are still the safety net
    }
  }, [getBeepCtx]);

  const stopGapKeepAlive = useCallback(() => {
    // Stop the silent media-element loop first.
    const silent = silentKeepAliveRef.current;
    if (silent) {
      try {
        silent.pause();
        silent.currentTime = 0;
      } catch {
        /* ignore */
      }
    }
    const ka = gapKeepAliveRef.current;
    if (!ka) return;
    gapKeepAliveRef.current = null;
    try {
      ka.src.stop();
    } catch {
      /* already stopped */
    }
    try {
      ka.src.disconnect();
      ka.gain.disconnect();
    } catch {
      /* ignore */
    }
  }, []);

  // Settings preview: plays a short representative 3-2-1 of the given style so the
  // user can compare sounds before choosing. Uses the same generator as the live
  // countdown, so what they hear is exactly what plays during a session. Does NOT
  // touch music playback. Only one preview may play at a time (§3): starting a new
  // preview cancels any still-scheduled tones from the previous one.
  const previewBeepSound = useCallback(
    (style: BeepSoundId) => {
      // The preview tap IS a user gesture — unlock the audio context here so the
      // very first preview is audible on the mobile/iPad web player (iOS requires
      // the unlock to happen inside a gesture).
      unlockBeepAudio();
      // Cancel any in-progress preview first.
      previewTimersRef.current.forEach((id) => window.clearTimeout(id));
      previewTimersRef.current = [];
      // Exactly matches the live countdown: same 3-2-1 frequencies AND the same
      // real-time pacing (one beep per second, not sped up), so the preview sounds
      // identical to what plays during an actual gap.
      emitBeep(style, 660, 200, false);
      previewTimersRef.current.push(window.setTimeout(() => emitBeep(style, 880, 200, false), 1000));
      previewTimersRef.current.push(window.setTimeout(() => emitBeep(style, 1100, 200, true), 2000));
    },
    [emitBeep, unlockBeepAudio],
  );

  // Abandon any in-progress gap so a stale ticker/timer/scheduled callback can never
  // start a track after the user has moved on (skip, manual play, stop) or the
  // component unmounts. Bumps the gap id (superseding old callbacks) and marks the
  // transition as already fired so a late fireNextTrack for the old gap is a no-op.
  // Cancel every pending visible-number timeout. Called whenever a gap ends or is
  // abandoned (new gap, skip, session end, transition, unmount). Safe to call when
  // the list is already empty. Does NOT touch beeps or the transition.
  const clearVisualCountdownTimers = useCallback(() => {
    for (const id of visualCountdownTimeoutsRef.current) clearTimeout(id);
    visualCountdownTimeoutsRef.current = [];
  }, []);

  // Schedule the FULL visible countdown sequence for one gap, from a single fixed
  // start time, as independent one-shot timeouts:
  //   gapSeconds=5 -> publish 5 @0ms, 4 @1000ms, 3 @2000ms, 2 @3000ms, 1 @4000ms.
  // Each callback verifies it still belongs to the active gap (gapId) and that the
  // next track hasn't already fired, then publishes to the SHARED gapCountdown state
  // that every surface (normal iPad view AND Coach Mode) renders. It never schedules
  // beeps, starts the next track, or clears the number early — clearing happens only
  // via the existing gap-complete transition (fireNextTrack) or invalidateGap.
  const scheduleVisibleCountdown = useCallback(
    (gapId: number, gapSeconds: number) => {
      clearVisualCountdownTimers();
      for (let elapsed = 0; elapsed < gapSeconds; elapsed += 1) {
        const value = gapSeconds - elapsed;
        const delay = elapsed * 1000;
        console.log("[v0] VISUAL COUNTDOWN SCHEDULED value=", value, "delay=", delay);
        const id = setTimeout(() => {
          if (activeGapIdRef.current !== gapId) return; // superseded gap
          if (nextTrackFiredRef.current) return; // already transitioned
          lastDisplayedCountdownRef.current = value;
          setGapCountdown(value);
          console.log("[v0] VISUAL COUNTDOWN FIRED value=", value, "gapId=", gapId, "elapsed=", elapsed);
        }, delay);
        visualCountdownTimeoutsRef.current.push(id);
      }
    },
    [clearVisualCountdownTimers],
  );

  const invalidateGap = useCallback(
    (source: string) => {
      // Only meaningful if a gap/transition is actually pending. In the normal
      // completed-gap flow fireNextTrack has already nulled these, so this is a
      // no-op there — it only acts when a gap is abandoned mid-countdown.
      if (gapCallbackRef.current == null && nextTrackStartAtRef.current == null) return;
      gapIdCounterRef.current += 1;
      activeGapIdRef.current = gapIdCounterRef.current;
      nextTrackFiredRef.current = true; // no auto-transition should fire for the old gap
      gapCallbackRef.current = null;
      nextTrackStartAtRef.current = null;
      gapHeldRemainingMsRef.current = null;
      lastBeepedCountdown.current = -1;
      lastDisplayedCountdownRef.current = -1;
      cancelScheduledBeeps();
      clearVisualCountdownTimers();
      // Tear down the gap UI so the countdown overlay can't stay stuck on screen.
      setGapCountdown(0);
      setIsGapHeld(false);
      setIsGapPaused(false);
      console.log("[v0] GAP INVALIDATED source=", source, "newGapId=", activeGapIdRef.current);
    },
    [cancelScheduledBeeps, clearVisualCountdownTimers],
  );

  // The SINGLE authorised path that starts the next track. It runs at most once per
  // gap: `nextTrackFiredRef` blocks a second call, and the `gapId` check rejects a
  // callback left over from a superseded gap (stale rAF/timeout, skip, new gap).
  const fireNextTrack = useCallback(
    (source: string, gapId?: number) => {
      if (nextTrackFiredRef.current) {
        console.log("[v0] NEXT TRACK BLOCKED AS DUPLICATE source=", source, "gapId=", gapId, "(already fired)");
        return;
      }
      if (gapId != null && gapId !== activeGapIdRef.current) {
        console.log(
          "[v0] NEXT TRACK BLOCKED AS DUPLICATE source=", source,
          "gapId=", gapId, "activeGapId=", activeGapIdRef.current, "(stale gap)",
        );
        return;
      }
      nextTrackFiredRef.current = true;
      const cb = gapCallbackRef.current;
      gapCallbackRef.current = null;
      nextTrackStartAtRef.current = null;
      gapHeldRemainingMsRef.current = null;
      lastBeepedCountdown.current = -1;
      lastDisplayedCountdownRef.current = -1;
      cancelScheduledBeeps();
      clearVisualCountdownTimers();
      setGapCountdown(0);
      setIsGapHeld(false);
      setIsGapPaused(false);
      console.log("[v0] NEXT TRACK FIRED source=", source, "gapId=", gapId, cb ? "(cb present)" : "(no cb)");
      if (cb) cb();
    },
    [cancelScheduledBeeps, clearVisualCountdownTimers],
  );

  // Play/Pause during the inter-track countdown. The track has already ended, so
  // there is no audio to pause — the countdown itself is what must stop. Hold:
  // capture the exact remaining time, clear the deadline (which freezes the ticker,
  // reconcilers and resume handlers) and cancel pending number timeouts and beeps.
  // Resume: re-anchor the deadline from the remaining time and reschedule only the
  // numbers/beeps still ahead. The gap id is unchanged, so the single-fire guard
  // still starts the next track exactly once.
  const toggleGapHold = () => {
    if (!isGapPausedRef.current || nextTrackFiredRef.current) return;
    const gapId = activeGapIdRef.current;
    const heldMs = gapHeldRemainingMsRef.current;

    if (heldMs == null) {
      const startAt = nextTrackStartAtRef.current;
      if (startAt == null) return;
      const remainingMs = holdRemainingMs(startAt, Date.now());
      gapHeldRemainingMsRef.current = remainingMs;
      nextTrackStartAtRef.current = null;
      cancelScheduledBeeps();
      clearVisualCountdownTimers();
      const shown = heldDisplayValue(remainingMs);
      lastDisplayedCountdownRef.current = shown;
      setGapCountdown(shown);
      setIsGapHeld(true);
      return;
    }

    gapHeldRemainingMsRef.current = null;
    nextTrackStartAtRef.current = resumeDeadline(heldMs, Date.now());
    scheduleCountdownBeeps(heldMs / 1000);
    clearVisualCountdownTimers();
    for (const { value, delayMs } of remainingVisibleSteps(heldMs)) {
      const id = setTimeout(() => {
        if (activeGapIdRef.current !== gapId) return;
        if (nextTrackFiredRef.current) return;
        if (gapHeldRemainingMsRef.current != null) return;
        lastDisplayedCountdownRef.current = value;
        setGapCountdown(value);
      }, delayMs);
      visualCountdownTimeoutsRef.current.push(id);
    }
    setIsGapHeld(false);
  };

  // Evaluate the timestamp-anchored gap against the WALL CLOCK (Date.now()):
  //  - if the target start time has passed, start the next track now;
  //  - otherwise update the displayed countdown and play the due beep, skipping
  //    any beep whose real-time moment already elapsed (e.g. while backgrounded)
  //    so a missed beep is never replayed late.
  // Returns true if the next track was started.
  // `expectedGapId` is the id of the gap the calling ticker was started for. If the
  // active gap id has moved on (a new gap, a skip, an invalidation), this ticker is
  // stale — stop it WITHOUT starting a track.
  const evaluateGap = useCallback(
    (expectedGapId: number): boolean => {
      if (!isGapPausedRef.current) return false;
      if (expectedGapId !== activeGapIdRef.current) return true; // stale ticker: stop, do not fire
      const startAt = nextTrackStartAtRef.current;
      if (startAt == null) return false;
      const remainingMs = startAt - Date.now();
      if (remainingMs <= 0) {
        console.log("[v0] COUNTDOWN COMPLETE gapId=", expectedGapId);
        fireNextTrack("gap-complete", expectedGapId);
        return true;
      }
      const remaining = Math.ceil(remainingMs / 1000);
      if (lastDisplayedCountdownRef.current !== remaining) {
        lastDisplayedCountdownRef.current = remaining;
        console.log("[v0] COUNTDOWN DISPLAY", remaining);
      }
      setGapCountdown((prev) => (prev !== remaining ? remaining : prev));
      // NOTE: beeps are NOT played here. They are pre-scheduled on the AudioContext
      // clock at gap start (scheduleCountdownBeeps) so they fire at the correct second
      // even when iPad/iOS Safari has throttled the JS timers/rAF that drive this
      // visual tick. This function only advances the DISPLAYED number and, when the
      // wall clock is up, starts the next track.
      return false;
    },
    [fireNextTrack],
  );

  // Gap countdown ticker - TIMESTAMP based (not a per-second decrement). Every
  // frame/poll it reads the wall clock, so it always shows the correct remaining
  // time and fires each "get ready" beep at its true second.
  //
  // iPad/iOS Safari THROTTLES setTimeout/setInterval to ~1s (or pauses them) when
  // it decides the page is "idle" — which happens during the silent inter-track
  // gap because the music <audio> element is paused. That throttling is what made
  // the iPad countdown freeze on its first number, beep once, then jump straight
  // to the next track. requestAnimationFrame is NOT subject to that idle
  // throttling while the tab is visible/foreground (it is tied to the compositor),
  // so we drive the ticker with rAF as the PRIMARY loop. A setTimeout backstop
  // still runs so a backgrounded/hidden tab (where rAF pauses) keeps reconciling,
  // and the silent keepalive keeps the audio pipeline warm. This is the SAME
  // shared engine for every surface — no separate iPad timer or countdown path.
  useEffect(() => {
    if (!isGapPaused || isGapHeld) return;
    // The gap this ticker instance belongs to. If a new gap starts (or the gap is
    // invalidated), evaluateGap(gapId) sees the id has changed and stops without
    // firing — the core defense against the countdown/next-track race.
    const gapId = activeGapIdRef.current;
    startGapKeepAlive();
    let rafId = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;

    // Primary: animation-frame loop (throttle-proof on a foreground iPad tab).
    const loop = () => {
      if (stopped) return;
      if (evaluateGap(gapId)) return; // next track started or stale gap - stop ticking
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);

    // Backstop: covers backgrounded/hidden tabs where rAF is paused.
    const backstop = () => {
      if (stopped) return;
      if (evaluateGap(gapId)) return;
      timer = setTimeout(backstop, 250);
    };
    timer = setTimeout(backstop, 250);

    return () => {
      stopped = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (timer) clearTimeout(timer);
      stopGapKeepAlive();
      // Any gap exit (normal transition, skip, pause, reset, stop) flips isGapPaused
      // false and runs this cleanup — cancel any not-yet-played scheduled beeps so an
      // aborted gap can never fire stray beeps into the next track.
      cancelScheduledBeeps();
    };
  }, [isGapPaused, isGapHeld, evaluateGap, startGapKeepAlive, stopGapKeepAlive, cancelScheduledBeeps]);

  // ── DISPLAY RECONCILIATION (fallback only — NOT the 1-second driver) ────���──────
  // The normal 5->4->3->2->1 display is driven by the individual one-shot timeouts
  // scheduled in scheduleVisibleCountdown at gap start. Those give a reliable
  // foreground sequence. This effect only RE-SYNCS the number after Safari has
  // paused JS execution — tab hidden, viewport change, device lock, app switch —
  // which can delay a pending timeout. On visibilitychange / pageshow / focus it
  // recomputes the correct value from the fixed deadline and publishes it, so the
  // display snaps to the right number instead of showing a stale one. It never
  // restarts the sequence and never starts the next track (the existing completion
  // guard owns that).
  useEffect(() => {
    if (!isGapPaused) return;
    const gapId = activeGapIdRef.current;
    const reconcile = () => {
      if (gapId !== activeGapIdRef.current) return; // superseded gap
      if (nextTrackFiredRef.current) return; // already transitioned
      const startAt = nextTrackStartAtRef.current;
      if (startAt == null) return;
      const remaining = Math.max(0, Math.ceil((startAt - Date.now()) / 1000));
      if (remaining > 0 && lastDisplayedCountdownRef.current !== remaining) {
        lastDisplayedCountdownRef.current = remaining;
        setGapCountdown(remaining);
        console.log("[v0] VISUAL COUNTDOWN RECONCILED value=", remaining);
      }
    };
    document.addEventListener("visibilitychange", reconcile);
    window.addEventListener("pageshow", reconcile);
    window.addEventListener("focus", reconcile);
    return () => {
      document.removeEventListener("visibilitychange", reconcile);
      window.removeEventListener("pageshow", reconcile);
      window.removeEventListener("focus", reconcile);
    };
  }, [isGapPaused]);

  // Safety: cancel any pending visible-number timeouts if the player unmounts
  // mid-gap so stale callbacks can never fire against a torn-down tree.
  useEffect(() => {
    return () => clearVisualCountdownTimers();
  }, [clearVisualCountdownTimers]);

  // Capacitor app-lifecycle reconciliation. iOS suspends/throttles JS timers while
  // the app is backgrounded or the phone is locked, which would otherwise leave a
  // stale countdown and fire delayed beeps on reopen. On RESUME we immediately
  // reconcile from the wall clock: start the next track now if its time already
  // passed (no late beeps), or resync the displayed countdown. On BACKGROUND we do
  // nothing except preserve the timestamp. A single listener is maintained.
  useEffect(() => {
    if (!isNativePlatform()) return;
    let removeListener: (() => void) | undefined;
    let cancelled = false;
    import("@capacitor/app")
      .then(({ App }) => {
        if (cancelled) return;
        App.addListener("appStateChange", ({ isActive }) => {
          if (isActive && isGapPausedRef.current) {
            evaluateGap(activeGapIdRef.current);
          }
        }).then((handle) => {
          if (cancelled) handle.remove();
          else removeListener = () => handle.remove();
        });
      })
      .catch(() => {
        /* @capacitor/app not available (e.g. web) - timers alone are fine there */
      });
    return () => {
      cancelled = true;
      removeListener?.();
    };
  }, [evaluateGap]);

  const [toastMessage, setToastMessage] = useState("");

  const showToast = (message: string) => {
    setToastMessage(message);
    setTimeout(() => setToastMessage(""), 2500);
  };

  const createPlaylist = () => {
    if (!newPlaylistName.trim()) return;

    setSavedPlaylists((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        name: newPlaylistName.trim(),
        tracks: [],
      },
    ]);
    trackEvent("playlist_created");

    setNewPlaylistName("");
    setShowPlaylistModal(false);
  };

  const [settings, setSettings] = useState<PlayerSettings<BeepSoundId>>(() => createDefaultSettings(DEFAULT_BEEP_SOUND));

  // Keep the playback-engine refs in sync with the live settings every render.
  autoplayNextRef.current = settings.autoplayNext;
  showCountdownRef.current = settings.showCountdown;
  countdownSecondsRef.current = settings.countdownSeconds;
  beepSoundRef.current = settings.beepSound;
  countdownSoundRef.current = settings.countdownSound;
  showPauseWarningRef.current = settings.showPauseWarning;

  // Desktop and mobile settings share one state object and one storage key.
  // Older per-feature keys (warnings, countdown sound) are migrated on load.
  const settingsLoadedRef = useRef(false);
  useEffect(() => {
    try {
      const stored = loadStoredSettings(localStorage, BEEP_SOUNDS.map((b) => b.id));
      setSettings((s) => ({ ...s, ...stored }));
      // No session is running on mount, so saved defaults seed the player.
      if (typeof stored.gapSeconds === "number") setGapSeconds(stored.gapSeconds);
      if (typeof stored.playlistRepeats === "number") setPlaylistRepeats(stored.playlistRepeats);
      if (typeof stored.backToBack === "boolean") setBackToBack(stored.backToBack);
      if (typeof stored.defaultVolume === "number") setVolume(stored.defaultVolume);
    } catch {
      // ignore unavailable storage
    } finally {
      settingsLoadedRef.current = true;
    }
  }, []);
  useEffect(() => {
    if (!settingsLoadedRef.current) return;
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage write failures (private mode, quota)
    }
  }, [settings]);

  const updateSetting = (key: string, value: any) => {
    setSettings((current) => ({
      ...current,
      [key]: value,
    }));
    // While a session runs, defaults are saved for the next session only, so
    // the current session's gap, repeats, mode and volume are never reset.
    if (!shouldApplyDefaultToLiveState(key as SettingKey, sessionRunning)) return;
    if (key === "gapSeconds") setGapSeconds(value);
    if (key === "playlistRepeats") setPlaylistRepeats(value);
    if (key === "backToBack") setBackToBack(value);
    if (key === "defaultVolume") setVolume(value);
  };

  // When a session ends, the session controls go back to the saved defaults.
  const prevSessionRunningRef = useRef(sessionRunning);
  useEffect(() => {
    const wasRunning = prevSessionRunningRef.current;
    prevSessionRunningRef.current = sessionRunning;
    if (!wasRunning || sessionRunning) return;
    setGapSeconds(settings.gapSeconds);
    setPlaylistRepeats(settings.playlistRepeats);
    setBackToBack(settings.backToBack);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionRunning]);

  // Handler for pause button with warning check
  const handlePauseClick = () => {
    const audio = audioRef.current;
    // Source of truth is the REAL <audio> element, not React state. On mobile
    // WebViews (notably iOS WKWebView) the onPlay/onPause DOM events don't fire
    // reliably, so `isPlaying` state can drift out of sync with actual playback.
    // Relying on stale `isPlaying` made a tap take the wrong branch (reloading a
    // track instead of pausing it), which looked like "the button does nothing".
    const actuallyPlaying = !!audio && !audio.paused && !audio.ended;
    console.log("[v0] PLAY/PAUSE BUTTON TAPPED", {
      isPlaying,
      actuallyPlaying,
      isGapPaused,
      audioPaused: audio?.paused ?? null,
      readyState: audio?.readyState ?? -1,
      hasCurrentTrack: !!currentTrackRef.current,
    });
    if (isGapPaused) {
      // During an inter-track gap, defer to the session toggle (handles the gap).
      toggleSession();
      return;
    }
    if (actuallyPlaying) {
      if (settings.showPauseWarning) {
        // Warning enabled — ask for confirmation before pausing.
        setShowPauseConfirm(true);
      } else {
        // Warning disabled — pause immediately. We must NOT fall through to
        // toggleSession() here, because toggleSession shows its own
        // showStopConfirm dialog whenever isPlaying, which made the pause
        // warning still appear even when this setting was turned off.
        audio!.pause();
        setIsPlaying(false);
      }
    } else {
      toggleSession();
    }
  };

  // Handler for skip back button with warning check
  const handleSkipBackClick = () => {
    // The warning should reflect what the user PERCEIVES as playing. On mobile
    // WebViews onPlay/onPause can drift in either direction, so treat playback
    // as active if EITHER the React state (drives the play/pause icon) OR the
    // real <audio> element reports playing. This guarantees the warning shows
    // whenever the user sees a track playing.
    const audio = audioRef.current;
    const perceivedPlaying = isPlaying || (!!audio && !audio.paused && !audio.ended);
    if (perceivedPlaying && !isGapPaused && settings.showSkipWarning) {
      setShowSkipBackConfirm(true);
    } else {
      goToPreviousTrack();
    }
  };

  // Handler for skip forward button with warning check
  const handleSkipForwardClick = () => {
    const audio = audioRef.current;
    const perceivedPlaying = isPlaying || (!!audio && !audio.paused && !audio.ended);
    if (perceivedPlaying && !isGapPaused && settings.showSkipWarning) {
      setShowSkipForwardConfirm(true);
    } else {
      goToNextTrack();
    }
  };

  // Current-session controls. These change only the running session, never the saved defaults.
  const updateGapSeconds = (newValue: number | ((prev: number) => number)) => {
    setGapSeconds((prev) => {
      const val = typeof newValue === "function" ? newValue(prev) : newValue;
      return val;
    });
  };

  const updatePlaylistRepeats = (newValue: number | ((prev: number) => number)) => {
    setPlaylistRepeats((prev) => {
      const val = typeof newValue === "function" ? newValue(prev) : newValue;
      return val;
    });
  };

  const updateBackToBack = (newValue: boolean | ((prev: boolean) => boolean)) => {
    // Compute the next value from the live ref (no nested setState, which is impure
    // and can fail to commit). backToBackRef is kept current on every render.
    const val =
      typeof newValue === "function" ? newValue(backToBackRef.current) : newValue;
    setBackToBack(val);
    // Turning back-to-back ON lets the currently playing track still earn its
    // repeat, so clear the consumed marker (and the UI flag) for it.
    if (val) {
      b2bRepeatedTrackIdRef.current = null;
      setBackToBackPlayed(false);
    }
  };

  const [sessionQueue, setSessionQueue] = useState<QueueItem[]>([]);
  const [currentQueueIndex, setCurrentQueueIndex] = useState(0);
  const [remainingSessionSeconds, setRemainingSessionSeconds] = useState(0);
  const [currentTrackProgress, setCurrentTrackProgress] = useState(0);

  const handleDragStart = (index: number) => {
    setDraggedTrackIndex(index);
  };

  const handleDragOver = (event: React.DragEvent) => {
    event.preventDefault();
  };

  const handleDrop = (dropIndex: number) => {
    if (draggedTrackIndex === null || draggedTrackIndex === dropIndex) return;

    setPlaylist((currentPlaylist) => {
      const updatedPlaylist = [...currentPlaylist];
      const [movedTrack] = updatedPlaylist.splice(draggedTrackIndex, 1);

      updatedPlaylist.splice(dropIndex, 0, movedTrack);

      return updatedPlaylist;
    });

    setDraggedTrackIndex(null);
  };

  // Helper to parse "MM:SS" duration string to seconds
  const parseDuration = (dur: string): number => {
    const parts = dur.split(":");
    if (parts.length === 2) {
      return parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
    }
    return 0;
  };

  // Calculate uploaded track total in seconds
  const uploadedTrackTotalSeconds = playlist.reduce((total, track) => {
  return total + track.durationSeconds;
  }, 0);
  
  // Calculate total session time based on VISIBLE tracks only (excludes hidden)
  const visibleTrackTotalSeconds = visibleRoutineSeconds;
  
  const totalSessionSeconds =
  visibleTrackTotalSeconds * playlistRepeats * (backToBack ? 2 : 1) +
  Math.max(0, visiblePlaysPerRound * playlistRepeats * (backToBack ? 2 : 1) - 1) *
  gapSeconds;

  // Determine the title of the track that will actually play next.
  // This mirrors the logic in the audio "ended" handler so the "Up Next"
  // display always matches what will truly play:
  //  1. Back-to-Back on + repeat not played yet  -> SAME current track
  //  2. There is another visible track ahead      -> that next track
  //  3. End of playlist but more rounds remain     -> first visible track
  //  4. End of playlist, no rounds remain          -> "End of Playlist"
  const getNextTrackTitle = () => {
    // During a gap, use the title captured when the gap was scheduled.
    // This is the source of truth for what plays next (handles back-to-back).
    if (isGapPaused && nextUpTitle) {
      return nextUpTitle;
    }

    if (!currentTrack) {
      return visiblePlaylist[0]?.title || "End of Playlist";
    }

    // 1. Back-to-back: the same track plays again next
    if (backToBack && !backToBackPlayed) {
      return currentTrack.title;
    }

    const currentVisibleIdx = visiblePlaylist.findIndex(
      (t) => t.id === currentTrack.id
    );

    // 2. Another track ahead in the current pass
    const nextTrack = visiblePlaylist[currentVisibleIdx + 1];
    if (nextTrack) {
      return nextTrack.title;
    }

    // 3. End of playlist - wrap to first track if more rounds remain
    if (playlistRound < playlistRepeats) {
      return visiblePlaylist[0]?.title || "End of Playlist";
    }

    // 4. End of session
    return "End of Playlist";
  };
  
  const decreaseRepeats = () => {
    setPlaylistRepeats((prev) => Math.max(1, prev - 1));
  };

  const increaseRepeats = () => {
    setPlaylistRepeats((prev) => Math.min(99, prev + 1));
  };

  const goToNextQueueItem = () => {
    setCurrentQueueIndex((prev) => {
      const nextIndex = prev + 1;
      playQueueItem(sessionQueue[nextIndex]);
      return nextIndex;
    });
  };

  const playQueueItem = (item: QueueItem) => {
    if (!item) {
      setSessionRunning(false);
      return;
    }

    if ((item as GapItem).type === "gap") {
      setTimeout(() => {
        goToNextQueueItem();
      }, (item as GapItem).duration * 1000);
      return;
    }

    // For track items, set the audio source and play
    // TODO: Add actual audio URL to Track interface
    if (audioRef.current) {
      // audioRef.current.src = (item as Track).url;
      // audioRef.current.play();
    }
  };

  const handleTrackReorder = (event: any) => {
    const { active, over } = event;

    if (!over || active.id === over.id) return;

    setPlaylist((items) => {
      const oldIndex = items.findIndex((track) => track.id === active.id);
      const newIndex = items.findIndex((track) => track.id === over.id);

      return arrayMove(items, oldIndex, newIndex);
    });
  };

  const startSession = () => {
    const queueTracks = playlist.map((track) => ({
      ...track,
      duration: formatDuration(track.durationSeconds),
    }));

    const queue = buildSessionQueue({
      playlist: queueTracks,
      playlistRepeats,
      backToBack,
      gapSeconds,
    });

    setSessionQueue(queue);
    setCurrentQueueIndex(0);
    completionLatchRef.current.reset(); setSessionRunning(true);

    if (queue.length > 0) {
      playQueueItem(queue[0]);
    }

    trackEvent("Session Started");
  };

  const PlayPauseButton = ({ track, onPlay }: { track: Track; onPlay?: (track: Track) => void }) => {
    const active = currentTrack?.id === track.id && isPlaying;
    const handler = onPlay || togglePlayPause;
    return (
      <button
        onClick={() => handler(track)}
        className={`h-8 w-[90px] shrink-0 px-2 rounded-lg border font-semibold transition flex items-center justify-center gap-1.5 whitespace-nowrap text-xs ${
          active
            ? "border-blue-400/60 bg-blue-500/15 text-blue-300"
            : "border-pink-500/50 bg-pink-500/10 text-white"
        }`}
      >
        {active ? (
          <>
            <Pause size={13} />
            Pause
          </>
        ) : (
          <>
            <Play size={13} />
            Play
          </>
        )}
      </button>
    );
  };

  // Embedded demo ONLY: the confirm/warning dialogs render as `fixed inset-0`
  // overlays, but the embed box is a `[container-type:size]` container, which
  // makes IT (not the viewport) the containing block for fixed descendants. So a
  // dialog centers within the tall embed box, and when the page isn't scrolled
  // exactly to the player the card lands below the fold — the user sees only the
  // dark scrim (e.g. tapping "Pause Session"). The embed box is never taller than
  // the viewport, so bringing it fully into view guarantees the box-centered
  // dialog is visible. Scoped to `embedded`; the standalone /app player is not a
  // size container and is left untouched.
  //
  // NOTE: this hook MUST stay above the gate early-returns below so that every
  // React hook in EqhoPlayer runs in the same order on every render. Placing it
  // after the `gate === "checking" | "blocked-offline" | "error"` returns made
  // the hook count change on the checking→granted transition (React error #310).
  const anyEmbeddedDialogOpen =
    !!showPauseConfirm ||
    !!showSkipForwardConfirm ||
    !!showSkipBackConfirm ||
    !!showStopConfirm ||
    !!showSendToSessionConfirm;
  useEffect(() => {
    if (!embedded || !anyEmbeddedDialogOpen) return;
    if (typeof document === "undefined") return;
    const root = document.querySelector<HTMLElement>("[data-eqho-embed-root]");
    root?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [embedded, anyEmbeddedDialogOpen]);

  // Access gate: while we verify login + subscription, show a branded loader.
  // This prevents the player (and any cached audio) from rendering for users who
  // are not authenticated/subscribed, including on mobile builds with no middleware.
  if (gate === "checking") {
    return (
      <div className="h-screen w-screen flex flex-col items-center justify-center bg-[#050814] text-white gap-4">
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div className="absolute -top-1/4 -left-1/4 w-1/2 h-1/2 bg-gradient-to-br from-[#ff4fa3]/6 to-transparent rounded-full blur-3xl" />
          <div className="absolute -bottom-1/4 -right-1/4 w-1/2 h-1/2 bg-gradient-to-tl from-[#ff8a00]/6 to-transparent rounded-full blur-3xl" />
        </div>
        <Loader2 size={32} className="animate-spin text-[#ff4fa3] relative z-10" />
        <p className="text-white/50 text-sm relative z-10">Checking your access…</p>
      </div>
    );
  }

  // Offline and outside the grace window (or never verified): cannot confirm a
  // valid subscription, so block access until the device is back online.
  if (gate === "blocked-offline") {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[#050814] text-white p-6">
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div className="absolute -top-1/4 -left-1/4 w-1/2 h-1/2 bg-gradient-to-br from-[#ff4fa3]/6 to-transparent rounded-full blur-3xl" />
          <div className="absolute -bottom-1/4 -right-1/4 w-1/2 h-1/2 bg-gradient-to-tl from-[#ff8a00]/6 to-transparent rounded-full blur-3xl" />
        </div>
        <div className="relative z-10 max-w-md text-center bg-[#090f1c]/95 backdrop-blur-xl border border-[#ff8a00]/30 rounded-2xl p-8">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#ff4fa3] to-[#ff8a00] flex items-center justify-center mx-auto mb-5">
            <WifiOff size={26} className="text-white" />
          </div>
          <h1 className="text-2xl font-bold mb-2 text-balance">You&apos;re offline</h1>
          <p className="text-white/60 mb-6 text-pretty">
            We couldn&apos;t verify your EQHO Player subscription. Please reconnect to the
            internet to continue. Your downloaded playlists will be available again
            once your subscription is confirmed.
          </p>
          <button
            onClick={() => {
              // Retry in place: a full reload can re-hang the iPad WebView.
              setGate("checking");
              setAuthChecked(false);
              setAccessRetryToken((n) => n + 1);
            }}
            className="w-full min-h-[48px] py-3 rounded-xl bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white font-bold hover:shadow-[0_0_20px_rgba(255,122,0,0.4)] transition"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  // Startup verification failed or timed out (e.g. no connection on launch).
  // Recoverable: never a white screen or an endless spinner. Uses EQHO styling.
  if (gate === "error") {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[#050814] text-white p-6">
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div className="absolute -top-1/4 -left-1/4 w-1/2 h-1/2 bg-gradient-to-br from-[#ff4fa3]/6 to-transparent rounded-full blur-3xl" />
          <div className="absolute -bottom-1/4 -right-1/4 w-1/2 h-1/2 bg-gradient-to-tl from-[#ff8a00]/6 to-transparent rounded-full blur-3xl" />
        </div>
        <div className="relative z-10 max-w-md text-center bg-[#090f1c]/95 backdrop-blur-xl border border-[#ff8a00]/30 rounded-2xl p-8">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#ff4fa3] to-[#ff8a00] flex items-center justify-center mx-auto mb-5">
            <AlertTriangle size={26} className="text-white" />
          </div>
          <h1 className="text-2xl font-bold mb-2 text-balance">Unable to verify your account</h1>
          <p className="text-white/60 mb-6 text-pretty">
            EQHO Player could not confirm your access. Check your internet
            connection and try again.
          </p>
          <div className="flex flex-col gap-3">
            <button
              onClick={() => {
                // Re-run the bootstrap in place (a full reload can re-hang on
                // iPad Capacitor): reset to the loader and bump the retry token.
                setGate("checking");
                setAuthChecked(false);
                setAccessRetryToken((n) => n + 1);
              }}
              className="w-full min-h-[48px] py-3 rounded-xl bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white font-bold hover:shadow-[0_0_20px_rgba(255,122,0,0.4)] transition flex items-center justify-center gap-2"
            >
              <RefreshCw size={18} />
              Try Again
            </button>
            {hasOfflineData && (
              <button
                onClick={() => setGate("granted")}
                className="w-full min-h-[48px] py-3 rounded-xl border border-[#ff8a00]/40 bg-white/5 text-white font-semibold hover:bg-white/10 transition flex items-center justify-center gap-2"
              >
                <WifiOff size={18} />
                Continue offline
              </button>
            )}
            <button
              onClick={handleLogout}
              disabled={isSigningOut}
              className="w-full min-h-[48px] py-3 rounded-xl border border-white/15 bg-white/5 text-white/80 font-semibold hover:bg-white/10 transition flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {isSigningOut ? <Loader2 size={18} className="animate-spin" /> : <LogOut size={18} />}
              Sign Out
            </button>
          </div>
          {gateReference && (
            <p className="mt-5 text-xs text-white/40">
              Reference: <span className="font-mono text-white/60 select-all">{gateReference}</span>
            </p>
          )}
        </div>
      </div>
    );
  }

  // A Coach/fullscreen overlay is active (mobile/iPad OR desktop). Used to fully
  // UNMOUNT the normal Playing layouts so they can never render beneath the opaque
  // Coach overlay — the root cause of the iPad Safari "page shows through with
  // duplicated controls" bug. The overlays are `position: fixed`, but a fixed
  // element only maps to the viewport when no ancestor establishes a containing
  // block; forcing the background layouts to `display:none` makes the replace
  // behaviour bulletproof regardless of Safari's fixed-positioning quirks.
  const coachViewActive = isFullscreen || showFullscreenMobilePlayer;
  // One phase for every view: standard, fullscreen/coach and demo all read it.
  const playbackPhase = derivePlaybackPhase({
    hasTrack: !!currentTrack,
    isPlaying,
    isTransitioning: isTransitioningRef.current,
    isGapPaused,
    isGapHeld,
    gapCountdown,
    countdownSeconds: settings.countdownSeconds,
    sessionRunning,
    sessionFinished: showSessionFinished,
    hasError: !!currentTrack && playbackErrorTrackId === currentTrack.id,
  });

  // Promo-banner wording, driven by the SERVER phase (never the device clock):
  //  • free phase        → "free until 1 October 2026, no card required"
  //  • paywall + trialing → the individual 30-day trial message
  //  • subscribed / grace / unknown → neutral brand strip (no trial claim)
  // The 44px strip always renders so the layout height calc stays stable.
  const promoBanner = (() => {
    if (entitlementPhase === "free") {
      return {
        short: "Free until 1 Oct 2026",
        shortAccent: "no card required",
        long: "EQHO Player is free until 1 October 2026 —",
        longAccent: "no card required",
      };
    }
    if (entitlementPhase === "paywall" && entitlementReason === "trialing") {
      return {
        short: "Free trial ·",
        shortAccent: "30 days free, then subscribe",
        long: "Your 30-day free trial —",
        longAccent: "enjoy every feature free for 30 days",
      };
    }
    // Subscribed, in grace, admin, or phase not yet known: stay neutral.
    return {
      short: "EQHO Player",
      shortAccent: "ready when you are",
      long: "EQHO Player —",
      longAccent: "set the running order, then press play",
    };
  })();

  // Load a playlist into the session and jump to Now Playing. Shared by the
  // confirm dialog and the direct (no-confirm) path so both behave identically.
  // Keeping the session load and navigation together prevents the mobile flow
  // from loading a playlist without also moving the user to Now Playing.
  const sendPlaylistToSession = (name: string, tracks: Track[]) => {
    if (isPlaying && audioRef.current) {
      audioRef.current.pause();
      setIsPlaying(false);
    }

    setPlaylist(tracks);
    setOriginalPlaylistOrder([...tracks]);
    setHiddenTrackIds(new Set());
    // A different playlist starts at the defaults; the same tracks keep their Plays.
    setTrackPlayTargets((prev) => pruneToTrackIds(prev, tracks.map((t) => t.id)));
    setCyclePlays({});
    setCurrentPlaylistName(name);
    setCurrentIndex(0);
    setCurrentTrack(tracks[0] ?? null);
    setSessionRunning(false);
    setFinishedTracks(new Set());
    setActivePage("player");
    setMobileTab("nowplaying");
    trackEvent("Playlist Loaded");
  };

  const confirmSendPlaylistToSession = () => {
    if (!showSendToSessionConfirm) return;
    const { name, tracks } = showSendToSessionConfirm;
    sendPlaylistToSession(name, tracks);
    setShowSendToSessionConfirm(null);
  };

  // Mobile "Send to Session": only prompt for confirmation when a session is
  // actually running/playing (so we don't silently interrupt it). Otherwise
  // load straight into the session — matching the desktop "Load" button — so
  // the demo/idle case doesn't surface an unnecessary confirmation dialog.
  const handleSendPlaylistToSession = (name: string, tracks: Track[]) => {
    if (tracks.length === 0) return;
    if (sessionRunning || isPlaying) {
      setShowSendToSessionConfirm({ name, tracks });
    } else {
      maybeShowSessionTip(tracks.length);
      sendPlaylistToSession(name, tracks);
    }
  };

  // Reuse the existing queue-loading and duration logic; Quick Start never
  // starts audio or changes the underlying saved playlist.
  const renderQuickStart = () => !sessionRunning && !isPlaying && savedPlaylists.some((p) => p.tracks.length > 0) && (
    <div className="shrink-0 rounded-lg border border-white/10 bg-white/[0.04] p-2 mb-2">
      <label className="block text-xs font-semibold text-white">
        Quick Start — choose a playlist
        <select
          value=""
          onChange={(event) => {
            const selected = savedPlaylists.find((p) => p.id === event.target.value);
            if (selected?.tracks.length) {
              handleSendPlaylistToSession(selected.name, selected.tracks);
              setBottomBarExpanded(true);
            }
          }}
          className="mt-1 min-h-10 w-full rounded-md border border-white/20 bg-[#090f1c] px-2 text-sm font-normal text-white"
        >
          <option value="" disabled>Select a saved playlist</option>
          {savedPlaylists.filter((p) => p.tracks.length > 0).map((p) => (
            <option key={p.id} value={p.id}>{p.name} ({p.tracks.length} tracks)</option>
          ))}
        </select>
      </label>
      <p className="mt-1 text-[11px] text-white/70">Set gaps and repeats below, then press Start Session.</p>
    </div>
  );

  return (
    <div
      // data-eqho-embed-root marks the embedded container so the scoped
      // `@container eqhoembed (max-width: 1023px)` rules in globals.css can turn
      // the embedded MOBILE player into a bounded flex column (shell scrolls,
      // controls bar becomes an in-flow sticky row instead of a viewport-fixed
      // bar). Those rules only match inside this named size container, so the
      // standalone /app player and the embedded DESKTOP layout are unaffected.
      data-eqho-embed-root={embedded ? "" : undefined}
      data-playback-state={playbackPhase}
      data-player-view={coachViewActive ? "fullscreen" : "standard"}
      // Scopes the iPad-web visual fallbacks in globals.css ([data-ipad-web]) to the
      // player only, so the marketing site, iPhone and desktop are untouched.
      data-ipad-web={isIPadWeb ? "true" : undefined}
      className={
        embedded
          ? // Fill the parent embed box and become a size container so inner
            // 100cqh calcs + all `fixed` overlays resolve to THIS box, not the
            // viewport. [container-type:size] also establishes the containing
            // block for fixed descendants (no transform, so nothing is scaled).
            // NOTE: the embedded-mobile flex-column rules key off the NAMED
            // `eqhoembed` container on the PARENT box (see demo-player-lazy),
            // because a container query can't style its own container element.
            "relative isolate h-full w-full overflow-hidden bg-[#050814] text-white [container-type:size]"
          : "relative h-[100dvh] w-screen max-w-[100vw] overflow-hidden bg-[#050814] text-white"
      }
      // --promo-banner-height: publish the banner's height so the layout height
      // calcs below can reserve space for it (desktop-only; 0 on mobile/iPad and
      // in demo mode).
      // --eqho-vh: the unit the main-view height calcs measure against. It is
      // "100dvh" for standalone (byte-identical to the original literal) and
      // "100cqh" when embedded so those same calcs fill the embed box instead of
      // the viewport.
      style={{
        ["--promo-banner-height" as string]: !demoMode && isDesktopDevice ? "44px" : "0px",
        ["--eqho-vh" as string]: embedded ? "100cqh" : "100dvh",
        // Trap `fixed` descendants (the bottom controls bar, ambient glow,
        // countdown, coach fallback, modals) inside the embed box. container-type
        // only creates a containing block for ABSOLUTE descendants, so paint
        // containment is what actually contains `fixed` — and it does so WITHOUT
        // any scaling/zoom transform, so the interface stays 1:1 and crisp.
        ...(embedded ? { contain: "paint" as const } : {}),
      } as React.CSSProperties}
    >
      {/* Demo-mode data status overlay. Covers ONLY the loading/empty/error
          moments while /api/demo is fetched — never a static screenshot of the
          player. On success it disappears and the real, interactive player with
          the seeded playlists is shown underneath. Error offers a plain-text
          message + Retry (re-runs the same-origin /api/demo fetch). */}
      {demoMode && demoLoadState !== "ready" && (
        <div className="absolute inset-0 z-[80] flex flex-col items-center justify-center gap-4 bg-[#050814] px-6 text-center">
          {demoLoadState === "loading" && (
            <>
              <Loader2 size={32} className="animate-spin text-[#ff4fa3]" aria-hidden="true" />
              <p className="text-sm text-white/70">Loading the demo playlists…</p>
            </>
          )}
          {demoLoadState === "empty" && (
            <>
              <AlertTriangle size={32} className="text-[#ff8a00]" aria-hidden="true" />
              <p className="max-w-sm text-sm text-white/70">
                The demo playlists aren’t available right now. Please check back shortly.
              </p>
              <button
                type="button"
                onClick={() => setDemoLoadAttempt((n) => n + 1)}
                className="inline-flex items-center gap-2 rounded-full border border-white/20 px-5 py-2 text-sm font-semibold text-white transition hover:bg-white/10"
              >
                <RefreshCw size={16} aria-hidden="true" /> Retry
              </button>
            </>
          )}
          {demoLoadState === "error" && (
            <>
              <AlertTriangle size={32} className="text-[#ff8a00]" aria-hidden="true" />
              <p className="max-w-sm text-sm text-white/70">
                We couldn’t load the demo. Please try again.
              </p>
              <button
                type="button"
                onClick={() => setDemoLoadAttempt((n) => n + 1)}
                className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] px-5 py-2 text-sm font-semibold text-white transition hover:opacity-95"
              >
                <RefreshCw size={16} aria-hidden="true" /> Retry
              </button>
            </>
          )}
        </div>
      )}

      {/* Branded promo banner — DESKTOP ONLY. Removed on mobile and iPad (both
          orientations) per product: those surfaces are the primary player and the
          strip added clutter. Uses the EQHO brand orange → pink gradient at low
          opacity. Fixed 44px height matches the --promo-banner-height var above.
          Hidden entirely in the public demo (it advertises the subscription). */}
      {!demoMode && isDesktopDevice && (
        <div className="relative z-10 flex h-11 w-full items-center justify-center gap-2 overflow-hidden border-b border-white/10 px-3 text-center bg-[linear-gradient(90deg,rgba(255,138,0,0.16),rgba(255,79,163,0.20))]">
          <Crown size={15} className="shrink-0 text-[#ff8a00]" />
          <p className="truncate text-[11px] font-semibold leading-none tracking-tight text-white sm:text-sm">
            <span className="sm:hidden">
              {promoBanner.short}{" "}
              <span className="bg-gradient-to-r from-[#ff8a00] to-[#ff4fa3] bg-clip-text font-bold text-transparent">
                {promoBanner.shortAccent}
              </span>
            </span>
            <span className="hidden sm:inline">
              {promoBanner.long}{" "}
              <span className="bg-gradient-to-r from-[#ff8a00] to-[#ff4fa3] bg-clip-text font-bold text-transparent">
                {promoBanner.longAccent}
              </span>
            </span>
          </p>
        </div>
      )}

  {/* Gap countdown for the phone AND iPad Coach View (`showFullscreenMobilePlayer`,
  a plain fixed overlay at z-[300]); this z-[400] sibling paints over it. iPad web
  deliberately avoids Safari's native requestFullscreen(), where React countdown
  updates were not repainted. Only true desktops use the native Fullscreen API,
  whose countdown is rendered inside `fullscreenRef` below. */}
  {showFullscreenMobilePlayer && isGapPaused && gapCountdown > 0 && (
    <SharedGapCountdown
      mode="fullscreen"
      count={gapCountdown}
      nextTitle={getNextTrackTitle()}
      paused={isGapHeld}
      onTogglePause={handlePauseClick}
    />
  )}

      {/* ══════════════ TEMPORARY iPad Safari DIAGNOSTIC ═════════════════════════
          DIAGNOSE-ONLY: proves which component / responsive branch the real iPad
          Safari player renders. Shown ONLY on the iPad Safari WEB player.
          NON-BLOCKING: the container is pointer-events-none so it can NEVER
          intercept taps meant for the player; only the toggle button is
          interactive. Collapsed to a small badge by default. Does not change
          playback, countdown, styling or layout. Remove once verified. */}
      {IPAD_DIAG_OVERLAY_ENABLED && isIPadWeb && diag && (
        <div
          className="pointer-events-none fixed top-0 right-0 z-[999] flex max-w-[100vw] flex-col items-end"
          style={{ paddingTop: "calc(6px + env(safe-area-inset-top))", paddingRight: "8px" }}
          role="status"
          aria-label="iPad diagnostic"
        >
          <button
            type="button"
            onClick={() => setDiagCollapsed((v) => !v)}
            className="pointer-events-auto rounded-full border border-[#ff4fa3]/70 bg-black/90 px-3 py-1 text-[11px] font-black uppercase tracking-[0.15em] text-[#ff8a00]"
          >
            {diagCollapsed ? "Show Diagnostics" : "Hide Diagnostics"}
          </button>
          {!diagCollapsed && (
            <div className="pointer-events-none mt-1 max-h-[45vh] w-[300px] max-w-[92vw] overflow-y-auto rounded-lg border border-[#ff4fa3] bg-black/92 px-3 py-2 text-[11px] leading-snug text-white font-mono">
              <div className="grid grid-cols-1 gap-y-0.5">
                <span className="font-black text-[#ff8a00]">ACTIVE BRANCH: {diag.isIPad ? "iPad" : diag.isDesktop ? "Desktop" : diag.isPhone ? "Phone" : "Tablet"}</span>
                <span>ACTIVE PLAYER: {diag.desktopBranchActive ? "DesktopView" : "SharedMobile/iPadView"}</span>
                <span>ACTIVE COUNTDOWN: SharedCountdown(root)</span>
                <span>
                  COACH: {isFullscreen
                    ? "Desktop FS coach"
                    : showFullscreenMobilePlayer
                      ? "shared iPad/mobile Coach"
                      : "none (inline)"}
                </span>
                <span className="mt-1 border-t border-white/10 pt-1">isIPad: {String(diag.isIPad)}</span>
                <span>isTablet: {String(diag.isTablet)}</span>
                <span>isPhone: {String(diag.isPhone)}</span>
                <span>isDesktop: {String(diag.isDesktop)}</span>
                <span>finePointer: {String(diag.finePointer)}</span>
                <span>isFullscreen: {String(isFullscreen)}</span>
                <span>innerW×H: {diag.innerW}×{diag.innerH}</span>
                <span>vv: {diag.vvW}×{diag.vvH}</span>
                <span>platform: {diag.platform || "—"}</span>
                <span>maxTouch: {diag.maxTouchPoints}</span>
                <span>gapActive: {String(isGapPaused)}</span>
                <span>gapCountdown: {gapCountdown}</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Ambient background glow effects */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none z-0">
        <div className="absolute -top-1/4 -left-1/4 w-1/2 h-1/2 bg-gradient-to-br from-[#ff4fa3]/6 to-transparent rounded-full blur-3xl" />
        <div className="absolute -bottom-1/4 -right-1/4 w-1/2 h-1/2 bg-gradient-to-tl from-[#ff8a00]/6 to-transparent rounded-full blur-3xl" />
      </div>
      
      {showSessionTip && !showGuide && <SessionTip onDismiss={dismissSessionTip} />}
      {showGuide && (
        <OnboardingGuide
          cloudAvailable={cloudPanelAvailable}
          onAction={handleGuideAction}
          onSkip={skipGuide}
          onComplete={completeGuide}
        />
      )}

      {/* Silent keepalive loop — see silentKeepAliveRef. Kept inaudible; only
          played during the inter-track gap to stop iPad Safari from throttling
          the countdown timer. */}
      <audio
        ref={silentKeepAliveRef}
        src="/silence.wav"
        loop
        preload="auto"
        playsInline
        aria-hidden="true"
      />

      <audio
        ref={audioRef}
        preload="metadata"
        // iOS/iPadOS WKWebView (Capacitor) refuses to start inline media playback
        // unless the element is explicitly marked play-inline. Without this the
        // play() promise rejects with NotAllowedError and the button appears dead.
        playsInline
        onEnded={handleTrackEnded}
        onTimeUpdate={handleAudioTimeUpdate}
        onLoadedMetadata={handleAudioLoadedMetadata}
        onDurationChange={handleAudioDurationChange}
        onCanPlay={handleAudioDurationChange}
        onLoadedData={handleAudioDurationChange}
        onPlay={handleAudioPlay}
        onPause={handleAudioPause}
        onError={() => {
          // A real element error means we are not playing — reflect that so the
          // Play icon is correct (isPlaying is only ever cleared by pause/ended/error).
          setIsPlaying(false);
          setPlaybackErrorTrackId(currentTrackRef.current?.id ?? null);
          // If playback fails while offline and there is no local downloaded copy,
          // tell the user the track is not available on this device.
          const src = audioRef.current?.currentSrc || audioRef.current?.src || "";
          const isLocalBlob = src.startsWith("blob:");
          if (typeof navigator !== "undefined" && navigator.onLine === false && !isLocalBlob) {
            setCloudSaveMessage("This track is not downloaded to this device.");
            setCloudSaveSuccess(false);
            setTimeout(() => setCloudSaveMessage(null), 5000);
          }
          refreshAudioDiag("error");
        }}
      />

      {/* Fullscreen Mode View */}
      <div
        ref={fullscreenRef}
        data-coach-overlay="desktop"
        data-playback-state={playbackPhase}
        className={`${isFullscreen ? 'flex' : 'hidden'} fixed inset-0 z-[100] bg-[#090f1c] text-white`}
      >
        {/* Gap countdown for the DESKTOP-only native-fullscreen coach view. It must
            be a descendant of `fullscreenRef` because native fullscreen paints only
            this subtree, and `fill` (absolute, not fixed) because fixed children
            don't paint reliably inside a natively-fullscreened element. */}
        {isFullscreen && isGapPaused && gapCountdown > 0 && (
          <SharedGapCountdown
            mode="fullscreen"
            fill
            count={gapCountdown}
            nextTitle={getNextTrackTitle()}
            paused={isGapHeld}
            onTogglePause={handlePauseClick}
          />
        )}

        {/* Safety Confirmation Dialogs */}
        {showPauseConfirm && (
          <div className="eqho-dialog fixed inset-0 z-[200] flex items-center justify-center bg-black/70">
            <div className="bg-[#090f1c]/90 backdrop-blur-xl border border-white/20 rounded-2xl p-8 max-w-md text-center shadow-[0_0_40px_rgba(0,0,0,0.5)]">
              <AlertTriangle size={48} className="mx-auto mb-4 text-orange-400" />
              <h3 className="text-2xl font-bold text-white mb-2">Pause Playback?</h3>
              <p className="text-white/60 mb-6">Are you sure you want to pause the current session?</p>
              <div className="flex gap-4 justify-center">
                <button
                  onClick={() => setShowPauseConfirm(false)}
                  className="px-6 py-3 rounded-xl border border-white/20 text-white hover:bg-white/10 transition"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowPauseConfirm(false);
                    // Directly pause without triggering another confirmation
                    if (audioRef.current) {
                      audioRef.current.pause();
                      setIsPlaying(false);
                    }
                  }}
                  className="px-6 py-3 rounded-xl bg-orange-500 text-white font-bold hover:bg-orange-600 transition"
                >
                  Yes, Pause
                </button>
              </div>
            </div>
          </div>
        )}

        {showMuteConfirm && (
          <div className="eqho-dialog fixed inset-0 z-[200] flex items-center justify-center bg-black/70">
            <div className="bg-[#090f1c]/90 backdrop-blur-xl border border-white/20 rounded-2xl p-8 max-w-md text-center shadow-[0_0_40px_rgba(0,0,0,0.5)]">
              <VolumeX size={48} className="mx-auto mb-4 text-red-400" />
              <h3 className="text-2xl font-bold text-white mb-2">Mute Audio?</h3>
              <p className="text-white/60 mb-6">Are you sure you want to mute the audio during the session?</p>
              <div className="flex gap-4 justify-center">
                <button
                  onClick={() => setShowMuteConfirm(false)}
                  className="px-6 py-3 rounded-xl border border-white/20 text-white hover:bg-white/10 transition"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMuteConfirm(false);
                    setIsMuted(true);
                  }}
                  className="px-6 py-3 rounded-xl bg-red-500 text-white font-bold hover:bg-red-600 transition"
                >
                  Yes, Mute
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Skip Forward Confirmation - INSIDE fullscreen container.
            Desktop fullscreen uses the browser Fullscreen API (requestFullscreen on
            fullscreenRef), which renders ONLY this element's subtree. A skip modal
            rendered as a sibling outside this container is invisible while the browser
            is in real fullscreen, so the skip appeared to "do nothing". This copy lives
            inside fullscreenRef so it shows during real fullscreen. */}
        {showSkipForwardConfirm && (
          <div className="eqho-dialog fixed inset-0 z-[200] flex items-center justify-center bg-black/70">
            <div className="bg-[#090f1c]/90 backdrop-blur-xl border border-white/20 rounded-2xl p-8 max-w-md text-center shadow-[0_0_40px_rgba(0,0,0,0.5)]">
              <StepForward size={48} className="mx-auto mb-4 text-pink-400" />
              <h3 className="text-2xl font-bold text-white mb-2">Skip to Next Track?</h3>
              <p className="text-white/60 mb-6">Are you sure you want to skip to the next track?</p>
              <div className="flex gap-4 justify-center">
                <button
                  onClick={() => setShowSkipForwardConfirm(false)}
                  className="px-6 py-3 rounded-xl border border-white/20 text-white hover:bg-white/10 transition"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowSkipForwardConfirm(false);
                    setTimeout(() => goToNextTrack(), 50);
                  }}
                  className="px-6 py-3 rounded-xl bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white font-bold hover:shadow-[0_0_20px_rgba(255,122,0,0.4)] transition"
                >
                  Yes, Skip
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Skip Back Confirmation - INSIDE fullscreen container (see note above). */}
        {showSkipBackConfirm && (
          <div className="eqho-dialog fixed inset-0 z-[200] flex items-center justify-center bg-black/70">
            <div className="bg-[#090f1c]/90 backdrop-blur-xl border border-white/20 rounded-2xl p-8 max-w-md text-center shadow-[0_0_40px_rgba(0,0,0,0.5)]">
              <StepBack size={48} className="mx-auto mb-4 text-cyan-400" />
              <h3 className="text-2xl font-bold text-white mb-2">Skip to Previous Track?</h3>
              <p className="text-white/60 mb-6">Are you sure you want to go back to the previous track?</p>
              <div className="flex gap-4 justify-center">
                <button
                  onClick={() => setShowSkipBackConfirm(false)}
                  className="px-6 py-3 rounded-xl border border-white/20 text-white hover:bg-white/10 transition"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowSkipBackConfirm(false);
                    setTimeout(() => goToPreviousTrack(), 50);
                  }}
                  className="px-6 py-3 rounded-xl bg-cyan-500 text-white font-bold hover:bg-cyan-600 transition"
                >
                  Yes, Go Back
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Queue Playlist Modal */}
        {showFullscreenQueuePlaylist && (
          <div className="eqho-dialog fixed inset-0 z-[200] flex items-center justify-center bg-black/70">
            <div className="bg-[#090f1c]/90 backdrop-blur-xl border border-white/20 rounded-2xl p-6 w-full max-w-[400px] max-h-[500px] flex flex-col shadow-[0_0_40px_rgba(0,0,0,0.5)]">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-xl font-bold text-white">Queue Playlist</h3>
                <button
                  onClick={() => setShowFullscreenQueuePlaylist(false)}
                  className="grid h-8 w-8 place-items-center rounded-lg border border-white/20 text-white/60 hover:bg-white/10 transition"
                >
                  <X size={18} />
                </button>
              </div>
              
              <div className="flex-1 overflow-y-auto pr-1 min-h-0">
                {savedPlaylists.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full text-center py-8">
                    <ListMusic size={48} className="text-white/20 mb-4" />
                    <p className="text-white/40 text-sm">No saved playlists</p>
                    <p className="text-white/30 text-xs mt-1">Upload tracks to create playlists</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {savedPlaylists.map((pl) => (
                      <button
                        key={pl.id}
                        onClick={() => {
                          // Add all tracks from this playlist to current queue
                          setPlaylist((prev) => [...prev, ...pl.tracks]);
                          setShowFullscreenQueuePlaylist(false);
                        }}
                        className="w-full flex items-center gap-3 p-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/10 hover:border-pink-500/30 transition text-left"
                      >
                        <div className="grid h-10 w-10 place-items-center rounded-lg bg-gradient-to-br from-pink-500/20 to-orange-500/10 border border-pink-500/30">
                          <ListMusic size={20} className="text-pink-400" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-white truncate">{pl.name}</p>
                          <p className="text-xs text-white/50">{pl.tracks.length} tracks</p>
                        </div>
                        <Plus size={18} className="text-white/40" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
              
              <div className="mt-4 pt-4 border-t border-white/10">
                <button
                  onClick={() => setShowFullscreenQueuePlaylist(false)}
                  className="w-full py-3 rounded-xl border border-white/20 text-white hover:bg-white/10 transition"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Clear Playlist Confirmation */}
        {showClearPlaylistConfirm && (
          <div className="eqho-dialog fixed inset-0 z-[200] flex items-center justify-center bg-black/70">
            <div className="bg-[#090f1c]/90 backdrop-blur-xl border border-white/20 rounded-2xl p-8 max-w-md text-center shadow-[0_0_40px_rgba(0,0,0,0.5)]">
              <AlertTriangle size={48} className="mx-auto mb-4 text-[#ff8a00]" />
              <h3 className="text-2xl font-bold text-white mb-2">Clear Playlist?</h3>
              <p className="text-white/60 mb-6">This will remove all tracks from your current session. The session will stop playing.</p>
              <div className="flex gap-4 justify-center">
                <button
                  onClick={() => setShowClearPlaylistConfirm(false)}
                  className="px-6 py-3 rounded-xl border border-white/20 text-white hover:bg-white/10 transition"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    setShowClearPlaylistConfirm(false);
                    clearPlaylist();
                  }}
                  className="px-6 py-3 rounded-xl bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white font-bold hover:shadow-[0_0_20px_rgba(255,122,0,0.4)] transition"
                >
                  Yes, Clear
                </button>
              </div>
            </div>
          </div>
        )}


        {/* Send to Session Confirmation */}
        {showSendToSessionConfirm && (
          <div className="eqho-dialog fixed inset-0 z-[200] hidden desktop:flex items-center justify-center bg-black/70">
            <div className="bg-[#090f1c]/90 backdrop-blur-xl border border-white/20 rounded-2xl p-8 max-w-md text-center shadow-[0_0_40px_rgba(0,0,0,0.5)]">
              <ListMusic size={48} className="mx-auto mb-4 text-[#ff8a00]" />
              <h3 className="text-2xl font-bold text-white mb-2">Replace Current Playlist?</h3>
              <p className="text-white/60 mb-6">Loading &quot;{showSendToSessionConfirm.name}&quot; will replace your current session playlist. The current session will stop.</p>
              <div className="flex gap-4 justify-center">
                <button
                  onClick={() => setShowSendToSessionConfirm(null)}
                  className="px-6 py-3 rounded-xl border border-white/20 text-white hover:bg-white/10 transition"
                >
                  Cancel
                </button>
                <button
                  onClick={confirmSendPlaylistToSession}
                  className="px-6 py-3 rounded-xl bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white font-bold hover:shadow-[0_0_20px_rgba(255,122,0,0.4)] transition"
                >
                  Yes, Replace
                </button>
              </div>
            </div>
          </div>
        )}


        {/* Permanent Track Deletion Confirmation (from the Playlists library).
            z-[400] so it renders ABOVE the fixed mobile player (z-[300]) and the
            mobile bottom nav (z-40); at z-[200] the dialog opened behind the mobile
            player and looked like the Delete button "did nothing". */}
        {confirmDeleteTrack && (
          <div className="eqho-dialog fixed inset-0 z-[400] flex items-center justify-center bg-black/70 p-4">
            <div className="bg-[#090f1c]/90 backdrop-blur-xl border border-white/20 rounded-2xl p-8 max-w-md text-center shadow-[0_0_40px_rgba(0,0,0,0.5)]">
              <Trash2 size={48} className="mx-auto mb-4 text-red-500" />
              <h3 className="text-2xl font-bold text-white mb-2">Delete this track permanently?</h3>
              <p className="text-white/60 mb-2 font-medium">
                &quot;{confirmDeleteTrack.track.title}&quot;
              </p>
              <p className="text-white/40 text-sm mb-6">
                This will remove the track from the playlist, library, cloud storage and offline storage. This cannot be undone.
              </p>
              <div className="flex gap-4 justify-center">
                <button
                  onClick={() => setConfirmDeleteTrack(null)}
                  disabled={deletingTrackId === confirmDeleteTrack.track.id}
                  className="px-6 py-3 rounded-xl border border-white/20 text-white hover:bg-white/10 transition disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  onClick={() => handleDeleteTrackPermanently(confirmDeleteTrack.playlistId, confirmDeleteTrack.track)}
                  disabled={deletingTrackId === confirmDeleteTrack.track.id}
                  className="px-6 py-3 rounded-xl bg-red-600 text-white font-bold hover:bg-red-500 transition disabled:opacity-60 flex items-center justify-center gap-2"
                >
                  {deletingTrackId === confirmDeleteTrack.track.id ? (
                    <><Loader2 size={16} className="animate-spin" /> Deleting…</>
                  ) : (
                    "Yes, Delete"
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Remove Track Confirmation */}
        {showRemoveTrackConfirm && (
          <div className="eqho-dialog fixed inset-0 z-[200] flex items-center justify-center bg-black/70">
            <div className="bg-[#090f1c]/90 backdrop-blur-xl border border-white/20 rounded-2xl p-8 max-w-md text-center shadow-[0_0_40px_rgba(0,0,0,0.5)]">
              <X size={48} className="mx-auto mb-4 text-[#ff8a00]" />
              <h3 className="text-2xl font-bold text-white mb-2">Remove Track?</h3>
              <p className="text-white/60 mb-2">Remove &quot;{showRemoveTrackConfirm.track.title}&quot; from the playlist?</p>
              <p className="text-white/40 text-sm mb-6">This may affect the currently playing session.</p>
              <div className="flex gap-4 justify-center">
                <button
                  onClick={() => setShowRemoveTrackConfirm(null)}
                  className="px-6 py-3 rounded-xl border border-white/20 text-white hover:bg-white/10 transition"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    const { track, originalIndex } = showRemoveTrackConfirm;
                    setShowRemoveTrackConfirm(null);
                    setPlaylist((prev) => {
                      const newPlaylist = prev.filter((t) => t.id !== track.id);
                      if (originalIndex < currentIndex) {
                        setCurrentIndex((idx) => Math.max(0, idx - 1));
                      } else if (originalIndex === currentIndex && newPlaylist.length > 0) {
                        setCurrentIndex((idx) => Math.min(idx, newPlaylist.length - 1));
                        if (isPlaying && audioRef.current) {
                          audioRef.current.pause();
                          setIsPlaying(false);
                        }
                        setCurrentTrack(newPlaylist[Math.min(originalIndex, newPlaylist.length - 1)] || null);
                      }
                      return newPlaylist;
                    });
                  }}
                  className="px-6 py-3 rounded-xl bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white font-bold hover:shadow-[0_0_20px_rgba(255,122,0,0.4)] transition"
                >
                  Yes, Remove
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Session Finished Takeover */}
        {showSessionFinished && (
          <div className="absolute inset-0 z-[250] flex flex-col items-center justify-center bg-gradient-to-br from-[#0a0a1a] via-[#120a20] to-[#0a1020]">
            {/* Animated gradient background */}
            <div className="absolute inset-0 overflow-hidden">
              <div className="absolute -top-1/2 -left-1/2 w-full h-full bg-gradient-to-br from-[#ff4fa3]/20 to-transparent rounded-full blur-3xl animate-pulse" />
              <div className="absolute -bottom-1/2 -right-1/2 w-full h-full bg-gradient-to-tl from-[#ff8a00]/20 to-transparent rounded-full blur-3xl animate-pulse" style={{ animationDelay: '1s' }} />
            </div>
            
            {/* Content */}
            <div className="relative z-10 flex flex-col items-center text-center px-8">
              {/* Checkmark Icon */}
              <div className="w-32 h-32 rounded-full bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] flex items-center justify-center mb-8 shadow-[0_0_80px_rgba(255,79,179,0.5)]">
                <svg className="w-16 h-16 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                </svg>
              </div>
              
              {/* Title */}
              <h1 className="text-6xl font-black tracking-tight mb-4 bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] bg-clip-text text-transparent">
                SESSION COMPLETE
              </h1>
              
              {/* Subtitle */}
              <p className="text-2xl text-white/70 mb-8">
                All {playlist.length} tracks finished successfully
              </p>
              
              {/* Stats */}
              <div className="flex gap-12 mb-12">
                <div className="text-center">
                  <p className="text-4xl font-bold text-white">{playlist.length}</p>
                  <p className="text-sm text-white/50 uppercase tracking-wide">Tracks Played</p>
                </div>
                <div className="text-center">
                  <p className="text-4xl font-bold text-white">{playlistRepeats}</p>
                  <p className="text-sm text-white/50 uppercase tracking-wide">Rounds</p>
                </div>
                <div className="text-center">
                  <p className="text-4xl font-bold text-white">{formatSessionTime(totalSessionSeconds)}</p>
                  <p className="text-sm text-white/50 uppercase tracking-wide">Total Time</p>
                </div>
              </div>
              
              {/* Actions */}
              <div className="flex gap-4">
                <button
                  onClick={() => {
                    setShowSessionFinished(false);
                    setFinishedTracks(new Set());
                    setCurrentIndex(0);
                  }}
                  className="px-8 py-4 rounded-xl bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white font-bold text-lg hover:shadow-[0_0_30px_rgba(255,79,179,0.5)] transition"
                >
                  Start New Session
                </button>
                <button
                  onClick={() => {
                    setShowSessionFinished(false);
                    toggleFullscreen();
                  }}
                  className="px-8 py-4 rounded-xl border border-white/20 text-white font-bold text-lg hover:bg-white/10 transition"
                >
                  Exit Fullscreen
                </button>
              </div>
            </div>
          </div>
        )}

          <div className="flex flex-col md:flex-row w-full h-full p-3 md:p-4 gap-3 md:gap-4 max-w-full overflow-hidden">
            {/* Now Playing - Main Section (larger) */}
            <div className="flex-[2] flex flex-col bg-[#090f1c]/80 backdrop-blur-xl rounded-2xl border border-white/10 p-4 md:p-6 min-w-0 overflow-hidden shadow-[0_0_30px_rgba(0,0,0,0.3)]">
            {/* Header */}
            <div className="flex items-center justify-between mb-4">
              <h2 className="eqho-brand-label text-base font-bold tracking-[0.22em] bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] bg-clip-text text-transparent">
                NOW PLAYING
              </h2>
              <div className="relative flex items-center gap-2">
                {/* Exit Fullscreen */}
                <button
                  onClick={toggleFullscreen}
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-[#ff8a00]/40 bg-[#ff8a00]/10 text-white hover:border-[#ff8a00]/70 hover:bg-[#ff8a00]/20 transition"
                  title="Exit fullscreen"
                >
                  <Minimize2 size={18} />
                </button>
              </div>
            </div>

            {/* Track Info & Controls - Centered Vertical Layout */}
            <div className="flex-1 flex flex-col items-center justify-center min-h-0 px-4">
              
              {/* Session Countdown Timer - Large */}
              <div className="flex flex-col items-center mb-6">
                <p className="text-base text-white/40 uppercase tracking-widest mb-3">Session Remaining</p>
                <div className="text-[10rem] font-black tracking-tight tabular-nums leading-none">
                  {isGapPaused ? (
                    <span className="countdown-flash bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] bg-clip-text text-transparent" key={gapCountdown}>
                      {gapCountdown}
                    </span>
                  ) : (
                    <span className="text-white">
                      {formatSessionTime(remainingSeconds)}
                    </span>
  )}
  </div>
  <p className="text-sm text-white/40 mt-3">
  {isGapPaused ? "Next Track In" : `${visiblePlaylist.length} tracks + ${gapSeconds}s gaps`}
  </p>
              </div>

              {/* Rounds Counter */}
              {playlistRepeats > 1 && (
                <div className="flex items-center justify-center gap-3 mb-6">
                  <div className="flex items-center gap-3 px-6 py-3 rounded-full bg-white/5 border border-white/10">
                    <Repeat size={20} className="text-[#ff8a00]" />
                    <span className="text-xl font-bold text-white">
                      Round {playlistRound} <span className="text-white/50 font-normal">of</span> {playlistRepeats}
                    </span>
                  </div>
                </div>
              )}

              {/* Track Title */}
              <h3 className="text-5xl font-bold text-white text-center mb-3 max-w-[700px] truncate">
                {isGapPaused 
                  ? getNextTrackTitle()
                  : (currentTrack?.title || "No Track Selected")
                }
              </h3>
              {!isGapPaused && currentTrack && (completionCounts[currentTrack.id] || 0) > 0 && (
                <div className="flex justify-center mb-3">
                  <PlayCountBadge count={completionCounts[currentTrack.id] || 0} size="lg" />
                </div>
              )}
              
              {/* Track Timer - Larger */}
              <p className="text-3xl text-white/70 tabular-nums mb-3">
                {currentTime > 0 || isPlaying
                  ? `${String(Math.floor(currentTime / 60)).padStart(2, "0")}:${String(Math.floor(currentTime % 60)).padStart(2, "0")}`
                  : "00:00"}
                {trackDuration > 0 && <span className="text-white/40"> / {formatDuration(trackDuration)}</span>}
  </p>
  
  <p className="text-xl text-white/50 mb-6">
  {isGapPaused 
    ? (() => {
        // Use the captured upcoming track ID so the number matches the
        // title shown during the gap (back-to-back keeps the same track).
        const upcomingIdx = nextUpTrackId
          ? visiblePlaylist.findIndex(t => t.id === nextUpTrackId)
          : -1;
        return upcomingIdx >= 0
          ? `Track ${upcomingIdx + 1} of ${visiblePlaylist.length}`
          : `Track ${visiblePlaylist.length} of ${visiblePlaylist.length}`;
      })()
    : (currentTrack ? `Track ${getVisibleIndex(currentTrack.id) + 1} of ${visiblePlaylist.length}` : "Upload tracks to begin")
  }
  </p>

              {(sessionRunning || isPlaying) && !lockNoticeDismissed && (
                <DeviceLockNotice onDismiss={() => setLockNoticeDismissed(true)} />
              )}

              {/* Playback Controls — volume sits centred underneath the transport row */}
              <div className="flex w-full flex-col items-center gap-5">
              <div className="flex items-center justify-center gap-8">
                <button 
                  onClick={handleSkipBackClick}
                  className="grid h-12 w-12 place-items-center rounded-full border border-white/20 bg-white/[0.06] text-white/85 hover:bg-white/15 hover:border-white/30 transition"
                >
                  <StepBack size={24} />
                </button>

                <button
                  onClick={handlePauseClick}
                  disabled={!currentTrack && playlist.length === 0}
                  className="eqho-primary-fill w-16 h-16 rounded-full bg-gradient-to-r from-pink-500 to-orange-500 text-white flex items-center justify-center disabled:opacity-40 shadow-[0_0_40px_rgba(255,79,179,0.4)] hover:shadow-[0_0_60px_rgba(255,79,179,0.6)] transition"
                >
                  {isGapPaused && !isGapHeld ? (
                    <span className="flex flex-col items-center leading-none" aria-label="Pause countdown">
                      <span className="text-2xl font-black tabular-nums countdown-flash" key={gapCountdown}>{gapCountdown}</span>
                      <Pause size={12} aria-hidden="true" />
                    </span>
                  ) : isPlaying ? <Pause size={28} /> : <Play size={28} />}
                </button>

                <button 
                  onClick={handleSkipForwardClick}
                  className="grid h-12 w-12 place-items-center rounded-full border border-white/20 bg-white/[0.06] text-white/85 hover:bg-white/15 hover:border-white/30 transition"
                >
                  <StepForward size={24} />
                </button>
              </div>
              <PlayerVolumeControl
                volume={volume}
                muted={isMuted}
                onVolumeChange={applyVolume}
                onToggleMute={() => {
                  if (isPlaying && !isMuted) {
                    setShowMuteConfirm(true);
                  } else {
                    setIsMuted((m) => !m);
                  }
                }}
                useDeviceButtons={iosVolumeControl}
                size="lg"
                className="justify-center"
              />
              </div>

              {/* Start Session / Session Finished Button - Shows when not playing and has tracks */}
              {!isPlaying && !sessionRunning && playlist.length > 0 && (
                <button
                  onClick={() => {
                    setShowSessionFinished(false);
                    setFinishedTracks(new Set());
                    setCurrentIndex(0);
                    toggleSession();
                  }}
                  className={`mt-6 rounded-xl text-white font-bold transition-all transform hover:scale-105 ${
                    (showSessionFinished || finishedTracks.size === playlist.length)
                      ? "px-14 py-5 text-xl bg-gradient-to-r from-[#FF5733] to-[#ff4fa3] hover:shadow-[0_0_50px_rgba(255,107,53,0.6)]" 
                      : "eqho-primary-fill px-10 py-4 text-lg bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] hover:shadow-[0_0_40px_rgba(255,79,179,0.5)]"
                  }`}
                >
                  {(showSessionFinished || finishedTracks.size === playlist.length) ? "Session Completed" : "Start Session"}
                </button>
              )}
            </div>

            {/* Progress Bar */}
            <div className="mt-auto pt-4">
              <div
                className="relative flex h-12 w-full cursor-pointer items-end gap-[2px] rounded-xl border border-white/5 bg-white/[0.02] px-2 pb-2 pt-2 select-none"
                onClick={(e) => {
                  if (trackDuration === 0) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const x = e.clientX - rect.left;
                  const pct = x / rect.width;
                  seekToSeconds(pct * trackDuration);
                }}
              >
                {Array.from({ length: 80 }).map((_, i) => {
                  const barProgress = (i / 80) * 100;
                  const isPlayed = barProgress <= trackProgress;
                  const heights = [40, 60, 80, 55, 70, 45, 85, 50, 65, 75];
                  const h = heights[i % heights.length];
                  return (
                    <div
                      key={i}
                      className={`flex-1 rounded-sm transition-colors ${
                        isPlayed
                          ? "bg-gradient-to-t from-[#ff4fa3] to-[#ff8a00]"
                          : "bg-white/15"
                      }`}
                      style={{ height: `${h}%` }}
                    />
                  );
                })}
                <div className="absolute bottom-1 left-3 text-xs text-white/60">
                  {formatDuration(currentTime)}
                </div>
                <div className="absolute bottom-1 right-3 text-xs text-white/60">
                  {trackDuration > 0 ? formatDuration(trackDuration) : "--:--"}
                </div>
              </div>
            </div>
          </div>

        {/* Up Next - Side Section (smaller) */}
        <section
          aria-label="Up next"
          className="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#090f1c]/80 shadow-[0_0_30px_rgba(0,0,0,0.3)] backdrop-blur-xl max-md:max-h-[50%] max-md:w-full max-md:flex-1 md:shrink-0 md:w-[clamp(300px,30vw,420px)]"
        >
            <header className="shrink-0 border-b border-white/10 px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <div className="min-w-0">
                  <h2 className="text-xs font-bold tracking-widest text-[#ff8a00]">UP NEXT</h2>
                  <p className="text-[11px] text-white/60">
                    {visiblePlaylist.length} of {playlist.length} included · Drag to reorder
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  {playlist.length > 0 && (
                    <button
                      type="button"
                      onClick={resetPlaylist}
                      className="flex min-h-11 items-center gap-1 rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2.5 text-[11px] font-bold text-cyan-400 transition hover:bg-cyan-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70"
                    >
                      <RotateCcw size={12} aria-hidden="true" />
                      Reset
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (sessionRunning || isPlaying) {
                        setShowClearPlaylistConfirm(true);
                      } else {
                        clearPlaylist();
                      }
                    }}
                    className="flex min-h-11 items-center gap-1 rounded-md border border-orange-500/30 bg-orange-500/10 px-2.5 text-[11px] font-bold text-orange-400 transition hover:bg-orange-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70"
                  >
                    <X size={12} aria-hidden="true" />
                    Clear
                  </button>
                  {hiddenTrackIds.size > 0 && (
                    <button
                      type="button"
                      onClick={() => setHiddenTrackIds(new Set())}
                      aria-label={`Restore ${hiddenTrackIds.size} excluded ${hiddenTrackIds.size === 1 ? "track" : "tracks"}`}
                      className="flex min-h-11 items-center gap-1 rounded-md border border-blue-500/30 bg-blue-500/10 px-2.5 text-[11px] font-bold text-blue-400 transition hover:bg-blue-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70"
                    >
                      <RotateCcw size={12} aria-hidden="true" />
                      Restore ({hiddenTrackIds.size})
                    </button>
                  )}
                </div>
              </div>
            </header>

            <div data-queue-scroll className="@container flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain px-2 py-2">
              {playlist.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-center">
                  <Music size={36} className="text-white/20 mb-3" />
                  <p className="text-white/40 text-xs">No tracks queued</p>
                </div>
              ) : (
                (() => {
                  const upcoming = playlist.slice(currentIndex).map((track, i) => ({ track, originalIndex: currentIndex + i }));
                  const completed = playlist.slice(0, currentIndex).map((track, i) => ({ track, originalIndex: i }));
                  const reordered = [...upcoming, ...completed];

                  return (
                    <SortableTrackList
                      ids={reordered.map(({ track }) => track.id)}
                      onReorder={reorderPlaylistByIds}
                    >
                      <div className="flex flex-col gap-1.5">
                        {reordered.map(({ track, originalIndex }) => renderQueueRow(track, originalIndex, "button"))}
                      </div>
                    </SortableTrackList>
                  );
                })()
              )}
            </div>

            {/* Session Info */}
            <footer className="shrink-0 border-t border-white/10 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
              <div className="grid grid-cols-2 gap-2 text-center">
                <div>
                  <p className="text-xl font-bold tabular-nums text-white">{visiblePlaylist.length}</p>
                  <p className="text-[10px] uppercase tracking-wide text-white/60">Included tracks</p>
                </div>
                <div>
                  <p className="text-xl font-bold tabular-nums text-white">{formatSessionTime(totalSessionSeconds)}</p>
                  <p className="text-[10px] uppercase tracking-wide text-white/60">Total Time</p>
                </div>
              </div>
            </footer>
          </section>
        </div>
      </div>

      {/* Page-level dialogs: rendered OUTSIDE the fullscreen container, which is
          display:none unless the player is fullscreen. Inside it, these opened
          invisibly and the menu/button looked like it did nothing. */}
      {/* Delete Account Confirmation */}
      {showDeleteAccountConfirm && (
        <div className="eqho-dialog fixed inset-0 z-[200] flex items-center justify-center bg-black/70">
          <div className="bg-[#090f1c]/90 backdrop-blur-xl border border-red-500/30 rounded-2xl p-8 max-w-md text-center shadow-[0_0_40px_rgba(0,0,0,0.5)]">
            <Trash2 size={48} className="mx-auto mb-4 text-red-500" />
            <h3 className="text-2xl font-bold text-white mb-2">Delete Account?</h3>
            <p className="text-white/60 mb-6">This will permanently delete your account and all associated data including playlists, tracks, and subscription. This action cannot be undone.</p>
            <div className="flex gap-4 justify-center">
              <button
                onClick={() => setShowDeleteAccountConfirm(false)}
                disabled={deleteAccountLoading}
                className="px-6 py-3 rounded-xl border border-white/20 text-white hover:bg-white/10 transition disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={handleDeleteAccount}
                disabled={deleteAccountLoading}
                className="px-6 py-3 rounded-xl bg-red-600 text-white font-bold hover:bg-red-700 transition flex items-center gap-2 disabled:opacity-50"
              >
                {deleteAccountLoading ? (
                  <>
                    <Loader2 size={18} className="animate-spin" />
                    Deleting...
                  </>
                ) : (
                  <>
                    <Trash2 size={18} />
                    Delete Forever
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Permanent CLOUD playlist deletion confirmation (EQHO Cloud page → Manage
          Cloud Playlists). Safety check before the authoritative R2 + Supabase
          delete. z-[400] so it sits above the fixed mobile player and bottom nav. */}
      {showDeleteCloudPlaylistConfirm && (
        <div className="eqho-dialog fixed inset-0 z-[400] flex items-center justify-center bg-black/70 p-4">
          <div className="bg-[#090f1c]/90 backdrop-blur-xl border border-white/20 rounded-2xl p-8 max-w-md text-center shadow-[0_0_40px_rgba(0,0,0,0.5)]">
            <Trash2 size={48} className="mx-auto mb-4 text-red-500" />
            <h3 className="text-2xl font-bold text-white mb-2">Delete this playlist from the cloud?</h3>
            <p className="text-white/60 mb-2 font-medium">
              &quot;{showDeleteCloudPlaylistConfirm.name}&quot;
            </p>
            <p className="text-white/40 text-sm mb-6">
              This permanently removes the playlist and its audio from your EQHO cloud
              storage (Cloudflare R2) and every device that syncs this account. This cannot be undone.
            </p>
            <div className="flex gap-4 justify-center">
              <button
                type="button"
                onClick={() => setShowDeleteCloudPlaylistConfirm(null)}
                disabled={deletingCloudPlaylistId === showDeleteCloudPlaylistConfirm.id}
                className="px-6 py-3 rounded-xl border border-white/20 text-white hover:bg-white/10 transition disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleDeleteCloudPlaylist(showDeleteCloudPlaylistConfirm.id, showDeleteCloudPlaylistConfirm.name)}
                disabled={deletingCloudPlaylistId === showDeleteCloudPlaylistConfirm.id}
                className="px-6 py-3 rounded-xl bg-red-600 text-white font-bold hover:bg-red-500 transition disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {deletingCloudPlaylistId === showDeleteCloudPlaylistConfirm.id ? (
                  <><Loader2 size={16} className="animate-spin" /> Deleting…</>
                ) : (
                  "Yes, Delete"
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Mobile Player - Rendered outside isFullscreen container so it shows on mobile */}
      {showFullscreenMobilePlayer && (
        <div
          data-coach-overlay="mobile"
          className="fixed inset-0 z-[300] flex flex-col bg-gradient-to-b from-[#0a0a1a] via-[#120a20] to-[#0a1020] safe-area-inset"
          // Standalone: height tracks the real visual viewport on iPad Safari (see
          // the --coach-viewport-height effect), falling back to 100dvh elsewhere,
          // so the row-3 bottom controls stay inside the visible area.
          // Embedded: the coach's containing block is the embed player root (root
          // has container-type: size), so `inset-0` + height:100% bounds the coach
          // to the embed BOX instead of 100dvh. Without this the 100dvh overlay is
          // taller than the box and its bottom controls get clipped by the box's
          // overflow:hidden (the reported "coach controls obscured" bug).
          style={
            embedded
              ? { height: "100%", maxHeight: "100%" }
              : { height: "var(--coach-viewport-height, 100dvh)", maxHeight: "var(--coach-viewport-height, 100dvh)" }
          }
        >
          {/* Session Finished Mobile Takeover */}
          {showSessionFinished && (
            <div className="absolute inset-0 z-[350] flex flex-col items-center justify-center bg-gradient-to-br from-[#0a0a1a] via-[#120a20] to-[#0a1020] px-6">
              <div className="absolute inset-0 overflow-hidden">
                <div className="absolute -top-1/2 -left-1/2 w-full h-full bg-gradient-to-br from-[#ff4fa3]/20 to-transparent rounded-full blur-3xl animate-pulse" />
                <div className="absolute -bottom-1/2 -right-1/2 w-full h-full bg-gradient-to-tl from-[#ff8a00]/20 to-transparent rounded-full blur-3xl animate-pulse" style={{ animationDelay: '1s' }} />
              </div>
              <div className="relative z-10 flex flex-col items-center text-center">
                <div className="w-20 h-20 rounded-full bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] flex items-center justify-center mb-6 shadow-[0_0_60px_rgba(255,79,179,0.5)]">
                  <svg className="w-10 h-10 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <h1 className="text-3xl font-black tracking-tight mb-2 bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] bg-clip-text text-transparent">SESSION COMPLETE</h1>
                <p className="text-lg text-white/70 mb-6">All {playlist.length} tracks finished</p>
                <div className="flex gap-6 mb-8">
                  <div className="text-center">
                    <p className="text-2xl font-bold text-white">{playlist.length}</p>
                    <p className="text-[10px] text-white/50 uppercase">Tracks</p>
                  </div>
                  <div className="text-center">
                    <p className="text-2xl font-bold text-white">{playlistRepeats}</p>
                    <p className="text-[10px] text-white/50 uppercase">Rounds</p>
                  </div>
                  <div className="text-center">
                    <p className="text-2xl font-bold text-white">{formatSessionTime(totalSessionSeconds)}</p>
                    <p className="text-[10px] text-white/50 uppercase">Time</p>
                  </div>
                </div>
                <div className="flex flex-col gap-3 w-full">
                  <button onClick={() => { setShowSessionFinished(false); setFinishedTracks(new Set()); setCurrentIndex(0); toggleSession(); }} className="w-full py-3 rounded-xl bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white font-bold">Start New Session</button>
                  <button onClick={() => { setShowSessionFinished(false); setShowFullscreenMobilePlayer(false); }} className="w-full py-3 rounded-xl border border-white/20 text-white font-medium">Exit Fullscreen</button>
                </div>
              </div>
            </div>
          )}

          {/* The full-screen gap countdown is now rendered once at the app root
              (SharedGapCountdown), so this view no longer needs its own overlay. */}

          {/* Header */}
          <div className="flex items-center justify-between px-4 py-2 pt-[env(safe-area-inset-top)] shrink-0">
            <button type="button" onClick={() => setShowFullscreenMobilePlayer(false)} className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center relative z-10">
              <X size={18} className="text-white" />
            </button>
            <h2 className="eqho-brand-label text-xs font-bold tracking-[0.15em] bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] bg-clip-text text-transparent">
              {currentTrack ? "NOW PLAYING" : "COACH VIEW"}
            </h2>
            <div className="w-9 h-9" aria-hidden="true" />
          </div>

          {/* No Session Loaded State */}
          {!currentTrack && playlist.length === 0 && (
            <div className="flex-1 flex flex-col items-center justify-center px-6 text-center">
              <div className="w-20 h-20 rounded-full bg-white/5 border border-white/10 flex items-center justify-center mb-6">
                <ListMusic size={32} className="text-white/30" />
              </div>
              <h2 className="text-2xl font-bold text-white/80 mb-2">No Session Loaded</h2>
              <p className="text-white/50 mb-8 max-w-xs">
                Add tracks to your playlist and start a session to use Coach View
              </p>
              <button
                onClick={() => setShowFullscreenMobilePlayer(false)}
                className="px-8 py-3 rounded-xl bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white font-bold shadow-lg shadow-pink-500/20"
              >
                Go Back
              </button>
            </div>
          )}

          {/* Main Content (only show when session is loaded).
              iPad Safari fix: a 3-row CSS grid (auto / minmax(0,1fr) / auto) reliably
              bounds the middle row so the queue's own scroll area scrolls instead of
              growing to fit content (the old nested flex `min-h-0` chain did not bound
              height on iOS, so the queue overlapped the bottom controls and clipped the
              last rows). Row 1 = header/now-playing block, row 2 = scrollable queue,
              row 3 = volume/bottom controls — controls are a real grid row, never
              layered over the queue. */}
          {(currentTrack || playlist.length > 0) && (
          <div className="eqho-coach-body flex-1 min-h-0 grid grid-rows-[auto_minmax(0,1fr)_auto_auto] overflow-hidden px-4">
            {/* ROW 1: Now Playing block (timer, track info, controls, waveform) */}
            <div className="min-h-0">
            {/* Session Remaining Timer - Large */}
            <div className="text-center py-4">
              <p className="text-[10px] text-white/40 uppercase tracking-widest mb-1">Session Remaining</p>
              <div className="text-5xl font-black tracking-tight tabular-nums leading-none">
                {isGapPaused ? (
                  <span className="countdown-flash bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] bg-clip-text text-transparent" key={gapCountdown}>{gapCountdown}</span>
                ) : (
                  <span className="text-white">{formatSessionTime(remainingSeconds)}</span>
                )}
              </div>
              <p className="text-[10px] text-white/40 mt-1">
                {isGapPaused ? "Next Track In" : `${visiblePlaylist.length} tracks + ${gapSeconds}s gaps`}
              </p>
            </div>

            {/* Rounds Counter */}
            {playlistRepeats > 1 && (
              <div className="flex items-center justify-center gap-3 py-2 mb-2">
                <div className="flex items-center gap-2 px-4 py-2 rounded-full bg-white/5 border border-white/10">
                  <Repeat size={14} className="text-[#ff8a00]" />
                  <span className="text-sm font-bold text-white">
                    Round {playlistRound} <span className="text-white/50 font-normal">of</span> {playlistRepeats}
                  </span>
                </div>
              </div>
            )}

            {/* Track Info */}
            <div className="text-center mb-3">
              <h1 className="text-xl font-black text-white truncate px-2">
                {isGapPaused 
                  ? getNextTrackTitle()
                  : (currentTrack?.title || "No Track Selected")
                }
              </h1>
              {!isGapPaused && currentTrack && (completionCounts[currentTrack.id] || 0) > 0 && (
                <div className="flex justify-center mt-1.5">
                  <PlayCountBadge count={completionCounts[currentTrack.id] || 0} />
                </div>
              )}
              <p className="text-sm text-white/70 tabular-nums mt-1">
                {currentTime > 0 || isPlaying ? `${String(Math.floor(currentTime / 60)).padStart(2, "0")}:${String(Math.floor(currentTime % 60)).padStart(2, "0")}` : "00:00"}
                {trackDuration > 0 && <span className="text-white/40"> / {formatDuration(trackDuration)}</span>}
              </p>
              <p className="text-xs text-white/50">
                {isGapPaused 
                  ? (() => {
                      const upcomingIdx = nextUpTrackId
                        ? visiblePlaylist.findIndex(t => t.id === nextUpTrackId)
                        : -1;
                      return upcomingIdx >= 0
                        ? `Track ${upcomingIdx + 1} of ${visiblePlaylist.length}`
                        : `Track ${visiblePlaylist.length} of ${visiblePlaylist.length}`;
                    })()
                  : (currentTrack ? `Track ${getVisibleIndex(currentTrack.id) + 1} of ${visiblePlaylist.length}` : "Upload tracks to begin")
                }
              </p>
            </div>

            {(sessionRunning || isPlaying) && !lockNoticeDismissed && (
              <DeviceLockNotice className="mb-3" onDismiss={() => setLockNoticeDismissed(true)} />
            )}

            {/* Playback Controls */}
            <div className="flex items-center justify-center gap-6 mb-3">
              <button onClick={handleSkipBackClick} className="w-12 h-12 rounded-full border border-white/20 bg-white/[0.06] flex items-center justify-center">
                <StepBack size={22} className="text-white" />
              </button>
              <button onClick={handlePauseClick} disabled={!currentTrack && playlist.length === 0} className="eqho-primary-fill w-16 h-16 rounded-full bg-gradient-to-r from-pink-500 to-orange-500 text-white flex items-center justify-center disabled:opacity-40 shadow-[0_0_30px_rgba(255,79,179,0.4)]">
                {isGapPaused && !isGapHeld ? (
                  <span className="flex flex-col items-center leading-none" aria-label="Pause countdown">
                    <span className="text-xl font-black tabular-nums countdown-flash">{gapCountdown}</span>
                    <Pause size={12} aria-hidden="true" />
                  </span>
                ) : isPlaying ? <Pause size={28} /> : <Play size={28} className="ml-1" />}
              </button>
              <button onClick={handleSkipForwardClick} className="w-12 h-12 rounded-full border border-white/20 bg-white/[0.06] flex items-center justify-center">
                <StepForward size={22} className="text-white" />
              </button>
            </div>
            <PlayerVolumeControl
              volume={volume}
              muted={isMuted}
              onVolumeChange={applyVolume}
              onToggleMute={() => setIsMuted((m) => !m)}
              useDeviceButtons={iosVolumeControl}
              size="md"
              className="mb-3 justify-center"
            />

            {/* Waveform Progress Bar — tap OR drag to seek (Pointer Events, same as
                the main mobile player). touch-none prevents mid-scrub page scroll. */}
            <div
              className="relative flex h-10 w-full cursor-pointer items-end gap-[2px] rounded-xl border border-white/5 bg-white/[0.02] px-2 pb-2 pt-2 mb-3 touch-none select-none"
              onPointerDown={(e) => {
                if (trackDuration === 0) return;
                waveformScrubbingRef.current = true;
                e.currentTarget.setPointerCapture(e.pointerId);
                const rect = e.currentTarget.getBoundingClientRect();
                const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                seekToSeconds(pct * trackDuration);
              }}
              onPointerMove={(e) => {
                if (!waveformScrubbingRef.current || trackDuration === 0) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                seekToSeconds(pct * trackDuration);
              }}
              onPointerUp={(e) => {
                waveformScrubbingRef.current = false;
                if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
              }}
              onPointerCancel={() => { waveformScrubbingRef.current = false; }}
            >
              {Array.from({ length: 50 }).map((_, i) => {
                const barProgress = (i / 50) * 100;
                const isPlayed = barProgress <= trackProgress;
                const heights = [40, 60, 80, 55, 70, 45, 85, 50, 65, 75];
                return (
                  <div key={i} className={`flex-1 rounded-sm transition-colors ${isPlayed ? "bg-gradient-to-t from-[#ff4fa3] to-[#ff8a00]" : "bg-white/15"}`} style={{ height: `${heights[i % heights.length]}%` }} />
                );
              })}
              <div className="absolute bottom-0.5 left-2 text-[9px] text-white/60">{formatDuration(currentTime)}</div>
              <div className="absolute bottom-0.5 right-2 text-[9px] text-white/60">{trackDuration > 0 ? formatDuration(trackDuration) : "--:--"}</div>
            </div>

            </div>
            {/* ROW 2: Up Next Queue — the single flexible, independently scrollable
                area. `min-h-0 h-full` lets the grid row (minmax(0,1fr)) bound it so its
                inner list scrolls rather than expanding over the controls below. */}
            <div className="min-h-0 h-full flex flex-col bg-[#090f1c]/60 rounded-xl border border-white/10 overflow-hidden">
              <div className="flex items-center justify-between px-3 py-2 border-b border-white/10 shrink-0">
                <h3 className="text-[10px] font-bold tracking-widest text-[#ff8a00]">UP NEXT</h3>
                <div className="flex items-center gap-2">
                  {playlist.length > 0 && (
                    <button onClick={resetPlaylist} className="px-2 py-1 rounded bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 text-[9px] font-bold flex items-center gap-1">
                      <RotateCcw size={10} />
                      Reset
                    </button>
                  )}
                  <button onClick={() => { if (sessionRunning || isPlaying) { setShowClearPlaylistConfirm(true); } else { clearPlaylist(); } }} className="px-2 py-1 rounded bg-orange-500/10 border border-orange-500/30 text-orange-400 text-[9px] font-bold">Clear</button>
                </div>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y [-webkit-overflow-scrolling:touch]">
                {visiblePlaylist.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full py-6">
                    <ListMusic size={32} className="text-white/20 mb-2" />
                    <p className="text-white/40 text-xs">No tracks in queue</p>
                  </div>
                ) : (
                  <div className="p-2 pb-[calc(env(safe-area-inset-bottom)+16px)]">
                    <SortableTrackList
                      ids={playlist.map((t) => t.id)}
                      onReorder={reorderPlaylistByIds}
                    >
                    {playlist.map((track, idx) => {
                      const isCurrent = currentTrack?.id === track.id;
                      const isFinished = finishedTracks.has(track.id);
                      const isHidden = hiddenTrackIds.has(track.id);
                      return (
                        <SortableTrackItem key={track.id} id={track.id} onClick={() => { if (!isHidden) { setCurrentIndex(idx); togglePlayPause(track); } }} className={`grid grid-cols-[20px_28px_minmax(0,1fr)_auto] items-center gap-2 px-2 py-1.5 mb-1 rounded-lg cursor-pointer transition min-h-[52px] ${isHidden ? "opacity-40 border border-dashed border-white/10" : isCurrent ? "bg-gradient-to-r from-pink-500/20 to-orange-500/10 border border-pink-500/30" : isFinished ? "bg-green-500/10 border border-green-500/20" : "bg-white/[0.02] border border-transparent hover:bg-white/[0.05]"}`}>
                          <TrackDragHandle className="flex items-center justify-center -ml-0.5 text-white/25 hover:text-white/70 active:text-white bg-transparent border-0 p-0.5">
                            <GripVertical size={14} />
                          </TrackDragHandle>
                          <span className={`text-[10px] font-bold text-center ${isHidden ? "text-white/20" : isCurrent ? "text-pink-400" : isFinished ? "text-green-400" : "text-white/40"}`}>{idx + 1}</span>
                          <p className={`text-xs min-w-0 overflow-hidden text-ellipsis whitespace-nowrap ${isHidden ? "text-white/25 line-through" : isCurrent ? "text-white font-semibold" : isFinished ? "text-green-300" : "text-white/70"}`}>{track.title}</p>
                          <div className="flex items-center justify-end gap-1">
                            {isHidden && <span className="text-[8px] text-white/30">Hidden</span>}
                            {!isHidden && isCurrent && isPlaying && <div className="w-2 h-2 rounded-full bg-pink-500 animate-pulse" />}
                            {!isHidden && isFinished && !isCurrent && <Check size={12} className="text-green-400" />}
                            {renderTrackPlaysControl(track, isCurrent, "inline")}
                          </div>
                        </SortableTrackItem>
                      );
                    })}
                    </SortableTrackList>
                  </div>
                )}
              </div>
            </div>

            {/* ROW 3: Session controls — Gap, Back-to-Back, Total Session Time and
                Repeats. COLLAPSIBLE, mirroring the normal mobile player's bottom bar
                (shared `bottomBarExpanded` state + the same Chevron/"Hide controls"
                handle). The handle is always visible as a real grid row; the
                Gap/B2B/Time/Reps grid renders only when expanded. Collapsing hands
                the freed height back to the Up Next queue (row 2), so the controls
                can be hidden on demand and never crowd or overlap the queue. Styling,
                icons and handlers mirror the main player's session bar. */}
            <div className="shrink-0 pt-1">
              <button
                type="button"
                onClick={() => setCoachControlsExpanded((v) => !v)}
                aria-expanded={coachControlsExpanded}
                aria-label={coachControlsExpanded ? "Hide session controls" : "Show session controls"}
                className="group mb-1 flex w-full items-center justify-center gap-1.5 py-1 text-white/50 transition-colors active:text-white/80"
              >
                {coachControlsExpanded ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
                <span className="text-[10px] font-medium uppercase tracking-wide">
                  {coachControlsExpanded ? "Hide controls" : "Session controls"}
                </span>
              </button>
              {coachControlsExpanded && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {/* Gap Between Routines */}
              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#090f1c]/60 px-2 py-1.5">
                <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-white/50 text-white/80">
                  <Users size={14} />
                </div>
                <div className="min-w-0">
                  <div className="text-[8px] font-semibold tracking-wide text-white/50 uppercase leading-none mb-1">Gap</div>
                  <div className="flex items-center rounded-md border border-white/15 bg-white/5">
                    <button type="button" aria-label="Decrease gap" onClick={() => updateGapSeconds((v) => Math.max(0, v - 5))} className="grid h-7 w-7 place-items-center text-white/70 active:bg-white/10 rounded-l-md"><Minus size={12} /></button>
                    <span className="px-1 text-xs font-bold text-white tabular-nums min-w-[32px] text-center">{gapSeconds}s</span>
                    <button type="button" aria-label="Increase gap" onClick={() => updateGapSeconds((v) => Math.min(120, v + 5))} className="grid h-7 w-7 place-items-center text-white/70 active:bg-white/10 rounded-r-md"><Plus size={12} /></button>
                  </div>
                </div>
              </div>

              {/* Back to Back */}
              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#090f1c]/60 px-2 py-1.5">
                <div className={`grid h-8 w-8 shrink-0 place-items-center rounded-full border ${backToBack ? "border-pink-500 text-pink-500" : "border-pink-500/50 text-pink-500/50"}`}>
                  <RefreshCw size={14} />
                </div>
                <div className="min-w-0">
                  <div className="text-[8px] font-semibold tracking-wide text-white/50 uppercase leading-none mb-1">Play twice</div>
                  <button type="button" role="switch" aria-checked={backToBack} aria-label="Play each routine twice"
                  onClick={() => updateBackToBack((v) => !v)} className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-white">{backToBack ? "On" : "Off"}</span>
                    <div className={`h-5 w-9 rounded-full border p-0.5 transition-colors ${backToBack ? "border-pink-500 bg-pink-500/30" : "border-white/25 bg-white/10"}`}>
                      <div className={`h-4 w-4 rounded-full transition-transform ${backToBack ? "translate-x-4 bg-pink-500" : "translate-x-0 bg-white/40"}`} />
                    </div>
                  </button>
                </div>
              </div>

              {/* Total Session Time */}
              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#090f1c]/60 px-2 py-1.5">
                <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-orange-400 text-orange-400">
                  <Clock size={15} />
                </div>
                <div className="min-w-0">
                  <div className="text-[8px] font-semibold tracking-wide text-white/50 uppercase leading-none mb-1">Time</div>
                  <div className="text-sm font-bold text-white tabular-nums leading-none">{formatSessionTime(totalSessionSeconds)}</div>
                </div>
              </div>

              {/* Repeat Playlist */}
              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#090f1c]/60 px-2 py-1.5">
                <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-cyan-400 text-cyan-400">
                  <Repeat size={14} />
                </div>
                <div className="min-w-0">
                  <div className="text-[8px] font-semibold tracking-wide text-white/50 uppercase leading-none mb-1">Playlist repeats</div>
                  <div className="flex items-center rounded-md border border-cyan-400/30 bg-cyan-400/5">
                    <button type="button" aria-label="Decrease playlist repeats" onClick={() => updatePlaylistRepeats((v) => Math.max(1, v - 1))} className="grid h-7 w-7 place-items-center text-cyan-300 active:bg-cyan-400/10 rounded-l-md"><Minus size={12} /></button>
                    <span className="px-1 text-xs font-bold text-white tabular-nums min-w-[30px] text-center">{playlistRepeats === 1 ? "Off" : `${playlistRepeats}x`}</span>
                    <button type="button" aria-label="Increase playlist repeats" onClick={() => updatePlaylistRepeats((v) => Math.min(99, v + 1))} className="grid h-7 w-7 place-items-center text-cyan-300 active:bg-cyan-400/10 rounded-r-md"><Plus size={12} /></button>
                  </div>
                </div>
              </div>
              </div>
              )}
            </div>

          </div>
          )}

          {/* Bottom Safe Area */}
          <div className="h-[env(safe-area-inset-bottom)] shrink-0" />
        </div>
      )}

      {/* Change Password (email-confirmed) — top level so it renders in both the
          desktop and mobile settings views. It was previously nested inside the
          fullscreen-only container (display:none when not fullscreen), so tapping
          "Change Password" from Settings appeared to do nothing. z-[400] keeps it
          above the fixed mobile player (z-[300]) and settings screens. */}
      {showChangePasswordModal && (
        <div className="eqho-dialog fixed inset-0 z-[400] flex items-center justify-center bg-black/70 p-4">
          <div className="bg-[#090f1c]/90 backdrop-blur-xl border border-white/15 rounded-2xl p-8 max-w-md w-full text-center shadow-[0_0_40px_rgba(0,0,0,0.5)]">
            {changePwStep === 'confirm' ? (
              <>
                <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-gradient-to-br from-[#ff4fa3] to-[#ff8a00] flex items-center justify-center">
                  <KeyRound size={26} className="text-white" />
                </div>
                <h3 className="text-2xl font-bold text-white mb-2">Confirm password change</h3>
                <p className="text-white/60 mb-2">
                  For your security, we&apos;ll send a password-change link to:
                </p>
                <p className="text-white font-semibold mb-6 break-all">
                  {changePwEmail ?? 'your account email'}
                </p>
                {changePwError && (
                  <p className="text-red-400 text-sm mb-4">{changePwError}</p>
                )}
                <div className="flex gap-4 justify-center">
                  <button
                    onClick={() => setShowChangePasswordModal(false)}
                    disabled={changePwLoading}
                    className="px-6 py-3 rounded-xl border border-white/20 text-white hover:bg-white/10 transition disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={sendChangePasswordEmail}
                    disabled={changePwLoading || !changePwEmail}
                    className="px-6 py-3 rounded-xl bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white font-bold hover:scale-[1.02] transition flex items-center gap-2 disabled:opacity-50 disabled:hover:scale-100"
                  >
                    {changePwLoading ? (
                      <>
                        <Loader2 size={18} className="animate-spin" />
                        Sending…
                      </>
                    ) : (
                      <>
                        <Mail size={18} />
                        Send confirmation email
                      </>
                    )}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-gradient-to-br from-[#ff4fa3] to-[#ff8a00] flex items-center justify-center">
                  <Mail size={26} className="text-white" />
                </div>
                <h3 className="text-2xl font-bold text-white mb-2">Check your email</h3>
                <p className="text-white/60 mb-6">
                  We&apos;ve sent a secure password-change link to{' '}
                  <span className="text-white font-semibold break-all">
                    {changePwEmail ? maskEmail(changePwEmail) : 'your email'}
                  </span>
                  . Open the link to choose a new password.
                </p>
                {changePwError && (
                  <p className="text-red-400 text-sm mb-4">{changePwError}</p>
                )}
                <div className="flex flex-col gap-3">
                  <button
                    onClick={sendChangePasswordEmail}
                    disabled={changePwCooldown > 0 || changePwLoading}
                    className="w-full py-3 rounded-xl border border-white/20 text-white hover:bg-white/10 transition flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {changePwLoading ? (
                      <>
                        <Loader2 size={16} className="animate-spin" />
                        Sending…
                      </>
                    ) : changePwCooldown > 0 ? (
                      `Resend email (${changePwCooldown}s)`
                    ) : (
                      'Resend email'
                    )}
                  </button>
                  <button
                    onClick={() => setShowChangePasswordModal(false)}
                    className="w-full py-3 rounded-xl bg-white/5 border border-white/10 text-white/80 hover:bg-white/10 transition"
                  >
                    Back to Settings
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Cancel Subscription Confirmation — top level so it renders in both the
          desktop and mobile settings views (outside the fullscreen-only container,
          which is display:none when not fullscreen and would hide a nested modal). */}
      {showCancelSubConfirm && (
        <div className="eqho-dialog fixed inset-0 z-[400] flex items-center justify-center bg-black/70 p-4">
          <div className="bg-[#090f1c]/95 backdrop-blur-xl border border-red-500/30 rounded-2xl p-8 max-w-md text-center shadow-[0_0_40px_rgba(0,0,0,0.5)]">
            <AlertTriangle size={48} className="mx-auto mb-4 text-[#ff8a00]" />
            <h3 className="text-2xl font-bold text-white mb-2">Cancel subscription?</h3>
            <p className="text-white/60 mb-6">
              You&apos;ll keep full access to EQHO Player until the end of your current billing period. After that, your account returns to the free plan.
            </p>
            {subActionError && (
              <p className="text-red-400 text-sm mb-4">{subActionError}</p>
            )}
            <div className="flex gap-4 justify-center">
              <button
                onClick={() => setShowCancelSubConfirm(false)}
                disabled={cancelSubLoading}
                className="px-6 py-3 rounded-xl border border-white/20 text-white hover:bg-white/10 transition disabled:opacity-50"
              >
                Keep subscription
              </button>
              <button
                onClick={handleCancelSubscription}
                disabled={cancelSubLoading}
                className="px-6 py-3 rounded-xl bg-red-600 text-white font-bold hover:bg-red-700 transition flex items-center gap-2 disabled:opacity-50"
              >
                {cancelSubLoading ? (
                  <>
                    <Loader2 size={18} className="animate-spin" />
                    Canceling...
                  </>
                ) : (
                  "Yes, cancel"
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Send to Session Confirmation - Mobile (outside isFullscreen container) */}
      {showSendToSessionConfirm && (
        <div className="eqho-dialog fixed inset-0 z-[400] flex items-center justify-center bg-black/70 desktop:hidden">
          <div className="bg-[#090f1c]/95 backdrop-blur-xl border border-white/20 rounded-2xl p-6 mx-4 max-w-sm text-center shadow-[0_0_40px_rgba(0,0,0,0.5)]">
            <ListMusic size={40} className="mx-auto mb-3 text-[#ff8a00]" />
            <h3 className="text-xl font-bold text-white mb-2">Replace Current Playlist?</h3>
            <p className="text-white/60 text-sm mb-5">Loading &quot;{showSendToSessionConfirm.name}&quot; will replace your current session playlist.</p>
            <div className="flex gap-3 justify-center">
              <button
                onClick={() => setShowSendToSessionConfirm(null)}
                className="px-5 py-2.5 rounded-xl border border-white/20 text-white hover:bg-white/10 transition text-sm"
              >
                Cancel
              </button>
              <button
                onClick={confirmSendPlaylistToSession}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white font-bold hover:shadow-[0_0_20px_rgba(255,122,0,0.4)] transition text-sm"
              >
                Yes, Replace
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pause Confirmation - Mobile (outside isFullscreen container) */}
      {showPauseConfirm && (
        <div className="eqho-dialog fixed inset-0 z-[400] flex items-center justify-center bg-black/70 desktop:hidden">
          <div className="bg-[#090f1c]/95 backdrop-blur-xl border border-orange-500/30 rounded-2xl p-6 mx-4 max-w-sm text-center shadow-[0_0_40px_rgba(0,0,0,0.5)]">
            <AlertTriangle size={40} className="mx-auto mb-3 text-orange-400" />
            <h3 className="text-xl font-bold text-white mb-2">Pause Playback?</h3>
            <p className="text-white/60 text-sm mb-5">Are you sure you want to pause the current session?</p>
            <div className="flex gap-3 justify-center">
              <button
                onClick={() => setShowPauseConfirm(false)}
                className="px-5 py-2.5 rounded-xl border border-white/20 text-white hover:bg-white/10 transition text-sm"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  setShowPauseConfirm(false);
                  if (audioRef.current) {
                    audioRef.current.pause();
                    setIsPlaying(false);
                  }
                }}
                className="px-5 py-2.5 rounded-xl bg-orange-500 text-white font-bold hover:bg-orange-600 transition text-sm"
              >
                Yes, Pause
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Skip Forward Confirmation - Mobile (outside isFullscreen container) */}
      {showSkipForwardConfirm && (
        <div className="eqho-dialog fixed inset-0 z-[400] flex items-center justify-center bg-black/70 desktop:hidden">
          <div className="bg-[#090f1c]/95 backdrop-blur-xl border border-white/20 rounded-2xl p-6 mx-4 max-w-sm text-center shadow-[0_0_40px_rgba(0,0,0,0.5)]">
            <StepForward size={40} className="mx-auto mb-3 text-pink-400" />
            <h3 className="text-xl font-bold text-white mb-2">Skip to Next Track?</h3>
            <p className="text-white/60 text-sm mb-5">Are you sure you want to skip to the next track?</p>
            <div className="flex gap-3 justify-center">
              <button
                onClick={() => setShowSkipForwardConfirm(false)}
                className="px-5 py-2.5 rounded-xl border border-white/20 text-white hover:bg-white/10 transition text-sm"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  setShowSkipForwardConfirm(false);
                  setTimeout(() => goToNextTrack(), 50);
                }}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white font-bold hover:shadow-[0_0_20px_rgba(255,122,0,0.4)] transition text-sm"
              >
                Yes, Skip
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Skip Back Confirmation - Mobile (outside isFullscreen container) */}
      {showSkipBackConfirm && (
        <div className="eqho-dialog fixed inset-0 z-[400] flex items-center justify-center bg-black/70 desktop:hidden">
          <div className="bg-[#090f1c]/95 backdrop-blur-xl border border-white/20 rounded-2xl p-6 mx-4 max-w-sm text-center shadow-[0_0_40px_rgba(0,0,0,0.5)]">
            <StepBack size={40} className="mx-auto mb-3 text-cyan-400" />
            <h3 className="text-xl font-bold text-white mb-2">Skip to Previous Track?</h3>
            <p className="text-white/60 text-sm mb-5">Are you sure you want to go back to the previous track?</p>
            <div className="flex gap-3 justify-center">
              <button
                onClick={() => setShowSkipBackConfirm(false)}
                className="px-5 py-2.5 rounded-xl border border-white/20 text-white hover:bg-white/10 transition text-sm"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  setShowSkipBackConfirm(false);
                  setTimeout(() => goToPreviousTrack(), 50);
                }}
                className="px-5 py-2.5 rounded-xl bg-cyan-500 text-white font-bold hover:bg-cyan-600 transition text-sm"
              >
                Yes, Go Back
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Skip Forward Confirmation - Desktop (outside isFullscreen container).
          Rendered here (not inside the fullscreen view) so it appears on the normal
          desktop main screen too. Previously the only desktop copy lived inside the
          isFullscreen container, which is `hidden` off-fullscreen — so the confirm
          state was set but never shown and the skip button appeared to do nothing.
          Gated on !isFullscreen: while desktop fullscreen is active the in-container
          copy (inside fullscreenRef) handles it, since the browser Fullscreen API only
          renders that subtree. This avoids a doubled overlay in the CSS-fallback case. */}
      {showSkipForwardConfirm && !isFullscreen && (
        <div className="eqho-dialog fixed inset-0 z-[400] hidden desktop:flex items-center justify-center bg-black/70">
          <div className="bg-[#090f1c]/90 backdrop-blur-xl border border-white/20 rounded-2xl p-8 max-w-md text-center shadow-[0_0_40px_rgba(0,0,0,0.5)]">
            <StepForward size={48} className="mx-auto mb-4 text-pink-400" />
            <h3 className="text-2xl font-bold text-white mb-2">Skip to Next Track?</h3>
            <p className="text-white/60 mb-6">Are you sure you want to skip to the next track?</p>
            <div className="flex gap-4 justify-center">
              <button
                onClick={() => setShowSkipForwardConfirm(false)}
                className="px-6 py-3 rounded-xl border border-white/20 text-white hover:bg-white/10 transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowSkipForwardConfirm(false);
                  setTimeout(() => goToNextTrack(), 50);
                }}
                className="px-6 py-3 rounded-xl bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white font-bold hover:shadow-[0_0_20px_rgba(255,122,0,0.4)] transition"
              >
                Yes, Skip
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Skip Back Confirmation - Desktop (outside isFullscreen container).
          Gated on !isFullscreen; the in-fullscreen copy handles real browser fullscreen. */}
      {showSkipBackConfirm && !isFullscreen && (
        <div className="eqho-dialog fixed inset-0 z-[400] hidden desktop:flex items-center justify-center bg-black/70">
          <div className="bg-[#090f1c]/90 backdrop-blur-xl border border-white/20 rounded-2xl p-8 max-w-md text-center shadow-[0_0_40px_rgba(0,0,0,0.5)]">
            <StepBack size={48} className="mx-auto mb-4 text-cyan-400" />
            <h3 className="text-2xl font-bold text-white mb-2">Skip to Previous Track?</h3>
            <p className="text-white/60 mb-6">Are you sure you want to go back to the previous track?</p>
            <div className="flex gap-4 justify-center">
              <button
                onClick={() => setShowSkipBackConfirm(false)}
                className="px-6 py-3 rounded-xl border border-white/20 text-white hover:bg-white/10 transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowSkipBackConfirm(false);
                  setTimeout(() => goToPreviousTrack(), 50);
                }}
                className="px-6 py-3 rounded-xl bg-cyan-500 text-white font-bold hover:bg-cyan-600 transition"
              >
                Yes, Go Back
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clear Playlist Confirmation - Mobile (outside isFullscreen container) */}
      {showClearPlaylistConfirm && (
        <div className="eqho-dialog fixed inset-0 z-[400] flex items-center justify-center bg-black/70 desktop:hidden">
          <div className="bg-[#090f1c]/95 backdrop-blur-xl border border-orange-500/30 rounded-2xl p-6 mx-4 max-w-sm text-center shadow-[0_0_40px_rgba(0,0,0,0.5)]">
            <AlertTriangle size={40} className="mx-auto mb-3 text-[#ff8a00]" />
            <h3 className="text-xl font-bold text-white mb-2">Clear Playlist?</h3>
            <p className="text-white/60 text-sm mb-5">This will remove all tracks from your current session. The session will stop playing.</p>
            <div className="flex gap-3 justify-center">
              <button
                onClick={() => setShowClearPlaylistConfirm(false)}
                className="px-5 py-2.5 rounded-xl border border-white/20 text-white hover:bg-white/10 transition text-sm"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  setShowClearPlaylistConfirm(false);
                  clearPlaylist();
                }}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white font-bold hover:shadow-[0_0_20px_rgba(255,122,0,0.4)] transition text-sm"
              >
                Yes, Clear
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clear Library Confirmation - removes all saved playlists */}
      {showClearLibraryConfirm && (
        <div className="eqho-dialog fixed inset-0 z-[400] flex items-center justify-center bg-black/70 px-4">
          <div className="bg-[#090f1c]/95 backdrop-blur-xl border border-orange-500/30 rounded-2xl p-6 sm:p-8 max-w-md w-full text-center shadow-[0_0_40px_rgba(0,0,0,0.5)]">
            <AlertTriangle size={44} className="mx-auto mb-4 text-[#ff8a00]" />
            <h3 className="text-2xl font-bold text-white mb-2">Clear all playlists?</h3>
            <p className="text-white/60 mb-6">This will remove every saved playlist from your library. If a session is playing it will also stop. This cannot be undone.</p>
            <div className="flex gap-4 justify-center">
              <button
                onClick={() => setShowClearLibraryConfirm(false)}
                className="px-6 py-3 rounded-xl border border-white/20 text-white hover:bg-white/10 transition"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  setShowClearLibraryConfirm(false);
                  setSavedPlaylists([]);
                  clearPlaylist();
                }}
                className="px-6 py-3 rounded-xl bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white font-bold hover:shadow-[0_0_20px_rgba(255,122,0,0.4)] transition"
              >
                Yes, Clear All
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clear Playlist Confirmation - Desktop main screen (outside fullscreen container) */}
      {showClearPlaylistConfirm && (
        <div className="eqho-dialog fixed inset-0 z-[400] hidden desktop:flex items-center justify-center bg-black/70">
          <div className="bg-[#090f1c]/95 backdrop-blur-xl border border-orange-500/30 rounded-2xl p-8 max-w-md text-center shadow-[0_0_40px_rgba(0,0,0,0.5)]">
            <AlertTriangle size={48} className="mx-auto mb-4 text-[#ff8a00]" />
            <h3 className="text-2xl font-bold text-white mb-2">Clear Playlist?</h3>
            <p className="text-white/60 mb-6">This will remove all tracks from your current session. The session will stop playing.</p>
            <div className="flex gap-4 justify-center">
              <button
                onClick={() => setShowClearPlaylistConfirm(false)}
                className="px-6 py-3 rounded-xl border border-white/20 text-white hover:bg-white/10 transition"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  setShowClearPlaylistConfirm(false);
                  clearPlaylist();
                }}
                className="px-6 py-3 rounded-xl bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white font-bold hover:shadow-[0_0_20px_rgba(255,122,0,0.4)] transition"
              >
                Yes, Clear
              </button>
            </div>
          </div>
        </div>
      )}

      <PlaylistConflictDialog
        conflict={cloudConflict}
        uploadSupported={!isMobileBuild}
        onResolve={resolveCloudConflict}
        onCancel={() => setCloudConflict(null)}
      />

      {/* Remove Saved Playlist Confirmation - guards accidental "Clear" link clicks */}
      {playlistToRemove && (
        <div
          className="eqho-dialog fixed inset-0 z-[400] flex items-center justify-center bg-black/70 p-4"
          onClick={() => setPlaylistToRemove(null)}
        >
          <div
            className="bg-[#090f1c]/95 backdrop-blur-xl border border-orange-500/30 rounded-2xl p-8 max-w-md text-center shadow-[0_0_40px_rgba(0,0,0,0.5)]"
            onClick={(e) => e.stopPropagation()}
          >
            <AlertTriangle size={48} className="mx-auto mb-4 text-[#ff8a00]" />
            <h3 className="text-2xl font-bold text-white mb-2">Remove Playlist?</h3>
            <p className="text-white/60 mb-6">
              This will remove <strong className="text-white">{playlistToRemove.name}</strong> from your saved playlists. This can&apos;t be undone.
            </p>
            <div className="flex gap-4 justify-center">
              <button
                onClick={() => setPlaylistToRemove(null)}
                className="px-6 py-3 rounded-xl border border-white/20 text-white hover:bg-white/10 transition"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  setSavedPlaylists((prev) => prev.filter((p) => p.id !== playlistToRemove.id));
                  trackEvent("playlist_deleted");
                  setPlaylistToRemove(null);
                }}
                className="px-6 py-3 rounded-xl bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white font-bold hover:shadow-[0_0_20px_rgba(255,122,0,0.4)] transition"
              >
                Yes, Remove
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area - Desktop: 4-column grid, Mobile: single column.
          Below xl (1280px) the fixed columns are narrowed so landscape iPads and the
          12.9" portrait iPad (1024px) get a comfortable center panel instead of a
          cramped one (old fixed cols consumed ~780px, leaving ~244px at 1024px). The
          xl: overrides restore the exact original widths/gaps/padding, so desktop
          (>=1280px) is byte-for-byte unchanged. Height uses dvh so iPad Safari's
          dynamic toolbars don't clip the bottom row. */}
          <div
            data-normal-layout="desktop"
            className="hidden desktop:grid w-full grid-cols-[56px_200px_minmax(0,1fr)_280px] xl:grid-cols-[72px_268px_minmax(0,1fr)_380px] gap-2 xl:gap-3 overflow-hidden p-2 xl:p-3 pb-0"
          style={{
            // Reserve the MEASURED height of the fixed session-controls bar (same var
            // the mobile layout uses) instead of a hardcoded 100px. The desktop bar is
            // `flex-wrap`, so with a full active-session control set, at narrower widths,
            // or with larger accessibility fonts it wraps to 2+ rows and exceeds 100px —
            // which previously covered the bottom of the grid (e.g. the last playlist's
            // Download/delete buttons). The ResizeObserver keeps this var in sync.
            height: "calc(var(--eqho-vh, 100dvh) - var(--mobile-controls-height, 100px) - var(--promo-banner-height, 0px))",
            // Top safe-area inset for the desktop grid. iPad landscape now renders
            // this grid at real device width, so it must clear the iOS status bar
            // itself (the old global body inset is gone). box-sizing:border-box keeps
            // content inside the fixed height, so nothing overflows. env() is 0 on a
            // real desktop, so this stays 8px there — visually unchanged.
            paddingTop: "calc(0.5rem + env(safe-area-inset-top))",
            ...(coachViewActive ? { display: "none" } : {}),
          }}
          >

        {/* ICON RAIL - col-start-1 (desktop only) */}
        <aside className="relative col-start-1 h-full overflow-hidden">
          <nav className="flex h-full flex-col items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.03] backdrop-blur-sm py-4">
            {sidebarItems.map(({ icon: Icon, page, label, color }) => {
              const isActive = activePage === page;
              return (
                <button
                  key={page}
                  onClick={() => setActivePage(page)}
                  aria-label={label}
                  aria-pressed={isActive}
                  title={label}
                  className={`flex w-full min-h-11 flex-col items-center justify-center gap-1 px-0.5 py-1.5 rounded-xl transition-all ${
                    isActive
                      ? activeColors[color]
                      : "text-[#cbd5e1] hover:text-white hover:bg-white/[0.03]"
                  }`}
                >
                  <Icon size={20} aria-hidden="true" />
                  <span className="text-[9px] font-medium leading-tight">{label}</span>
                </button>
              );
            })}
            <Link
              href="/privacy-policy"
              aria-label="Privacy Policy"
              title="Privacy Policy"
              className="p-2.5 rounded-xl text-[#cbd5e1] hover:text-white hover:bg-gradient-to-r hover:from-[#ff4fa3]/20 hover:to-[#ff8a00]/20 transition mt-auto"
            >
              <Shield size={20} />
            </Link>
            {/* Sign out is hidden in the public demo — there is no session. */}
            {!demoMode && (
              <button
                onClick={handleLogout}
                className="p-2.5 rounded-xl text-red-400 hover:bg-red-500/10 transition"
              >
                <LogOut size={20} />
              </button>
            )}
          </nav>
        </aside>

        {activePage === "player" && (
          <>
            {/* UPLOAD/PLAYLISTS - col-start-2 */}
            <aside className="relative col-start-2 h-full overflow-hidden flex flex-col gap-2">
              <div
                onDrop={handleDropUpload}
                onDragOver={handleDragOverUpload}
                onDragEnter={handleDragEnterUpload}
                onDragLeave={handleDragLeaveUpload}
                className={`rounded-2xl border bg-white/[0.03] backdrop-blur-sm p-3 shadow-[0_0_30px_rgba(0,0,0,0.2)] flex-1 overflow-hidden flex flex-col transition ${
                  isDraggingUpload ? "border-cyan-300 bg-cyan-400/10" : "border-white/10"
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <h2 className="text-white uppercase tracking-[0.15em] text-[10px] font-black">Playlists</h2>
                  <button
                    type="button"
                    onClick={() => document.getElementById("file-upload-input")?.click()}
                    className={`${ADD_MUSIC_BTN} min-h-8 gap-1 px-2.5 text-[11px] [@media(pointer:coarse)]:min-h-11`}
                  >
                    + Add music folder
                  </button>
                </div>
                <input
                  id="file-upload-input"
                  type="file"
                  // @ts-expect-error - non-standard folder selection attributes
                  webkitdirectory=""
                  directory=""
                  multiple
                  onChange={(event) => {
                    const files = Array.from(event.target.files || []).filter((file) =>
                      file.type.startsWith("audio/") || 
                      file.name.endsWith(".mp3") || 
                      file.name.endsWith(".wav") || 
                      file.name.endsWith(".m4a")
                    );
                    if (files.length > 0) {
                      // One playlist per subfolder (handles a parent folder with many subfolders).
                      createPlaylistsFromFolderSelection(files);
                    }
                    event.target.value = "";
                  }}
                  className="hidden"
                />
                <PlaylistCloudPanel
                  variant="sidebar"
                  {...sharedPanelProps}
                  uploadInputId="file-upload-input"
                  onOpenPlaylist={(id) => {
                    const pl = savedPlaylists.find((p) => p.id === id);
                    if (!pl || pl.tracks.length === 0) return;
                    if (sessionRunning || isPlaying) {
                      setShowSendToSessionConfirm({ name: pl.name, tracks: pl.tracks });
                    } else {
                      maybeShowSessionTip(pl.tracks.length);
                      setPlaylist(pl.tracks);
                      setCurrentPlaylistName(pl.name);
                      setCurrentIndex(0);
                      setCurrentTrack(pl.tracks[0]);
                    }
                  }}
                  onClear={(id) => {
                    const pl = savedPlaylists.find((p) => p.id === id);
                    if (pl) setPlaylistToRemove({ id: pl.id, name: pl.name });
                  }}
                  onRowDrop={(id, e) => {
                    e.preventDefault();
                    const trackJson = e.dataTransfer.getData("trackJson");
                    const trackId = e.dataTransfer.getData("trackId");
                    if (trackJson && trackId) {
                      const track: Track = JSON.parse(trackJson);
                      setSavedPlaylists((prev) => prev.map((p) => (p.id === id ? { ...p, tracks: [...p.tracks, track] } : p)));
                      setUploadedTracks((prev) => prev.filter((t) => t.id !== trackId));
                    }
                  }}
                />
              </div>
            </aside>

            {/* MIDDLE: UP NEXT (IN ORDER) */}
            <main className="relative col-start-3 h-full min-w-0 overflow-hidden flex flex-col gap-2">
              <Card className="relative flex-1 overflow-hidden bg-[#090f1c] p-3 md:p-4 flex flex-col">
                {renderQuickStart()}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-[10px] md:text-xs font-bold tracking-widest text-[#ff8a00]">RUNNING ORDER</h2>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {playlist.length > 0 && (
                      <button
                        onClick={resetPlaylist}
                        disabled={playlist.length === 0}
                        className="px-2 md:px-3 py-1 md:py-1.5 text-[9px] md:text-[10px] font-bold text-cyan-400 bg-cyan-500/10 border border-cyan-500/30 rounded-md hover:bg-cyan-500/20 transition flex items-center gap-1 disabled:opacity-30 disabled:cursor-not-allowed"
                      >
                        <RotateCcw size={12} />
                        Reset
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={restoreSessionDefaults}
                      title="Original order, all tracks included, 1 play each"
                      className="px-2 md:px-3 py-1 md:py-1.5 text-[9px] md:text-[10px] font-bold text-white/60 border border-white/15 rounded-md hover:bg-white/10 hover:text-white transition"
                    >
                      Restore defaults
                    </button>
                    <button
                      onClick={() => {
                        console.log("[v0] Clear Playlist clicked, sessionRunning:", sessionRunning, "isPlaying:", isPlaying, "playlist length:", playlist.length);
                        if (sessionRunning || isPlaying) {
                          setShowClearPlaylistConfirm(true);
                        } else {
                          clearPlaylist();
                        }
                      }}
                      disabled={playlist.length === 0}
                      className="px-2 md:px-3 py-1 md:py-1.5 text-[9px] md:text-[10px] font-bold text-white bg-[#ff8a00]/20 border border-[#ff8a00]/50 rounded-md hover:bg-[#ff8a00]/30 hover:border-[#ff8a00]/70 transition disabled:opacity-30 disabled:cursor-not-allowed"
                    >
                      Clear Playlist
                    </button>
                    <button
                      type="button"
                      onClick={moveHiddenTracksToBottom}
                      disabled={!hiddenCanMoveToBottom}
                      title={hiddenTrackIds.size === 0 ? "No hidden tracks to move" : hiddenCanMoveToBottom ? "Group hidden tracks under the included ones" : "Hidden tracks are already at the bottom"}
                      className="px-2 md:px-3 py-1 md:py-1.5 text-[9px] md:text-[10px] font-bold text-white/70 border border-white/15 rounded-md hover:bg-white/10 hover:text-white transition flex items-center gap-1 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                    >
                      <ArrowDownToLine size={12} aria-hidden="true" />
                      Move hidden to bottom
                    </button>
                    {hiddenTrackIds.size > 0 && (
                      <button
                        onClick={() => setHiddenTrackIds(new Set())}
                        className="px-2 md:px-3 py-1 md:py-1.5 text-[9px] md:text-[10px] font-bold text-blue-400 bg-blue-500/10 border border-blue-500/30 rounded-md hover:bg-blue-500/20 transition flex items-center gap-1"
                      >
                        <RotateCcw size={12} />
                        Restore ({hiddenTrackIds.size})
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-1 border-b border-white/10 pb-2">
                  <p className="text-[10px] md:text-xs text-white/80">Drag to re-order your playlist</p>
                </div>

                <div data-queue-scroll className="@container mt-2 flex-1 min-h-0 max-h-[calc(100vh-200px)] overflow-y-auto overflow-x-hidden overscroll-contain pr-1">
                  {playlist.length === 0 ? (
                    <div className="flex h-full flex-col items-center justify-center text-center py-12">
                      <p className="text-2xl font-semibold text-white/50">No tracks queued</p>
                      <p className="mt-2 text-sm text-white/35">Upload tracks and add them to your playlist</p>
                    </div>
                  ) : (
                    <SortableTrackList
                      ids={playlist.map((t) => t.id)}
                      onReorder={reorderPlaylistByIds}
                    >
                      <div className="flex flex-col gap-1.5">
                        {playlist.map((track, originalIndex) => renderQueueRow(track, originalIndex))}
                      </div>
                    </SortableTrackList>
                  )}
                </div>
                {playlist.length > 0 && (
                  <div className="mt-2 flex shrink-0 items-center justify-between border-t border-white/10 pt-2 text-xs text-white/70">
                    <span><span className="font-bold tabular-nums text-white">{visiblePlaylist.length}</span> included tracks</span>
                    <span>Total time <span className="font-bold tabular-nums text-white">{formatSessionTime(totalSessionSeconds)}</span></span>
                  </div>
                )}
              </Card>
            </main>

            {/* RIGHT: NOW PLAYING / PLAYLIST PREVIEW */}
            <aside className="relative col-start-4 h-full overflow-hidden flex flex-col gap-2">
              <Card className="shrink-0 overflow-hidden p-3 md:p-4 relative w-full">
                {/* Session Finished Overlay */}
                {showSessionFinished && (
                  <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-gradient-to-br from-[#0a0a1a] via-[#120a20] to-[#0a1020] rounded-xl">
                    {/* Animated gradient background */}
                    <div className="absolute inset-0 overflow-hidden rounded-xl">
                      <div className="absolute -top-1/2 -left-1/2 w-full h-full bg-gradient-to-br from-[#ff4fa3]/20 to-transparent rounded-full blur-3xl animate-pulse" />
                      <div className="absolute -bottom-1/2 -right-1/2 w-full h-full bg-gradient-to-tl from-[#ff8a00]/20 to-transparent rounded-full blur-3xl animate-pulse" style={{ animationDelay: '1s' }} />
                    </div>
                    
                    {/* Content */}
                    <div className="relative z-10 flex flex-col items-center text-center px-4">
                      {/* Checkmark Icon */}
                      <div className="w-16 h-16 md:w-20 md:h-20 rounded-full bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] flex items-center justify-center mb-4 shadow-[0_0_40px_rgba(255,79,179,0.5)]">
                        <svg className="w-8 h-8 md:w-10 md:h-10 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                        </svg>
                      </div>
                      
                      {/* Title */}
                      <h2 className="text-2xl md:text-3xl font-black tracking-tight mb-2 bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] bg-clip-text text-transparent">
                        SESSION COMPLETE
                      </h2>
                      
                      {/* Stats */}
                      <p className="text-sm text-white/60 mb-4">
                        {playlist.length} tracks completed
                      </p>
                      
                      {/* Action */}
                      <button
                        onClick={() => {
                          setShowSessionFinished(false);
                          setFinishedTracks(new Set());
                          setCurrentIndex(0);
                        }}
                        className="px-6 py-2 rounded-lg bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white font-bold text-sm hover:shadow-[0_0_20px_rgba(255,79,179,0.5)] transition"
                      >
                        Start New Session
                      </button>
                    </div>
                  </div>
                )}

            <div className="mb-3 md:mb-4 flex flex-wrap items-center justify-between gap-x-2 gap-y-2">
              <h2 className="text-xs md:text-sm font-bold tracking-[0.22em] bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] bg-clip-text text-transparent whitespace-nowrap">
                NOW PLAYING
              </h2>

              <div className="relative flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => {
                    // Phone and iPad web use the custom Coach View overlay; only
                    // real desktops use the native Fullscreen API.
                    if (isMobileBuild || isIPadWeb || window.innerWidth < 768) {
                      setShowFullscreenMobilePlayer(true);
                    } else {
                      toggleFullscreen();
                    }
                  }}
                  className="grid h-[32px] w-[32px] shrink-0 place-items-center rounded-lg border border-[#ff8a00]/40 bg-[#ff8a00]/10 text-white hover:border-[#ff8a00]/70 hover:bg-[#ff8a00]/20 transition"
                  title="Enter fullscreen mode"
                >
                  <Maximize2 size={14} />
                </button>
              </div>
            </div>

            {/* Track Info Row - Icon + Title/Status/Timer */}
            <div className="flex items-center gap-4">
              {/* Left - Album Icon */}
              <div className="grid h-[72px] w-[72px] shrink-0 place-items-center rounded-xl border border-pink-500/30 bg-gradient-to-br from-pink-500/25 to-cyan-500/15 shadow-[0_0_30px_rgba(236,72,153,0.2)]">
                <Music size={34} className="text-pink-400" />
              </div>

              {/* Centre - Track Info */}
              <div className="flex-1 min-w-0">
                <h3 className="truncate text-xl sm:text-2xl font-bold leading-tight text-white">
                  {currentTrack?.title || "No Track Selected"}
                </h3>
                <p className="mt-1 truncate text-sm text-white/60">
                  {!currentTrack ? "Upload tracks to begin" : ({ idle: "Ready to start", loading: "Loading", countdown: "Next routine starting", playing: "Playing", paused: "Paused", gap: "Between routines", completed: "Session complete", error: "Playback needs attention" } as const)[playbackPhase]}
                </p>

                {/* Track Elapsed Timer */}
                <div className="mt-2">
                  {isGapPaused && isIPadWeb ? (
                    <SharedGapCountdown
                      mode="inline"
                      count={gapCountdown}
                      nextTitle={getNextTrackTitle()}
                      paused={isGapHeld}
                      onTogglePause={handlePauseClick}
                    />
                  ) : isGapPaused ? (
                    // Branded countdown ��� matches the mobile app: solid brand pink
                    // (#ff4fa3) with a pink→orange glow, so the "get ready" number
                    // reads as EQHO across every web surface.
                    <div
                      className="text-3xl sm:text-4xl font-black tracking-wider text-[#ff4fa3] tabular-nums countdown-flash"
                      key={gapCountdown}
                      style={{ textShadow: "0 0 18px rgba(255,79,163,0.55), 0 0 36px rgba(255,138,0,0.35)" }}
                    >
                      {gapCountdown}
                    </div>
                  ) : (
                    <div className="text-3xl sm:text-4xl font-black tracking-wider text-white tabular-nums">
                      {currentTime > 0 || isPlaying
                        ? `${String(Math.floor(currentTime / 60)).padStart(2, "0")}:${String(Math.floor(currentTime % 60)).padStart(2, "0")}`
                        : "00:00"}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {(sessionRunning || isPlaying) && !lockNoticeDismissed && (
              <DeviceLockNotice className="mt-4" onDismiss={() => setLockNoticeDismissed(true)} />
            )}

            {/* Playback Controls - Centered underneath track info */}
            <div className="mt-5 flex items-center justify-center gap-6">
              <button 
                onClick={handleSkipBackClick}
                className="grid h-[44px] w-[44px] place-items-center rounded-full border border-white/20 bg-white/[0.06] text-white/85 hover:bg-white/15 hover:border-white/30 transition"
              >
                <StepBack size={20} />
              </button>

              <button
                onClick={toggleSession}
                disabled={!currentTrack && playlist.length === 0}
                aria-label={isGapPaused ? (isGapHeld ? "Resume countdown" : "Pause countdown") : isPlaying ? "Pause" : "Play"}
                className="eqho-primary-fill w-16 h-16 rounded-full bg-gradient-to-r from-pink-500 to-orange-500 text-white flex items-center justify-center disabled:opacity-40 shadow-[0_0_30px_rgba(255,79,179,0.35)] hover:shadow-[0_0_40px_rgba(255,79,179,0.5)] transition"
              >
                {isGapPaused && !isGapHeld ? (
                  <Pause size={28} />
                ) : isPlaying ? (
                  <Pause size={28} />
                ) : (
                  <Play size={28} />
                )}
              </button>

              <button 
                onClick={handleSkipForwardClick}
                className="grid h-[44px] w-[44px] place-items-center rounded-full border border-white/20 bg-white/[0.06] text-white/85 hover:bg-white/15 hover:border-white/30 transition"
              >
                <StepForward size={20} />
              </button>
            </div>
            <PlayerVolumeControl
              volume={volume}
              muted={isMuted}
              onVolumeChange={applyVolume}
              onToggleMute={() => setIsMuted((m) => !m)}
              useDeviceButtons={iosVolumeControl}
              size="md"
              className="mt-3 justify-center"
            />

            {/* Waveform Progress Bar */}
            <div
              className="relative mt-4 md:mt-6 flex h-12 md:h-14 w-full cursor-pointer items-end gap-[2px] rounded-xl border border-white/5 bg-white/[0.02] px-2 pb-2 pt-2 select-none"
              onClick={(e) => {
                if (!trackDuration) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const x = e.clientX - rect.left;
                const pct = Math.max(0, Math.min(1, x / rect.width));
                seekToSeconds(pct * trackDuration);
              }}
              onMouseDown={(e) => {
                if (!currentTrack) return;
                const bar = e.currentTarget;
                const handleMove = (ev: MouseEvent) => {
                  if (!trackDuration) return;
                  const rect = bar.getBoundingClientRect();
                  const x = ev.clientX - rect.left;
                  const pct = Math.max(0, Math.min(1, x / rect.width));
                  seekToSeconds(pct * trackDuration);
                };
                const handleUp = () => {
                  document.removeEventListener("mousemove", handleMove);
                  document.removeEventListener("mouseup", handleUp);
                };
                document.addEventListener("mousemove", handleMove);
                document.addEventListener("mouseup", handleUp);
              }}
            >
              {Array.from({ length: 80 }).map((_, i) => {
                const seed = currentTrack
                  ? ((currentTrack.id.charCodeAt(i % currentTrack.id.length) || 0) * 7 + i * 13) % 100
                  : ((i * 17 + 31) % 100);
                const height = currentTrack ? 20 + (seed / 100) * 80 : 15 + (seed / 100) * 40;
                const barPct = (i / 80) * 100;
                const isPlayed = currentTrack && barPct < trackProgress;

                return (
                  <div
                    key={i}
                    className="flex-1 rounded-sm transition-all duration-75"
                    style={{
                      height: `${height}%`,
                      background: isPlayed
                        ? "linear-gradient(to top, #ff4fa3, #ff8a00)"
                        : currentTrack
                          ? "rgba(255,255,255,0.12)"
                          : "rgba(255,255,255,0.06)",
                      boxShadow: isPlayed ? "0 0 4px rgba(255,79,179,0.3)" : "none",
                    }}
                  />
                );
              })}

              {/* Playhead — only once playback has actually progressed. At 00:00
                  (session not started) it would otherwise sit pinned to the far
                  left as a stray grey vertical line, so we hide it until then. */}
              {currentTrack && trackProgress > 0 && (
                <div
                  className="pointer-events-none absolute top-0 bottom-0 w-[2px] bg-white shadow-[0_0_8px_rgba(255,255,255,0.6)]"
                  style={{ left: `${trackProgress}%` }}
                />
              )}
            </div>

            {/* Time labels */}
            <div className="mt-1.5 flex items-center justify-between px-1 text-[10px] font-medium text-white/40 tabular-nums">
              <span>
                {currentTrack
                  ? `${String(Math.floor(currentTime / 60)).padStart(2, "0")}:${String(Math.floor(currentTime % 60)).padStart(2, "0")}`
                  : "00:00"}
              </span>
              <span>
                {currentTrack && trackDuration > 0 ? formatDuration(trackDuration) : "--:--"}
              </span>
            </div>
          </Card>

<Card className="relative flex flex-1 min-h-[400px] flex-col overflow-hidden">

            <div className="p-4 flex-1 flex flex-col">
            <div className="border-b border-white/10 pb-4 mb-2">
              <div className="min-w-0">
                <h2 className="text-xl font-bold truncate mb-1">{currentPlaylistDisplayName}</h2>
                <p className="text-sm text-white/80">{trackCountLabel} • {routineTimeLabel} total{hiddenTrackIds.size > 0 ? ` (${hiddenTrackIds.size} hidden)` : ''}</p>
              </div>
            </div>

            <div className="overflow-hidden">
              <h3 className="mt-2 text-[10px] font-bold uppercase">Session Overview</h3>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {[
                  [Music, visibleTrackCount, "ROUTINES", "in playlist", "text-purple-400"],
                  [Timer, routineTimeLabel, "TOTAL", "ROUTINE TIME", "text-pink-500"],
                  [Clock, `${gapSeconds} sec`, "GAP BETWEEN", "ROUTINES", "text-orange-400"],
                  [Timer, estimatedSessionLabel, "EST. SESSION", "(including gaps)", "text-purple-400"],
                ].map(([Icon, value, a, b, colour]: any, idx) => (
                  <div key={idx} className="flex items-start gap-1.5 px-1.5 md:px-2 md:first:pl-0">
                    <Icon className={`${colour} shrink-0`} size={20} />
                    <div className="min-w-0">
                      <div className="text-base md:text-lg truncate">{value}</div>
                      <div className="text-[8px] md:text-[9px] text-white/70 truncate">{a}</div>
                      <div className="text-[8px] md:text-[9px] text-white/70 truncate">{b}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Session Status */}
            <div className="mt-4 flex-1 flex flex-col justify-end pb-28 md:pb-32">
              <div className="border-t border-white/10 pt-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] uppercase text-white/50">Session Status</span>
                  <span className={`text-[10px] font-bold ${sessionRunning ? 'text-green-400' : 'text-white/40'}`}>
                    {sessionRunning ? 'In Progress' : 'Ready'}
                  </span>
                </div>
                {sessionRunning && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-white/50">Current Track</span>
                      <span className="text-pink-400 font-medium truncate max-w-[150px]">{currentTrack?.title || '-'}</span>
                    </div>
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-white/50">Progress</span>
                      <span className="text-cyan-400 font-medium">{completedTracks} of {visibleTrackCount} completed</span>
                    </div>
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-white/50">Time Remaining</span>
                      <span className="text-orange-400 font-medium">{remainingTimeLabel}</span>
                    </div>
                  </div>
                )}
                {!sessionRunning && playlist.length > 0 && (
                  <p className="text-xs text-white/75 mt-1">Choose the gap and playlist repeats below, then press Start Session.</p>
                )}
              </div>
            </div>
          </div>
          </Card>
        </aside>
          </>
        )}

        {activePage === "playlists" && (
          <div className="col-span-3 col-start-2 p-4 md:p-6 h-full overflow-y-auto rounded-2xl border border-white/10 bg-white/[0.03] backdrop-blur-sm">
            {/* Header with Upload Area */}
            <div className="mb-6">
              <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4 mb-6">
                <div>
                  <p className="text-pink-400 uppercase tracking-[0.25em] text-sm font-bold">
                    EQHO Library
                  </p>
                  <h1 className="text-3xl font-black mt-2">Playlists</h1>
                  <p className="text-white/50 mt-1 text-sm">
                    Organise routine music into folders for fast session setup.
                  </p>
                </div>
                
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => document.getElementById("library-folder-upload-input")?.click()}
                    className="px-4 py-2 rounded-lg bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white text-sm font-bold hover:shadow-[0_0_20px_rgba(255,122,0,0.4)] transition flex items-center gap-2"
                  >
                    <Plus size={16} />
                    New
                  </button>
{/* Cloud Sync Status & Refresh */}
                    {user && isCloudSyncAvailable() && isPro && (
                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-2 text-sm text-white/60">
                      <Cloud size={16} className="text-cyan-400" />
                      <span>{cloudPlaylists.length} cloud</span>
                    </div>
                    <button
                      onClick={handleSyncAll}
                      disabled={isSyncingAll}
                      className={`px-3 py-1.5 rounded-lg border text-sm font-medium transition flex items-center gap-2 disabled:cursor-not-allowed ${
                        cloudSaveSuccess && !isSyncingAll
                          ? "border-green-500/40 bg-green-500/10 text-green-400"
                          : "border-cyan-500/30 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20"
                      } ${isSyncingAll ? "opacity-80" : ""}`}
                    >
                      <RefreshCw size={14} className={isSyncingAll ? "animate-spin" : ""} />
                      {isSyncingAll && syncAllProgress
                        ? `Syncing ${syncAllProgress.current} of ${syncAllProgress.total}`
                        : "Sync All"}
                    </button>
                  </div>
                )}
                </div>
              </div>

              {/* Compact Upload Drop Zone */}
              <label
                onDrop={async (e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDraggingUpload(false);
                  
                  const items = e.dataTransfer?.items;
                  if (!items) return;
                  
                  const readDirectory = (entry: FileSystemDirectoryEntry): Promise<File[]> => {
                    return new Promise((resolve) => {
                      const reader = entry.createReader();
                      const files: File[] = [];
                      
                      const readEntries = () => {
                        reader.readEntries(async (entries) => {
                          if (entries.length === 0) {
                            resolve(files);
                            return;
                          }
                          
                          for (const ent of entries) {
                            if (ent.isFile) {
                              const fileEntry = ent as FileSystemFileEntry;
                              const file = await new Promise<File>((res) => fileEntry.file(res));
                              if (file.type.startsWith("audio/")) {
                                files.push(file);
                              }
                            } else if (ent.isDirectory) {
                              const subFiles = await readDirectory(ent as FileSystemDirectoryEntry);
                              files.push(...subFiles);
                            }
                          }
                          readEntries();
                        });
                      };
                      readEntries();
                    });
                  };
                  
                  for (let i = 0; i < items.length; i++) {
                    const item = items[i];
                    const entry = item.webkitGetAsEntry?.();
                    
                    if (entry?.isDirectory) {
                      const folderName = entry.name;
                      const audioFiles = await readDirectory(entry as FileSystemDirectoryEntry);
                      
                      if (audioFiles.length > 0) {
                        const newPlaylistId = crypto.randomUUID();
                        const newTracks: Track[] = [];
                        
                        let processed = 0;
                        audioFiles.forEach((file) => {
                          const url = URL.createObjectURL(file);
                          const audio = new Audio(url);
                          audio.onloadedmetadata = async () => {
                            const newTrack: Track = {
                              id: crypto.randomUUID(),
                              title: file.name.replace(/\.[^/.]+$/, ""),
                              sub: "Uploaded Track",
                              duration: formatDuration(Math.round(audio.duration)),
                              fileName: file.name,
                              url,
                              durationSeconds: Math.round(audio.duration),
                              uploadedAt: new Date().toISOString(),
                              file,
                            };
                            newTracks.push(newTrack);
                            
                            processed++;
                            if (processed === audioFiles.length) {
                              setSavedPlaylists((prev) => [
                                ...prev,
                                { id: newPlaylistId, name: folderName, tracks: newTracks },
                              ]);
                            }
                          };
                        });
                      }
                    }
                    // Only folders are accepted as playlists; loose files are ignored.
                  }
                }}
                onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
                onDragEnter={(e) => { e.preventDefault(); e.stopPropagation(); setIsDraggingUpload(true); }}
                onDragLeave={(e) => { e.preventDefault(); e.stopPropagation(); setIsDraggingUpload(false); }}
                className={`block cursor-pointer rounded-xl border-2 border-dashed p-4 transition ${
                  isDraggingUpload
                    ? "border-cyan-300 bg-cyan-400/10"
                    : "border-pink-500/40 bg-white/[0.02] hover:border-pink-500/60 hover:bg-white/[0.04]"
                }`}
              >
                <input
                  id="library-folder-upload-input"
                  type="file"
                  // @ts-expect-error - non-standard folder selection attributes
                  webkitdirectory=""
                  directory=""
                  multiple
                  onChange={(event) => {
                    const files = Array.from(event.target.files || []).filter((file) =>
                      file.type.startsWith("audio/") || 
                      file.name.endsWith(".mp3") || 
                      file.name.endsWith(".wav") || 
                      file.name.endsWith(".m4a")
                    );
                    if (files.length > 0) {
                      // One playlist per subfolder (handles a parent folder with many subfolders).
                      createPlaylistsFromFolderSelection(files);
                    }
                    event.target.value = "";
                  }}
                  className="hidden"
                />
                <div className="flex items-center justify-center gap-4">
                  <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${
                    isDraggingUpload ? "bg-cyan-500/20" : "bg-pink-500/10"
                  }`}>
                    <UploadCloud size={20} className={isDraggingUpload ? "text-cyan-300" : "text-pink-400"} />
                  </div>
                  <div className="text-left">
                    <p className={`font-semibold ${isDraggingUpload ? "text-cyan-300" : "text-white"}`}>
                      Drop your playlist folder here
                    </p>
                    <p className="text-white/40 text-sm">Folders become playlists, or click “New” to browse</p>
                  </div>
                </div>
              </label>
            </div>

            {/* Playlists Grid - Full Width */}
            {savedPlaylists.length === 0 && cloudPlaylists.length === 0 ? (
              <div className="mx-auto max-w-md">
                <FirstUseSteps uploadInputId="library-folder-upload-input" onOpenCloud={openEqhoCloud} />
              </div>
            ) : (
              <div className="space-y-6">
                {savedPlaylists.length === 0 && (
                  <div className="max-w-md">
                    <FirstUseSteps uploadInputId="library-folder-upload-input" onOpenCloud={openEqhoCloud} compact />
                  </div>
                )}
                {/* Local Playlists */}
                {savedPlaylists.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <h2 className="text-sm font-bold text-white/60 flex items-center gap-2 uppercase tracking-wider">
                        <Folder size={16} />
                        Local Playlists
                        <span className="text-white/30 font-normal lowercase">({savedPlaylists.length})</span>
                      </h2>
                      <button
                        onClick={() => setShowClearLibraryConfirm(true)}
                        className="px-2.5 py-1 text-xs font-semibold text-[#ff8a00] bg-[#ff8a00]/10 border border-[#ff8a00]/30 rounded-lg hover:bg-[#ff8a00]/20 transition"
                      >
                        Clear All
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-4">
                      {savedPlaylists.map((localPlaylist) => {
                        const cloudStatus = getPlaylistCloudStatus(localPlaylist);
                        const isInCloud = cloudStatus !== 'new';
                        const cardPushStatus = pushStatus[localPlaylist.id];
                        const isSyncing = syncingPlaylistId === localPlaylist.id || cardPushStatus === 'pushing';
                        const totalDuration = localPlaylist.tracks.reduce((sum, t) => sum + (t.durationSeconds || 0), 0);
                        
                        return (
                          <div
                            key={localPlaylist.id}
                            className="rounded-xl border border-white/10 bg-white/[0.03] p-3
                                       hover:border-pink-500/40 hover:bg-pink-500/5
                                       transition group"
                          >
                            <div className="flex items-start gap-3 mb-2">
                              <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-pink-500 via-purple-500 to-cyan-400 flex items-center justify-center shadow-lg shadow-pink-500/20 shrink-0">
                                <ListMusic size={18} />
                              </div>
                              <div className="flex-1 min-w-0">
                                <h3 className="text-sm font-bold truncate">{localPlaylist.name}</h3>
                                <div className="flex items-center gap-2 mt-0.5 text-xs text-white/50">
                                  <span>{localPlaylist.tracks.length} tracks</span>
                                  <span className="text-white/20">|</span>
                                  <span>{formatDuration(totalDuration)}</span>
                                </div>
                              </div>
                              {!isMobileBuild && (
                                <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition shrink-0">
                                  <button
                                    onClick={(e) => { e.stopPropagation(); handleSyncPlaylistToCloud(localPlaylist.id); }}
                                    disabled={isSyncing}
                                    className="w-7 h-7 rounded-md bg-white/10 hover:bg-cyan-500/30 flex items-center justify-center transition"
                                    title={isInCloud ? "Re-sync" : "Upload"}
                                  >
                                    {isSyncing ? <Loader2 size={12} className="animate-spin text-cyan-400" /> : <Cloud size={12} className={isInCloud ? "text-cyan-400" : "text-white/50"} />}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); setShowDeletePlaylistConfirm({ id: localPlaylist.id, name: localPlaylist.name }); }}
                                    className="w-7 h-7 rounded-md bg-white/10 hover:bg-red-500/30 flex items-center justify-center transition"
                                    title="Delete"
                                  >
                                    <Trash2 size={12} className="text-white/50" />
                                  </button>
                                </div>
                              )}
                            </div>
                            
                            {/* Show the "Synced" pill only when there is no active push
                                status to display; otherwise the colored push button
                                (pushing / success / failed) takes precedence. */}
                            {cloudStatus === 'synced' && !cardPushStatus ? (
                              <div className="mb-2 flex items-center gap-1 text-[10px] text-cyan-400">
                                <Cloud size={10} />
                                Synced
                              </div>
                            ) : !isMobileBuild && (
                              <button
                                onClick={(e) => { e.stopPropagation(); handleSyncPlaylistToCloud(localPlaylist.id); }}
                                disabled={cardPushStatus === 'pushing'}
                                aria-busy={cardPushStatus === 'pushing'}
                                aria-label={
                                  cardPushStatus === 'failed'
                                    ? `Push unsuccessful for ${localPlaylist.name}. Tap to retry.`
                                    : cardPushStatus === 'pushing'
                                      ? `Pushing ${localPlaylist.name}`
                                      : cardPushStatus === 'success'
                                        ? `${localPlaylist.name} saved to EQHO Cloud`
                                        : cloudStatus === 'new'
                                          ? `Upload ${localPlaylist.name} to cloud`
                                          : `Push updates for ${localPlaylist.name}`
                                }
                                title={cardPushStatus === 'failed' ? 'Push failed — tap to retry' : undefined}
                                className={`mb-2 w-full py-1.5 rounded-lg border text-[11px] font-semibold transition flex items-center justify-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed ${
                                  cardPushStatus === 'success'
                                    ? "bg-green-500/15 border-green-500/40 text-green-400"
                                    : cardPushStatus === 'failed'
                                      ? "bg-red-500/15 border-red-500/40 text-red-400 hover:bg-red-500/25"
                                      : "bg-cyan-500/15 border-cyan-500/30 text-cyan-400 hover:bg-cyan-500/25"
                                }`}
                              >
                                {cardPushStatus === 'pushing'
                                  ? <Loader2 size={11} className="animate-spin" />
                                  : cardPushStatus === 'success'
                                    ? <Check size={11} />
                                    : cardPushStatus === 'failed'
                                      ? <AlertCircle size={11} />
                                      : <Cloud size={11} />}
                                {cardPushStatus === 'pushing'
                                  ? 'Pushing...'
                                  : cardPushStatus === 'success'
                                    ? 'Push Successful'
                                    : cardPushStatus === 'failed'
                                      ? 'Push Unsuccessful'
                                      : cloudStatus === 'new' ? 'Upload to Cloud' : 'Push Updates'}
                              </button>
                            )}
                            
                            <PlaylistTrackRows
                              tracks={localPlaylist.tracks}
                              expanded={expandedPlaylistIds.has(localPlaylist.id)}
                              onToggleExpand={() => togglePlaylistExpanded(localPlaylist.id)}
                              onSaveRemovals={(trackIds) => handleSavePlaylistRemovals(localPlaylist.id, trackIds)}
                              deletingTrackId={deletingTrackId}
                              formatDuration={formatDuration}
                            />
                            
                        <button
                          onClick={() => handleSendPlaylistToSession(localPlaylist.name, localPlaylist.tracks)}
                          className="w-full py-1.5 rounded-lg bg-gradient-to-r from-pink-500/15 to-orange-500/15
                                         border border-pink-500/25 text-pink-400 text-xs font-semibold
                                         hover:from-pink-500/25 hover:to-orange-500/25 transition"
                            >
                              Send to Session
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Cloud Available Playlists (in cloud, not yet on this device) */}
                {cloudOnlyPlaylists.length > 0 && (
                  <div>
                    <h2 className="text-sm font-bold text-white/60 mb-4 flex items-center gap-2 uppercase tracking-wider">
                      <Cloud size={16} className="text-cyan-400" />
                      Cloud Available
                      <span className="text-white/30 font-normal lowercase">({cloudOnlyPlaylists.length})</span>
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-4">
                          {cloudOnlyPlaylists
                            .map((cloudPlaylist) => {
                              const isDownloading = downloadingPlaylistId === cloudPlaylist.id;
                              
                              return (
                                <div
                                  key={cloudPlaylist.id}
                                  className="rounded-2xl border border-cyan-500/30 bg-cyan-500/5 p-4
                                             hover:border-cyan-400/50 hover:bg-cyan-500/10
                                             transition group relative"
                                >
                                  <div className="flex items-start gap-3">
                                    <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-cyan-500 via-blue-500 to-purple-400 flex items-center justify-center shadow-lg shadow-cyan-500/20 shrink-0">
                                      <Cloud size={22} />
                                    </div>
                                    
                                    <div className="flex-1 min-w-0">
                                      <h3 className="text-base font-bold truncate">{cloudPlaylist.name}</h3>
                                      <p className="text-sm text-white/50 mt-1">{cloudPlaylist.tracks.length} tracks</p>
                                    </div>
                                  </div>

                                  {/* Download to Device: downloads audio from R2 by storage_path */}
                                  <button
                                    type="button"
                                    onPointerDown={(e) => { e.stopPropagation(); }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      console.log("[v0] DOWNLOAD BUTTON TAPPED", { playlistId: cloudPlaylist.id, name: cloudPlaylist.name });
                                      handleDownloadCloudPlaylist(cloudPlaylist.id);
                                    }}
                                    disabled={isDownloading}
                                    className="mt-3 w-full py-2 rounded-xl bg-cyan-500/20 border border-cyan-500/30 text-cyan-400 text-sm font-semibold
                                               hover:bg-cyan-500/30 transition flex items-center justify-center gap-2 disabled:opacity-50"
                                  >
                                    {isDownloading ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                                    {isDownloading ? 'Downloading…' : 'Download to Device'}
                                  </button>
                                  {cloudDownloadResult[cloudPlaylist.id] && !isDownloading && (
                                    <p className={`mt-2 text-xs font-medium flex items-center gap-1.5 ${cloudDownloadResult[cloudPlaylist.id].ok ? 'text-green-400' : 'text-red-400'}`}>
                                      {cloudDownloadResult[cloudPlaylist.id].ok ? <Check size={13} /> : <AlertCircle size={13} />}
                                      {cloudDownloadResult[cloudPlaylist.id].message}
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                    </div>
                  </div>
                )}
                </div>
                )}
                </div>
                )}
                
                {/* EQHO Cloud Page */}
                {activePage === "cloud" && (
                <div className="col-span-3 col-start-2 h-full overflow-y-auto pb-6 rounded-2xl border border-white/10 bg-white/[0.03] backdrop-blur-sm">
                  {/* Header */}
                  <div className="px-8 pt-6 pb-4 border-b border-white/10">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#ff4fa3] to-[#ff8a00] flex items-center justify-center">
                        <Cloud size={24} />
                      </div>
                      <div>
                        <h1 className="text-2xl font-bold">EQHO Cloud</h1>
                        <p className="text-white/60 text-sm">Sync and backup your playlists</p>
                      </div>
                    </div>
                  </div>
                  
                  {/* Content */}
                  <div className="p-8 space-y-6">
                    {/* Cloud Status Message */}
                    {cloudSaveMessage && (
                      <div className={`px-4 py-3 rounded-xl ${cloudSaveSuccess ? 'bg-[#22c55e]/10 border border-[#22c55e]/30' : 'bg-[#ff4fa3]/10 border border-[#ff4fa3]/30'}`}>
                        <p className={`text-sm font-medium flex items-center gap-2 ${cloudSaveSuccess ? 'text-[#22c55e]' : 'text-[#ff4fa3]'}`}>
                          {(isExporting || isPushingToApps) && <Loader2 size={16} className="animate-spin" />}
                          {cloudSaveMessage}
                        </p>
                      </div>
                    )}
                    
                    {/* Open EQHO Cloud playlists */}
                    <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-6">
                      <div className="flex items-center gap-3 mb-4">
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-400 flex items-center justify-center">
                          <CloudDownload size={18} />
                        </div>
                        <div>
                          <h2 className="text-lg font-bold">Your EQHO Cloud playlists</h2>
                          <p className="text-white/50 text-sm">Save, download and update one playlist at a time</p>
                        </div>
                      </div>
                      <p className="text-white/70 text-sm mb-4">
                        Open the EQHO Cloud tab in your playlists to see what&apos;s saved to your account,
                        download a playlist to this device, or review updates and conflicts.
                      </p>
                      <button
                        type="button"
                        onClick={openEqhoCloud}
                        className="w-full py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-400 text-white font-semibold hover:shadow-[0_0_20px_rgba(6,182,212,0.3)] transition flex items-center justify-center gap-2"
                      >
                        <Cloud size={18} />
                        Open EQHO Cloud
                      </button>
                    </div>
                    
                    {/* Download Playlists Section (Local Export) */}
                    <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-6">
                      <div className="flex items-center gap-3 mb-4">
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#ff4fa3] to-[#ff8a00] flex items-center justify-center">
                          <FileDown size={18} />
                        </div>
                        <div>
                          <h2 className="text-lg font-bold">Download Playlists</h2>
                          <p className="text-white/50 text-sm">Save a local backup</p>
                        </div>
                      </div>
                      <p className="text-white/70 text-sm mb-4">
                        Download your playlist music files as a ZIP folder for local backup or competition preparation.
                      </p>
                      <button
                        onClick={handleDownloadAllPlaylists}
                        disabled={isExporting}
                        className="w-full py-3 rounded-xl bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white font-semibold hover:shadow-[0_0_20px_rgba(255,79,163,0.3)] transition flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        {isExporting ? (
                          <Loader2 size={18} className="animate-spin" />
                        ) : (
                          <FileDown size={18} />
                        )}
                        Download Playlists
                      </button>
                    </div>
                    
                    {/* Push to Apps Section - Desktop Only */}
                    {!isMobileBuild && (
                      <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-6">
                        <div className="flex items-center gap-3 mb-4">
                          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-cyan-400 flex items-center justify-center">
                            <Send size={18} />
                          </div>
                          <div>
                            <h2 className="text-lg font-bold">Save all to EQHO Cloud</h2>
                            <p className="text-white/50 text-sm">Playlists and audio, saved to your account</p>
                          </div>
                        </div>
                        <p className="text-white/70 text-sm mb-4">
                          Saves your playlists and audio to your EQHO account. On another device, open EQHO Cloud and choose Download to this device.
                        </p>
                        <button
                          onClick={handlePushToApps}
                          disabled={isPushingToApps}
                          className="w-full py-3 rounded-xl bg-white/5 border border-white/20 text-white font-semibold hover:bg-white/10 transition flex items-center justify-center gap-2 disabled:opacity-50"
                        >
                          {isPushingToApps ? (
                            <Loader2 size={18} className="animate-spin" />
                          ) : (
                            <Send size={18} />
                          )}
                          Save all to EQHO Cloud
                        </button>
                      </div>
                    )}
                    
                    {/* Cloud Sync Info */}
                    <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-[#ff4fa3]/5 via-transparent to-[#ff8a00]/5 p-6">
                      <div className="flex items-center gap-3 mb-4">
                        <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center">
                          <CloudUpload size={18} className="text-[#ff8a00]" />
                        </div>
                        <h2 className="text-lg font-bold">How Cloud Sync Works</h2>
                      </div>
                      <ul className="space-y-3 text-white/70 text-sm">
                        <li className="flex items-start gap-2">
                          <Check size={16} className="text-green-400 mt-0.5 shrink-0" />
                          <span>Save a playlist to EQHO Cloud to keep its audio and running order in your account</span>
                        </li>
                        <li className="flex items-start gap-2">
                          <Check size={16} className="text-green-400 mt-0.5 shrink-0" />
                          <span>Pro users can access saved data across web, desktop, mobile, and tablet</span>
                        </li>
                        <li className="flex items-start gap-2">
                          <Check size={16} className="text-green-400 mt-0.5 shrink-0" />
                          <span>Use the same email on all devices and Stripe billing</span>
                        </li>
                        <li className="flex items-start gap-2">
                          <AlertCircle size={16} className="text-yellow-400 mt-0.5 shrink-0" />
                          <span>If playlists do not appear, log out and log back in</span>
                        </li>
                      </ul>
                    </div>
                  </div>
                </div>
                )}

                {activePage === "settings" && (
          <div className="col-span-3 col-start-2 h-full overflow-y-auto pb-6 rounded-2xl border border-white/10 bg-white/[0.03] backdrop-blur-sm">
            {/* Header */}
            <div className="px-8 pt-6 pb-4 border-b border-white/10">
              {/* Settings auto-save the moment each control changes, so there is no
                  explicit save action here. */}
              <div className="flex items-center gap-3">
                <div>
                  <p className="text-cyan-300 uppercase tracking-[0.25em] text-xs font-bold">
                    EQHO System Settings
                  </p>
                  <h1 className="text-3xl font-black mt-1">Settings</h1>
                </div>
                <ProBadge />
              </div>
            </div>

            {/* Settings Grid */}
            <div className="p-6 flex flex-col gap-10">
              <SettingsGroup id="settings-playback" title="Playback" description="How sessions run: gap, repeats, countdown and safety prompts." scope="saved">
                <CurrentSessionCard gapSeconds={gapSeconds} playlistRepeats={playlistRepeats} backToBack={backToBack} sessionRunning={sessionRunning} onEditOnPlayer={() => { setActivePage("player"); setBottomBarExpanded(true); }} />

                {/* Session Controls */}
                <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#ff4fa3] to-[#ff8a00] flex items-center justify-center">
                      <Timer size={18} />
                    </div>
                    <h3 className="text-lg font-bold">Session defaults</h3>
                  </div>
                  <p className="text-sm text-white/60 leading-relaxed mb-4">
                    Used when a new session starts. To change the session that&apos;s playing now, use the session controls on the player.
                  </p>
                  {sessionRunning && (
                    <p role="status" className="mb-4 rounded-lg border border-[#ff8a00]/30 bg-[#ff8a00]/10 px-3 py-2 text-xs text-[#ffb35c] leading-relaxed">
                      A session is playing. Changes here apply to your next session and won&apos;t interrupt this one.
                    </p>
                  )}
                  <div className="space-y-4">
                    <NumberSetting label="Default Gap Between Routines" value={settings.gapSeconds} suffix="sec" min={0} max={120} step={5} onChange={(v) => updateSetting("gapSeconds", v)} />
                    <NumberSetting label="Default Playlist Repeats" value={settings.playlistRepeats} suffix="times" min={1} max={20} step={1} onChange={(v) => updateSetting("playlistRepeats", v)} />
                    <ToggleSetting label="Back-to-Back Mode Default" value={settings.backToBack} onChange={(v) => updateSetting("backToBack", v)} />
                  </div>
                </div>

                {/* Coach Display */}
                <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#ff4fa3] to-[#ff8a00] flex items-center justify-center">
                      <SlidersHorizontal size={18} />
                    </div>
                    <h3 className="text-lg font-bold">Coach Display</h3>
                  </div>
                  <div className="space-y-4">
                    <ToggleSetting label="Show Countdown Timer" value={settings.showCountdown} onChange={(v) => updateSetting("showCountdown", v)} />
                    <NumberSetting label="Countdown Before Routine" value={settings.countdownSeconds} suffix="sec" min={0} max={15} step={1} onChange={(v) => updateSetting("countdownSeconds", v)} />
                  </div>

                </div>

                {/* Warning Settings */}
                <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-yellow-500 to-orange-500 flex items-center justify-center">
                      <AlertTriangle size={18} />
                    </div>
                    <h3 className="text-lg font-bold">Safety warnings</h3>
                  </div>
                  <p className="text-sm text-white/60 leading-relaxed mb-4">
                    Ask before pausing or skipping while a routine is playing, so the music isn&apos;t stopped by accident.
                  </p>
                  <div className="space-y-4">
                    <ToggleSetting label="Show Pause Safety Warning" value={settings.showPauseWarning} onChange={(v) => updateSetting("showPauseWarning", v)} />
                    <ToggleSetting label="Show Skip Track Warning" value={settings.showSkipWarning} onChange={(v) => updateSetting("showSkipWarning", v)} />
                  </div>
                </div>

              </SettingsGroup>

              <SettingsGroup id="settings-audio" title="Audio" description="Volume, autoplay and the countdown sound." scope="saved">
                {/* Playback Settings */}
                <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#ff4fa3] to-[#ff8a00] flex items-center justify-center">
                      <Headphones size={18} />
                    </div>
                    <h3 className="text-lg font-bold">Volume and autoplay</h3>
                  </div>
                  <div className="space-y-4">
                    {iosVolumeControl ? (
                      <p className="text-sm text-white/60 leading-relaxed">Use your device volume buttons to adjust playback volume.</p>
                    ) : (
                      <NumberSetting label="Default Volume" value={settings.defaultVolume} suffix="%" min={0} max={100} step={5} onChange={(v) => updateSetting("defaultVolume", v)} />
                    )}
                    <ToggleSetting label="Autoplay Next Track" value={settings.autoplayNext} onChange={(v) => updateSetting("autoplayNext", v)} />
                  </div>
                </div>

                {/* Countdown sound */}
                <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
                  {/* Countdown sound: the toggle controls SOUND ONLY (the visual
                      countdown above still runs when off). Each row previews with
                      the same generator as the live countdown. */}
                  <div className="space-y-4">
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-white/80">
                      <Volume2 size={14} aria-hidden="true" />
                      Countdown sound
                    </h3>
                    <ToggleSetting label="Countdown Sound" value={settings.countdownSound} onChange={(v) => updateSetting("countdownSound", v)} />

                    <div className={`space-y-2 transition-opacity ${settings.countdownSound ? "opacity-100" : "opacity-40"}`}>
                      <span className="text-sm text-white/80">Countdown Sound</span>
                      <div role="radiogroup" aria-label="Countdown sound" className="grid gap-2">
                        {BEEP_SOUNDS.map((opt) => {
                          const active = settings.beepSound === opt.id;
                          return (
                            <div
                              key={opt.id}
                              className={`flex items-center gap-3 rounded-xl border p-3 transition ${active ? "border-[#ff4fa3] bg-[#ff4fa3]/10" : "border-white/10 bg-white/[0.02]"}`}
                            >
                              <button
                                type="button"
                                role="radio"
                                aria-checked={active}
                                onClick={() => updateSetting("beepSound", opt.id)}
                                className="flex-1 flex items-center gap-3 text-left min-h-[44px] rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff4fa3]"
                              >
                                <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border ${active ? "border-[#ff4fa3]" : "border-white/30"}`}>
                                  {active && <span className="h-2.5 w-2.5 rounded-full bg-gradient-to-br from-[#ff4fa3] to-[#ff8a00]" />}
                                </span>
                                <span className="min-w-0">
                                  <span className="block text-sm font-semibold text-white">{opt.label}</span>
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => previewBeepSound(opt.id)}
                                className="shrink-0 flex items-center gap-1.5 rounded-lg border border-[#ff8a00]/40 bg-[#ff8a00]/10 px-3 min-h-[44px] text-[#ff8a00] hover:bg-[#ff8a00]/20 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff8a00]"
                                title={`Preview ${opt.label}`}
                                aria-label={`Preview ${opt.label}`}
                              >
                                <Play size={14} />
                                <span className="text-xs font-semibold">Preview</span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>

              </SettingsGroup>

              <SettingsGroup id="settings-cloud" title="Cloud and offline" description="Connection status, backups and EQHO Cloud.">
                <OfflineStatusCard online={deviceOnline} />

                {!demoMode && (
                <>
                {/* EQHO Cloud - Sync & Backup */}
                <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-[#ff4fa3]/5 via-transparent to-[#ff8a00]/5 p-5">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#ff4fa3] to-[#ff8a00] flex items-center justify-center">
                      <Cloud size={18} />
                    </div>
                    <h3 className="text-lg font-bold">EQHO Cloud</h3>
                  </div>
                  
                  {/* Cloud Status Message */}
                  {cloudSaveMessage && (
                    <div className={`mb-4 px-3 py-2 rounded-lg ${cloudSaveSuccess ? 'bg-[#22c55e]/10 border border-[#22c55e]/30' : 'bg-[#ff4fa3]/10 border border-[#ff4fa3]/30'}`}>
                      <p className={`text-sm font-medium flex items-center gap-2 ${cloudSaveSuccess ? 'text-[#22c55e]' : 'text-[#ff4fa3]'}`}>
                        {(isExporting || isPushingToApps) && <Loader2 size={14} className="animate-spin" />}
                        {cloudSaveMessage}
                      </p>
                    </div>
                  )}
                  
                  <div className="space-y-4">
                    {/* Download Playlists */}
                    <div>
                      <button
                        onClick={handleDownloadAllPlaylists}
                        disabled={isExporting}
                        className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white text-sm font-semibold hover:shadow-[0_0_20px_rgba(255,79,163,0.3)] transition flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        {isExporting ? (
                          <Loader2 size={16} className="animate-spin" />
                        ) : (
                          <FileDown size={16} />
                        )}
                        Download Playlists
                      </button>
                      <p className="text-xs text-white/50 mt-2">
                        Save a local backup of your EQHO playlists and routine setup.
                      </p>
                    </div>
                    
                    {/* Push to Apps - Desktop Only */}
                    {!isMobileBuild && (
                      <div>
                        <button
                          onClick={handlePushToApps}
                          disabled={isPushingToApps}
                          className="w-full py-2.5 rounded-xl bg-white/5 border border-white/20 text-white text-sm font-semibold hover:bg-white/10 transition flex items-center justify-center gap-2 disabled:opacity-50"
                        >
                          {isPushingToApps ? (
                            <Loader2 size={16} className="animate-spin" />
                          ) : (
                            <Send size={16} />
                          )}
                          Save all to EQHO Cloud
                        </button>
                        <p className="text-xs text-white/50 mt-2">
                          Saves every playlist on this device to your EQHO account. Other devices download them from EQHO Cloud.{" "}
                          <button type="button" onClick={openEqhoCloud} className="underline underline-offset-2 hover:text-white">
                            Open EQHO Cloud
                          </button>
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                </>
                )}
              </SettingsGroup>

              <SettingsGroup id="settings-account" title="Account" description="Your subscription, password and sign in.">
                {/* Subscription Card */}
                <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-green-600 flex items-center justify-center">
                      <Crown size={18} />
                    </div>
                    <h3 className="text-lg font-bold">Subscription</h3>
                  </div>
                  {(() => {
                    // Only a genuine, active Stripe subscription counts as "active".
                    if (hasActiveSubscription(profile)) {
                    const countdownTarget = getCountdownTarget(profile);
                    const daysLeft = getDaysUntil(countdownTarget);
                    const pct = daysLeft !== null
                      ? Math.max(0, Math.min(100, (daysLeft / TRIAL_LENGTH_DAYS) * 100))
                      : 0;
                    return (
                  <div className="space-y-3">
                    {/* Plan Badge */}
                    <div className="flex items-center justify-between">
                      <span className="text-white/70 text-sm">Current Plan</span>
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-gradient-to-r from-emerald-500 to-green-500 text-white shadow-[0_0_12px_rgba(16,185,129,0.4)]">
                        <Crown className="h-3.5 w-3.5" />
                        EQHO Player
                      </span>
                    </div>

                    {/* Green Countdown Card */}
                    <div className="rounded-xl bg-gradient-to-br from-emerald-500/15 to-green-600/10 border border-emerald-500/30 p-4 space-y-3">
                      <div className="flex items-center gap-2">
                        <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                        <span className="text-emerald-300 text-sm font-semibold">
                          {subCancelPending
                            ? "Access until period ends"
                            : "Your subscription is active"}
                        </span>
                      </div>

                      {/* Day-by-day countdown */}
                      {daysLeft !== null && (
                        <div className="flex items-end gap-2">
                          <span className="text-emerald-400 text-5xl font-black leading-none tabular-nums drop-shadow-[0_0_16px_rgba(16,185,129,0.35)]">
                            {daysLeft}
                          </span>
                          <span className="text-emerald-300/80 text-sm font-semibold pb-1">
                            {daysLeft === 1 ? "day left" : "days left"}
                          </span>
                        </div>
                      )}

                      {/* Progress bar */}
                      {daysLeft !== null && (
                        <div className="h-2 bg-emerald-950/40 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-emerald-400 to-green-400 rounded-full transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      )}

                      {/* Renewal date */}
                      {countdownTarget && (
                        <p className="text-emerald-100/70 text-xs">
                          {subCancelPending ? "Ends on " : "Renews on "}
                          <span className="font-semibold text-emerald-200">{formatTrialEndDate(countdownTarget)}</span>
                        </p>
                      )}

                      {/* Auto-renewal note */}
                      {!subCancelPending && (
                        <p className="text-emerald-100/50 text-[11px] leading-relaxed">
                          Your subscription renews automatically. Cancel anytime.
                        </p>
                      )}
                    </div>

                    {/* Cancel / Resume (Stripe + Supabase) */}
                    <div className="pt-0.5 space-y-2">
                      {subCancelPending ? (
                        <button
                          onClick={handleResumeSubscription}
                          disabled={resumeSubLoading}
                          className="w-full py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-semibold hover:bg-emerald-500/20 transition flex items-center justify-center gap-2 disabled:opacity-60"
                        >
                          {resumeSubLoading ? <Loader2 size={14} className="animate-spin" /> : null}
                          Resume subscription
                        </button>
                      ) : (
                        <div className="text-center">
                          <button
                            onClick={() => { setSubActionError(null); setShowCancelSubConfirm(true); }}
                            className="text-white/40 hover:text-white/70 text-[11px] underline underline-offset-2 transition-colors"
                          >
                            Cancel subscription
                          </button>
                        </div>
                      )}
                      {subActionError && (
                        <p className="text-red-400 text-[11px] text-center">{subActionError}</p>
                      )}
                    </div>
                  </div>
                    );
                    }
                    // No active subscription — pre-launch informational state (no sign-up).
                    return (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-white/70 text-sm">Current Plan</span>
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-white/10 text-white/70 border border-white/15">
                        Free
                      </span>
                    </div>
                    <div className="rounded-xl bg-gradient-to-br from-emerald-500/15 to-green-600/10 border border-emerald-500/30 p-4 space-y-2">
                      <div className="flex items-center gap-2">
                        <Crown size={16} className="text-emerald-400" />
                        <span className="text-emerald-300 text-sm font-semibold">
                          Subscription available from {SUBSCRIPTION_LAUNCH_LABEL}
                        </span>
                      </div>
                      <p className="text-emerald-100/70 text-xs leading-relaxed">
                        Your free version ends on <span className="font-semibold text-emerald-200">{SUBSCRIPTION_LAUNCH_LABEL}</span>.
                      </p>
                    </div>
                  </div>
                    );
                  })()}
                </div>

                {/* Account-only settings are hidden in the public demo. */}
                {!demoMode && (
                <>
                {/* Account - Sign Out */}
                <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#ff4fa3] to-[#ff8a00] flex items-center justify-center">
                      <LogOut size={18} />
                    </div>
                    <h3 className="text-lg font-bold">Account</h3>
                  </div>
                  <p className="text-white/60 text-sm mb-4">
                    Sign out of EQHO Player on this device and return to the login screen.
                  </p>
                  <button
                    onClick={openChangePassword}
                    className="w-full min-h-[44px] py-3 mb-3 rounded-xl bg-white/5 border border-white/15 text-white text-sm font-semibold hover:bg-white/10 transition flex items-center justify-center gap-2"
                  >
                    <KeyRound size={16} />
                    Change Password
                  </button>
                  <button
                    onClick={handleLogout}
                    disabled={isSigningOut}
                    className="w-full min-h-[44px] py-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-sm font-semibold hover:bg-red-500/20 transition flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed"
                  >
                    {isSigningOut ? (
                      <>
                        <Loader2 size={16} className="animate-spin" />
                        Signing out…
                      </>
                    ) : (
                      <>
                        <LogOut size={16} />
                        Sign Out
                      </>
                    )}
                  </button>
                  {signOutError && (
                    <p className="text-red-400 text-xs mt-2 text-center">{signOutError}</p>
                  )}
                </div>

                {/* Danger Zone - Delete Account */}
                <div className="rounded-2xl border border-red-500/20 bg-red-500/5 p-5">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-red-600 to-red-500 flex items-center justify-center">
                      <Trash2 size={18} />
                    </div>
                    <h3 className="text-lg font-bold text-red-400">Danger Zone</h3>
                  </div>
                  <p className="text-white/60 text-sm mb-4">
                    Permanently delete your account and all associated data. This action cannot be undone.
                  </p>
                  <button
                    onClick={() => setShowDeleteAccountConfirm(true)}
                    className="w-full py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-sm font-semibold hover:bg-red-500/20 transition flex items-center justify-center gap-2"
                  >
                    <Trash2 size={16} />
                    Delete Account
                  </button>
                </div>
                </>
                )}
              </SettingsGroup>

              <SettingsGroup id="settings-help" title="Help" description="The getting started guide, user guide and support details.">
                <HelpSettingsCard onReplayGuide={replayGuide} onOpenUserGuide={() => setActivePage("help")} />
                <DiagnosticsCard online={deviceOnline} auth={diagnosticsAuth} />
              </SettingsGroup>
            </div>
          </div>
        )}

        {activePage === "help" && (
          <div className="col-span-3 col-start-2 h-full overflow-y-auto pb-6 rounded-2xl border border-white/10 bg-white/[0.03] backdrop-blur-sm">
            {/* Header */}
            <div className="px-8 pt-6 pb-4 border-b border-white/10">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#ff4fa3] to-[#ff8a00] flex items-center justify-center">
                  <BookOpen size={24} />
                </div>
                <div>
                  <h1 className="text-2xl font-bold">Help & User Guide</h1>
                  <p className="text-white/60 text-sm">Learn how to use EQHO Player</p>
                </div>
              </div>
            </div>

            {/* Help Content */}
            <div className="p-8 space-y-8">
              
              <HelpGuideSections />

              {/* Keyboard Shortcuts */}
              <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-6">
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-500 to-purple-500 flex items-center justify-center">
                    <Monitor size={18} />
                  </div>
                  <h2 className="text-xl font-bold">Tips & Shortcuts</h2>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-between py-2 border-b border-white/10">
                    <span className="text-white/70">Spacebar</span>
                    <span className="text-white text-sm">Play / Pause</span>
                  </div>
                  <div className="flex items-center justify-between py-2 border-b border-white/10">
                    <span className="text-white/70">Arrow Keys</span>
                    <span className="text-white text-sm">Skip Forward / Back</span>
                  </div>
                  <div className="flex items-center justify-between py-2 border-b border-white/10">
                    <span className="text-white/70">Escape</span>
                    <span className="text-white text-sm">Exit Fullscreen</span>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <span className="text-white/70">Click on track</span>
                    <span className="text-white text-sm">Jump to that routine</span>
                  </div>
                </div>
              </div>

              {/* Need More Help */}
              <div className="rounded-2xl border border-[#ff4fa3]/20 bg-gradient-to-br from-[#ff4fa3]/5 to-[#ff8a00]/5 p-6 text-center">
                <HelpCircle size={32} className="mx-auto mb-3 text-[#ff4fa3]" />
                <h2 className="text-xl font-bold mb-2">Need More Help?</h2>
                <p className="text-white/60 text-sm mb-4">
                  If you have questions or need assistance, feel free to reach out to our support team.
                </p>
                <a 
                  href="mailto:support@eqho.app" 
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white font-semibold hover:opacity-90 transition"
                >
                  <ExternalLink size={16} />
                  Contact Support
                </a>
              </div>

            </div>
          </div>
        )}

        {activePage === "contact" && (
          <div className="col-span-3 col-start-2 h-full overflow-y-auto pb-6 rounded-2xl border border-white/10 bg-white/[0.03] backdrop-blur-sm">
            {/* Header */}
            <div className="px-8 pt-6 pb-4 border-b border-white/10">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#ff4fa3] to-[#ff8a00] flex items-center justify-center">
                  <Mail size={24} />
                </div>
                <div>
                  <h1 className="text-2xl font-bold">Contact & Feedback</h1>
                  <p className="text-white/60 text-sm">Report issues, submit bugs, and share feedback</p>
                </div>
              </div>
            </div>
            <ContactPage userEmail={user?.email} />
          </div>
        )}

      </div>

      {/* Mobile Layout - single column with tabs. The bottom space reserved for
          the fixed control bar depends on whether it's expanded (~230px) or
          collapsed (~91px), so the track list fills the gap instead of leaving
          blank space above a collapsed bar. */}
      <div
        data-normal-layout="mobile"
        className="flex desktop:hidden flex-col w-full md:max-w-3xl md:mx-auto overflow-hidden mt-[env(safe-area-inset-top)] pt-2 landscape:pt-1 px-2 sm:px-3"
        style={{
          // Offset the content below the status bar by EXACTLY the top safe-area
          // inset (applied once, now that the native WKWebView contentInset is
          // 'never'). A small pt-2 gives a tidy breathing gap without a big void.
          // Reserve the measured fixed-controls-bar height plus the top inset so
          // the content region always ends at the bar's top edge. Falls back to
          // 112px before the first measurement.
          // Embedded demo: size against the demo frame (the player root is
          // h-full), not the viewport, reserving the measured controls height so
          // collapsed/expanded controls never cover the final content.
          height: embedded
            ? "calc(100% - var(--mobile-controls-height, 112px) - env(safe-area-inset-top))"
            : "calc(var(--eqho-vh, 100dvh) - var(--mobile-controls-height, 112px) - var(--promo-banner-height, 0px) - env(safe-area-inset-top))",
          // When a Coach overlay is open, fully hide this normal layout so it can
          // never show through beneath the overlay on iPad Safari. Inline display
          // wins over the base `flex`/`desktop:hidden` classes.
          ...(coachViewActive ? { display: "none" } : {}),
        }}
      >
        {activePage === "player" && (
          <div className="flex flex-col h-full gap-1 overflow-hidden">
            {/* Back to the marketing website. Web only — hidden in the native
                app build (NEXT_PUBLIC_BUILD_TARGET === 'mobile'), where there is
                no external site to return to. Full-page navigation to "/" so the
                user cleanly exits the player experience. */}
            {process.env.NEXT_PUBLIC_BUILD_TARGET !== "mobile" && (
              <a
                href="/"
                className="shrink-0 inline-flex items-center gap-1.5 self-start rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-white/80 transition-colors hover:bg-white/10 hover:text-white active:bg-white/15"
                aria-label="Exit the player and return to the EQHO website"
              >
                <ChevronLeft size={14} />
                Back to EQHO website
              </a>
            )}
            {/* Mobile Tab Switcher */}
            <div className="flex gap-0.5 shrink-0 bg-white/[0.04] rounded-xl p-1 border border-white/10">
              <button
                type="button" aria-label="Now playing" aria-pressed={mobileTab === "nowplaying"} onClick={() => setMobileTab("nowplaying")}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 md:min-h-11 landscape:py-1 px-2 rounded-lg text-[10px] sm:text-xs md:text-sm font-semibold transition-all ${
                  mobileTab === "nowplaying"
                    ? "bg-gradient-to-r from-pink-500/20 to-orange-500/20 text-white border border-pink-500/30"
                    : "text-white/50 hover:text-white/80 hover:bg-white/5"
                }`}
              >
                <Home size={14} className="shrink-0" aria-hidden="true" />
                <span>Player</span>
              </button>
              <button
                type="button" aria-label="Playlists" aria-pressed={mobileTab === "playlists"} onClick={() => setMobileTab("playlists")}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 md:min-h-11 landscape:py-1 px-2 rounded-lg text-[10px] sm:text-xs md:text-sm font-semibold transition-all ${
                  mobileTab === "playlists"
                    ? "bg-gradient-to-r from-pink-500/20 to-orange-500/20 text-white border border-pink-500/30"
                    : "text-white/50 hover:text-white/80 hover:bg-white/5"
                }`}
              >
                <ListMusic size={14} className="shrink-0" aria-hidden="true" />
                <span>Playlists</span>
              </button>
              <button
                type="button" aria-label="Settings" aria-pressed={mobileTab === "settings"} onClick={() => setMobileTab("settings")}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 md:min-h-11 landscape:py-1 px-2 rounded-lg text-[10px] sm:text-xs md:text-sm font-semibold transition-all ${
                  mobileTab === "settings"
                    ? "bg-gradient-to-r from-pink-500/20 to-orange-500/20 text-white border border-pink-500/30"
                    : "text-white/50 hover:text-white/80 hover:bg-white/5"
                }`}
              >
                <Settings size={14} className="shrink-0" aria-hidden="true" />
                <span>Settings</span>
              </button>
              <button
                type="button" aria-label="Open Coach view" onClick={() => setShowFullscreenMobilePlayer(true)}
                className="flex-1 flex items-center justify-center gap-1.5 py-1.5 md:min-h-11 landscape:py-1 px-2 rounded-lg text-[10px] sm:text-xs md:text-sm font-semibold text-white/50 hover:text-white/80 hover:bg-white/5 transition-all"
              >
                <ExternalLink size={14} className="shrink-0" aria-hidden="true" />
                <span className="hidden md:inline">Coach</span>
              </button>
            </div>

            {/* Mobile Content Area */}
            <div data-eqho-mobile-content className="flex-1 min-h-0 overflow-hidden">
              {mobileTab === "nowplaying" && (
                <div className="h-full flex flex-col overflow-hidden">
                  {renderQuickStart()}
                  {/* Now Playing Section - Compact */}
                  <div className="shrink-0 bg-white/[0.02] rounded-lg p-2 mb-1">
                    {currentTrack ? (
                      <div className="flex flex-col gap-3">
                        {/* Now Playing & Fullscreen Row */}
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[9px] text-pink-400 uppercase tracking-widest font-bold">Now Playing</p>
                          <div className="relative flex items-center gap-1">
                            <button
                              onClick={() => setShowFullscreenMobilePlayer(true)}
                              className="grid h-[28px] w-[28px] place-items-center rounded-lg border border-[#ff8a00]/40 bg-[#ff8a00]/10 text-white transition"
                              title="Enter fullscreen mode"
                            >
                              <Maximize2 size={13} />
                            </button>
                          </div>
                        </div>
                        {/* Track Info & Controls Row */}
                        <div className="flex items-center gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <h3 className="text-sm font-bold text-white truncate">{currentTrack.title}</h3>
                              <PlayCountBadge count={completionCounts[currentTrack.id] || 0} />
                            </div>
                            <p className="text-xs text-white/50">{isPlaying ? "Playing" : isGapPaused ? `Gap: ${gapCountdown}s` : "Paused"}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button onClick={handleSkipBackClick} className="p-2 rounded-full hover:bg-white/10 transition">
                              <StepBack size={18} className="text-white" />
                            </button>
                            <button onClick={handlePauseClick} className="eqho-primary-fill p-3 rounded-full bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00]">
                              {isPlaying || (isGapPaused && !isGapHeld) ? <Pause size={22} className="text-white" /> : <Play size={22} className="text-white" />}
                            </button>
                            <button onClick={handleSkipForwardClick} className="p-2 rounded-full hover:bg-white/10 transition">
                              <StepForward size={18} className="text-white" />
                            </button>
                          </div>
                        </div>
                        <PlayerVolumeControl
                          volume={volume}
                          muted={isMuted}
                          onVolumeChange={applyVolume}
                          onToggleMute={() => setIsMuted((m) => !m)}
                          useDeviceButtons={iosVolumeControl}
                          size="sm"
                          className="justify-end"
                        />
                        {isGapPaused ? (
                          <SharedGapCountdown
                            mode="inline"
                            count={gapCountdown}
                            nextTitle={getNextTrackTitle()}
                            paused={isGapHeld}
                            onTogglePause={handlePauseClick}
                          />
                        ) : (
                          <div className="text-center">
                            <span className="text-2xl font-black text-white tabular-nums">
                              {String(Math.floor(currentTime / 60)).padStart(2, "0")}:{String(Math.floor(currentTime % 60)).padStart(2, "0")}
                            </span>
                            <span className="text-white/40 text-sm ml-2">/ {formatDuration(currentTrack.durationSeconds)}</span>
                          </div>
                        )}
                        
                        {/* Waveform Progress Bar — tap OR drag to seek. Uses Pointer
                            Events so a single code path covers touch (iPad/iPhone) and
                            mouse. `touch-none` stops the page from scrolling mid-scrub.
                            Routes through seekToSeconds so it also drives the native
                            engine on the iPad/iPhone app. Tap is unchanged: it's just a
                            pointerdown+up with no move. */}
                        <div
                          className="relative flex h-10 w-full cursor-pointer items-end gap-[2px] rounded-lg border border-white/10 bg-white/[0.02] px-2 pb-1.5 pt-1.5 select-none touch-none"
                          onPointerDown={(e) => {
                            if (trackDuration === 0) return;
                            waveformScrubbingRef.current = true;
                            e.currentTarget.setPointerCapture(e.pointerId);
                            const rect = e.currentTarget.getBoundingClientRect();
                            const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                            seekToSeconds(pct * trackDuration);
                          }}
                          onPointerMove={(e) => {
                            if (!waveformScrubbingRef.current || trackDuration === 0) return;
                            const rect = e.currentTarget.getBoundingClientRect();
                            const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                            seekToSeconds(pct * trackDuration);
                          }}
                          onPointerUp={(e) => {
                            waveformScrubbingRef.current = false;
                            if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
                          }}
                          onPointerCancel={() => { waveformScrubbingRef.current = false; }}
                        >
                          {Array.from({ length: 50 }).map((_, i) => {
                            const barProgress = (i / 50) * 100;
                            const isPlayed = barProgress <= trackProgress;
                            const heights = [40, 60, 80, 55, 70, 45, 85, 50, 65, 75];
                            const h = heights[i % heights.length];
                            return (
                              <div
                                key={i}
                                className={`flex-1 rounded-sm transition-colors ${
                                  isPlayed
                                    ? "bg-gradient-to-t from-[#ff4fa3] to-[#ff8a00]"
                                    : "bg-white/15"
                                }`}
                                style={{ height: `${h}%` }}
                              />
                            );
                          })}
                          {/* Playhead indicator — hidden at 00:00 so it doesn't
                              appear as a stray grey vertical line before playback. */}
                          {trackProgress > 0 && (
                            <div 
                              className="absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_4px_rgba(255,255,255,0.5)]"
                              style={{ left: `${Math.max(8, Math.min(trackProgress, 100) * 0.92 + 8)}%` }}
                            />
                          )}
                          <div className="absolute bottom-0.5 left-2 text-[9px] text-white/60">
                            {formatDuration(currentTime)}
                          </div>
                          <div className="absolute bottom-0.5 right-2 text-[9px] text-white/60">
                            {trackDuration > 0 ? formatDuration(trackDuration) : "--:--"}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-2 py-4">
                        <p className="text-white/50 text-sm">No track playing</p>
                        <p className="text-white/30 text-xs">Add tracks from Playlists tab</p>
                      </div>
                    )}
                  </div>

                  {/* Up Next Playlist */}
                  <div className="flex-1 min-h-0 bg-white/[0.02] rounded-lg p-2 flex flex-col overflow-hidden">
                    <div className="flex items-center justify-between mb-2 shrink-0">
                      <h2 className="text-[10px] font-bold tracking-widest text-[#ff8a00] uppercase">Up Next ({visiblePlaylist.length})</h2>
                      <div className="flex items-center gap-2">
                        {hiddenTrackIds.size > 0 && (
                          <button
                            onClick={() => setHiddenTrackIds(new Set())}
                            className="px-2 py-1 text-[9px] font-bold text-blue-400 bg-blue-500/10 border border-blue-500/30 rounded-md hover:bg-blue-500/20 transition flex items-center gap-1"
                          >
                            <RotateCcw size={10} />
                            Restore ({hiddenTrackIds.size})
                          </button>
                        )}
                        {playlist.length > 0 && (
                          <button
                            onClick={resetPlaylist}
                            disabled={playlist.length === 0}
                            className="px-2 py-1 text-[9px] font-bold text-cyan-400 bg-cyan-500/10 border border-cyan-500/30 rounded-md hover:bg-cyan-500/20 transition flex items-center gap-1 disabled:opacity-30"
                          >
                            <RotateCcw size={10} />
                            Reset
                          </button>
                        )}
                        <button
                          onClick={() => {
                            if (sessionRunning || isPlaying) {
                              setShowClearPlaylistConfirm(true);
                            } else {
                              clearPlaylist();
                            }
                          }}
                          disabled={playlist.length === 0}
                          className="px-2 py-1 text-[9px] font-bold text-white bg-[#ff8a00]/20 border border-[#ff8a00]/50 rounded-md hover:bg-[#ff8a00]/30 transition disabled:opacity-30"
                        >
                          Clear
                        </button>
                      </div>
                    </div>

                    {/* Track List - Revolves to show current track at top */}
                    <div className="flex-1 min-h-0 overflow-y-auto">
                      {playlist.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-full text-center py-8">
                          <p className="text-white/40 text-sm">No tracks queued</p>
                          <p className="text-white/25 text-xs mt-1">Go to Playlists tab to add music</p>
                        </div>
                      ) : (
                        <div className="space-y-1 pb-[calc(env(safe-area-inset-bottom)+16px)]">
                          {(() => {
                            // Render the playlist in its TRUE order (no pinning of the
                            // now-playing track). This makes every row -- including the
                            // first/top track -- behave identically for drag + up/down
                            // reordering. The active track is still visually highlighted.
                            const reorderedPlaylist = playlist;
                            
                            return (
                              <SortableTrackList
                                ids={reorderedPlaylist.map((t) => t.id)}
                                onReorder={reorderPlaylistByIds}
                              >
                                {reorderedPlaylist.map((track, displayIndex) => {
                              // Get original position for numbering
                              const originalIndex = playlist.findIndex(t => t.id === track.id);
                              const colour = getQueueColour(originalIndex);
                              const isActiveTrack = currentTrack?.id === track.id;
                              const isFinished = finishedTracks.has(track.id);
                              const isHidden = hiddenTrackIds.has(track.id);

                              // Touch reorder: swap with the neighbour above/below.
                              // Every row is reorderable (including the top/active track);
                              // only the list edges disable the up/down buttons.
                              const upNeighbour = displayIndex > 0 ? reorderedPlaylist[displayIndex - 1] : null;
                              const downNeighbour = displayIndex < reorderedPlaylist.length - 1 ? reorderedPlaylist[displayIndex + 1] : null;
                              const canMoveUp = !!upNeighbour;
                              const canMoveDown = !!downNeighbour;

                              return (
                                <SortableTrackItem
                                  key={track.id}
                                  id={track.id}
                                  className={`flex items-center gap-2 p-2 rounded-lg transition ${
                                    isHidden
                                      ? "opacity-40 border border-dashed border-white/10"
                                      : isActiveTrack 
                                      ? "eqho-queue-active bg-[#ff4fa3]/15 border border-[#ff4fa3]/30" 
                                      : isFinished
                                        ? "opacity-40"
                                        : "hover:bg-white/5"
                                  }`}
                                >
                                  {/* Drag handle (press & hold to reorder on touch) */}
                                  {!isHidden && (
                                    <TrackDragHandle className="flex items-center justify-center shrink-0 -ml-1 text-white/30 hover:text-white/70 active:text-white bg-transparent border-0 p-0.5">
                                      <GripVertical size={18} />
                                    </TrackDragHandle>
                                  )}

                                  {/* Track Number - shows original playlist position */}
                                  <div className={`text-xl font-black w-6 text-center ${isHidden ? "text-white/15" : isFinished ? "text-white/20" : colour}`}>
                                    {originalIndex + 1}
                                  </div>
                                  
                                  {/* Track Info */}
                                  <div className="flex-1 min-w-0">
                                    <p className={`text-sm font-semibold truncate ${isHidden ? "text-white/25 line-through" : isActiveTrack ? "text-[#ff8a00]" : isFinished ? "text-white/40" : "text-white"}`}>
                                      {track.title}
                                    </p>
                                    <p className={`text-[10px] ${isHidden ? "text-white/20" : "text-white/50"}`}>
                                      {isHidden ? "Hidden" : isActiveTrack && isPlaying ? "Now Playing" : isActiveTrack && isGapPaused ? `Gap: ${gapCountdown}s` : isFinished ? "Finished" : formatDuration(track.durationSeconds)}
                                    </p>
                                  </div>

                                  {/* Routine completion count — sits between the track info and duration */}
                                  {!isHidden && <PlayCountBadge count={completionCounts[track.id] || 0} />}
                                  
                                  {/* Duration */}
                                  <div className="text-right shrink-0">
                                    <p className="text-[9px] text-white/40">Duration</p>
                                    <p className={`text-sm font-bold ${isHidden ? "text-white/15" : isFinished ? "text-white/20" : colour}`}>{formatDuration(track.durationSeconds)}</p>
                                  </div>
                                  
                                  {/* Reorder Buttons (touch-friendly, mobile/tablet) */}
                                  {!isHidden && (canMoveUp || canMoveDown) && (
                                    <div className="flex flex-col shrink-0">
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          if (!canMoveUp || !upNeighbour) return;
                                          const toIndex = playlist.findIndex(t => t.id === upNeighbour.id);
                                          moveTrackByOne(originalIndex, toIndex);
                                        }}
                                        disabled={!canMoveUp}
                                        aria-label="Move track up"
                                        className="p-1 rounded-md text-white/50 hover:text-cyan-400 hover:bg-cyan-500/15 active:bg-cyan-500/25 transition disabled:opacity-20 disabled:pointer-events-none"
                                      >
                                        <ChevronUp size={16} />
                                      </button>
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          if (!canMoveDown || !downNeighbour) return;
                                          const toIndex = playlist.findIndex(t => t.id === downNeighbour.id);
                                          moveTrackByOne(originalIndex, toIndex);
                                        }}
                                        disabled={!canMoveDown}
                                        aria-label="Move track down"
                                        className="p-1 rounded-md text-white/50 hover:text-cyan-400 hover:bg-cyan-500/15 active:bg-cyan-500/25 transition disabled:opacity-20 disabled:pointer-events-none"
                                      >
                                        <ChevronDown size={16} />
                                      </button>
                                    </div>
                                  )}

                                  {/* Plays stepper + Included/Excluded switch */}
                                  {renderTrackPlaysControl(track, isActiveTrack, "stacked")}
                                </SortableTrackItem>
                              );
                                })}
                              </SortableTrackList>
                            );
                          })()}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {mobileTab === "playlists" && (
                <div className="flex flex-col h-full">
                  {/* Fixed Header */}
                  <div className="shrink-0 mb-2">
                    <p className="text-pink-400 uppercase tracking-[0.15em] text-[9px] font-bold">EQHO Library</p>
                    <h2 className="text-base font-black">Playlists</h2>
                  </div>

                  {/* Upload Area - Creates playlists like desktop */}
                  <div className="mb-2 shrink-0">
                    <label
                      onDrop={async (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setIsDraggingUpload(false);
                        
                        const items = e.dataTransfer?.items;
                        if (!items) return;
                        
                        const readDirectory = (entry: FileSystemDirectoryEntry): Promise<File[]> => {
                          return new Promise((resolve) => {
                            const reader = entry.createReader();
                            const files: File[] = [];
                            
                            const readEntries = () => {
                              reader.readEntries(async (entries) => {
                                if (entries.length === 0) {
                                  resolve(files);
                                  return;
                                }
                                
                                for (const ent of entries) {
                                  if (ent.isFile) {
                                    const fileEntry = ent as FileSystemFileEntry;
                                    const file = await new Promise<File>((res) => fileEntry.file(res));
                                    if (file.type.startsWith("audio/")) {
                                      files.push(file);
                                    }
                                  } else if (ent.isDirectory) {
                                    const subFiles = await readDirectory(ent as FileSystemDirectoryEntry);
                                    files.push(...subFiles);
                                  }
                                }
                                readEntries();
                              });
                            };
                            readEntries();
                          });
                        };
                        
                        for (let i = 0; i < items.length; i++) {
                          const item = items[i];
                          const entry = item.webkitGetAsEntry?.();
                          
                          if (entry?.isDirectory) {
                            const folderName = entry.name;
                            const audioFiles = await readDirectory(entry as FileSystemDirectoryEntry);
                            
                            if (audioFiles.length > 0) {
                              const newPlaylistId = crypto.randomUUID();
                              const newTracks: Track[] = [];
                              
                              let processed = 0;
                              audioFiles.forEach((file) => {
                                const url = URL.createObjectURL(file);
                                const audio = new Audio(url);
                                audio.onloadedmetadata = async () => {
                                  const newTrack: Track = {
                                    id: crypto.randomUUID(),
                                    title: file.name.replace(/\.[^/.]+$/, ""),
                                    sub: "Uploaded Track",
                                    duration: formatDuration(Math.round(audio.duration)),
                                    fileName: file.name,
                                    url,
                                    durationSeconds: Math.round(audio.duration),
                                    uploadedAt: new Date().toISOString(),
                                    file,
                                  };
                                  newTracks.push(newTrack);
                                  
                                  processed++;
                                  if (processed === audioFiles.length) {
                                    setSavedPlaylists((prev) => [
                                      ...prev,
                                      { id: newPlaylistId, name: folderName, tracks: newTracks },
                                    ]);
                                  }
                                };
                              });
                            }
                          } else if (entry?.isFile) {
                            const files = Array.from(e.dataTransfer?.files || []).filter((file) =>
                              file.type.startsWith("audio/")
                            );
                            
                            if (files.length > 0) {
                              const playlistName = `Playlist ${savedPlaylists.length + 1}`;
                              const newPlaylistId = crypto.randomUUID();
                              const newTracks: Track[] = [];
                              
                              let processed = 0;
                              files.forEach((file) => {
                                const url = URL.createObjectURL(file);
                                const audio = new Audio(url);
                                audio.onloadedmetadata = async () => {
                                  const newTrack: Track = {
                                    id: crypto.randomUUID(),
                                    title: file.name.replace(/\.[^/.]+$/, ""),
                                    sub: "Uploaded Track",
                                    duration: formatDuration(Math.round(audio.duration)),
                                    fileName: file.name,
                                    url,
                                    durationSeconds: Math.round(audio.duration),
                                    uploadedAt: new Date().toISOString(),
                                    file,
                                  };
                                  newTracks.push(newTrack);
                                  
                                  processed++;
                                  if (processed === files.length) {
                                    setSavedPlaylists((prev) => [
                                      ...prev,
                                      { id: newPlaylistId, name: playlistName, tracks: newTracks },
                                    ]);
                                  }
                                };
                              });
                            }
                            break;
                          }
                        }
                      }}
                      onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
                      onDragEnter={(e) => { e.preventDefault(); e.stopPropagation(); setIsDraggingUpload(true); }}
                      onDragLeave={(e) => { e.preventDefault(); e.stopPropagation(); setIsDraggingUpload(false); }}
                      className={`block cursor-pointer rounded-xl border border-dashed p-2 text-center transition ${
                        isDraggingUpload
                          ? "border-cyan-300 bg-cyan-400/10"
                          : "border-[#ff4fa3]/50 bg-white/[0.03]"
                      }`}
                    >
                      <input
                        id="mobile-folder-upload-input"
                        type="file"
                        // @ts-expect-error - non-standard folder selection attributes
                        webkitdirectory=""
                        directory=""
                        multiple
                        onChange={(event) => {
                          const files = Array.from(event.target.files || []).filter((file) =>
                            file.type.startsWith("audio/") || 
                            file.name.endsWith(".mp3") || 
                            file.name.endsWith(".wav") || 
                            file.name.endsWith(".m4a")
                          );
                          if (files.length > 0) {
                            // One playlist per folder, named after the folder (same as desktop).
                            createPlaylistsFromFolderSelection(files);
                          }
                          event.target.value = "";
                        }}
                        className="hidden"
                      />
                      <div className="flex items-center justify-center gap-2">
                        <UploadCloud className="text-cyan-300" size={18} aria-hidden="true" />
                        <span className="text-white font-bold text-xs">+ Add music folder</span>
                        <span className="text-white/50 text-[11px]">or drop one here</span>
                      </div>
                    </label>
                  </div>

                  {/* Scrollable Playlists List */}
                  <div
                    className="flex-1 min-h-0 overflow-y-auto overscroll-contain scrollbar-thin scrollbar-thumb-white/20 scrollbar-track-transparent"
                    style={{
                      WebkitOverflowScrolling: "touch",
                      touchAction: "pan-y",
                      // Extra clearance so the LAST playlist card (its download +
                      // delete controls) scrolls comfortably clear of the fixed
                      // controls bar / home indicator.
                      paddingBottom: "calc(env(safe-area-inset-bottom) + 24px)",
                    }}
                  >
                    <PlaylistCloudPanel
                      variant="mobile"
                      {...sharedPanelProps}
                      uploadInputId="mobile-folder-upload-input"
                      onOpenPlaylist={(id) => {
                        const pl = savedPlaylists.find((p) => p.id === id);
                        if (pl) handleSendPlaylistToSession(pl.name, pl.tracks);
                      }}
                      onClear={(id) => {
                        const pl = savedPlaylists.find((p) => p.id === id);
                        if (pl) setShowDeletePlaylistConfirm({ id: pl.id, name: pl.name });
                      }}
                      renderLocalExtra={(id) => {
                        const pl = savedPlaylists.find((p) => p.id === id);
                        if (!pl) return null;
                        return (
                          <PlaylistTrackRows
                            tracks={pl.tracks}
                            expanded={expandedPlaylistIds.has(pl.id)}
                            onToggleExpand={() => togglePlaylistExpanded(pl.id)}
                            onSaveRemovals={(trackIds) => handleSavePlaylistRemovals(pl.id, trackIds)}
                            deletingTrackId={deletingTrackId}
                            formatDuration={formatDuration}
                            compact
                          />
                        );
                      }}
                    />
                    {savedPlaylists.length > 0 && playlistPanelTab === "device" && (
                      <button
                        type="button"
                        onClick={() => setShowClearLibraryConfirm(true)}
                        className="mt-3 min-h-11 w-full rounded-md border border-red-400/30 bg-transparent text-[11px] font-semibold text-red-300 transition hover:bg-red-500/10 active:bg-red-500/15 outline-none focus-visible:ring-2 focus-visible:ring-red-300"
                      >
                        Clear all playlists on this device
                      </button>
                    )}
                  </div>
                </div>
              )}

              {mobileTab === "settings" && (
                <div className="h-full flex flex-col">
                  <Card className="flex-1 bg-white/[0.03] border-white/10 backdrop-blur-sm p-3 flex flex-col overflow-hidden">
                    {/* Header */}
                    <div className="shrink-0 mb-3">
                      <h2 className="text-cyan-300 uppercase tracking-[0.15em] text-[10px] font-black">Settings</h2>
                    </div>
                    
                    {/* Scrollable Content */}
                    <div className="flex-1 min-h-0 overflow-y-auto space-y-3 pb-16">

                    <SettingsGroup compact id="m-settings-playback" title="Playback" description="Gap, repeats, countdown and safety prompts." scope="saved">
                    <CurrentSessionCard compact gapSeconds={gapSeconds} playlistRepeats={playlistRepeats} backToBack={backToBack} sessionRunning={sessionRunning} onEditOnPlayer={() => { setMobileTab("nowplaying"); setBottomBarExpanded(true); }} />

                    {/* Session defaults */}
                    <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
                      <div className="flex items-center gap-2 mb-2">
                        <Timer size={14} className="text-[#ff8a00]" />
                        <span className="text-xs font-bold text-white">Session defaults</span>
                      </div>
                      <p className="text-xs text-white/50 leading-relaxed mb-2">
                        Used when a new session starts. The player&apos;s session controls change the current session only.
                      </p>
                      {sessionRunning && (
                        <p role="status" className="text-xs text-[#ffb35c] leading-relaxed mb-2">
                          A session is playing. Changes here apply to your next session.
                        </p>
                      )}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-white/70">Default Gap</span>
                          <div className="flex items-center rounded border border-white/20 bg-white/5">
                            <button type="button" aria-label="Decrease default gap" onClick={() => updateSetting("gapSeconds", Math.max(0, settings.gapSeconds - 5))} className="grid min-h-11 min-w-11 place-items-center text-white/70"><Minus size={10} /></button>
                            <span className="px-2 text-xs text-white border-x border-white/15">{settings.gapSeconds}s</span>
                            <button type="button" aria-label="Increase default gap" onClick={() => updateSetting("gapSeconds", Math.min(120, settings.gapSeconds + 5))} className="grid min-h-11 min-w-11 place-items-center text-white/70"><Plus size={10} /></button>
                          </div>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-white/70">Default Repeats</span>
                          <div className="flex items-center rounded border border-white/20 bg-white/5">
                            <button type="button" aria-label="Decrease default repeats" onClick={() => updateSetting("playlistRepeats", Math.max(1, settings.playlistRepeats - 1))} className="grid min-h-11 min-w-11 place-items-center text-white/70"><Minus size={10} /></button>
                            <span className="px-2 text-xs text-white border-x border-white/15">{settings.playlistRepeats}x</span>
                            <button type="button" aria-label="Increase default repeats" onClick={() => updateSetting("playlistRepeats", Math.min(20, settings.playlistRepeats + 1))} className="grid min-h-11 min-w-11 place-items-center text-white/70"><Plus size={10} /></button>
                          </div>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-white/70">Back-to-Back Default</span>
                          <button type="button" role="switch" aria-checked={settings.backToBack} aria-label="Back-to-Back Default" onClick={() => updateSetting("backToBack", !settings.backToBack)} className="flex min-h-11 min-w-11 items-center justify-end">
                            <div className={`h-4 w-8 rounded-full border p-0.5 transition-colors ${settings.backToBack ? "border-pink-500 bg-pink-500/30" : "border-white/25 bg-white/15"}`}>
                              <div className={`h-3 w-3 rounded-full transition-transform ${settings.backToBack ? "translate-x-4 bg-pink-500" : "translate-x-0 bg-white/50"}`} />
                            </div>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Coach Display */}
                    <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
                      <div className="flex items-center gap-2 mb-2">
                        <SlidersHorizontal size={14} className="text-[#ff8a00]" />
                        <span className="text-xs font-bold text-white">Coach Display</span>
                      </div>
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-white/70">Show Countdown</span>
                          <button type="button" role="switch" aria-checked={settings.showCountdown} aria-label="Show Countdown" onClick={() => updateSetting("showCountdown", !settings.showCountdown)} className="flex min-h-11 min-w-11 items-center justify-end">
                            <div className={`h-4 w-8 rounded-full border p-0.5 transition-colors ${settings.showCountdown ? "border-pink-500 bg-pink-500/30" : "border-white/25 bg-white/15"}`}>
                              <div className={`h-3 w-3 rounded-full transition-transform ${settings.showCountdown ? "translate-x-4 bg-pink-500" : "translate-x-0 bg-white/50"}`} />
                            </div>
                          </button>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-white/70">Countdown Time</span>
                          <div className="flex items-center rounded border border-white/20 bg-white/5">
                            <button type="button" aria-label="Decrease countdown time" onClick={() => updateSetting("countdownSeconds", Math.max(0, settings.countdownSeconds - 1))} className="grid min-h-11 min-w-11 place-items-center text-white/70"><Minus size={10} /></button>
                            <span className="px-2 text-xs text-white border-x border-white/15">{settings.countdownSeconds}s</span>
                            <button type="button" aria-label="Increase countdown time" onClick={() => updateSetting("countdownSeconds", Math.min(15, settings.countdownSeconds + 1))} className="grid min-h-11 min-w-11 place-items-center text-white/70"><Plus size={10} /></button>
                          </div>
                        </div>

                      </div>
                    </div>

                    {/* Safety warnings */}
                    <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
                      <div className="flex items-center gap-2 mb-2">
                        <AlertTriangle size={14} className="text-yellow-400" />
                        <span className="text-xs font-bold text-white">Safety warnings</span>
                      </div>
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-white/70">Show Pause Warning</span>
                          <button type="button" role="switch" aria-checked={settings.showPauseWarning} aria-label="Show Pause Warning" onClick={() => updateSetting("showPauseWarning", !settings.showPauseWarning)} className="flex min-h-11 min-w-11 items-center justify-end">
                            <div className={`h-4 w-8 rounded-full border p-0.5 transition-colors ${settings.showPauseWarning ? "border-pink-500 bg-pink-500/30" : "border-white/25 bg-white/15"}`}>
                              <div className={`h-3 w-3 rounded-full transition-transform ${settings.showPauseWarning ? "translate-x-4 bg-pink-500" : "translate-x-0 bg-white/50"}`} />
                            </div>
                          </button>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-white/70">Show Skip Warning</span>
                          <button type="button" role="switch" aria-checked={settings.showSkipWarning} aria-label="Show Skip Warning" onClick={() => updateSetting("showSkipWarning", !settings.showSkipWarning)} className="flex min-h-11 min-w-11 items-center justify-end">
                            <div className={`h-4 w-8 rounded-full border p-0.5 transition-colors ${settings.showSkipWarning ? "border-pink-500 bg-pink-500/30" : "border-white/25 bg-white/15"}`}>
                              <div className={`h-3 w-3 rounded-full transition-transform ${settings.showSkipWarning ? "translate-x-4 bg-pink-500" : "translate-x-0 bg-white/50"}`} />
                            </div>
                          </button>
                        </div>
                      </div>
                    </div>

                    </SettingsGroup>

                    <SettingsGroup compact id="m-settings-audio" title="Audio" description="Volume, autoplay and the countdown sound." scope="saved">
                    {/* Playback Settings */}
                    <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
                      <div className="flex items-center gap-2 mb-2">
                        <Headphones size={14} className="text-[#ff8a00]" />
                        <span className="text-xs font-bold text-white">Volume and autoplay</span>
                      </div>
                      <div className="space-y-2">
                        {iosVolumeControl ? (
                          <p className="text-xs text-white/60 leading-relaxed">Use your device volume buttons to adjust playback volume.</p>
                        ) : (
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-white/70">Default Volume</span>
                          <div className="flex items-center rounded border border-white/20 bg-white/5">
                            <button type="button" aria-label="Decrease default volume" onClick={() => updateSetting("defaultVolume", Math.max(0, settings.defaultVolume - 5))} className="grid min-h-11 min-w-11 place-items-center text-white/70"><Minus size={10} /></button>
                            <span className="px-2 text-xs text-white border-x border-white/15">{settings.defaultVolume}%</span>
                            <button type="button" aria-label="Increase default volume" onClick={() => updateSetting("defaultVolume", Math.min(100, settings.defaultVolume + 5))} className="grid min-h-11 min-w-11 place-items-center text-white/70"><Plus size={10} /></button>
                          </div>
                        </div>
                        )}
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-white/70">Autoplay Next Track</span>
                          <button type="button" role="switch" aria-checked={settings.autoplayNext} aria-label="Autoplay Next Track" onClick={() => updateSetting("autoplayNext", !settings.autoplayNext)} className="flex min-h-11 min-w-11 items-center justify-end">
                            <div className={`h-4 w-8 rounded-full border p-0.5 transition-colors ${settings.autoplayNext ? "border-pink-500 bg-pink-500/30" : "border-white/25 bg-white/15"}`}>
                              <div className={`h-3 w-3 rounded-full transition-transform ${settings.autoplayNext ? "translate-x-4 bg-pink-500" : "translate-x-0 bg-white/50"}`} />
                            </div>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Countdown sound */}
                    <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
                        {/* Countdown Timer Sound (compact). ON/OFF controls SOUND
                            only — the visual countdown still runs when off. Tap a row
                            to select; tap Preview to hear the 3-2-1 for that style. */}
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-white">Countdown Sound</span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={settings.countdownSound}
                              aria-label="Countdown sound on/off"
                              onClick={() => updateSetting("countdownSound", !settings.countdownSound)}
                              className="flex items-center"
                            >
                              <div className={`h-4 w-8 rounded-full border p-0.5 transition-colors ${settings.countdownSound ? "border-pink-500 bg-pink-500/30" : "border-white/25 bg-white/15"}`}>
                                <div className={`h-3 w-3 rounded-full transition-transform ${settings.countdownSound ? "translate-x-4 bg-pink-500" : "translate-x-0 bg-white/50"}`} />
                              </div>
                            </button>
                          </div>
                          <div role="radiogroup" aria-label="Countdown sound" className={`mt-1.5 grid gap-1 transition-opacity ${settings.countdownSound ? "opacity-100" : "opacity-40"}`}>
                            {BEEP_SOUNDS.map((opt) => {
                              const active = settings.beepSound === opt.id;
                              return (
                                <div
                                  key={opt.id}
                                  className={`flex items-center gap-2 rounded-lg border px-2 py-1 ${active ? "border-[#ff4fa3] bg-[#ff4fa3]/10" : "border-white/10 bg-white/[0.02]"}`}
                                >
                                  <button
                                    type="button"
                                    role="radio"
                                    aria-checked={active}
                                    onClick={() => updateSetting("beepSound", opt.id)}
                                    className="flex-1 flex items-center gap-2 text-left min-h-[40px]"
                                  >
                                    <span className={`grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full border ${active ? "border-[#ff4fa3]" : "border-white/30"}`}>
                                      {active && <span className="h-1.5 w-1.5 rounded-full bg-[#ff4fa3]" />}
                                    </span>
                                    <span className="text-xs font-semibold text-white">{opt.label}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => previewBeepSound(opt.id)}
                                    className="shrink-0 flex items-center gap-1 rounded-md border border-[#ff8a00]/40 bg-[#ff8a00]/10 px-2 min-h-[40px] text-[#ff8a00]"
                                    aria-label={`Preview ${opt.label}`}
                                  >
                                    <Play size={10} />
                                    <span className="text-[11px] font-semibold">Preview</span>
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                    </div>

                    </SettingsGroup>

                    <SettingsGroup compact id="m-settings-cloud" title="Cloud and offline" description="Connection status, backups and EQHO Cloud.">
                    <OfflineStatusCard compact online={deviceOnline} />
                    {!demoMode && (
                    <>
                    {/* EQHO Cloud - Sync & Backup */}
                    <div className="rounded-xl border border-white/10 bg-gradient-to-br from-[#ff4fa3]/5 via-transparent to-[#ff8a00]/5 p-3">
                      <div className="flex items-center gap-2 mb-2">
                        <Cloud size={14} className="text-[#ff8a00]" />
                        <span className="text-xs font-bold text-white">EQHO Cloud</span>
                      </div>
                      
                      {/* Cloud Status Message */}
                      {cloudSaveMessage && (
                        <div className={`mb-2 px-2 py-1.5 rounded-lg ${cloudSaveSuccess ? 'bg-[#22c55e]/10 border border-[#22c55e]/30' : 'bg-[#ff4fa3]/10 border border-[#ff4fa3]/30'}`}>
                          <p className={`text-xs font-medium flex items-center gap-1.5 ${cloudSaveSuccess ? 'text-[#22c55e]' : 'text-[#ff4fa3]'}`}>
                            {(isExporting || isPushingToApps) && <Loader2 size={10} className="animate-spin" />}
                            {cloudSaveMessage}
                          </p>
                        </div>
                      )}
                      
                      <div className="space-y-2">
                        {/* Download Playlists */}
                        <button
                          onClick={handleDownloadAllPlaylists}
                          disabled={isExporting}
                          className="w-full py-2 rounded-lg bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white text-[11px] font-semibold hover:shadow-[0_0_15px_rgba(255,79,163,0.3)] transition flex items-center justify-center gap-2 disabled:opacity-50"
                        >
                          {isExporting ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <FileDown size={12} />
                          )}
                          Download Playlists
                        </button>
                        <p className="text-[11px] text-white/50">
                          Save a local backup of your EQHO playlists and routine setup.
                        </p>
                        
                        {/* Push to Apps - Not shown on mobile build */}
                        {!isMobileBuild && (
                          <>
                            <button
                              onClick={handlePushToApps}
                              disabled={isPushingToApps}
                              className="w-full py-2 rounded-lg bg-white/5 border border-white/20 text-white text-[11px] font-semibold hover:bg-white/10 transition flex items-center justify-center gap-2 disabled:opacity-50"
                            >
                              {isPushingToApps ? (
                                <Loader2 size={12} className="animate-spin" />
                              ) : (
                                <Send size={12} />
                              )}
                              Save all to EQHO Cloud
                            </button>
                            <p className="text-[11px] text-white/50">
                              Saves every playlist on this device to your EQHO account.{" "}
                              <button type="button" onClick={openEqhoCloud} className="underline underline-offset-2 hover:text-white">
                                Open EQHO Cloud
                              </button>
                            </p>
                          </>
                        )}
                      </div>
                    </div>

                    </>
                    )}
                    </SettingsGroup>

                    {/* Account settings are hidden in the public demo. */}
                    {!demoMode && (
                    <SettingsGroup compact id="m-settings-account" title="Account" description="Your subscription, password and sign in.">
                    {/* Subscription (Stripe + Supabase) */}
                    <div className="rounded-xl border border-emerald-500/25 bg-gradient-to-br from-emerald-500/10 to-green-600/5 p-3">
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-2">
                          <Crown size={14} className="text-emerald-400" />
                          <span className="text-xs font-bold text-white">INTRODUCTION MODE</span>
                        </div>
                        {hasActiveSubscription(profile) ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-gradient-to-r from-emerald-500 to-green-500 text-white shadow-[0_0_10px_rgba(16,185,129,0.4)]">
                            <Crown className="h-2.5 w-2.5" />
                            EQHO Player
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-white/10 text-white/70 border border-white/15">
                            INTRODUCTION MODE
                          </span>
                        )}
                      </div>
                      {(() => {
                        // Only a genuine, active Stripe subscription counts as "active".
                        if (hasActiveSubscription(profile)) {
                        const countdownTarget = getCountdownTarget(profile);
                        const daysLeft = getDaysUntil(countdownTarget);
                        const pct = daysLeft !== null
                          ? Math.max(0, Math.min(100, (daysLeft / TRIAL_LENGTH_DAYS) * 100))
                          : 0;
                        return (
                          <div className="space-y-2">
                            <div className="flex items-center gap-1.5">
                              <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                              <span className="text-emerald-300 text-[11px] font-semibold">
                                {subCancelPending
                                  ? "Access until period ends"
                                  : "Your subscription is active"}
                              </span>
                            </div>

                            {/* Day-by-day countdown */}
                            {daysLeft !== null && (
                              <div className="flex items-end gap-1.5">
                                <span className="text-emerald-400 text-3xl font-black leading-none tabular-nums drop-shadow-[0_0_12px_rgba(16,185,129,0.35)]">
                                  {daysLeft}
                                </span>
                                <span className="text-emerald-300/80 text-xs font-semibold pb-0.5">
                                  {daysLeft === 1 ? "day left" : "days left"}
                                </span>
                              </div>
                            )}

                            {/* Progress bar */}
                            {daysLeft !== null && (
                              <div className="h-1.5 bg-emerald-950/40 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-gradient-to-r from-emerald-400 to-green-400 rounded-full transition-all"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            )}

                            {/* Renewal date */}
                            {countdownTarget && (
                              <p className="text-emerald-100/70 text-[11px]">
                                {subCancelPending ? "Ends on " : "Renews on "}
                                <span className="font-semibold text-emerald-200">{formatTrialEndDate(countdownTarget)}</span>
                              </p>
                            )}

                            {!subCancelPending && (
                              <p className="text-emerald-100/50 text-[11px] leading-relaxed">
                                Your subscription renews automatically. Cancel anytime.
                              </p>
                            )}

                            {/* Cancel / Resume */}
                            {subCancelPending ? (
                              <button
                                onClick={handleResumeSubscription}
                                disabled={resumeSubLoading}
                                className="w-full min-h-[44px] py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-semibold hover:bg-emerald-500/20 active:bg-emerald-500/30 transition flex items-center justify-center gap-2 disabled:opacity-60"
                              >
                                {resumeSubLoading ? <Loader2 size={14} className="animate-spin" /> : null}
                                Resume Subscription
                              </button>
                            ) : (
                              <div className="text-center pt-0.5">
                                <button
                                  onClick={() => { setSubActionError(null); setShowCancelSubConfirm(true); }}
                                  className="text-white/40 hover:text-white/70 active:text-white/80 text-xs underline underline-offset-2 transition-colors py-1"
                                >
                                  Cancel subscription
                                </button>
                              </div>
                            )}
                            {subActionError && (
                              <p className="text-red-400 text-xs text-center">{subActionError}</p>
                            )}
                          </div>
                        );
                        }
                        // No active subscription — pre-launch informational state (no sign-up).
                        return (
                          <div className="space-y-1.5">
                            <p className="text-emerald-300 text-xs font-semibold leading-relaxed">
                              Paid subscription starts after your 30-day free trial.
                            </p>
                            <p className="text-emerald-100/70 text-[11px] leading-relaxed">
                              Introduction Mode is included in your free trial.
                            </p>
                          </div>
                        );
                      })()}
                    </div>
                    {/* Account / Logout */}
                    <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-3 mt-1 mb-2">
                      <div className="flex items-center gap-2 mb-2">
                        <LogOut size={14} className="text-red-400" />
                        <span className="text-xs font-bold text-white">Account</span>
                      </div>
                      <div className="flex flex-col gap-2">
                        <button
                          onClick={openChangePassword}
                          className="w-full min-h-[44px] py-2.5 rounded-lg bg-white/5 border border-white/15 text-white text-xs font-semibold hover:bg-white/10 active:bg-white/15 transition flex items-center justify-center gap-2"
                        >
                          <KeyRound size={14} />
                          Change Password
                        </button>
                        <button
                          onClick={handleLogout}
                          disabled={isSigningOut}
                          className="w-full min-h-[44px] py-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-xs font-semibold hover:bg-red-500/20 active:bg-red-500/30 transition flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed"
                        >
                          {isSigningOut ? (
                            <>
                              <Loader2 size={14} className="animate-spin" />
                              Signing out…
                            </>
                          ) : (
                            <>
                              <LogOut size={14} />
                              Sign Out
                            </>
                          )}
                        </button>
                        {signOutError && (
                          <p className="text-red-400 text-xs text-center">{signOutError}</p>
                        )}
                        <button
                          onClick={() => setShowDeleteAccountConfirm(true)}
                          className="w-full min-h-[44px] py-2.5 rounded-lg bg-red-600/10 border border-red-600/30 text-red-500 text-xs font-semibold hover:bg-red-600/20 active:bg-red-600/30 transition flex items-center justify-center gap-2"
                        >
                          <Trash2 size={14} />
                          Delete Account
                        </button>
                      </div>
                    </div>
                    
                    </SettingsGroup>
                    )}

                    <SettingsGroup compact id="m-settings-help" title="Help" description="The getting started guide, support and diagnostics.">
                    <HelpSettingsCard compact onReplayGuide={replayGuide} />
                    {/* Contact & Feedback */}
                    <button
                      onClick={() => setShowContactMobile(true)}
                      className="flex items-center gap-2 w-full rounded-xl border border-white/10 bg-white/[0.02] p-3 mt-1 hover:bg-white/[0.05] active:bg-white/[0.08] transition"
                    >
                      <Mail size={14} className="text-[#ff8a00]" />
                      <span className="text-[11px] font-semibold text-white flex-1 text-left">Contact & Feedback</span>
                      <ChevronRight size={14} className="text-white/40" />
                    </button>

                    {/* Legal / Privacy Policy */}
                    <Link
                      href="/privacy-policy"
                      className="flex items-center gap-2 w-full rounded-xl border border-white/10 bg-white/[0.02] p-3 mt-1 hover:bg-white/[0.05] active:bg-white/[0.08] transition"
                    >
                      <Shield size={14} className="text-white/60" />
                      <span className="text-[11px] font-semibold text-white flex-1">Privacy Policy</span>
                      <ChevronRight size={14} className="text-white/40" />
                    </Link>

                    <DiagnosticsCard compact online={deviceOnline} auth={diagnosticsAuth} />
                    </SettingsGroup>
                    </div>
                  </Card>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Mobile Contact & Feedback full-screen overlay */}
      {showContactMobile && (
        <div className="desktop:hidden fixed inset-0 z-[60] bg-[#050816] flex flex-col">
          <div
            className="flex items-center gap-3 px-4 pb-3 border-b border-white/10 shrink-0"
            style={{ paddingTop: "calc(env(safe-area-inset-top) + 12px)" }}
          >
            <button
              onClick={() => setShowContactMobile(false)}
              aria-label="Back"
              className="grid h-9 w-9 place-items-center rounded-lg border border-white/10 bg-white/[0.03] text-white/70 hover:text-white transition"
            >
              <ChevronLeft size={18} />
            </button>
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#ff4fa3] to-[#ff8a00] flex items-center justify-center">
                <Mail size={18} />
              </div>
              <div>
                <h1 className="text-base font-bold leading-tight">Contact & Feedback</h1>
                <p className="text-white/50 text-[11px]">Report issues & share feedback</p>
              </div>
            </div>
          </div>
          {/* Scrollable form area. Bottom padding clears the iOS home indicator and
              gives the Send button room to scroll above the software keyboard. */}
          <div
            className="flex-1 overflow-y-auto"
            style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 32px)" }}
          >
            <ContactPage userEmail={user?.email} />
          </div>
        </div>
      )}

      {/* Fixed Bottom Control Bar.
          iPad Safari Coach View fix (section 7 — mutually exclusive rendering): this
          global footer (Gap Between Routines, Back to Back, Total Session Time, Repeat
          Playlist, Resume Session) is a top-level element that stays mounted on every
          page. When a Coach View is open its opaque overlay should cover this, but on
          iPad Safari the overlay's viewport height can differ from this viewport-fixed
          bar, leaving it visible OVER the Coach queue — the exact controls users saw
          overlapping the track list. We therefore hide it entirely while Coach is
          active so there is exactly ONE bottom control bar (the Coach overlay's own).
          `display:none` keeps the node mounted so the ResizeObserver ref stays valid;
          the `h > 0` guard in the measuring effect prevents the height var from being
          clobbered to 0. Normal (non-Coach) pages are completely unaffected. */}
      <div
        ref={mobileControlsRef}
        style={coachViewActive ? { display: "none" } : undefined}
        // Embedded demo: anchor to the bottom of the demo frame (the player root
        // is `relative isolate overflow-hidden`) instead of the browser viewport,
        // so the bar matches the frame width and its z-index stays inside the
        // demo. The standalone /app player keeps viewport-fixed positioning.
        data-eqho-controls-bar
        className={
          embedded
            ? "absolute inset-x-0 bottom-0 w-full z-40 bg-[#050816] border-t border-white/10"
            : "fixed bottom-0 left-0 right-0 w-full max-w-[100vw] z-40 bg-[#050816] border-t border-white/10"
        }
      >
        {/* Desktop divider (mobile + iPad use the collapse handle below instead) */}
        <div className="hidden desktop:block session-bottom-divider" />

        {/* Mobile collapse handle — the orange line doubles as the toggle */}
        <button
          type="button"
          onClick={() => setBottomBarExpanded((v) => !v)}
          aria-expanded={bottomBarExpanded}
          aria-label={bottomBarExpanded ? "Collapse session controls" : "Expand session controls"}
          className="desktop:hidden group block w-full"
        >
          <div className="session-bottom-divider" />
          <div className="flex items-center justify-center gap-1.5 py-1.5 text-white/50 group-active:text-white/80 transition-colors">
            {bottomBarExpanded ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
            <span className="text-[10px] font-medium tracking-wide uppercase">
              {bottomBarExpanded ? "Hide controls" : "Session controls"}
            </span>
          </div>
        </button>

        {/* Mobile + iPad Layout - Compact 2x2 Grid (matches the iPhone app) */}
        <div className="flex desktop:hidden flex-col gap-2.5 px-3 pb-[calc(10px+env(safe-area-inset-bottom))]">
          {bottomBarExpanded && (
          <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
            {/* Gap Between Routines */}
            <div className="flex flex-col items-center">
              <div className="text-[9px] font-medium tracking-wide text-white/50 uppercase mb-1">Gap</div>
              <div className="flex items-center rounded-lg border border-white/20 bg-white/5">
                <button aria-label="Decrease gap" onClick={() => updateGapSeconds((v) => Math.max(0, v - 5))} className="min-h-[40px] min-w-[40px] grid place-items-center text-white/70 active:bg-white/10 rounded-l-lg"><Minus size={14} /></button>
                <span className="px-2 py-1.5 text-sm font-bold text-white border-x border-white/15 min-w-[40px] text-center">{gapSeconds}s</span>
                <button aria-label="Increase gap" onClick={() => updateGapSeconds((v) => Math.min(120, v + 5))} className="min-h-[40px] min-w-[40px] grid place-items-center text-white/70 active:bg-white/10 rounded-r-lg"><Plus size={14} /></button>
              </div>
            </div>

            {/* Back to Back */}
            <div className="flex flex-col items-center">
              <div className="text-[9px] font-medium tracking-wide text-white/50 uppercase mb-1">Play twice</div>
              <button 
                role="switch" aria-checked={backToBack} aria-label="Play each routine twice"
                  onClick={() => updateBackToBack((v) => !v)}
                className="flex items-center gap-1.5 min-h-[40px] px-1"
              >
                <div className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border ${backToBack ? "border-pink-500 text-pink-500" : "border-pink-500/50 text-pink-500/50"}`}>
                  <RefreshCw size={13} />
                </div>
                <div className={`h-6 w-10 rounded-full border p-0.5 transition-colors ${
                  backToBack ? "border-pink-500 bg-pink-500/30" : "border-white/25 bg-white/10"
                }`}>
                  <div className={`h-5 w-5 rounded-full transition-transform ${
                    backToBack ? "translate-x-4 bg-pink-500" : "translate-x-0 bg-white/40"
                  }`} />
                </div>
              </button>
            </div>

            {/* Total Session Time */}
            <div className="flex flex-col items-center">
              <div className="text-[9px] font-medium tracking-wide text-white/50 uppercase mb-1">Time</div>
              <div className="flex items-center gap-1.5 min-h-[40px]">
                <div className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-cyan-400 text-cyan-400">
                  <Clock size={13} />
                </div>
                <div className="text-white text-base font-bold leading-none">{formatSessionTime(totalSessionSeconds)}</div>
              </div>
            </div>

            {/* Repeats */}
            <div className="flex flex-col items-center">
              <div className="text-[9px] font-medium tracking-wide text-white/50 uppercase mb-1">Playlist repeats</div>
              <div className="flex items-center rounded-lg border border-white/20 bg-white/5">
                <button aria-label="Decrease playlist repeats" onClick={() => updatePlaylistRepeats((v) => Math.max(1, v - 1))} className="min-h-[40px] min-w-[40px] grid place-items-center text-white/70 active:bg-white/10 rounded-l-lg"><Minus size={14} /></button>
                <span className="px-2 py-1.5 text-sm font-bold text-white border-x border-white/15 min-w-[34px] text-center">{playlistRepeats}x</span>
                <button aria-label="Increase playlist repeats" onClick={() => updatePlaylistRepeats((v) => Math.min(20, v + 1))} className="min-h-[40px] min-w-[40px] grid place-items-center text-white/70 active:bg-white/10 rounded-r-lg"><Plus size={14} /></button>
              </div>
            </div>
          </div>
          )}

          {/* Session Button — always visible, even when collapsed */}
          <button
            onClick={handlePauseClick}
            disabled={!currentTrack && playlist.length === 0}
            className={`w-full min-h-[48px] py-3 text-base font-bold rounded-xl transition disabled:opacity-30 ${
              isGapPaused
                ? "bg-gradient-to-r from-cyan-500 to-blue-500 text-white shadow-lg shadow-cyan-500/30"
                : isPlaying
                  ? "bg-gradient-to-r from-orange-500 to-red-500 text-white shadow-lg shadow-orange-500/30"
                  : "eqho-primary-fill bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white shadow-lg shadow-[#ff4fa3]/40 active:scale-[0.99]"
            }`}
          >
            {isGapPaused && !isGapHeld ? `GAP ${gapCountdown}s` : isPlaying ? "Pause Session" : sessionRunning ? "Resume Session" : "Start Session"}
          </button>
        </div>

        {/* Desktop Layout - Original horizontal flex (true desktop only; iPad uses the compact bar above) */}
        <div className="hidden desktop:flex flex-wrap items-center justify-start gap-4 px-4 py-2">
          {/* Gap Between Routines */}
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white text-white">
              <Users size={18} />
            </div>
            <div>
              <div className="text-[10px] font-medium tracking-wide text-white/80">GAP BETWEEN ROUTINES</div>
              <div className="mt-0.5 flex items-center rounded border border-white/20 bg-white/5">
                <button 
                  aria-label="Decrease gap" onClick={() => updateGapSeconds((v) => Math.max(0, v - 5))}
                  className="px-2.5 py-1 text-white/90 hover:text-white"
                >
                  <Minus size={14} />
                </button>
                <div className="border-x border-white/15 px-4 py-1 text-base font-semibold text-white">{gapSeconds} sec</div>
                <button 
                  aria-label="Increase gap" onClick={() => updateGapSeconds((v) => Math.min(120, v + 5))}
                  className="px-2.5 py-1 text-white/90 hover:text-white"
                >
                  <Plus size={14} />
                </button>
              </div>
            </div>
          </div>

          {/* Back To Back */}
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-pink-500 text-pink-500">
              <RefreshCw size={18} />
            </div>
            <div>
              <div className="text-[10px] font-medium tracking-wide text-white/80">PLAY EACH ROUTINE TWICE</div>
              <div className="mt-0.5 flex items-center gap-2">
                <button 
                  role="switch" aria-checked={backToBack} aria-label="Play each routine twice"
                  onClick={() => updateBackToBack((v) => !v)}
                  className="flex items-center gap-1.5"
                >
                  <span className="text-xs font-medium text-white">{backToBack ? "On" : "Off"}</span>
                  <div className={`h-5 w-10 rounded-full border p-0.5 transition-colors duration-200 ${
                    backToBack 
                      ? "border-pink-500 bg-pink-500/30" 
                      : "border-white/25 bg-white/15"
                  }`}>
                    <div className={`h-4 w-4 rounded-full transition-transform duration-200 ${
                      backToBack 
                        ? "translate-x-5 bg-pink-500" 
                        : "translate-x-0 bg-white/50"
                    }`} />
                  </div>
                </button>
              </div>
            </div>
          </div>

          {/* Total Session Time */}
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-orange-400 text-orange-400">
              <Clock size={20} />
            </div>
            <div>
              <div className="text-[10px] font-medium tracking-wide text-white/80">TOTAL SESSION TIME</div>
              <div className="text-white text-xl font-bold leading-tight">{formatSessionTime(totalSessionSeconds)}</div>
            </div>
          </div>

          {/* Repeat Playlist */}
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-cyan-400 text-cyan-400">
              <Repeat size={18} />
            </div>
            <div>
              <div className="text-[10px] font-medium tracking-wide text-white/80">REPEAT PLAYLIST</div>
              <div className="mt-0.5 flex items-center rounded border border-cyan-400/30 bg-cyan-400/5">
                <button
                  aria-label="Decrease playlist repeats" onClick={() => updatePlaylistRepeats((v) => Math.max(1, v - 1))}
                  className="px-2.5 py-1 text-cyan-300 hover:text-cyan-100 transition"
                >
                  <Minus size={14} />
                </button>
                <div className="border-x border-cyan-400/20 px-4 py-1 text-base font-semibold text-white">
                  {playlistRepeats === 1 ? "Off" : `${playlistRepeats}x`}
                </div>
                <button
                  aria-label="Increase playlist repeats" onClick={() => updatePlaylistRepeats((v) => Math.min(99, v + 1))}
                  className="px-2.5 py-1 text-cyan-300 hover:text-cyan-100 transition"
                >
                  <Plus size={14} />
                </button>
              </div>
            </div>
          </div>

          {/* Start Session */}
          <button 
            onClick={toggleSession}
            disabled={!currentTrack && playlist.length === 0}
            className={`h-[52px] min-w-[160px] rounded-xl text-sm font-bold transition-all transform disabled:opacity-40 disabled:cursor-not-allowed ${
              isGapPaused
                ? "bg-white/10 border border-white/30 text-white animate-pulse"
                : isPlaying
                  ? "bg-[#ff8a00]/15 border border-[#ff8a00]/50 text-[#ff4fa3] hover:bg-[#ff8a00]/25"
                  : sessionRunning && !isPlaying
                    ? "bg-cyan-500/15 border border-cyan-400/50 text-cyan-400 hover:bg-cyan-500/25"
                    : "eqho-primary-fill bg-gradient-to-r from-[#ff4fa3] to-[#ff8a00] text-white hover:scale-105 hover:shadow-[0_0_40px_rgba(255,79,179,0.5)]"
            }`}
          >
            {isGapPaused ? (
              <span className="text-sm font-black tabular-nums countdown-flash" key={gapCountdown}>{gapCountdown}</span>
            ) : isPlaying ? "Pause Session" : sessionRunning ? "Resume Session" : "Start Session"}
          </button>
        </div>
      </div>

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-[140px] left-1/2 -translate-x-1/2 z-[60] px-6 py-3 rounded-xl bg-cyan-500/20 border border-cyan-400/50 text-cyan-300 text-sm font-medium backdrop-blur-md animate-in fade-in slide-in-from-bottom-4 duration-300">
          {toastMessage}
        </div>
      )}

      {/* Shared Delete Playlist Confirmation (used by desktop, iPad AND phone).
          Rendered here at the ROOT of the component return — NOT inside the
          fullscreen/coach container or any activePage/layout branch — so the bin
          button on the Playlists page always opens it. (It previously lived inside
          the `hidden`-unless-fullscreen coach overlay, which is why clicking the bin
          appeared to do nothing.) There is exactly ONE copy of this modal. */}
      {showDeletePlaylistConfirm && (
        <div className="eqho-dialog fixed inset-0 z-[400] flex items-center justify-center bg-black/70 p-4">
          <div className="bg-[#090f1c]/90 backdrop-blur-xl border border-white/20 rounded-2xl p-8 max-w-md text-center shadow-[0_0_40px_rgba(0,0,0,0.5)]">
            <Trash2 size={48} className="mx-auto mb-4 text-red-500" />
            <h3 className="text-2xl font-bold text-white mb-2">Delete this playlist permanently?</h3>
            <p className="text-white/60 mb-6">
              This will remove &quot;{showDeletePlaylistConfirm.name}&quot; and its saved setup. Tracks used by other playlists will not be deleted.
            </p>
            <div className="flex gap-4 justify-center">
              <button
                type="button"
                onClick={() => setShowDeletePlaylistConfirm(null)}
                disabled={deletingCloudPlaylistId === showDeletePlaylistConfirm.id}
                className="px-6 py-3 rounded-xl border border-white/20 text-white hover:bg-white/10 transition disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const playlistId = showDeletePlaylistConfirm.id;
                  const playlistName = showDeletePlaylistConfirm.name;
                  console.log("[v0] DELETE PLAYLIST confirmation accepted", { playlistId, playlistName });
                  setDeletingCloudPlaylistId(playlistId);
                  setCloudSaveMessage(null);
                  // Resolve the verified cloud ID before requesting deletion.
                  // Keep the local card on failure; never infer identity from a name.
                  const cloudId = cloudLinksRef.current[playlistId]?.cloudId
                    ?? cloudPlaylists.find((p) => p.id === playlistId)?.id;
                  const result = cloudId
                    ? await deleteCloudPlaylist(cloudId)
                    : { success: false, error: "No verified cloud playlist link. Remove the device copy separately." };
                  console.log("[v0] DELETE PLAYLIST cloud delete result", result);
                  if (!result.success) {
                    setCloudSaveSuccess(false);
                    setCloudSaveMessage(`Couldn't delete "${playlistName}": ${result.error || "unknown error"}. It was NOT removed.`);
                    setTimeout(() => setCloudSaveMessage(null), 7000);
                    setDeletingCloudPlaylistId(null);
                    return; // keep the playlist visible
                  }
                  // Confirmed deleted on the server — now remove from every local view.
                  setSavedPlaylists(prev => prev.filter(p => p.id !== playlistId));
                  setCloudPlaylists(prev => prev.filter(p => p.id !== cloudId));
                  if (currentPlaylistName === playlistName && savedPlaylists.filter((p) => p.name === playlistName).length === 1 && !sessionRunning && !isPlaying) {
                    const audio = audioRef.current;
                    if (audio) { try { audio.pause(); } catch {} }
                    setIsPlaying(false);
                  }
                  setCloudSaveSuccess(true);
                  setCloudSaveMessage(`Deleted "${playlistName}"`);
                  setTimeout(() => setCloudSaveMessage(null), 4000);
                  setDeletingCloudPlaylistId(null);
                  setShowDeletePlaylistConfirm(null);
                }}
                disabled={deletingCloudPlaylistId === showDeletePlaylistConfirm.id}
                className="px-6 py-3 rounded-xl bg-red-600 text-white font-bold hover:bg-red-500 transition disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {deletingCloudPlaylistId === showDeletePlaylistConfirm.id ? (
                  <><Loader2 size={16} className="animate-spin" /> Deleting…</>
                ) : (
                  "Yes, Delete"
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stop/Pause Session Confirmation Modal */}
      {showStopConfirm && (
        <div className="eqho-dialog fixed inset-0 z-[400] flex items-center justify-center bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-orange-500/30 bg-[#090f1c] p-6 shadow-2xl">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-full bg-orange-500/20 flex items-center justify-center">
                <AlertTriangle size={24} className="text-orange-400" />
              </div>
              <h3 className="text-xl font-bold text-white">Pause Session?</h3>
            </div>
            <p className="text-white/60 mb-6">
              Are you sure you want to pause the current session? The routine will stop playing.
            </p>
            <div className="flex gap-3 justify-end">
              <button
                onClick={cancelPauseSession}
                className="px-5 py-2.5 rounded-xl border border-white/20 text-white/80 hover:bg-white/10 transition"
              >
                Continue Playing
              </button>
              <button
                onClick={confirmPauseSession}
                className="px-5 py-2.5 rounded-xl bg-orange-500 text-white font-bold hover:bg-orange-600 transition"
              >
                Pause Session
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Playlist Modal */}
      {showPlaylistModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#090f1c] p-6 shadow-2xl">
            <h3 className="text-xl font-bold text-white mb-4">Create New Playlist</h3>
            <input
              type="text"
              value={newPlaylistName}
              onChange={(e) => setNewPlaylistName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && createPlaylist()}
              placeholder="Enter playlist name..."
              className="w-full rounded-xl border border-white/20 bg-white/5 px-4 py-3 text-white placeholder:text-white/40 focus:border-pink-500 focus:outline-none"
              autoFocus
            />
            <div className="mt-6 flex gap-3 justify-end">
              <button
                onClick={() => setShowPlaylistModal(false)}
                className="px-5 py-2.5 rounded-xl border border-white/20 text-white/80 hover:bg-white/10 transition"
              >
                Cancel
              </button>
              <button
                onClick={createPlaylist}
                disabled={!newPlaylistName.trim()}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-pink-500 to-orange-500 text-white font-bold hover:opacity-90 transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Create Playlist
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

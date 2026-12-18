import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import {
  Check,
  ChevronRight,
  DoorOpen,
  Mic,
  Pause,
  Play,
  PlusCircle,
  RotateCcw,
  Send,
  Shield,
  UserCheck,
  Users,
  VideoOff,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  PermissionsAndroid,
  Platform,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeOut,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { StudyChatTab } from '@/components/focus/StudyChatTab';
import {
  AnimatedSection,
  CircularProgressRing,
  SpringPressable,
  SurfaceCard,
} from '@/components/ui/AnimatedPrimitives';
import { formatGradeLabel, formatSubjectLabel, SUBJECTS } from '@/constants/curriculum';
import { CARD_SHADOW } from '@/constants/theme';
import { invokeEdgeFunction } from '@/lib/edge-functions';
import {
  FOCUS_SOUND_TRACKS,
  type FocusSoundId,
  getCachedFocusAudioUri,
  getExpoAudioSafe,
  resolveFocusAudioSource,
} from '@/lib/focus-audio';
import { generateUuid } from '@/lib/offline-db';
import {
  clearPomodoroTimer,
  getRemainingSeconds,
  loadActivePomodoro,
  pausePomodoroTimer,
  type PomodoroMode,
  resumePomodoroTimer,
  startPomodoroTimer,
} from '@/lib/pomodoro-timer';
import { logFocusSession } from '@/lib/student-repo';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';
import { useAppTheme } from '@/providers/ThemeProvider';
import type { LiveKitJoinPayload, StudyAvailability, StudyInvite } from '@/types/database';

const SHIELD_LEFT_KEY = 'tinat:focus_shield_left_at_v1';

const MODE_DEFAULT_SECONDS: Record<PomodoroMode, number> = {
  focus: 25 * 60,
  short_break: 5 * 60,
  long_break: 15 * 60,
};

const FOCUS_PRESETS_MIN = [25, 50, 90];

function isValidLiveRoom(room: { room_code?: string | null; title?: string | null }): boolean {
  const code = (room.room_code ?? '').trim();
  const title = (room.title ?? '').trim();
  if (code.length < 4 || !title) return false;
  if (/\b(test|testing|dummy|sample|placeholder)\b/i.test(title)) return false;
  return true;
}

export default function FocusScreen() {
  const router = useRouter();
  const { colors, isDark } = useAppTheme();
  const { session, profile, isOnline, dataVersion, notifyLocalChange } = useApp();
  const userId = session?.user?.id;

  const [segment, setSegment] = useState<'pomodoro' | 'live' | 'chat'>('pomodoro');
  const [mode, setMode] = useState<PomodoroMode>('focus');
  const [selectedSeconds, setSelectedSeconds] = useState(MODE_DEFAULT_SECONDS.focus);
  const [plannedTotalSeconds, setPlannedTotalSeconds] = useState(MODE_DEFAULT_SECONDS.focus);
  const [remaining, setRemaining] = useState(MODE_DEFAULT_SECONDS.focus);
  const [status, setStatus] = useState<'idle' | 'running' | 'paused'>('idle');
  const [subject, setSubject] = useState<string | null>(null);
  const [strictShield, setStrictShield] = useState(true);
  const [shieldResetMsg, setShieldResetMsg] = useState('');
  const [showCustomMinutes, setShowCustomMinutes] = useState(false);
  const [customMinutesInput, setCustomMinutesInput] = useState('40');

  // Optional Focus Ambient Audio state (streamed & cached via expo-file-system)
  const [focusSound, setFocusSound] = useState<FocusSoundId>('off');
  const [soundMuted, setSoundMuted] = useState(false);
  const [soundBusy, setSoundBusy] = useState(false);
  const [soundCached, setSoundCached] = useState(false);
  const [soundNotice, setSoundNotice] = useState('');
  const audioPlayerRef = useRef<import('expo-audio').AudioPlayer | null>(null);
  const loadedSoundIdRef = useRef<FocusSoundId>('off');

  // Live Study Room & Availability/Invite state
  const [roomCode, setRoomCode] = useState('');
  const [roomTitle, setRoomTitle] = useState('');
  const [liveBusy, setLiveBusy] = useState(false);
  const [liveError, setLiveError] = useState('');
  const [inviteNotice, setInviteNotice] = useState('');
  const [invitingUserId, setInvitingUserId] = useState<string | null>(null);
  const [openToStudy, setOpenToStudy] = useState(false);
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  const [availablePartners, setAvailablePartners] = useState<StudyAvailability[]>([]);
  const [pendingInvites, setPendingInvites] = useState<
    (StudyInvite & { senderName?: string })[]
  >([]);
  const [activeRooms, setActiveRooms] = useState<
    { id: string; room_code: string; title: string; subject: string }[]
  >([]);

  const glowScale = useSharedValue(1);
  const glowOpacity = useSharedValue(0);

  const glowStyle = useAnimatedStyle(() => ({
    transform: [{ scale: glowScale.value }],
    opacity: glowOpacity.value,
  }));

  const loadActiveRooms = useCallback(async () => {
    if (!isOnline || !isSupabaseConfigured) return;
    const twoHoursAgoIso = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const { data } = await supabase
      .from('study_rooms')
      .select('id, room_code, title, subject, created_at')
      .eq('is_active', true)
      .gte('created_at', twoHoursAgoIso)
      .order('created_at', { ascending: false })
      .limit(15);

    if (data) {
      setActiveRooms(data.filter(isValidLiveRoom));
    }
  }, [isOnline]);

  const loadStudyAvailabilityAndInvites = useCallback(async () => {
    if (!userId || !isOnline || !isSupabaseConfigured) return;

    const [{ data: myAvail }, { data: partners }] = await Promise.all([
      supabase
        .from('study_availability')
        .select('user_id, full_name, grade, subject, is_available')
        .eq('user_id', userId)
        .maybeSingle(),
      supabase
        .from('study_availability')
        .select('user_id, full_name, grade, subject, is_available')
        .eq('is_available', true)
        .limit(30),
    ]);

    const isAvail = Boolean(myAvail?.is_available);
    setOpenToStudy(isAvail);
    const partnerRows = (partners ?? []) as StudyAvailability[];
    setAvailablePartners(partnerRows);

    if (!isAvail) {
      setPendingInvites([]);
      return;
    }

    const { data: invites } = await supabase
      .from('study_invites')
      .select('id, sender_id, receiver_id, room_code, status, created_at')
      .eq('receiver_id', userId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(10);

    if (invites && invites.length > 0) {
      const nameByUserId = new Map<string, string>();
      for (const p of partnerRows) {
        if (p.full_name) nameByUserId.set(p.user_id, p.full_name);
      }

      const missingIds = invites
        .map((inv) => inv.sender_id as string)
        .filter((sid) => !nameByUserId.has(sid));

      if (missingIds.length > 0) {
        const { data: senderProfiles } = await supabase
          .from('profiles')
          .select('id, full_name, nickname')
          .in('id', missingIds);
        for (const sp of senderProfiles ?? []) {
          nameByUserId.set(
            sp.id as string,
            (sp.full_name as string | null) || (sp.nickname as string | null) || 'Study Partner'
          );
        }
      }

      setPendingInvites(
        (invites as StudyInvite[]).map((inv) => ({
          ...inv,
          senderName: nameByUserId.get(inv.sender_id) ?? 'Study Partner',
        }))
      );
    } else {
      setPendingInvites([]);
    }
  }, [isOnline, userId]);

  useEffect(() => {
    if (segment !== 'live' || !userId || !isOnline || !isSupabaseConfigured) return;

    void loadStudyAvailabilityAndInvites();
    void loadActiveRooms();

    const pollId = setInterval(() => {
      void loadStudyAvailabilityAndInvites();
      void loadActiveRooms();
    }, 6000);

    const channel = supabase
      .channel(`study_invites_${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'study_invites',
          filter: `receiver_id=eq.${userId}`,
        },
        () => {
          void loadStudyAvailabilityAndInvites();
        }
      )
      .subscribe();

    return () => {
      clearInterval(pollId);
      void supabase.removeChannel(channel);
    };
  }, [segment, userId, isOnline, loadStudyAvailabilityAndInvites, loadActiveRooms]);

  async function handleToggleOpenToStudy(nextValue: boolean) {
    if (!userId) return;
    if (!isOnline || !isSupabaseConfigured) {
      setLiveError('Connect to the internet to update your study availability.');
      return;
    }

    setLiveError('');
    setAvailabilityBusy(true);
    setOpenToStudy(nextValue);

    const displayName = profile?.full_name || profile?.nickname || 'Student';
    try {
      const { error } = await supabase.from('study_availability').upsert(
        {
          user_id: userId,
          full_name: displayName,
          grade: profile?.grade ?? null,
          subject: subject ?? 'general',
          is_available: nextValue,
        },
        { onConflict: 'user_id' }
      );
      if (error) {
        setOpenToStudy(!nextValue);
        setLiveError(error.message);
        return;
      }
      if (!nextValue) {
        setPendingInvites([]);
      }
      await loadStudyAvailabilityAndInvites();
    } finally {
      setAvailabilityBusy(false);
    }
  }

  async function ensureMediaPermissions(): Promise<boolean> {
    if (Platform.OS !== 'android') return true;
    try {
      const micResult = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.RECORD_AUDIO
      );
      if (micResult !== PermissionsAndroid.RESULTS.GRANTED) {
        Alert.alert(
          'Microphone permission required',
          'Microphone permission is needed to join an audio-first Live Study Room. You can enable it in your device settings.'
        );
        return false;
      }
      return true;
    } catch {
      return true;
    }
  }

  async function enterLiveRoom(joinMode: 'create' | 'join', codeOverride?: string) {
    if (!isOnline) {
      setLiveError('Live Study Rooms require an internet connection.');
      return;
    }
    const code = (codeOverride ?? roomCode).trim().toUpperCase();
    if (joinMode === 'join' && code.length < 6) {
      setLiveError('Enter a 6-character Room Code or tap an open room below.');
      return;
    }

    const granted = await ensureMediaPermissions();
    if (!granted) return;

    setLiveBusy(true);
    setLiveError('');
    try {
      const payload = await invokeEdgeFunction<LiveKitJoinPayload>(
        'livekit-token',
        {
          mode: joinMode,
          roomCode: joinMode === 'join' ? code : undefined,
          title: roomTitle.trim() || 'General Study Session',
          subject: subject ?? 'general',
        },
        { timeoutMs: 10_000 }
      );
      router.push({
        pathname: '/room',
        params: {
          token: payload.token,
          wsUrl: payload.wsUrl,
          roomCode: payload.roomCode,
          title: payload.title,
        },
      });
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'Unable to enter study room.');
    } finally {
      setLiveBusy(false);
    }
  }

  async function handleInvitePartner(partner: StudyAvailability) {
    if (!userId || !isOnline || !isSupabaseConfigured) {
      setLiveError('Connect to the internet to invite a study partner.');
      return;
    }

    const granted = await ensureMediaPermissions();
    if (!granted) return;

    setLiveError('');
    setInviteNotice('');
    setInvitingUserId(partner.user_id);

    try {
      const existingCode = roomCode.trim().toUpperCase();
      let targetRoomCode = existingCode.length === 6 ? existingCode : '';
      let createdPayload: LiveKitJoinPayload | null = null;

      if (!targetRoomCode) {
        createdPayload = await invokeEdgeFunction<LiveKitJoinPayload>(
          'livekit-token',
          {
            mode: 'create',
            title:
              roomTitle.trim() ||
              `${formatSubjectLabel(partner.subject ?? subject)} Study Session`,
            subject: partner.subject ?? subject ?? 'general',
          },
          { timeoutMs: 10_000 }
        );
        targetRoomCode = createdPayload.roomCode;
      }

      const senderDisplayName =
        profile?.full_name?.trim() || profile?.nickname?.trim() || 'Student';
      const { error: inviteErr } = await supabase.from('study_invites').insert({
        sender_id: userId,
        sender_name: senderDisplayName,
        receiver_id: partner.user_id,
        room_code: targetRoomCode,
        status: 'pending',
      });

      if (inviteErr) {
        throw new Error(inviteErr.message);
      }

      setInviteNotice(`Invite sent to ${partner.full_name || 'Student'} (Room ${targetRoomCode}).`);

      if (createdPayload) {
        router.push({
          pathname: '/room',
          params: {
            token: createdPayload.token,
            wsUrl: createdPayload.wsUrl,
            roomCode: createdPayload.roomCode,
            title: createdPayload.title,
          },
        });
      }
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'Unable to send study invite.');
    } finally {
      setInvitingUserId(null);
    }
  }

  async function handleRespondInvite(
    invite: StudyInvite & { senderName?: string },
    decision: 'accepted' | 'declined'
  ) {
    if (!isOnline || !isSupabaseConfigured) return;

    const { error } = await supabase
      .from('study_invites')
      .update({ status: decision })
      .eq('id', invite.id);

    if (error) {
      setLiveError(error.message);
      return;
    }

    setPendingInvites((prev) => prev.filter((item) => item.id !== invite.id));

    if (decision === 'accepted') {
      await enterLiveRoom('join', invite.room_code);
    }
  }

  const reconcileActiveTimer = useCallback(async () => {
    const saved = await loadActivePomodoro();
    if (!saved) {
      setStatus('idle');
      return;
    }

    setMode(saved.mode);
    setSubject(saved.subject);
    setPlannedTotalSeconds(Math.max(1, saved.plannedSeconds));
    const rem = getRemainingSeconds(saved);
    setRemaining(rem);

    if (saved.pausedRemainingSeconds !== null) {
      setStatus('paused');
      return;
    }

    if (rem <= 0 && saved.endTimestampMs !== null) {
      await clearPomodoroTimer(saved.notificationId);
      setStatus('idle');
      setRemaining(MODE_DEFAULT_SECONDS[saved.mode]);
      setPlannedTotalSeconds(MODE_DEFAULT_SECONDS[saved.mode]);

      if (userId) {
        await logFocusSession({
          id: saved.sessionId,
          userId,
          mode: saved.mode,
          plannedSeconds: saved.plannedSeconds,
          actualSeconds: saved.plannedSeconds,
          subject: saved.subject,
          taskId: saved.taskId,
          ambientSound: 'off',
          startedAtIso: new Date(saved.startedAtMs).toISOString(),
          endedAtIso: new Date(saved.endTimestampMs).toISOString(),
          completed: true,
        });
        await notifyLocalChange();
      }
      return;
    }

    setStatus('running');
  }, [notifyLocalChange, userId]);

  useEffect(() => {
    void reconcileActiveTimer();
    void loadActiveRooms();
  }, [reconcileActiveTimer, loadActiveRooms, dataVersion]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', async (nextState) => {
      if (nextState !== 'active') {
        if (strictShield && status === 'running' && mode === 'focus') {
          await AsyncStorage.setItem(SHIELD_LEFT_KEY, String(Date.now()));
        }
        return;
      }

      const leftRaw = await AsyncStorage.getItem(SHIELD_LEFT_KEY);
      if (leftRaw) {
        await AsyncStorage.removeItem(SHIELD_LEFT_KEY);
        const leftAt = Number.parseInt(leftRaw, 10);
        if (
          strictShield &&
          mode === 'focus' &&
          Number.isFinite(leftAt) &&
          Date.now() - leftAt > 10_000
        ) {
          const saved = await loadActivePomodoro();
          await clearPomodoroTimer(saved?.notificationId);
          setStatus('idle');
          setRemaining(selectedSeconds);
          setPlannedTotalSeconds(selectedSeconds);
          setShieldResetMsg(
            'Welcome back! You left the app for over 10s during focus, so your timer gently reset for a fresh start.'
          );
          return;
        }
      }

      void reconcileActiveTimer();
    });
    return () => sub.remove();
  }, [mode, reconcileActiveTimer, selectedSeconds, status, strictShield]);

  useEffect(() => {
    if (status !== 'running') {
      glowScale.value = withTiming(1, { duration: 300 });
      glowOpacity.value = withTiming(0, { duration: 300 });
      return;
    }

    const id = setInterval(() => {
      void reconcileActiveTimer();
    }, 1000);

    glowScale.value = withRepeat(
      withSequence(
        withTiming(1.09, { duration: 1500 }),
        withTiming(1.0, { duration: 1500 })
      ),
      -1,
      true
    );
    glowOpacity.value = withRepeat(
      withSequence(
        withTiming(0.45, { duration: 1500 }),
        withTiming(0.16, { duration: 1500 })
      ),
      -1,
      true
    );

    return () => {
      clearInterval(id);
    };
  }, [status, reconcileActiveTimer, glowOpacity, glowScale]);

  const mins = String(Math.floor(remaining / 60)).padStart(2, '0');
  const secs = String(remaining % 60).padStart(2, '0');
  const ringProgress =
    plannedTotalSeconds > 0 ? Math.max(0, Math.min(1, remaining / plannedTotalSeconds)) : 1;

  // Clean up audio player on unmount
  useEffect(() => {
    return () => {
      try {
        audioPlayerRef.current?.pause();
        audioPlayerRef.current?.remove();
      } catch {
        // Ignore cleanup error
      }
      audioPlayerRef.current = null;
    };
  }, []);

  const syncFocusPlayback = useCallback(
    async (targetSound: FocusSoundId, shouldPlay: boolean, muted: boolean) => {
      if (targetSound === 'off') {
        try {
          audioPlayerRef.current?.pause();
        } catch {
          // Ignore
        }
        loadedSoundIdRef.current = 'off';
        setSoundCached(false);
        return;
      }

      const audioMod = getExpoAudioSafe();
      if (!audioMod) {
        setSoundNotice('Audio playback requires the installed Tinat Pro APK.');
        return;
      }

      if (loadedSoundIdRef.current !== targetSound || !audioPlayerRef.current) {
        setSoundBusy(true);
        const res = await resolveFocusAudioSource(targetSound, isOnline);
        setSoundBusy(false);

        if (!res.ok) {
          setSoundNotice(res.message);
          setFocusSound('off');
          setSoundCached(false);
          return;
        }

        setSoundCached(true);
        setSoundNotice('');

        try {
          await audioMod.setAudioModeAsync({
            playsInSilentMode: true,
            shouldPlayInBackground: false,
          });
        } catch {
          // Non-fatal
        }

        try {
          if (audioPlayerRef.current) {
            audioPlayerRef.current.replace(res.uri);
          } else {
            audioPlayerRef.current = audioMod.createAudioPlayer(res.uri);
          }
          audioPlayerRef.current.loop = true;
          loadedSoundIdRef.current = targetSound;
        } catch {
          setSoundNotice('Unable to initialize audio player.');
          return;
        }
      }

      const player = audioPlayerRef.current;
      if (!player) return;

      try {
        player.muted = muted;
        player.volume = muted ? 0 : 0.7;
        if (shouldPlay && !muted) {
          player.play();
        } else {
          player.pause();
        }
      } catch {
        // Ignore transient playback error
      }
    },
    [isOnline]
  );

  // Auto-pause whenever timer stops/pauses, and resume when running
  useEffect(() => {
    if (focusSound === 'off') {
      try {
        audioPlayerRef.current?.pause();
      } catch {
        // Ignore
      }
      return;
    }
    void syncFocusPlayback(focusSound, status === 'running', soundMuted);
  }, [focusSound, soundMuted, status, syncFocusPlayback]);

  async function handleSelectFocusSound(nextId: FocusSoundId) {
    setSoundNotice('');
    if (nextId === 'off') {
      setFocusSound('off');
      try {
        audioPlayerRef.current?.pause();
      } catch {
        // Ignore
      }
      loadedSoundIdRef.current = 'off';
      setSoundCached(false);
      return;
    }

    const cached = Boolean(getCachedFocusAudioUri(nextId));
    if (!cached && !isOnline) {
      setSoundNotice('Connect once to cache this focus sound for offline use.');
      return;
    }

    setFocusSound(nextId);
    await syncFocusPlayback(nextId, status === 'running', soundMuted);
  }

  async function handleStartOrResume() {
    setShieldResetMsg('');
    if (status === 'paused') {
      await resumePomodoroTimer();
      setStatus('running');
      return;
    }
    const duration = remaining > 0 ? remaining : selectedSeconds;
    setPlannedTotalSeconds(duration);
    await startPomodoroTimer({
      sessionId: generateUuid(),
      mode,
      plannedSeconds: duration,
      subject,
      taskId: null,
      ambientSound: focusSound,
    });
    setStatus('running');
  }

  async function handlePause() {
    await pausePomodoroTimer();
    setStatus('paused');
    try {
      audioPlayerRef.current?.pause();
    } catch {
      // Ignore
    }
  }

  async function handleCompleteNow() {
    const saved = await loadActivePomodoro();
    if (!saved || !userId) return;
    const rem = getRemainingSeconds(saved);
    const elapsed = Math.max(60, saved.plannedSeconds - rem);
    await clearPomodoroTimer(saved.notificationId);
    try {
      audioPlayerRef.current?.pause();
    } catch {
      // Ignore
    }
    await logFocusSession({
      id: saved.sessionId,
      userId,
      mode: saved.mode,
      plannedSeconds: saved.plannedSeconds,
      actualSeconds: elapsed,
      subject: saved.subject,
      taskId: saved.taskId,
      ambientSound: focusSound,
      startedAtIso: new Date(saved.startedAtMs).toISOString(),
      endedAtIso: new Date().toISOString(),
      completed: true,
    });
    setStatus('idle');
    setRemaining(selectedSeconds);
    setPlannedTotalSeconds(selectedSeconds);
    await notifyLocalChange();
  }

  async function handleReset() {
    const saved = await loadActivePomodoro();
    await clearPomodoroTimer(saved?.notificationId);
    await AsyncStorage.removeItem(SHIELD_LEFT_KEY);
    try {
      audioPlayerRef.current?.pause();
    } catch {
      // Ignore
    }
    setStatus('idle');
    setRemaining(selectedSeconds);
    setPlannedTotalSeconds(selectedSeconds);
  }

  function switchMode(nextMode: PomodoroMode) {
    if (status !== 'idle') return;
    setMode(nextMode);
    setSelectedSeconds(MODE_DEFAULT_SECONDS[nextMode]);
    setPlannedTotalSeconds(MODE_DEFAULT_SECONDS[nextMode]);
    setRemaining(MODE_DEFAULT_SECONDS[nextMode]);
  }

  const trimmedRoomCode = roomCode.trim().toUpperCase();
  const isJoinReady = trimmedRoomCode.length === 6 && !liveBusy;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View className="px-4 pt-3">
        <AnimatedSection index={0}>
          <Text style={{ color: colors.text }} className="pt-1 font-jakarta-bold text-2xl">
            Focus &amp; Live Study
          </Text>
          <Text style={{ color: colors.textSecondary }} className="mt-0.5 font-jakarta text-xs">
            Deep focus timer, study rooms, and subject channels.
          </Text>
        </AnimatedSection>

        <AnimatedSection index={1} className="mt-3">
          <View
            style={{ backgroundColor: isDark ? '#1E293B' : 'rgba(226, 232, 240, 0.8)' }}
            className="flex-row rounded-2xl p-1">
            <SpringPressable
              containerClassName="flex-1"
              onPress={() => setSegment('pomodoro')}
              className="items-center rounded-xl py-2.5"
              style={
                segment === 'pomodoro'
                  ? [CARD_SHADOW, { backgroundColor: colors.card, shadowColor: colors.shadowColor }]
                  : undefined
              }>
              <Text
                style={{ color: segment === 'pomodoro' ? colors.text : colors.textSecondary }}
                className="font-jakarta-semibold text-xs">
                Focus Timer
              </Text>
            </SpringPressable>
            <SpringPressable
              containerClassName="flex-1"
              onPress={() => setSegment('live')}
              className="items-center rounded-xl py-2.5"
              style={
                segment === 'live'
                  ? [CARD_SHADOW, { backgroundColor: colors.card, shadowColor: colors.shadowColor }]
                  : undefined
              }>
              <Text
                style={{ color: segment === 'live' ? colors.text : colors.textSecondary }}
                className="font-jakarta-semibold text-xs">
                Live Rooms
              </Text>
            </SpringPressable>
            <SpringPressable
              containerClassName="flex-1"
              onPress={() => setSegment('chat')}
              className="items-center rounded-xl py-2.5"
              style={
                segment === 'chat'
                  ? [CARD_SHADOW, { backgroundColor: colors.card, shadowColor: colors.shadowColor }]
                  : undefined
              }>
              <Text
                style={{ color: segment === 'chat' ? colors.text : colors.textSecondary }}
                className="font-jakarta-semibold text-xs">
                Study Chat
              </Text>
            </SpringPressable>
          </View>
        </AnimatedSection>
      </View>

      {segment === 'chat' ? (
        <View className="mt-3 flex-1">
          <StudyChatTab />
        </View>
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 36 }}>
          {segment === 'pomodoro' ? (
        <Animated.View
          layout={LinearTransition.springify().damping(18)}
          className="mt-4 gap-4">
          {/* Timer + Strict Focus Shield */}
          <AnimatedSection index={2}>
            <SurfaceCard className="items-center p-5">
              <View className="flex-row gap-2">
                {(['focus', 'short_break', 'long_break'] as PomodoroMode[]).map((m) => (
                  <SpringPressable
                    key={m}
                    onPress={() => switchMode(m)}
                    style={{ backgroundColor: mode === m ? colors.accent : colors.inputBg }}
                    className="rounded-full px-3.5 py-1.5">
                    <Text
                      style={{ color: mode === m ? '#FFFFFF' : colors.text }}
                      className="font-jakarta-semibold text-xs">
                      {m === 'focus' ? 'Focus' : m === 'short_break' ? 'Short break' : 'Long break'}
                    </Text>
                  </SpringPressable>
                ))}
              </View>

              <View className="my-6 items-center justify-center">
                <Animated.View
                  pointerEvents="none"
                  style={[
                    glowStyle,
                    {
                      position: 'absolute',
                      width: 222,
                      height: 222,
                      borderRadius: 111,
                      backgroundColor:
                        mode === 'focus'
                          ? isDark
                            ? '#1E3A8A'
                            : '#DBEAFE'
                          : isDark
                            ? '#064E3B'
                            : '#D1FAE5',
                    },
                  ]}
                />
                <CircularProgressRing
                  size={204}
                  strokeWidth={12}
                  progress={ringProgress}
                  color={mode === 'focus' ? '#2563EB' : '#059669'}
                  gradientToColor={mode === 'focus' ? '#4F46E5' : '#0D9488'}
                  trackColor={isDark ? '#283548' : '#E2E8F0'}
                  duration={900}>
                  <View className="items-center">
                    <Text
                      style={{ color: colors.text }}
                      className="font-jakarta-bold text-5xl tracking-tight">
                      {mins}:{secs}
                    </Text>
                    <Text
                      style={{ color: colors.textSecondary }}
                      className="mt-1 font-jakarta-semibold text-[11px] uppercase tracking-wider">
                      {status === 'running'
                        ? subject
                          ? formatSubjectLabel(subject)
                          : 'Stay present'
                        : status === 'paused'
                          ? 'Paused'
                          : mode === 'focus'
                            ? 'Ready to focus'
                            : 'Take a breather'}
                    </Text>
                  </View>
                </CircularProgressRing>
              </View>

              {mode === 'focus' && status === 'idle' ? (
                <View className="mb-5 w-full items-center gap-2.5">
                  <View className="flex-row flex-wrap justify-center gap-2">
                    {FOCUS_PRESETS_MIN.map((m) => {
                      const sec = m * 60;
                      const active = !showCustomMinutes && selectedSeconds === sec;
                      return (
                        <SpringPressable
                          key={m}
                          onPress={() => {
                            setShowCustomMinutes(false);
                            setSelectedSeconds(sec);
                            setPlannedTotalSeconds(sec);
                            setRemaining(sec);
                          }}
                          style={{
                            backgroundColor: active ? colors.accentSoft : colors.inputBg,
                            borderColor: active ? colors.accent : 'transparent',
                          }}
                          className="rounded-xl border px-3.5 py-1.5">
                          <Text
                            style={{ color: active ? colors.accent : colors.text }}
                            className="font-jakarta-semibold text-xs">
                            {m} min
                          </Text>
                        </SpringPressable>
                      );
                    })}
                    <SpringPressable
                      onPress={() => {
                        setShowCustomMinutes(true);
                        const mins = Math.max(
                          1,
                          Math.min(180, Number.parseInt(customMinutesInput, 10) || 40)
                        );
                        const sec = mins * 60;
                        setSelectedSeconds(sec);
                        setPlannedTotalSeconds(sec);
                        setRemaining(sec);
                      }}
                      style={{
                        backgroundColor: showCustomMinutes ? colors.accentSoft : colors.inputBg,
                        borderColor: showCustomMinutes ? colors.accent : 'transparent',
                      }}
                      className="rounded-xl border px-3.5 py-1.5">
                      <Text
                        style={{ color: showCustomMinutes ? colors.accent : colors.text }}
                        className="font-jakarta-semibold text-xs">
                        Custom
                      </Text>
                    </SpringPressable>
                  </View>

                  {showCustomMinutes ? (
                    <View
                      style={{
                        backgroundColor: colors.accentSoft,
                        borderColor: isDark ? '#1E3A8A' : '#BFDBFE',
                      }}
                      className="flex-row items-center gap-2 rounded-xl border px-3 py-1.5">
                      <Text style={{ color: colors.text }} className="font-jakarta-semibold text-xs">
                        Minutes (1–180):
                      </Text>
                      <TextInput
                        style={{
                          backgroundColor: colors.card,
                          borderColor: colors.border,
                          color: colors.text,
                        }}
                        className="min-h-[34px] w-16 rounded-lg border px-2 text-center font-jakarta-bold text-xs"
                        keyboardType="numeric"
                        maxLength={3}
                        value={customMinutesInput}
                        onChangeText={(txt) => {
                          const digits = txt.replace(/[^0-9]/g, '');
                          setCustomMinutesInput(digits);
                          const parsed = Number.parseInt(digits, 10);
                          if (Number.isFinite(parsed) && parsed >= 1) {
                            const clamped = Math.min(180, parsed);
                            const sec = clamped * 60;
                            setSelectedSeconds(sec);
                            setPlannedTotalSeconds(sec);
                            setRemaining(sec);
                          }
                        }}
                      />
                    </View>
                  ) : null}
                </View>
              ) : null}

              <View className="w-full flex-row gap-2.5">
                {status === 'running' ? (
                  <SpringPressable
                    containerClassName="flex-1"
                    onPress={handlePause}
                    className="min-h-[48px] flex-row items-center justify-center gap-2 rounded-xl bg-amber-500">
                    <Pause size={18} color="#FFFFFF" />
                    <Text className="font-jakarta-semibold text-sm text-white">Pause</Text>
                  </SpringPressable>
                ) : (
                  <SpringPressable
                    containerClassName="flex-1"
                    onPress={handleStartOrResume}
                    style={{ backgroundColor: colors.accent }}
                    className="min-h-[48px] flex-row items-center justify-center gap-2 rounded-xl">
                    <Play size={18} color="#FFFFFF" />
                    <Text className="font-jakarta-semibold text-sm text-white">
                      {status === 'paused' ? 'Resume' : 'Start Session'}
                    </Text>
                  </SpringPressable>
                )}

                {status !== 'idle' ? (
                  <SpringPressable
                    onPress={handleCompleteNow}
                    className="min-h-[48px] items-center justify-center rounded-xl bg-[#16A34A] px-3.5">
                    <Check size={18} color="#FFFFFF" />
                  </SpringPressable>
                ) : null}

                <SpringPressable
                  onPress={handleReset}
                  style={{ backgroundColor: colors.card, borderColor: colors.border }}
                  className="min-h-[48px] items-center justify-center rounded-xl border px-3.5">
                  <RotateCcw size={18} color={colors.text} />
                </SpringPressable>
              </View>

              {/* Optional Focus Sound Pill Bar (Streamed & Cached On Demand) */}
              <View
                style={{ backgroundColor: colors.inputBg, borderColor: colors.border }}
                className="mt-4 w-full gap-2 rounded-2xl border px-3.5 py-3">
                <View className="flex-row items-center justify-between gap-2">
                  <View className="flex-row items-center gap-2">
                    <Text style={{ color: colors.text }} className="font-jakarta-bold text-xs">
                      Focus Sound
                    </Text>
                    {soundBusy ? (
                      <ActivityIndicator size="small" color={colors.accent} />
                    ) : focusSound !== 'off' && soundCached ? (
                      <Text className="font-jakarta-semibold text-[10px] text-emerald-500">
                        {status === 'running' && !soundMuted ? 'Playing' : 'Cached offline ✓'}
                      </Text>
                    ) : null}
                  </View>

                  <SpringPressable
                    onPress={() => setSoundMuted((prev) => !prev)}
                    disabled={focusSound === 'off'}
                    style={{ backgroundColor: colors.card, borderColor: colors.border }}
                    className="flex-row items-center gap-1 rounded-full border px-2.5 py-1 disabled:opacity-40">
                    {soundMuted || focusSound === 'off' ? (
                      <VolumeX size={13} color={colors.textSecondary} />
                    ) : (
                      <Volume2 size={13} color={colors.accent} />
                    )}
                    <Text
                      style={{ color: colors.textSecondary }}
                      className="font-jakarta-semibold text-[10px]">
                      {soundMuted ? 'Muted' : 'Sound On'}
                    </Text>
                  </SpringPressable>
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 6, paddingRight: 8 }}>
                  {FOCUS_SOUND_TRACKS.map((track) => {
                    const active = focusSound === track.id;
                    return (
                      <SpringPressable
                        key={track.id}
                        onPress={() => void handleSelectFocusSound(track.id)}
                        style={{
                          backgroundColor: active ? colors.accent : colors.card,
                          borderColor: active ? colors.accent : colors.border,
                        }}
                        className="rounded-full border px-3 py-1.5">
                        <Text
                          style={{ color: active ? '#FFFFFF' : colors.text }}
                          className="font-jakarta-semibold text-[11px]">
                          {track.label}
                        </Text>
                      </SpringPressable>
                    );
                  })}
                </ScrollView>

                {soundNotice ? (
                  <Text className="font-jakarta-medium text-[11px] text-amber-500">
                    {soundNotice}
                  </Text>
                ) : focusSound !== 'off' && status !== 'running' ? (
                  <Text style={{ color: colors.textSecondary }} className="font-jakarta text-[10px]">
                    Auto-plays while your Focus Timer is running and pauses when stopped.
                  </Text>
                ) : null}
              </View>

              <View
                style={{ backgroundColor: colors.inputBg }}
                className="mt-3 w-full gap-2 rounded-2xl px-3.5 py-3">
                <View className="flex-row items-center justify-between gap-2">
                  <View className="flex-1 flex-row items-start gap-2">
                    <View className="mt-0.5">
                      <Shield size={15} color={colors.accent} />
                    </View>
                    <View className="flex-1">
                      <Text style={{ color: colors.text }} className="font-jakarta-semibold text-xs">
                        Strict Focus Shield (10s limit)
                      </Text>
                      <Text style={{ color: colors.textSecondary }} className="mt-0.5 font-jakarta text-[11px]">
                        Leaving the app for over 10s resets your session
                      </Text>
                    </View>
                  </View>
                  <Switch value={strictShield} onValueChange={setStrictShield} />
                </View>

                <View
                  style={{ borderTopColor: colors.border }}
                  className="flex-row items-center gap-1.5 border-t pt-2">
                  <WifiOff size={12} color={colors.textSecondary} />
                  <Text style={{ color: colors.textSecondary }} className="flex-1 font-jakarta text-[11px]">
                    Tip: Turn off mobile data or Wi-Fi for distraction-free offline study.
                  </Text>
                </View>
              </View>

              {shieldResetMsg ? (
                <View className="mt-3 w-full rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5">
                  <Text className="font-jakarta text-xs text-amber-900">{shieldResetMsg}</Text>
                </View>
              ) : null}
            </SurfaceCard>
          </AnimatedSection>

          {/* Study Subject selector */}
          {status !== 'running' ? (
            <Animated.View entering={FadeIn.duration(220)} exiting={FadeOut.duration(180)}>
              <SurfaceCard className="gap-3 p-4">
                <Text
                  style={{ color: colors.textSecondary }}
                  className="font-jakarta-semibold text-xs uppercase tracking-wider">
                  Study Subject
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ paddingRight: 16 }}>
                  <View className="flex-row gap-2">
                    <SpringPressable
                      onPress={() => status === 'idle' && setSubject(null)}
                      style={{ backgroundColor: subject === null ? colors.accent : colors.inputBg }}
                      className="rounded-full px-3.5 py-1.5">
                      <Text
                        style={{ color: subject === null ? '#FFFFFF' : colors.text }}
                        className="font-jakarta-medium text-xs">
                        General
                      </Text>
                    </SpringPressable>
                    {SUBJECTS.map((s) => (
                      <SpringPressable
                        key={s.id}
                        onPress={() => status === 'idle' && setSubject(s.id)}
                        style={{
                          backgroundColor: subject === s.id ? colors.accent : colors.inputBg,
                        }}
                        className="rounded-full px-3.5 py-1.5">
                        <Text
                          style={{ color: subject === s.id ? '#FFFFFF' : colors.text }}
                          className="font-jakarta-medium text-xs">
                          {s.name}
                        </Text>
                      </SpringPressable>
                    ))}
                  </View>
                </ScrollView>
              </SurfaceCard>
            </Animated.View>
          ) : null}
        </Animated.View>
      ) : (
        <View className="mt-4 gap-4">
          {/* Open to Study Toggle Card */}
          <AnimatedSection index={2}>
            <SurfaceCard
              style={{
                backgroundColor: openToStudy
                  ? isDark
                    ? '#0E2421'
                    : 'rgba(236, 253, 245, 0.7)'
                  : colors.card,
                borderColor: openToStudy ? (isDark ? '#145347' : '#6EE7B7') : colors.border,
              }}
              className="p-4">
              <View className="flex-row items-center justify-between gap-3">
                <View className="flex-1 flex-row items-center gap-3">
                  <View
                    style={{
                      backgroundColor: openToStudy
                        ? isDark
                          ? '#134E4A'
                          : '#D1FAE5'
                        : colors.inputBg,
                    }}
                    className="h-10 w-10 items-center justify-center rounded-xl">
                    <UserCheck size={20} color={openToStudy ? '#16A34A' : colors.textSecondary} />
                  </View>
                  <View className="flex-1">
                    <View className="flex-row items-center gap-2">
                      <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
                        Open to Study
                      </Text>
                      <View
                        style={{
                          backgroundColor: openToStudy ? '#16A34A' : colors.inputBg,
                        }}
                        className="rounded-full px-2 py-0.5">
                        <Text
                          style={{ color: openToStudy ? '#FFFFFF' : colors.textSecondary }}
                          className="font-jakarta-bold text-[10px]">
                          {openToStudy ? 'Online' : 'Solo Mode'}
                        </Text>
                      </View>
                    </View>
                    <Text style={{ color: colors.textSecondary }} className="mt-0.5 font-jakarta text-xs">
                      {openToStudy
                        ? 'Visible to other students and open to study room invites.'
                        : 'Solo Mode — hidden from study partners and invites.'}
                    </Text>
                  </View>
                </View>
                <Switch
                  value={openToStudy}
                  disabled={availabilityBusy}
                  trackColor={{ false: '#CBD5E1', true: '#16A34A' }}
                  thumbColor="#FFFFFF"
                  onValueChange={(val) => void handleToggleOpenToStudy(val)}
                />
              </View>
            </SurfaceCard>
          </AnimatedSection>

          {/* Incoming Invite Banner */}
          {openToStudy && pendingInvites.length > 0 ? (
            <View className="gap-2.5">
              {pendingInvites.map((invite) => (
                <Animated.View
                  key={invite.id}
                  entering={FadeInDown.duration(220).springify()}
                  className="rounded-[18px] border-2 border-emerald-400 bg-emerald-50 p-4"
                  style={CARD_SHADOW}>
                  <View className="flex-row items-center justify-between gap-2">
                    <View className="flex-1">
                      <Text className="font-jakarta-bold text-xs uppercase tracking-wider text-emerald-700">
                        Study Room Invite
                      </Text>
                      <Text className="mt-0.5 font-jakarta-bold text-sm text-[#0F1E36]">
                        {invite.senderName} invited you to Room {invite.room_code}
                      </Text>
                    </View>
                  </View>
                  <View className="mt-3 flex-row gap-2.5">
                    <SpringPressable
                      containerClassName="flex-1"
                      onPress={() => void handleRespondInvite(invite, 'accepted')}
                      className="min-h-[42px] flex-row items-center justify-center gap-1.5 rounded-xl bg-[#16A34A]">
                      <Check size={16} color="#FFFFFF" />
                      <Text className="font-jakarta-bold text-xs text-white">Accept</Text>
                    </SpringPressable>
                    <SpringPressable
                      containerClassName="flex-1"
                      onPress={() => void handleRespondInvite(invite, 'declined')}
                      className="min-h-[42px] flex-row items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white">
                      <X size={16} color="#475569" />
                      <Text className="font-jakarta-semibold text-xs text-slate-700">Decline</Text>
                    </SpringPressable>
                  </View>
                </Animated.View>
              ))}
            </View>
          ) : null}

          {liveError ? (
            <View className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3">
              <Text className="font-jakarta-medium text-xs text-red-700">{liveError}</Text>
            </View>
          ) : null}

          {inviteNotice ? (
            <View className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3">
              <Text className="font-jakarta-medium text-xs text-emerald-800">{inviteNotice}</Text>
            </View>
          ) : null}

          {/* Available Study Partners (visible when Open to Study is ON) */}
          {openToStudy ? (
            <AnimatedSection index={3}>
              <SurfaceCard className="gap-3 p-4">
                <View className="flex-row items-center justify-between">
                  <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
                    Available Study Partners ({availablePartners.length})
                  </Text>
                  <View className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                </View>

                {availablePartners.length > 0 ? (
                  <View className="gap-2">
                    {availablePartners.map((partner) => {
                      const isMe = partner.user_id === userId;
                      const isBusy = invitingUserId === partner.user_id;
                      return (
                        <View
                          key={partner.user_id}
                          style={{ backgroundColor: colors.inputBg, borderColor: colors.border }}
                          className="flex-row items-center justify-between rounded-xl border p-3">
                          <View className="flex-1 pr-2">
                            <Text
                              style={{ textTransform: 'capitalize', color: colors.text }}
                              className="font-jakarta-bold text-sm">
                              {partner.full_name || 'Student'}
                              {isMe ? ' (You)' : ''}
                            </Text>
                            <Text
                              style={{ color: colors.textSecondary }}
                              className="mt-0.5 font-jakarta text-xs">
                              {partner.grade ? formatGradeLabel(partner.grade) : 'Student'} ·{' '}
                              {formatSubjectLabel(partner.subject)}
                            </Text>
                          </View>

                          {isMe ? (
                            <View className="rounded-full bg-emerald-100 px-3 py-1">
                              <Text className="font-jakarta-bold text-[11px] text-emerald-800">
                                Available
                              </Text>
                            </View>
                          ) : (
                            <SpringPressable
                              onPress={() => void handleInvitePartner(partner)}
                              disabled={Boolean(invitingUserId)}
                              style={{ backgroundColor: colors.accent }}
                              className="flex-row items-center gap-1.5 rounded-xl px-3.5 py-2">
                              {isBusy ? (
                                <ActivityIndicator size="small" color="#FFFFFF" />
                              ) : (
                                <>
                                  <Send size={13} color="#FFFFFF" />
                                  <Text className="font-jakarta-bold text-xs text-white">
                                    Invite
                                  </Text>
                                </>
                              )}
                            </SpringPressable>
                          )}
                        </View>
                      );
                    })}
                  </View>
                ) : (
                  <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
                    No other students are open to study right now. Share a room code below!
                  </Text>
                )}
              </SurfaceCard>
            </AnimatedSection>
          ) : null}

          {/* Audio/Camera defaults info banner */}
          <AnimatedSection index={4}>
            <SurfaceCard className="p-4">
              <View className="flex-row items-center gap-2">
                <View
                  style={{ backgroundColor: colors.accentSoft }}
                  className="h-9 w-9 items-center justify-center rounded-xl">
                  <Users size={18} color={colors.accent} />
                </View>
                <View className="flex-1">
                  <Text style={{ color: colors.text }} className="font-jakarta-bold text-base">
                    Study together, by choice
                  </Text>
                  <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
                    Low-bandwidth friendly audio rooms with optional video.
                  </Text>
                </View>
              </View>

              <View className="mt-3 flex-row gap-2">
                <View
                  style={{ backgroundColor: isDark ? '#064E3B' : '#ECFDF5' }}
                  className="flex-row items-center gap-1 rounded-full px-3 py-1">
                  <Mic size={13} color="#16A34A" />
                  <Text
                    style={{ color: isDark ? '#6EE7B7' : '#047857' }}
                    className="font-jakarta-medium text-xs">
                    Audio active
                  </Text>
                </View>
                <View
                  style={{ backgroundColor: colors.inputBg }}
                  className="flex-row items-center gap-1 rounded-full px-3 py-1">
                  <VideoOff size={13} color={colors.textSecondary} />
                  <Text
                    style={{ color: colors.textSecondary }}
                    className="font-jakarta-medium text-xs">
                    Camera off by default
                  </Text>
                </View>
              </View>
            </SurfaceCard>
          </AnimatedSection>

          {/* Card 1: Join with a Room Code */}
          <AnimatedSection index={5}>
            <SurfaceCard className="p-4">
              <View className="flex-row items-center gap-2">
                <View
                  style={{ backgroundColor: colors.accentSoft }}
                  className="h-8 w-8 items-center justify-center rounded-lg">
                  <DoorOpen size={17} color={colors.accent} />
                </View>
                <Text style={{ color: colors.text }} className="font-jakarta-bold text-base">
                  Join with a Room Code
                </Text>
              </View>
              <Text style={{ color: colors.textSecondary }} className="mt-1 font-jakarta text-xs">
                Enter the 6-character code shared by a classmate or study group.
              </Text>

              <TextInput
                style={{
                  backgroundColor: colors.inputBg,
                  borderColor: colors.border,
                  color: colors.text,
                }}
                className="mt-3 min-h-[48px] rounded-xl border px-4 font-jakarta-bold text-base uppercase tracking-widest"
                placeholder="e.g. A7K9P2"
                placeholderTextColor="#94A3B8"
                autoCapitalize="characters"
                maxLength={6}
                value={roomCode}
                onChangeText={setRoomCode}
              />

              <SpringPressable
                onPress={() => void enterLiveRoom('join')}
                disabled={!isJoinReady}
                style={{
                  backgroundColor: isJoinReady ? colors.accent : colors.inputBg,
                }}
                className="mt-3 min-h-[48px] items-center justify-center rounded-xl">
                {liveBusy ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text
                    style={{ color: isJoinReady ? '#FFFFFF' : colors.textSecondary }}
                    className="font-jakarta-semibold text-sm">
                    Join Room
                  </Text>
                )}
              </SpringPressable>
            </SurfaceCard>
          </AnimatedSection>

          {/* Card 2: Start a New Study Room */}
          <AnimatedSection index={6}>
            <SurfaceCard className="p-4">
              <View className="flex-row items-center gap-2">
                <View
                  style={{ backgroundColor: isDark ? '#312E81' : '#EEF2FF' }}
                  className="h-8 w-8 items-center justify-center rounded-lg">
                  <PlusCircle size={17} color={isDark ? '#A5B4FC' : '#4F46E5'} />
                </View>
                <Text style={{ color: colors.text }} className="font-jakarta-bold text-base">
                  Start a New Study Room
                </Text>
              </View>
              <Text style={{ color: colors.textSecondary }} className="mt-1 font-jakarta text-xs">
                Set a study topic and get an instant room code to share.
              </Text>

              <TextInput
                style={{
                  backgroundColor: colors.inputBg,
                  borderColor: colors.border,
                  color: colors.text,
                }}
                className="mt-3 min-h-[48px] rounded-xl border px-4 font-jakarta text-sm"
                placeholder="Room topic (e.g., Grade 12 Physics Revision)"
                placeholderTextColor="#94A3B8"
                value={roomTitle}
                onChangeText={setRoomTitle}
              />

              <SpringPressable
                onPress={() => void enterLiveRoom('create')}
                disabled={liveBusy}
                style={{ backgroundColor: isDark ? colors.accent : '#0F1E36' }}
                className="mt-3 min-h-[48px] items-center justify-center rounded-xl">
                {liveBusy ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text className="font-jakarta-semibold text-sm text-white">Create Room</Text>
                )}
              </SpringPressable>
            </SurfaceCard>
          </AnimatedSection>

          {activeRooms.length > 0 ? (
            <AnimatedSection index={7}>
              <SurfaceCard className="gap-2.5 p-4">
                <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
                  Active Study Rooms
                </Text>
                {activeRooms.map((r) => (
                  <SpringPressable
                    key={r.id}
                    onPress={() => void enterLiveRoom('join', r.room_code)}
                    style={{ backgroundColor: colors.inputBg, borderColor: colors.border }}
                    className="flex-row items-center justify-between rounded-xl border p-3">
                    <View className="flex-1 pr-2">
                      <Text style={{ color: colors.text }} className="font-jakarta-semibold text-sm">
                        {r.title}
                      </Text>
                      <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
                        {formatSubjectLabel(r.subject)} · Code: {r.room_code}
                      </Text>
                    </View>
                    <View className="flex-row items-center gap-1">
                      <Text style={{ color: colors.accent }} className="font-jakarta-bold text-xs">
                        Join
                      </Text>
                      <ChevronRight size={15} color={colors.accent} />
                    </View>
                  </SpringPressable>
                ))}
              </SurfaceCard>
            </AnimatedSection>
          ) : null}
        </View>
      )}
        </ScrollView>
      )}
    </View>
  );
}

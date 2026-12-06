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
  WifiOff,
  X,
} from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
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
import {
  AnimatedSection,
  CircularProgressRing,
  SpringPressable,
  SurfaceCard,
} from '@/components/ui/AnimatedPrimitives';
import { formatGradeLabel, formatSubjectLabel, SUBJECTS } from '@/constants/curriculum';
import { CARD_SHADOW } from '@/constants/theme';
import { invokeEdgeFunction } from '@/lib/edge-functions';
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
  const { session, profile, isOnline, dataVersion, notifyLocalChange } = useApp();
  const userId = session?.user?.id;

  const [segment, setSegment] = useState<'pomodoro' | 'live'>('pomodoro');
  const [mode, setMode] = useState<PomodoroMode>('focus');
  const [selectedSeconds, setSelectedSeconds] = useState(MODE_DEFAULT_SECONDS.focus);
  const [plannedTotalSeconds, setPlannedTotalSeconds] = useState(MODE_DEFAULT_SECONDS.focus);
  const [remaining, setRemaining] = useState(MODE_DEFAULT_SECONDS.focus);
  const [status, setStatus] = useState<'idle' | 'running' | 'paused'>('idle');
  const [subject, setSubject] = useState<string | null>(null);
  const [strictShield, setStrictShield] = useState(true);
  const [shieldResetMsg, setShieldResetMsg] = useState('');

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

    setLiveBusy(true);
    setLiveError('');
    try {
      const payload = await invokeEdgeFunction<LiveKitJoinPayload>('livekit-token', {
        mode: joinMode,
        roomCode: joinMode === 'join' ? code : undefined,
        title: roomTitle.trim() || 'Focused Study Room',
        subject: subject ?? 'general',
      });
      router.push({
        pathname: '/(student)/room',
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

    setLiveError('');
    setInviteNotice('');
    setInvitingUserId(partner.user_id);

    try {
      const existingCode = roomCode.trim().toUpperCase();
      let targetRoomCode = existingCode.length === 6 ? existingCode : '';
      let createdPayload: LiveKitJoinPayload | null = null;

      if (!targetRoomCode) {
        createdPayload = await invokeEdgeFunction<LiveKitJoinPayload>('livekit-token', {
          mode: 'create',
          title:
            roomTitle.trim() ||
            `${formatSubjectLabel(partner.subject ?? subject)} Study Session`,
          subject: partner.subject ?? subject ?? 'general',
        });
        targetRoomCode = createdPayload.roomCode;
      }

      const { error: inviteErr } = await supabase.from('study_invites').insert({
        sender_id: userId,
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
          pathname: '/(student)/room',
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
      ambientSound: 'off',
    });
    setStatus('running');
  }

  async function handlePause() {
    await pausePomodoroTimer();
    setStatus('paused');
  }

  async function handleCompleteNow() {
    const saved = await loadActivePomodoro();
    if (!saved || !userId) return;
    const rem = getRemainingSeconds(saved);
    const elapsed = Math.max(60, saved.plannedSeconds - rem);
    await clearPomodoroTimer(saved.notificationId);
    await logFocusSession({
      id: saved.sessionId,
      userId,
      mode: saved.mode,
      plannedSeconds: saved.plannedSeconds,
      actualSeconds: elapsed,
      subject: saved.subject,
      taskId: saved.taskId,
      ambientSound: 'off',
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
    <ScrollView
      className="flex-1 bg-[#F4F6FB]"
      contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 36 }}>
      <AnimatedSection index={0}>
        <Text className="pt-1 font-jakarta-bold text-2xl text-[#0F1E36]">
          Focus &amp; Live Study
        </Text>
        <Text className="mt-0.5 font-jakarta text-xs text-slate-500">
          Deep focus timer with shield or collaborative study rooms.
        </Text>
      </AnimatedSection>

      <AnimatedSection index={1} className="mt-4">
        <View className="flex-row rounded-2xl bg-slate-200/80 p-1">
          <SpringPressable
            containerClassName="flex-1"
            onPress={() => setSegment('pomodoro')}
            className={`items-center rounded-xl py-2.5 ${segment === 'pomodoro' ? 'bg-white' : ''}`}
            style={segment === 'pomodoro' ? CARD_SHADOW : undefined}>
            <Text
              className={`font-jakarta-semibold text-sm ${
                segment === 'pomodoro' ? 'text-[#0F1E36]' : 'text-slate-600'
              }`}>
              Focus Timer
            </Text>
          </SpringPressable>
          <SpringPressable
            containerClassName="flex-1"
            onPress={() => setSegment('live')}
            className={`items-center rounded-xl py-2.5 ${segment === 'live' ? 'bg-white' : ''}`}
            style={segment === 'live' ? CARD_SHADOW : undefined}>
            <Text
              className={`font-jakarta-semibold text-sm ${
                segment === 'live' ? 'text-[#0F1E36]' : 'text-slate-600'
              }`}>
              Live Study Room
            </Text>
          </SpringPressable>
        </View>
      </AnimatedSection>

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
                    className={`rounded-full px-3.5 py-1.5 ${
                      mode === m ? 'bg-[#0F1E36]' : 'bg-[#F4F6FB]'
                    }`}>
                    <Text
                      className={`font-jakarta-semibold text-xs ${
                        mode === m ? 'text-white' : 'text-slate-700'
                      }`}>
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
                      backgroundColor: mode === 'focus' ? '#DBEAFE' : '#D1FAE5',
                    },
                  ]}
                />
                <CircularProgressRing
                  size={204}
                  strokeWidth={12}
                  progress={ringProgress}
                  color={mode === 'focus' ? '#2563EB' : '#059669'}
                  gradientToColor={mode === 'focus' ? '#4F46E5' : '#0D9488'}
                  trackColor="#E2E8F0"
                  duration={900}>
                  <View className="items-center">
                    <Text className="font-jakarta-bold text-5xl tracking-tight text-[#0F1E36]">
                      {mins}:{secs}
                    </Text>
                    <Text className="mt-1 font-jakarta-semibold text-[11px] uppercase tracking-wider text-slate-500">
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
                <View className="mb-5 flex-row gap-2">
                  {FOCUS_PRESETS_MIN.map((m) => {
                    const sec = m * 60;
                    const active = selectedSeconds === sec;
                    return (
                      <SpringPressable
                        key={m}
                        onPress={() => {
                          setSelectedSeconds(sec);
                          setPlannedTotalSeconds(sec);
                          setRemaining(sec);
                        }}
                        className={`rounded-xl px-3.5 py-1.5 ${
                          active ? 'border border-[#2563EB] bg-blue-50' : 'bg-[#F4F6FB]'
                        }`}>
                        <Text
                          className={`font-jakarta-semibold text-xs ${
                            active ? 'text-[#2563EB]' : 'text-[#0F1E36]'
                          }`}>
                          {m} min
                        </Text>
                      </SpringPressable>
                    );
                  })}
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
                    className="min-h-[48px] flex-row items-center justify-center gap-2 rounded-xl bg-[#2563EB]">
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
                  className="min-h-[48px] items-center justify-center rounded-xl border border-slate-200 bg-white px-3.5">
                  <RotateCcw size={18} color="#0F1E36" />
                </SpringPressable>
              </View>

              <View className="mt-3.5 w-full gap-2 rounded-2xl bg-[#F4F6FB] px-3.5 py-3">
                <View className="flex-row items-center justify-between gap-2">
                  <View className="flex-1 flex-row items-start gap-2">
                    <View className="mt-0.5">
                      <Shield size={15} color="#2563EB" />
                    </View>
                    <View className="flex-1">
                      <Text className="font-jakarta-semibold text-xs text-[#0F1E36]">
                        Strict Focus Shield (10s limit)
                      </Text>
                      <Text className="mt-0.5 font-jakarta text-[11px] text-slate-500">
                        Leaving the app for over 10s resets your session
                      </Text>
                    </View>
                  </View>
                  <Switch value={strictShield} onValueChange={setStrictShield} />
                </View>

                <View className="flex-row items-center gap-1.5 border-t border-slate-200/70 pt-2">
                  <WifiOff size={12} color="#64748B" />
                  <Text className="flex-1 font-jakarta text-[11px] text-slate-500">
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
                <Text className="font-jakarta-semibold text-xs uppercase tracking-wider text-slate-500">
                  Study Subject
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ paddingRight: 16 }}>
                  <View className="flex-row gap-2">
                    <SpringPressable
                      onPress={() => status === 'idle' && setSubject(null)}
                      className={`rounded-full px-3.5 py-1.5 ${
                        subject === null ? 'bg-[#0F1E36]' : 'bg-[#F4F6FB]'
                      }`}>
                      <Text
                        className={`font-jakarta-medium text-xs ${
                          subject === null ? 'text-white' : 'text-slate-700'
                        }`}>
                        General
                      </Text>
                    </SpringPressable>
                    {SUBJECTS.map((s) => (
                      <SpringPressable
                        key={s.id}
                        onPress={() => status === 'idle' && setSubject(s.id)}
                        className={`rounded-full px-3.5 py-1.5 ${
                          subject === s.id ? 'bg-[#2563EB]' : 'bg-[#F4F6FB]'
                        }`}>
                        <Text
                          className={`font-jakarta-medium text-xs ${
                            subject === s.id ? 'text-white' : 'text-slate-700'
                          }`}>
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
              className={`p-4 ${
                openToStudy ? 'border-emerald-300 bg-emerald-50/40' : 'border-slate-200 bg-white'
              }`}>
              <View className="flex-row items-center justify-between gap-3">
                <View className="flex-1 flex-row items-center gap-3">
                  <View
                    className={`h-10 w-10 items-center justify-center rounded-xl ${
                      openToStudy ? 'bg-emerald-100' : 'bg-slate-100'
                    }`}>
                    <UserCheck size={20} color={openToStudy ? '#16A34A' : '#64748B'} />
                  </View>
                  <View className="flex-1">
                    <View className="flex-row items-center gap-2">
                      <Text className="font-jakarta-bold text-sm text-[#0F1E36]">
                        Open to Study
                      </Text>
                      <View
                        className={`rounded-full px-2 py-0.5 ${
                          openToStudy ? 'bg-emerald-600' : 'bg-slate-200'
                        }`}>
                        <Text
                          className={`font-jakarta-bold text-[10px] ${
                            openToStudy ? 'text-white' : 'text-slate-600'
                          }`}>
                          {openToStudy ? 'Online' : 'Solo Mode'}
                        </Text>
                      </View>
                    </View>
                    <Text className="mt-0.5 font-jakarta text-xs text-slate-500">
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
                  <Text className="font-jakarta-bold text-sm text-[#0F1E36]">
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
                          className="flex-row items-center justify-between rounded-xl border border-slate-100 bg-[#F4F6FB] p-3">
                          <View className="flex-1 pr-2">
                            <Text
                              style={{ textTransform: 'capitalize' }}
                              className="font-jakarta-bold text-sm text-[#0F1E36]">
                              {partner.full_name || 'Student'}
                              {isMe ? ' (You)' : ''}
                            </Text>
                            <Text className="mt-0.5 font-jakarta text-xs text-slate-500">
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
                              className="flex-row items-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 py-2">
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
                  <Text className="font-jakarta text-xs text-slate-500">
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
                <View className="h-9 w-9 items-center justify-center rounded-xl bg-blue-50">
                  <Users size={18} color="#2563EB" />
                </View>
                <View className="flex-1">
                  <Text className="font-jakarta-bold text-base text-[#0F1E36]">
                    Study together, by choice
                  </Text>
                  <Text className="font-jakarta text-xs text-slate-500">
                    Low-bandwidth friendly audio rooms with optional video.
                  </Text>
                </View>
              </View>

              <View className="mt-3 flex-row gap-2">
                <View className="flex-row items-center gap-1 rounded-full bg-emerald-50 px-3 py-1">
                  <Mic size={13} color="#16A34A" />
                  <Text className="font-jakarta-medium text-xs text-emerald-700">
                    Audio active
                  </Text>
                </View>
                <View className="flex-row items-center gap-1 rounded-full bg-[#F4F6FB] px-3 py-1">
                  <VideoOff size={13} color="#475569" />
                  <Text className="font-jakarta-medium text-xs text-slate-600">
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
                <View className="h-8 w-8 items-center justify-center rounded-lg bg-blue-50">
                  <DoorOpen size={17} color="#2563EB" />
                </View>
                <Text className="font-jakarta-bold text-base text-[#0F1E36]">
                  Join with a Room Code
                </Text>
              </View>
              <Text className="mt-1 font-jakarta text-xs text-slate-500">
                Enter the 6-character code shared by a classmate or study group.
              </Text>

              <TextInput
                className="mt-3 min-h-[48px] rounded-xl border border-slate-200 bg-[#F4F6FB] px-4 font-jakarta-bold text-base tracking-widest uppercase text-slate-900"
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
                className={`mt-3 min-h-[48px] items-center justify-center rounded-xl ${
                  isJoinReady ? 'bg-[#2563EB]' : 'bg-slate-200'
                }`}>
                {liveBusy ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text
                    className={`font-jakarta-semibold text-sm ${
                      isJoinReady ? 'text-white' : 'text-slate-500'
                    }`}>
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
                <View className="h-8 w-8 items-center justify-center rounded-lg bg-indigo-50">
                  <PlusCircle size={17} color="#4F46E5" />
                </View>
                <Text className="font-jakarta-bold text-base text-[#0F1E36]">
                  Start a New Study Room
                </Text>
              </View>
              <Text className="mt-1 font-jakarta text-xs text-slate-500">
                Set a study topic and get an instant room code to share.
              </Text>

              <TextInput
                className="mt-3 min-h-[48px] rounded-xl border border-slate-200 bg-[#F4F6FB] px-4 font-jakarta text-sm text-slate-900"
                placeholder="Room topic (e.g., Grade 12 Physics Revision)"
                placeholderTextColor="#94A3B8"
                value={roomTitle}
                onChangeText={setRoomTitle}
              />

              <SpringPressable
                onPress={() => void enterLiveRoom('create')}
                disabled={liveBusy}
                className="mt-3 min-h-[48px] items-center justify-center rounded-xl bg-[#0F1E36]">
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
                <Text className="font-jakarta-bold text-sm text-[#0F1E36]">Active Study Rooms</Text>
                {activeRooms.map((r) => (
                  <SpringPressable
                    key={r.id}
                    onPress={() => void enterLiveRoom('join', r.room_code)}
                    className="flex-row items-center justify-between rounded-xl border border-slate-100 bg-[#F4F6FB] p-3">
                    <View className="flex-1 pr-2">
                      <Text className="font-jakarta-semibold text-sm text-[#0F1E36]">
                        {r.title}
                      </Text>
                      <Text className="font-jakarta text-xs text-slate-500">
                        {formatSubjectLabel(r.subject)} · Code: {r.room_code}
                      </Text>
                    </View>
                    <View className="flex-row items-center gap-1">
                      <Text className="font-jakarta-bold text-xs text-[#2563EB]">Join</Text>
                      <ChevronRight size={15} color="#2563EB" />
                    </View>
                  </SpringPressable>
                ))}
              </SurfaceCard>
            </AnimatedSection>
          ) : null}
        </View>
      )}
    </ScrollView>
  );
}

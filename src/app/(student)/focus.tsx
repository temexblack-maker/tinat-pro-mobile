import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import {
  Check,
  Lightbulb,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Users,
  VideoOff,
  WifiOff,
} from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  AppState,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SpringPressable } from '@/components/ui/AnimatedPrimitives';
import { addisTodayKey, SUBJECTS } from '@/constants/curriculum';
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
import { createStudyTask, listFocusSessions, logFocusSession } from '@/lib/student-repo';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';
import type { FocusSession, LiveKitJoinPayload } from '@/types/database';

const SHIELD_LEFT_KEY = 'tinat:focus_shield_left_at_v1';
const PARKED_THOUGHTS_KEY = 'tinat:parked_thoughts_v1';

const MODE_DEFAULT_SECONDS: Record<PomodoroMode, number> = {
  focus: 25 * 60,
  short_break: 5 * 60,
  long_break: 15 * 60,
};

const FOCUS_PRESETS_MIN = [25, 50, 90];
const AMBIENT_SOUNDS = ['off', 'white_noise', 'rain', 'waves'];

export default function FocusScreen() {
  const router = useRouter();
  const { session, isOnline, dataVersion, notifyLocalChange } = useApp();
  const userId = session?.user?.id;

  const [segment, setSegment] = useState<'pomodoro' | 'live'>('pomodoro');
  const [mode, setMode] = useState<PomodoroMode>('focus');
  const [selectedSeconds, setSelectedSeconds] = useState(MODE_DEFAULT_SECONDS.focus);
  const [remaining, setRemaining] = useState(MODE_DEFAULT_SECONDS.focus);
  const [status, setStatus] = useState<'idle' | 'running' | 'paused'>('idle');
  const [subject, setSubject] = useState<string | null>(null);
  const [ambient, setAmbient] = useState('off');
  const [recentSessions, setRecentSessions] = useState<FocusSession[]>([]);
  const [strictShield, setStrictShield] = useState(true);
  const [shieldResetMsg, setShieldResetMsg] = useState('');
  const [thoughtInput, setThoughtInput] = useState('');
  const [parkedThoughts, setParkedThoughts] = useState<string[]>([]);
  const [revealThoughts, setRevealThoughts] = useState(false);
  const [roomCode, setRoomCode] = useState('');
  const [roomTitle, setRoomTitle] = useState('');
  const [liveBusy, setLiveBusy] = useState(false);
  const [liveError, setLiveError] = useState('');
  const [activeRooms, setActiveRooms] = useState<
    { id: string; room_code: string; title: string; subject: string }[]
  >([]);

  const pulseScale = useRef(new Animated.Value(1)).current;
  const pulseOpacity = useRef(new Animated.Value(0.35)).current;

  const refreshHistory = useCallback(async () => {
    if (!userId) return;
    setRecentSessions(await listFocusSessions(userId, 5));
  }, [userId]);

  const loadActiveRooms = useCallback(async () => {
    if (!isOnline) return;
    const { data } = await supabase
      .from('study_rooms')
      .select('id, room_code, title, subject')
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(10);
    if (data) setActiveRooms(data);
  }, [isOnline]);

  async function enterLiveRoom(joinMode: 'create' | 'join', codeOverride?: string) {
    if (!isOnline) {
      setLiveError('Live Study Rooms require an internet connection.');
      return;
    }
    const code = (codeOverride ?? roomCode).trim().toUpperCase();
    if (joinMode === 'join' && !code) {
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

  const reconcileActiveTimer = useCallback(async () => {
    const saved = await loadActivePomodoro();
    if (!saved) {
      setStatus('idle');
      return;
    }

    setMode(saved.mode);
    setSubject(saved.subject);
    setAmbient(saved.ambientSound);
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

      if (userId) {
        await logFocusSession({
          id: saved.sessionId,
          userId,
          mode: saved.mode,
          plannedSeconds: saved.plannedSeconds,
          actualSeconds: saved.plannedSeconds,
          subject: saved.subject,
          taskId: saved.taskId,
          ambientSound: saved.ambientSound,
          startedAtIso: new Date(saved.startedAtMs).toISOString(),
          endedAtIso: new Date(saved.endTimestampMs).toISOString(),
          completed: true,
        });
        await notifyLocalChange();
      }
      setRevealThoughts(true);
      return;
    }

    setStatus('running');
  }, [notifyLocalChange, userId]);

  useEffect(() => {
    AsyncStorage.getItem(PARKED_THOUGHTS_KEY)
      .then((raw) => {
        if (raw) {
          const parsed = JSON.parse(raw) as string[];
          if (Array.isArray(parsed)) setParkedThoughts(parsed);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    void reconcileActiveTimer();
    void refreshHistory();
    void loadActiveRooms();
  }, [reconcileActiveTimer, refreshHistory, loadActiveRooms, dataVersion]);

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
        if (strictShield && mode === 'focus' && Number.isFinite(leftAt) && Date.now() - leftAt > 10_000) {
          const saved = await loadActivePomodoro();
          await clearPomodoroTimer(saved?.notificationId);
          setStatus('idle');
          setRemaining(selectedSeconds);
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
      pulseScale.setValue(1);
      pulseOpacity.setValue(0.35);
      return;
    }
    const id = setInterval(() => {
      void reconcileActiveTimer();
    }, 1000);

    const loop = Animated.loop(
      Animated.sequence([
        Animated.parallel([
          Animated.timing(pulseScale, {
            toValue: 1.07,
            duration: 1300,
            useNativeDriver: true,
          }),
          Animated.timing(pulseOpacity, {
            toValue: 0.75,
            duration: 1300,
            useNativeDriver: true,
          }),
        ]),
        Animated.parallel([
          Animated.timing(pulseScale, {
            toValue: 1,
            duration: 1300,
            useNativeDriver: true,
          }),
          Animated.timing(pulseOpacity, {
            toValue: 0.35,
            duration: 1300,
            useNativeDriver: true,
          }),
        ]),
      ])
    );
    loop.start();

    return () => {
      clearInterval(id);
      loop.stop();
    };
  }, [status, reconcileActiveTimer, pulseOpacity, pulseScale]);

  const mins = String(Math.floor(remaining / 60)).padStart(2, '0');
  const secs = String(remaining % 60).padStart(2, '0');

  async function handleStartOrResume() {
    setShieldResetMsg('');
    if (status === 'paused') {
      await resumePomodoroTimer();
      setStatus('running');
      return;
    }
    setRevealThoughts(false);
    const duration = remaining > 0 ? remaining : selectedSeconds;
    await startPomodoroTimer({
      sessionId: generateUuid(),
      mode,
      plannedSeconds: duration,
      subject,
      taskId: null,
      ambientSound: ambient,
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
      ambientSound: saved.ambientSound,
      startedAtIso: new Date(saved.startedAtMs).toISOString(),
      endedAtIso: new Date().toISOString(),
      completed: true,
    });
    setStatus('idle');
    setRemaining(selectedSeconds);
    setRevealThoughts(true);
    await notifyLocalChange();
  }

  async function handleParkThought() {
    const clean = thoughtInput.trim();
    if (!clean) return;
    const next = [...parkedThoughts, clean];
    setParkedThoughts(next);
    setThoughtInput('');
    await AsyncStorage.setItem(PARKED_THOUGHTS_KEY, JSON.stringify(next));
  }

  async function handleClearThoughts() {
    setParkedThoughts([]);
    await AsyncStorage.removeItem(PARKED_THOUGHTS_KEY);
  }

  async function handleMoveThoughtToPlanner(thought: string, idx: number) {
    if (!userId) return;
    await createStudyTask({
      userId,
      title: thought,
      subject,
      scheduledDate: addisTodayKey(),
      durationMinutes: 20,
      source: 'manual',
    });
    const next = parkedThoughts.filter((_, i) => i !== idx);
    setParkedThoughts(next);
    await AsyncStorage.setItem(PARKED_THOUGHTS_KEY, JSON.stringify(next));
    await notifyLocalChange();
  }

  async function handleReset() {
    const saved = await loadActivePomodoro();
    await clearPomodoroTimer(saved?.notificationId);
    await AsyncStorage.removeItem(SHIELD_LEFT_KEY);
    setStatus('idle');
    setRemaining(selectedSeconds);
  }

  function switchMode(nextMode: PomodoroMode) {
    if (status !== 'idle') return;
    setMode(nextMode);
    setSelectedSeconds(MODE_DEFAULT_SECONDS[nextMode]);
    setRemaining(MODE_DEFAULT_SECONDS[nextMode]);
  }

  return (
    <ScrollView
      className="flex-1 bg-[#F7F8FC]"
      contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 32 }}>
      <Text className="pt-1 text-2xl font-bold text-[#0F1E36]">Focus &amp; Live Study</Text>

      <View className="mt-4 flex-row rounded-xl bg-slate-200 p-1">
        <Pressable
          onPress={() => setSegment('pomodoro')}
          className={`flex-1 items-center rounded-lg py-2.5 ${segment === 'pomodoro' ? 'bg-white' : ''}`}>
          <Text className="text-sm font-semibold text-[#0F1E36]">Focus Timer</Text>
        </Pressable>
        <Pressable
          onPress={() => setSegment('live')}
          className={`flex-1 items-center rounded-lg py-2.5 ${segment === 'live' ? 'bg-white' : ''}`}>
          <Text className="text-sm font-semibold text-[#0F1E36]">Live Study Room</Text>
        </Pressable>
      </View>

      {segment === 'pomodoro' ? (
        <View className="mt-4 gap-4">
          <View className="items-center rounded-2xl border border-slate-200 bg-white p-5">
            <View className="flex-row gap-2">
              {(['focus', 'short_break', 'long_break'] as PomodoroMode[]).map((m) => (
                <Pressable
                  key={m}
                  onPress={() => switchMode(m)}
                  className={`rounded-full px-3.5 py-1.5 ${mode === m ? 'bg-[#0F1E36]' : 'bg-slate-100'}`}>
                  <Text
                    className={`text-xs font-semibold ${mode === m ? 'text-white' : 'text-slate-700'}`}>
                    {m === 'focus' ? 'Focus' : m === 'short_break' ? 'Short break' : 'Long break'}
                  </Text>
                </Pressable>
              ))}
            </View>

            <View className="my-6 items-center justify-center">
              <Animated.View
                pointerEvents="none"
                style={{
                  transform: [{ scale: pulseScale }],
                  opacity: status === 'running' ? pulseOpacity : 0,
                }}
                className="absolute h-44 w-44 rounded-full border-4 border-[#2563EB] bg-blue-50"
              />
              <View className="h-40 w-40 items-center justify-center rounded-full border border-slate-200 bg-white">
                <Text className="text-5xl font-bold tracking-tight text-[#0F1E36]">
                  {mins}:{secs}
                </Text>
              </View>
            </View>

            {mode === 'focus' && status === 'idle' ? (
              <View className="mb-5 flex-row gap-2">
                {FOCUS_PRESETS_MIN.map((m) => {
                  const sec = m * 60;
                  return (
                    <Pressable
                      key={m}
                      onPress={() => {
                        setSelectedSeconds(sec);
                        setRemaining(sec);
                      }}
                      className={`rounded-lg px-3 py-1.5 ${selectedSeconds === sec ? 'bg-blue-100 border border-[#2563EB]' : 'bg-slate-100'}`}>
                      <Text className="text-xs font-semibold text-[#0F1E36]">{m} min</Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            <View className="w-full flex-row gap-2.5">
              {status === 'running' ? (
                <View className="flex-1">
                  <SpringPressable
                    onPress={handlePause}
                    className="min-h-[48px] flex-row items-center justify-center gap-2 rounded-xl bg-amber-500">
                    <Pause size={18} color="#FFFFFF" />
                    <Text className="font-sans text-sm font-semibold text-white">Pause</Text>
                  </SpringPressable>
                </View>
              ) : (
                <View className="flex-1">
                  <SpringPressable
                    onPress={handleStartOrResume}
                    className="min-h-[48px] flex-row items-center justify-center gap-2 rounded-xl bg-[#2563EB]">
                    <Play size={18} color="#FFFFFF" />
                    <Text className="font-sans text-sm font-semibold text-white">
                      {status === 'paused' ? 'Resume' : 'Start Session'}
                    </Text>
                  </SpringPressable>
                </View>
              )}

              {status !== 'idle' ? (
                <SpringPressable
                  onPress={handleCompleteNow}
                  className="min-h-[48px] items-center justify-center rounded-xl bg-[#16A34A] px-3.5">
                  <Check size={18} color="#FFFFFF" />
                </SpringPressable>
              ) : null}

              <Pressable
                onPress={handleReset}
                className="min-h-[48px] items-center justify-center rounded-xl border border-slate-200 px-3.5">
                <RotateCcw size={18} color="#0F1E36" />
              </Pressable>
            </View>

            <View className="mt-3 w-full rounded-xl bg-slate-50 px-3 py-2.5 gap-1.5">
              <View className="flex-row items-center justify-between">
                <View className="flex-row items-center gap-1.5">
                  <Shield size={14} color="#2563EB" />
                  <Text className="text-xs font-semibold text-[#0F1E36]">
                    Strict Focus Shield (10s limit)
                  </Text>
                </View>
                <Switch value={strictShield} onValueChange={setStrictShield} />
              </View>
              <View className="flex-row items-center gap-1.5">
                <WifiOff size={12} color="#64748B" />
                <Text className="flex-1 text-[11px] text-slate-500">
                  Tip: Turn off mobile data or Wi-Fi for distraction-free offline study.
                </Text>
              </View>
            </View>

            {shieldResetMsg ? (
              <View className="mt-3 w-full rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5">
                <Text className="text-xs text-amber-900">{shieldResetMsg}</Text>
              </View>
            ) : null}
          </View>

          {/* Distraction Parking Lot */}
          <View className="rounded-2xl border border-slate-200 bg-white p-4 gap-2.5">
            <View className="flex-row items-center gap-2">
              <Lightbulb size={16} color="#D9A441" />
              <Text className="text-sm font-bold text-[#0F1E36]">Distraction Parking Lot</Text>
            </View>
            <Text className="text-xs text-slate-500">
              Park random thoughts so they don&apos;t interrupt your focus. Revealed when your session finishes.
            </Text>

            <View className="flex-row gap-2">
              <TextInput
                className="min-h-[42px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900"
                placeholder="Park a distracting thought..."
                placeholderTextColor="#94A3B8"
                value={thoughtInput}
                onChangeText={setThoughtInput}
              />
              <Pressable
                onPress={() => void handleParkThought()}
                className="min-h-[42px] items-center justify-center rounded-xl bg-[#0F1E36] px-4">
                <Text className="text-xs font-semibold text-white">Park</Text>
              </Pressable>
            </View>

            {parkedThoughts.length > 0 ? (
              status !== 'idle' && !revealThoughts ? (
                <Text className="text-xs font-medium text-[#2563EB]">
                  {parkedThoughts.length} thought(s) safely parked — will reveal when session completes.
                </Text>
              ) : (
                <View className="mt-1 gap-2">
                  <View className="flex-row items-center justify-between">
                    <Text className="text-xs font-bold text-[#0F1E36]">
                      Parked thoughts ({parkedThoughts.length})
                    </Text>
                    <Pressable onPress={() => void handleClearThoughts()}>
                      <Text className="text-xs font-semibold text-slate-500">Clear all</Text>
                    </Pressable>
                  </View>
                  {parkedThoughts.map((t, idx) => (
                    <View
                      key={`${idx}-${t.slice(0, 8)}`}
                      className="flex-row items-center justify-between rounded-xl bg-slate-50 px-3 py-2">
                      <Text className="flex-1 pr-2 text-xs text-slate-800">{t}</Text>
                      <Pressable
                        onPress={() => void handleMoveThoughtToPlanner(t, idx)}
                        className="rounded-lg bg-blue-50 px-2.5 py-1">
                        <Text className="text-[11px] font-semibold text-[#2563EB]">+ Planner</Text>
                      </Pressable>
                    </View>
                  ))}
                </View>
              )
            ) : null}
          </View>

          {/* Subject & ambient options */}
          <View className="rounded-2xl border border-slate-200 bg-white p-4 gap-3">
            <Text className="text-xs font-semibold uppercase text-slate-500">Study Subject</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View className="flex-row gap-2">
                <Pressable
                  onPress={() => status === 'idle' && setSubject(null)}
                  className={`rounded-full px-3 py-1.5 ${subject === null ? 'bg-[#0F1E36]' : 'bg-slate-100'}`}>
                  <Text className={`text-xs font-medium ${subject === null ? 'text-white' : 'text-slate-700'}`}>
                    General
                  </Text>
                </Pressable>
                {SUBJECTS.map((s) => (
                  <Pressable
                    key={s.id}
                    onPress={() => status === 'idle' && setSubject(s.id)}
                    className={`rounded-full px-3 py-1.5 ${subject === s.id ? 'bg-[#2563EB]' : 'bg-slate-100'}`}>
                    <Text className={`text-xs font-medium ${subject === s.id ? 'text-white' : 'text-slate-700'}`}>
                      {s.name}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>

            <Text className="text-xs font-semibold uppercase text-slate-500">Ambient Sound</Text>
            <View className="flex-row flex-wrap gap-2">
              {AMBIENT_SOUNDS.map((sound) => (
                <Pressable
                  key={sound}
                  onPress={() => setAmbient(sound)}
                  className={`rounded-lg px-3 py-1.5 ${ambient === sound ? 'bg-[#0F1E36]' : 'bg-slate-100'}`}>
                  <Text
                    className={`text-xs font-medium capitalize ${ambient === sound ? 'text-white' : 'text-slate-700'}`}>
                    {sound.replace('_', ' ')}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>

          {/* Recent logged sessions */}
          {recentSessions.length > 0 ? (
            <View className="rounded-2xl border border-slate-200 bg-white p-4 gap-2">
              <Text className="text-sm font-bold text-[#0F1E36]">Recent sessions</Text>
              {recentSessions.map((item) => (
                <View
                  key={item.id}
                  className="flex-row items-center justify-between rounded-xl bg-slate-50 px-3 py-2">
                  <Text className="text-xs font-medium capitalize text-[#0F1E36]">
                    {item.mode.replace('_', ' ')}
                    {item.subject ? ` · ${item.subject}` : ''}
                  </Text>
                  <Text className="text-xs font-bold text-[#2563EB]">
                    {Math.max(1, Math.round(item.actual_seconds / 60))}m
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : (
        <View className="mt-4 gap-4">
          <View className="rounded-2xl border border-slate-200 bg-white p-5">
            <View className="flex-row items-center gap-2">
              <Users size={20} color="#2563EB" />
              <Text className="text-base font-bold text-[#0F1E36]">Study together, by choice</Text>
            </View>
            <Text className="mt-1.5 text-xs leading-5 text-slate-500">
              Rooms join with Microphone ON and Camera OFF by default so weak connections stay connected. Toggle video ON anytime inside the room.
            </Text>

            <View className="mt-3 flex-row gap-2">
              <View className="flex-row items-center gap-1 rounded-full bg-green-50 px-3 py-1">
                <Mic size={13} color="#16A34A" />
                <Text className="text-xs font-medium text-green-700">Audio active</Text>
              </View>
              <View className="flex-row items-center gap-1 rounded-full bg-slate-100 px-3 py-1">
                <VideoOff size={13} color="#475569" />
                <Text className="text-xs font-medium text-slate-600">Camera off by default</Text>
              </View>
            </View>

            <TextInput
              className="mt-4 min-h-[46px] rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm text-slate-900"
              placeholder="Room topic (for creating a new room)"
              placeholderTextColor="#94A3B8"
              value={roomTitle}
              onChangeText={setRoomTitle}
            />

            <TextInput
              className="mt-2.5 min-h-[46px] rounded-xl border border-slate-200 bg-slate-50 px-4 text-base uppercase text-slate-900"
              placeholder="Enter 6-character Room Code to join"
              placeholderTextColor="#94A3B8"
              autoCapitalize="characters"
              value={roomCode}
              onChangeText={setRoomCode}
            />

            {liveError ? (
              <View className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2">
                <Text className="text-xs text-red-700">{liveError}</Text>
              </View>
            ) : null}

            <View className="mt-4 flex-row gap-3">
              <Pressable
                onPress={() => void enterLiveRoom('join')}
                disabled={liveBusy}
                className="flex-1 min-h-[48px] items-center justify-center rounded-xl bg-[#2563EB]">
                {liveBusy ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text className="text-sm font-semibold text-white">Join Room</Text>
                )}
              </Pressable>
              <Pressable
                onPress={() => void enterLiveRoom('create')}
                disabled={liveBusy}
                className="flex-1 min-h-[48px] items-center justify-center rounded-xl border border-slate-200 bg-white">
                <Text className="text-sm font-semibold text-[#0F1E36]">Create Room</Text>
              </Pressable>
            </View>
          </View>

          {activeRooms.length > 0 ? (
            <View className="rounded-2xl border border-slate-200 bg-white p-4 gap-2.5">
              <Text className="text-sm font-bold text-[#0F1E36]">Active Study Rooms</Text>
              {activeRooms.map((r) => (
                <Pressable
                  key={r.id}
                  onPress={() => void enterLiveRoom('join', r.room_code)}
                  className="flex-row items-center justify-between rounded-xl border border-slate-100 bg-slate-50 p-3">
                  <View className="flex-1 pr-2">
                    <Text className="text-sm font-semibold text-[#0F1E36]">{r.title}</Text>
                    <Text className="text-xs text-slate-500">
                      {r.subject} · Code: {r.room_code}
                    </Text>
                  </View>
                  <Text className="text-xs font-bold text-[#2563EB]">Join →</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      )}
    </ScrollView>
  );
}

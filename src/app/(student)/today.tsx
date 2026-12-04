import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Circle,
  Crown,
  Flame,
  HeartHandshake,
  Layers,
  Play,
  RefreshCw,
  Sparkles,
  Timer,
  UserCircle2,
} from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { AnimatedProgressBar, SpringPressable } from '@/components/ui/AnimatedPrimitives';
import { addisTodayKey } from '@/constants/curriculum';
import { isProTier } from '@/lib/app-settings';
import { type ContinueStudyingState, loadContinueStudying } from '@/lib/continue-studying';
import { type DashboardStats, getDashboardStats, toggleStudyTask } from '@/lib/student-repo';
import { useApp } from '@/providers/AppProvider';

const MOODS = ['Focused', 'Tired', 'Stressed', 'Unmotivated'] as const;
type DailyMood = (typeof MOODS)[number];

export default function TodayScreen() {
  const router = useRouter();
  const {
    session,
    profile,
    appSettings,
    dataVersion,
    triggerSync,
    notifyLocalChange,
    syncStatus,
    isOnline,
  } = useApp();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [continueState, setContinueState] = useState<ContinueStudyingState | null>(null);
  const [mood, setMood] = useState<DailyMood | null>(null);

  const moodStorageKey = `tinat:daily_mood_v1:${addisTodayKey()}`;

  const load = useCallback(async () => {
    if (!session?.user?.id) return;
    const [result, lastStudy] = await Promise.all([
      getDashboardStats(session.user.id),
      loadContinueStudying(session.user.id),
    ]);
    setStats(result);
    setContinueState(lastStudy);
  }, [session?.user?.id]);

  useEffect(() => {
    void load();
  }, [load, dataVersion]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  useEffect(() => {
    AsyncStorage.getItem(moodStorageKey)
      .then((val) => {
        if (val && MOODS.includes(val as DailyMood)) {
          setMood(val as DailyMood);
        }
      })
      .catch(() => {});
  }, [moodStorageKey]);

  async function handleSelectMood(next: DailyMood) {
    setMood(next);
    await AsyncStorage.setItem(moodStorageKey, next).catch(() => {});
  }

  const goalMinutes = profile?.daily_goal_minutes ?? 60;
  const focusMinutes = stats?.todayFocusMinutes ?? 0;
  const progressPct = Math.min(100, Math.round((focusMinutes / Math.max(1, goalMinutes)) * 100));
  const proActive = isProTier(profile?.tier);
  const displayName = profile?.full_name || profile?.nickname || 'Student';
  const visibleTasks = (stats?.todayTasks ?? []).slice(0, 3);

  return (
    <ScrollView
      className="flex-1 bg-[#F7F8FC]"
      contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
      <View className="flex-row items-center justify-between">
        <View className="flex-1 pr-3">
          <View className="flex-row items-center gap-2">
            <Text className="font-sans text-xs font-semibold uppercase tracking-wider text-slate-500">
              Addis Ababa · UTC+3
            </Text>
            <View className={`rounded-full px-2 py-0.5 ${proActive ? 'bg-amber-100' : 'bg-slate-200'}`}>
              <Text className={`font-sans text-[10px] font-bold uppercase ${proActive ? 'text-amber-800' : 'text-slate-700'}`}>
                {proActive ? 'Pro' : 'Basic'}
              </Text>
            </View>
          </View>
          <Text className="mt-0.5 text-2xl font-bold text-[#0F1E36]">
            Keep going, {displayName}.
          </Text>
        </View>
        <View className="flex-row items-center gap-2">
          <Pressable
            onPress={() => void triggerSync()}
            disabled={!isOnline || syncStatus === 'syncing'}
            className="h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white">
            <RefreshCw size={18} color={syncStatus === 'syncing' ? '#2563EB' : '#475569'} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Profile and Settings"
            hitSlop={8}
            onPress={() => router.push('/settings')}
            className="h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white">
            <UserCircle2 size={24} color="#0F1E36" />
          </Pressable>
        </View>
      </View>

      {/* Continue Where You Left Off */}
      <View className="mt-4 rounded-2xl border border-slate-200 bg-white p-4">
        {continueState ? (
          <>
            <View className="flex-row items-center justify-between">
              <View className="flex-1 pr-3">
                <Text className="font-sans text-[11px] font-bold uppercase tracking-wider text-[#2563EB]">
                  Continue Where You Left Off
                </Text>
                <Text className="mt-0.5 text-base font-bold text-[#0F1E36]">
                  {continueState.title}
                </Text>
                <Text className="mt-0.5 font-sans text-xs text-slate-500">
                  {continueState.subject.charAt(0).toUpperCase() + continueState.subject.slice(1)} •{' '}
                  {continueState.kind === 'quiz'
                    ? `Question ${continueState.currentIndex + 1}/${continueState.totalItems}`
                    : `Lesson ${continueState.progressPercent}%`}
                </Text>
              </View>
              <SpringPressable
                onPress={() =>
                  router.push({
                    pathname: '/(student)/learn',
                    params: {
                      tab: continueState.kind === 'quiz' ? 'practice' : 'subjects',
                      subject: continueState.subject,
                      grade: continueState.grade,
                      resumeIndex: String(continueState.currentIndex),
                      itemId: continueState.itemId ?? '',
                    },
                  })
                }
                className="flex-row items-center gap-1.5 rounded-xl bg-[#2563EB] px-4 py-2.5">
                <Play size={14} color="#FFFFFF" />
                <Text className="font-sans text-xs font-bold text-white">Resume</Text>
              </SpringPressable>
            </View>
            <View className="mt-3">
              <AnimatedProgressBar percent={continueState.progressPercent} />
            </View>
          </>
        ) : (
          <View className="flex-row items-center justify-between">
            <View className="flex-1 pr-3">
              <Text className="font-sans text-[11px] font-bold uppercase tracking-wider text-[#2563EB]">
                Continue Where You Left Off
              </Text>
              <Text className="mt-0.5 text-base font-bold text-[#0F1E36]">
                Start your first exam or lesson
              </Text>
              <Text className="mt-0.5 font-sans text-xs text-slate-500">
                Your active quiz or lesson progress saves automatically offline.
              </Text>
            </View>
            <SpringPressable
              onPress={() => router.push('/(student)/learn')}
              className="flex-row items-center gap-1.5 rounded-xl bg-[#0F1E36] px-3.5 py-2.5">
              <BookOpen size={14} color="#FFFFFF" />
              <Text className="font-sans text-xs font-bold text-white">Explore</Text>
            </SpringPressable>
          </View>
        )}
      </View>

      {/* Primary Quick Actions above the fold */}
      <View className="mt-3 flex-row gap-3">
        <SpringPressable
          onPress={() => router.push('/(student)/focus')}
          className="flex-1 min-h-[46px] flex-row items-center justify-center gap-2 rounded-xl bg-[#2563EB]">
          <Timer size={18} color="#FFFFFF" />
          <Text className="font-sans text-sm font-semibold text-white">Start Focus</Text>
        </SpringPressable>
        <SpringPressable
          onPress={() => router.push('/(student)/learn')}
          className="flex-1 min-h-[46px] flex-row items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white">
          <Text className="font-sans text-sm font-semibold text-[#0F1E36]">Subjects</Text>
          <ArrowUpRight size={16} color="#0F1E36" />
        </SpringPressable>
      </View>

      {/* Today's study tasks checklist (max 3 unique items) */}
      <View className="mt-3 rounded-2xl border border-slate-200 bg-white p-4">
        <View className="flex-row items-center justify-between">
          <Text className="text-base font-bold text-[#0F1E36]">Today&apos;s study tasks</Text>
          <Pressable onPress={() => router.push('/(student)/workspace')}>
            <Text className="font-sans text-xs font-semibold text-[#2563EB]">Open planner →</Text>
          </Pressable>
        </View>

        {visibleTasks.length > 0 ? (
          <View className="mt-2.5 gap-2">
            {visibleTasks.map((task) => (
              <SpringPressable
                key={task.id}
                onPress={async () => {
                  if (!session?.user?.id) return;
                  await toggleStudyTask(session.user.id, task.id);
                  await notifyLocalChange();
                }}
                className="min-h-[44px] flex-row items-center gap-3 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2">
                {task.completed ? (
                  <CheckCircle2 size={20} color="#16A34A" />
                ) : (
                  <Circle size={20} color="#64748B" />
                )}
                <View className="flex-1">
                  <Text
                    className={`font-sans text-sm font-medium ${task.completed ? 'line-through text-slate-400' : 'text-[#0F1E36]'}`}>
                    {task.title}
                  </Text>
                  <Text className="font-sans text-[11px] text-slate-500">
                    {task.duration_minutes}m{task.subject ? ` · ${task.subject}` : ''}
                    {task.source === 'wrong_answer' ? ' · Revision' : ''}
                  </Text>
                </View>
              </SpringPressable>
            ))}
          </View>
        ) : (
          <Text className="mt-2 font-sans text-xs text-slate-500">
            No tasks scheduled for today yet. Add one in your planner or generate a weekly plan.
          </Text>
        )}
      </View>

      {/* Daily Mood Check-In */}
      <View className="mt-3 rounded-2xl border border-slate-200 bg-white p-3.5">
        <Text className="font-sans text-xs font-bold uppercase tracking-wider text-slate-500">
          Daily Check-In · How are you feeling?
        </Text>
        <View className="mt-2.5 flex-row gap-1.5">
          {MOODS.map((m) => {
            const active = mood === m;
            return (
              <View key={m} className="flex-1">
                <SpringPressable
                  onPress={() => void handleSelectMood(m)}
                  className={`items-center rounded-xl border py-2 ${
                    active ? 'border-[#2563EB] bg-blue-50' : 'border-slate-200 bg-slate-50'
                  }`}>
                  <Text
                    className={`font-sans text-[11px] font-semibold ${active ? 'text-[#2563EB]' : 'text-slate-700'}`}>
                    {m}
                  </Text>
                </SpringPressable>
              </View>
            );
          })}
        </View>

        {mood === 'Stressed' || mood === 'Unmotivated' ? (
          <View className="mt-3 rounded-xl border border-teal-200 bg-teal-50 p-3.5">
            <View className="flex-row items-center gap-2">
              <HeartHandshake size={16} color="#0F766E" />
              <Text className="text-xs font-bold text-teal-900">
                5-Minute Rescue Win (No pressure)
              </Text>
            </View>
            <Text className="mt-1 font-sans text-xs leading-4 text-teal-800">
              Start small just to get moving: review 3 flashcards or jot down 1 quick note.
            </Text>
            <View className="mt-2.5 flex-row gap-2">
              <Pressable
                onPress={() =>
                  router.push({ pathname: '/(student)/workspace', params: { tab: 'flashcards' } })
                }
                className="flex-1 items-center rounded-lg bg-teal-700 py-2">
                <Text className="font-sans text-[11px] font-bold text-white">Review 3 cards</Text>
              </Pressable>
              <Pressable
                onPress={() =>
                  router.push({ pathname: '/(student)/workspace', params: { tab: 'notes' } })
                }
                className="flex-1 items-center rounded-lg border border-teal-300 bg-white py-2">
                <Text className="font-sans text-[11px] font-bold text-teal-900">1 quick note</Text>
              </Pressable>
              <Pressable
                onPress={() =>
                  router.push({ pathname: '/(student)/tutor', params: { preset: 'reset' } })
                }
                className="flex-1 items-center rounded-lg border border-teal-300 bg-white py-2">
                <Text className="font-sans text-[11px] font-bold text-teal-900">AI Reset</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>

      {/* Buy Pro banner for Basic (Free) students */}
      {!proActive ? (
        <View className="mt-3 rounded-2xl border border-amber-300 bg-[#0F1E36] p-4">
          <View className="flex-row items-center gap-2">
            <Crown size={18} color="#D9A441" />
            <Text className="text-sm font-bold text-[#D9A441]">
              Buy Pro for {appSettings.proPriceEtb} ETB / month to access more features
            </Text>
          </View>
          <View className="mt-2.5 gap-1">
            <Text className="font-sans text-xs text-slate-200">• PDF to AI Notes &amp; Flashcards</Text>
            <Text className="font-sans text-xs text-slate-200">• Full YouTube Video Tutorials</Text>
            <Text className="font-sans text-xs text-slate-200">
              • Higher Daily AI Tutor limit ({appSettings.proDailyAiLimit}/day vs{' '}
              {appSettings.basicDailyAiLimit}/day)
            </Text>
          </View>
          <SpringPressable
            onPress={() => router.push('/(student)/billing')}
            className="mt-3.5 min-h-[44px] items-center justify-center rounded-xl bg-[#D9A441]">
            <Text className="font-sans text-sm font-bold text-[#0F1E36]">Upgrade to Pro</Text>
          </SpringPressable>
        </View>
      ) : null}

      {/* 4 KPI cards */}
      <View className="mt-3 flex-row gap-3">
        <View className="flex-1 rounded-2xl border border-slate-200 bg-white p-4">
          <Text className="font-sans text-xs font-medium text-slate-500">Focus Today</Text>
          <Text className="mt-1 text-xl font-bold text-[#0F1E36]">
            {focusMinutes} / {goalMinutes}m
          </Text>
          <View className="mt-2">
            <AnimatedProgressBar percent={progressPct} />
          </View>
        </View>
        <View className="flex-1 rounded-2xl border border-slate-200 bg-white p-4">
          <Text className="font-sans text-xs font-medium text-slate-500">Today&apos;s Tasks</Text>
          <Text className="mt-1 text-xl font-bold text-[#0F1E36]">
            {stats?.todayCompletedTasks ?? 0} / {stats?.todayTotalTasks ?? 0}
          </Text>
          <Text className="mt-1 font-sans text-[11px] text-slate-400">Saved offline</Text>
        </View>
      </View>

      <View className="mt-3 flex-row gap-3">
        <View className="flex-1 rounded-2xl border border-slate-200 bg-white p-4">
          <Text className="font-sans text-xs font-medium text-slate-500">Quiz Accuracy</Text>
          <Text className="mt-1 text-xl font-bold text-[#0F1E36]">
            {stats?.accuracyPercent !== null && stats?.accuracyPercent !== undefined
              ? `${stats.accuracyPercent}%`
              : '--%'}
          </Text>
          <Text className="mt-1 font-sans text-[11px] text-slate-400">
            {stats?.totalAttempts ?? 0} attempts
          </Text>
        </View>
        <View className="flex-1 rounded-2xl border border-slate-200 bg-white p-4">
          <Text className="font-sans text-xs font-medium text-slate-500">Tinat Points</Text>
          <View className="mt-1 flex-row items-center gap-1.5">
            <Flame size={18} color="#D9A441" />
            <Text className="text-xl font-bold text-[#0F1E36]">{profile?.points ?? 0}</Text>
          </View>
          <Text className="mt-1 font-sans text-[11px] text-slate-400">
            {stats?.dueFlashcardsCount ?? 0} cards due
          </Text>
        </View>
      </View>

      {/* Flashcards & AI Tutor */}
      <View className="mt-3 flex-row gap-3">
        <Pressable
          onPress={() =>
            router.push({ pathname: '/(student)/workspace', params: { tab: 'flashcards' } })
          }
          className="flex-1 rounded-2xl border border-slate-200 bg-white p-4">
          <Layers size={18} color="#2563EB" />
          <Text className="mt-2 text-sm font-bold text-[#0F1E36]">Review Flashcards</Text>
          <Text className="mt-0.5 font-sans text-xs text-slate-500">
            {stats?.dueFlashcardsCount ?? 0} due now
          </Text>
        </Pressable>
        <Pressable
          onPress={() => router.push('/(student)/tutor')}
          className="flex-1 rounded-2xl border border-blue-100 bg-blue-50 p-4">
          <Sparkles size={18} color="#2563EB" />
          <Text className="mt-2 text-sm font-bold text-[#0F1E36]">AI Study Coach</Text>
          <Text className="mt-0.5 font-sans text-xs text-slate-600">En / አማርኛ help</Text>
        </Pressable>
      </View>

      {/* Recent focus history */}
      <View className="mt-3 rounded-2xl border border-slate-200 bg-white p-4">
        <Text className="text-base font-bold text-[#0F1E36]">Recent focus history</Text>
        {stats && stats.recentFocus.length > 0 ? (
          <View className="mt-2 gap-2">
            {stats.recentFocus.map((item) => (
              <View
                key={item.id}
                className="flex-row items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5">
                <View>
                  <Text className="font-sans text-xs font-semibold capitalize text-[#0F1E36]">
                    {item.mode.replace('_', ' ')}
                    {item.subject ? ` · ${item.subject}` : ''}
                  </Text>
                  <Text className="font-sans text-[11px] text-slate-500">
                    {new Date(item.started_at).toLocaleDateString()}
                  </Text>
                </View>
                <Text className="font-sans text-xs font-bold text-[#2563EB]">
                  {Math.max(1, Math.round(item.actual_seconds / 60))} min
                </Text>
              </View>
            ))}
          </View>
        ) : (
          <Text className="mt-1.5 font-sans text-xs text-slate-500">
            Your completed focus sessions will appear here, even offline.
          </Text>
        )}
      </View>
    </ScrollView>
  );
}

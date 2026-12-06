import { useFocusEffect, useRouter } from 'expo-router';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Circle,
  Crown,
  Flame,
  HelpCircle,
  Layers,
  Play,
  RefreshCw,
  Sparkles,
  Target,
  Timer,
  UserCircle2,
} from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import {
  AnimatedProgressBar,
  AnimatedSection,
  CircularProgressRing,
  SpringPressable,
  SurfaceCard,
} from '@/components/ui/AnimatedPrimitives';
import {
  formatGradeLabel,
  formatSubjectLabel,
  getSubjectMeta,
} from '@/constants/curriculum';
import { CARD_SHADOW } from '@/constants/theme';
import { isProTier } from '@/lib/app-settings';
import { type ContinueStudyingState, loadContinueStudying } from '@/lib/continue-studying';
import { type DashboardStats, getDashboardStats, toggleStudyTask } from '@/lib/student-repo';
import { useApp } from '@/providers/AppProvider';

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

  const goalMinutes = profile?.daily_goal_minutes ?? 60;
  const focusMinutes = stats?.todayFocusMinutes ?? 0;
  const progressPct = Math.min(100, Math.round((focusMinutes / Math.max(1, goalMinutes)) * 100));
  const proActive = isProTier(profile?.tier);
  const displayName = profile?.full_name || profile?.nickname || 'Student';
  const visibleTasks = (stats?.todayTasks ?? []).slice(0, 3);
  const dueFlashcards = stats?.dueFlashcardsCount ?? 0;
  const tasksDone = stats?.todayCompletedTasks ?? 0;
  const tasksTotal = stats?.todayTotalTasks ?? 0;
  const taskPercent = tasksTotal > 0 ? Math.round((tasksDone / tasksTotal) * 100) : 0;
  const streakDays = stats?.studyStreakDays ?? 0;
  const streakPercent = Math.min(100, Math.round((streakDays / 7) * 100));

  function handleHeroCta() {
    if (continueState) {
      router.push({
        pathname: '/(student)/learn',
        params: {
          tab: continueState.kind === 'quiz' ? 'practice' : 'subjects',
          subject: continueState.subject,
          grade: continueState.grade,
          resumeIndex: String(continueState.currentIndex),
          itemId: continueState.itemId ?? '',
        },
      });
      return;
    }
    router.push('/(student)/learn');
  }

  return (
    <ScrollView
      className="flex-1 bg-[#F4F6FB]"
      contentContainerStyle={{ padding: 16, paddingBottom: 36 }}>
      {/* Header */}
      <AnimatedSection index={0}>
        <View className="flex-row items-center justify-between">
          <View className="flex-1 pr-3">
            <View className="flex-row items-center gap-2">
              <Text className="font-jakarta-semibold text-xs uppercase tracking-wider text-slate-500">
                Addis Ababa · UTC+3
              </Text>
              <View
                className={`rounded-full px-2.5 py-0.5 ${proActive ? 'bg-amber-100' : 'bg-slate-200'}`}>
                <Text
                  className={`font-jakarta-bold text-[10px] uppercase ${proActive ? 'text-amber-800' : 'text-slate-700'}`}>
                  {proActive ? 'Pro' : 'Basic'}
                </Text>
              </View>
            </View>
            <Text
              style={{ textTransform: 'capitalize' }}
              className="mt-1 font-jakarta-bold text-2xl text-[#0F1E36]">
              Keep going, {displayName}.
            </Text>
          </View>
          <View className="flex-row items-center gap-2">
            <SpringPressable
              onPress={() => void triggerSync()}
              disabled={!isOnline || syncStatus === 'syncing'}
              className="h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white"
              style={CARD_SHADOW}>
              <RefreshCw size={18} color={syncStatus === 'syncing' ? '#2563EB' : '#475569'} />
            </SpringPressable>
            <SpringPressable
              accessibilityRole="button"
              accessibilityLabel="Profile and Settings"
              hitSlop={8}
              onPress={() => router.push('/settings')}
              className="h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white"
              style={CARD_SHADOW}>
              <UserCircle2 size={24} color="#0F1E36" />
            </SpringPressable>
          </View>
        </View>
      </AnimatedSection>

      {/* Vibrant SVG Gradient Hero Card */}
      <AnimatedSection index={1} className="mt-4">
        <View className="overflow-hidden rounded-[20px]" style={CARD_SHADOW}>
          <Svg
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            style={StyleSheet.absoluteFill}>
            <Defs>
              <LinearGradient id="todayHeroGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <Stop offset="0%" stopColor="#1D4ED8" />
                <Stop offset="100%" stopColor="#3730A3" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#todayHeroGrad)" />
          </Svg>

          <View className="p-5">
            <View className="flex-row items-center justify-between gap-4">
              <View className="flex-1">
                <View className="self-start rounded-full bg-white/15 px-2.5 py-1">
                  <Text className="font-jakarta-bold text-[10px] uppercase tracking-wider text-blue-100">
                    {continueState ? 'Continue Studying' : 'Daily Study Goal'}
                  </Text>
                </View>

                <Text className="mt-2.5 font-jakarta-bold text-lg leading-6 text-white">
                  {continueState ? continueState.title : 'Ready for today’s study sprint?'}
                </Text>

                <Text className="mt-1 font-jakarta-medium text-xs leading-4 text-blue-100">
                  {continueState
                    ? `${formatSubjectLabel(continueState.subject)} · ${formatGradeLabel(continueState.grade)} · ${
                        continueState.kind === 'quiz'
                          ? `Question ${continueState.currentIndex + 1}/${continueState.totalItems}`
                          : `${continueState.progressPercent}% complete`
                      }`
                    : `${focusMinutes} of ${goalMinutes} focus minutes logged today`}
                </Text>
              </View>

              <View className="items-center">
                <CircularProgressRing
                  size={74}
                  strokeWidth={7}
                  progress={progressPct / 100}
                  color="#FBBF24"
                  gradientToColor="#38BDF8"
                  trackColor="rgba(255,255,255,0.2)">
                  <Text className="font-jakarta-bold text-sm text-white">{progressPct}%</Text>
                </CircularProgressRing>
                <Text className="mt-1 font-jakarta-semibold text-[10px] text-blue-100">
                  Focus Today
                </Text>
              </View>
            </View>

            {continueState ? (
              <View className="mt-3">
                <AnimatedProgressBar
                  percent={continueState.progressPercent}
                  color="#FBBF24"
                  trackColor="rgba(255,255,255,0.22)"
                  height={5}
                />
              </View>
            ) : null}

            <SpringPressable
              onPress={handleHeroCta}
              className="mt-4 min-h-[46px] flex-row items-center justify-center gap-2 rounded-xl bg-white px-4">
              {continueState ? (
                <Play size={15} color="#1D4ED8" fill="#1D4ED8" />
              ) : (
                <BookOpen size={16} color="#1D4ED8" />
              )}
              <Text className="font-jakarta-bold text-sm text-[#1D4ED8]">
                Start Studying Now →
              </Text>
            </SpringPressable>
          </View>
        </View>
      </AnimatedSection>

      {/* 2x2 Colorful Quick-Action Grid */}
      <AnimatedSection index={2} className="mt-4 gap-3">
        <View className="flex-row gap-3">
          <SpringPressable
            containerClassName="flex-1"
            onPress={() =>
              router.push({ pathname: '/(student)/learn', params: { tab: 'practice' } })
            }
            className="rounded-[18px] border border-emerald-200 bg-[#ECFDF5] p-4"
            style={CARD_SHADOW}>
            <View className="flex-row items-center justify-between">
              <View className="h-10 w-10 items-center justify-center rounded-xl bg-emerald-100">
                <HelpCircle size={20} color="#059669" />
              </View>
              <ChevronRight size={16} color="#059669" />
            </View>
            <Text className="mt-3 font-jakarta-bold text-sm text-[#0F1E36]">Practice Quiz</Text>
            <Text className="mt-0.5 font-jakarta text-xs text-emerald-800">
              Test EUEE &amp; unit mastery
            </Text>
          </SpringPressable>

          <SpringPressable
            containerClassName="flex-1"
            onPress={() => router.push('/(student)/focus')}
            className="rounded-[18px] border border-blue-200 bg-[#EFF6FF] p-4"
            style={CARD_SHADOW}>
            <View className="flex-row items-center justify-between">
              <View className="h-10 w-10 items-center justify-center rounded-xl bg-blue-100">
                <Timer size={20} color="#2563EB" />
              </View>
              <ChevronRight size={16} color="#2563EB" />
            </View>
            <Text className="mt-3 font-jakarta-bold text-sm text-[#0F1E36]">Focus Timer</Text>
            <Text className="mt-0.5 font-jakarta text-xs text-blue-800">
              Deep study &amp; rooms
            </Text>
          </SpringPressable>
        </View>

        <View className="flex-row gap-3">
          <SpringPressable
            containerClassName="flex-1"
            onPress={() => router.push('/(student)/tutor')}
            className="rounded-[18px] border border-violet-200 bg-[#F5F3FF] p-4"
            style={CARD_SHADOW}>
            <View className="flex-row items-center justify-between">
              <View className="h-10 w-10 items-center justify-center rounded-xl bg-violet-100">
                <Sparkles size={20} color="#7C3AED" />
              </View>
              <ChevronRight size={16} color="#7C3AED" />
            </View>
            <Text className="mt-3 font-jakarta-bold text-sm text-[#0F1E36]">Ask AI Tutor</Text>
            <Text className="mt-0.5 font-jakarta text-xs text-violet-800">
              English &amp; አማርኛ help
            </Text>
          </SpringPressable>

          <SpringPressable
            containerClassName="flex-1"
            onPress={() =>
              router.push({ pathname: '/(student)/workspace', params: { tab: 'flashcards' } })
            }
            className="rounded-[18px] border border-amber-200 bg-[#FFFBEB] p-4"
            style={CARD_SHADOW}>
            <View className="flex-row items-center justify-between">
              <View className="h-10 w-10 items-center justify-center rounded-xl bg-amber-100">
                <Layers size={20} color="#D97706" />
              </View>
              {dueFlashcards > 0 ? (
                <View className="rounded-full bg-[#D97706] px-2 py-0.5">
                  <Text className="font-jakarta-bold text-[10px] text-white">
                    {dueFlashcards} due
                  </Text>
                </View>
              ) : (
                <ChevronRight size={16} color="#D97706" />
              )}
            </View>
            <Text className="mt-3 font-jakarta-bold text-sm text-[#0F1E36]">Flashcards</Text>
            <Text className="mt-0.5 font-jakarta text-xs text-amber-900">
              Spaced memory review
            </Text>
          </SpringPressable>
        </View>
      </AnimatedSection>

      {/* Today's study tasks checklist */}
      <AnimatedSection index={3} className="mt-4">
        <SurfaceCard className="p-4">
          <View className="flex-row items-center justify-between">
            <Text className="font-jakarta-bold text-base text-[#0F1E36]">
              Today&apos;s study tasks
            </Text>
            <SpringPressable
              onPress={() => router.push('/(student)/workspace')}
              className="flex-row items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1">
              <Text className="font-jakarta-semibold text-xs text-[#2563EB]">Open planner</Text>
              <ChevronRight size={14} color="#2563EB" />
            </SpringPressable>
          </View>

          {visibleTasks.length > 0 ? (
            <View className="mt-3 gap-2">
              {visibleTasks.map((task) => {
                const subjMeta = getSubjectMeta(task.subject);
                return (
                  <SpringPressable
                    key={task.id}
                    onPress={async () => {
                      if (!session?.user?.id) return;
                      await toggleStudyTask(session.user.id, task.id);
                      await notifyLocalChange();
                    }}
                    className="min-h-[48px] flex-row items-center gap-3 overflow-hidden rounded-xl border border-slate-100 bg-[#F4F6FB] pr-3">
                    <View
                      style={{ backgroundColor: subjMeta?.accent ?? '#2563EB' }}
                      className="h-full w-1.5"
                    />
                    {task.completed ? (
                      <CheckCircle2 size={20} color="#16A34A" />
                    ) : (
                      <Circle size={20} color="#64748B" />
                    )}
                    <View className="flex-1 py-2.5">
                      <Text
                        className={`font-jakarta-semibold text-sm ${
                          task.completed ? 'line-through text-slate-400' : 'text-[#0F1E36]'
                        }`}>
                        {task.title}
                      </Text>
                      <Text className="font-jakarta text-[11px] text-slate-500">
                        {task.duration_minutes}m
                        {task.subject ? ` · ${formatSubjectLabel(task.subject)}` : ''}
                        {task.source === 'wrong_answer' ? ' · Revision' : ''}
                      </Text>
                    </View>
                    <ChevronRight size={16} color="#94A3B8" />
                  </SpringPressable>
                );
              })}
            </View>
          ) : (
            <Text className="mt-2 font-jakarta text-xs text-slate-500">
              No tasks scheduled for today yet. Add one in your planner or generate a weekly plan.
            </Text>
          )}
        </SurfaceCard>
      </AnimatedSection>

      {/* Buy Pro banner for Basic students */}
      {!proActive ? (
        <AnimatedSection index={4} className="mt-4">
          <View
            className="rounded-[18px] border border-amber-300 bg-[#0F1E36] p-4"
            style={CARD_SHADOW}>
            <View className="flex-row items-center gap-2">
              <View className="h-8 w-8 items-center justify-center rounded-lg bg-[#D9A441]/20">
                <Crown size={17} color="#D9A441" />
              </View>
              <Text className="flex-1 font-jakarta-bold text-sm text-[#D9A441]">
                Unlock Tinat Pro · {appSettings.proPriceEtb} ETB / month
              </Text>
            </View>
            <View className="mt-2.5 gap-1">
              <Text className="font-jakarta text-xs text-slate-200">
                • PDF to AI Notes &amp; Flashcards
              </Text>
              <Text className="font-jakarta text-xs text-slate-200">
                • Full YouTube Video Tutorials
              </Text>
              <Text className="font-jakarta text-xs text-slate-200">
                • Higher Daily AI Tutor limit ({appSettings.proDailyAiLimit}/day vs{' '}
                {appSettings.basicDailyAiLimit}/day)
              </Text>
            </View>
            <SpringPressable
              onPress={() => router.push('/(student)/billing')}
              className="mt-3.5 min-h-[44px] flex-row items-center justify-center gap-1.5 rounded-xl bg-[#D9A441]">
              <Text className="font-jakarta-bold text-sm text-[#0F1E36]">Upgrade to Pro</Text>
              <ArrowRight size={15} color="#0F1E36" />
            </SpringPressable>
          </View>
        </AnimatedSection>
      ) : null}

      {/* Upgraded KPI Stats Cards */}
      <AnimatedSection index={5} className="mt-4 gap-3">
        <View className="flex-row gap-3">
          <SpringPressable
            containerClassName="flex-1"
            onPress={() => router.push('/(student)/focus')}
            className="rounded-[18px] border border-slate-200 bg-white p-4"
            style={CARD_SHADOW}>
            <View className="flex-row items-center justify-between">
              <View className="h-8 w-8 items-center justify-center rounded-lg bg-blue-50">
                <Timer size={16} color="#2563EB" />
              </View>
              <ChevronRight size={15} color="#94A3B8" />
            </View>
            <Text className="mt-2.5 font-jakarta-medium text-xs text-slate-500">Focus Today</Text>
            <Text className="mt-0.5 font-jakarta-bold text-xl text-[#0F1E36]">
              {focusMinutes} / {goalMinutes}m
            </Text>
            <View className="mt-2">
              <AnimatedProgressBar percent={progressPct} color="#2563EB" />
            </View>
          </SpringPressable>

          <SpringPressable
            containerClassName="flex-1"
            onPress={() => router.push('/(student)/workspace')}
            className="rounded-[18px] border border-slate-200 bg-white p-4"
            style={CARD_SHADOW}>
            <View className="flex-row items-center justify-between">
              <View className="h-8 w-8 items-center justify-center rounded-lg bg-emerald-50">
                <Target size={16} color="#059669" />
              </View>
              <ChevronRight size={15} color="#94A3B8" />
            </View>
            <Text className="mt-2.5 font-jakarta-medium text-xs text-slate-500">
              Today&apos;s Tasks
            </Text>
            <Text className="mt-0.5 font-jakarta-bold text-xl text-[#0F1E36]">
              {tasksDone} / {tasksTotal}
            </Text>
            <View className="mt-2">
              <AnimatedProgressBar percent={taskPercent} color="#059669" />
            </View>
          </SpringPressable>
        </View>

        <View className="flex-row gap-3">
          <SpringPressable
            containerClassName="flex-1"
            onPress={() => router.push('/(student)/focus')}
            className="rounded-[18px] border border-slate-200 bg-white p-4"
            style={CARD_SHADOW}>
            <View className="flex-row items-center justify-between">
              <View className="h-8 w-8 items-center justify-center rounded-lg bg-orange-50">
                <Flame size={16} color="#EA580C" />
              </View>
              <ChevronRight size={15} color="#94A3B8" />
            </View>
            <Text className="mt-2.5 font-jakarta-medium text-xs text-slate-500">
              🔥 Study Streak
            </Text>
            <Text className="mt-0.5 font-jakarta-bold text-xl text-[#0F1E36]">
              {streakDays} {streakDays === 1 ? 'day' : 'days'}
            </Text>
            <View className="mt-2">
              <AnimatedProgressBar percent={streakPercent} color="#EA580C" />
            </View>
            <Text className="mt-1 font-jakarta text-[11px] text-slate-400">
              {streakDays > 0 ? 'Keep your daily habit going' : 'Complete a session today'}
            </Text>
          </SpringPressable>

          <SpringPressable
            containerClassName="flex-1"
            onPress={() =>
              router.push({ pathname: '/(student)/workspace', params: { tab: 'flashcards' } })
            }
            className="rounded-[18px] border border-slate-200 bg-white p-4"
            style={CARD_SHADOW}>
            <View className="flex-row items-center justify-between">
              <View className="h-8 w-8 items-center justify-center rounded-lg bg-amber-50">
                <Flame size={16} color="#D9A441" />
              </View>
              <ChevronRight size={15} color="#94A3B8" />
            </View>
            <Text className="mt-2.5 font-jakarta-medium text-xs text-slate-500">Tinat Points</Text>
            <Text className="mt-0.5 font-jakarta-bold text-xl text-[#0F1E36]">
              {profile?.points ?? 0}
            </Text>
            <View className="mt-2">
              <AnimatedProgressBar
                percent={Math.min(100, (profile?.points ?? 0) % 100 || (profile?.points ? 100 : 0))}
                color="#D9A441"
              />
            </View>
            <Text className="mt-1 font-jakarta text-[11px] text-slate-400">
              {dueFlashcards} cards due
            </Text>
          </SpringPressable>
        </View>
      </AnimatedSection>

      {/* Recent focus history */}
      <AnimatedSection index={6} className="mt-4">
        <SurfaceCard className="p-4">
          <View className="flex-row items-center justify-between">
            <Text className="font-jakarta-bold text-base text-[#0F1E36]">
              Recent focus history
            </Text>
            <SpringPressable
              onPress={() => router.push('/(student)/focus')}
              className="flex-row items-center gap-0.5">
              <Text className="font-jakarta-semibold text-xs text-[#2563EB]">Focus</Text>
              <ChevronRight size={14} color="#2563EB" />
            </SpringPressable>
          </View>
          {stats && stats.recentFocus.length > 0 ? (
            <View className="mt-2.5 gap-2">
              {stats.recentFocus.map((item) => {
                const subjMeta = getSubjectMeta(item.subject);
                return (
                  <SpringPressable
                    key={item.id}
                    onPress={() => router.push('/(student)/focus')}
                    className="flex-row items-center justify-between rounded-xl bg-[#F4F6FB] px-3 py-2.5">
                    <View className="flex-row items-center gap-2.5">
                      <View
                        style={{ backgroundColor: subjMeta?.badgeBg ?? '#DBEAFE' }}
                        className="h-8 w-8 items-center justify-center rounded-lg">
                        <Timer size={14} color={subjMeta?.accent ?? '#2563EB'} />
                      </View>
                      <View>
                        <Text className="font-jakarta-semibold text-xs capitalize text-[#0F1E36]">
                          {item.mode.replace('_', ' ')}
                          {item.subject ? ` · ${formatSubjectLabel(item.subject)}` : ''}
                        </Text>
                        <Text className="font-jakarta text-[11px] text-slate-500">
                          {new Date(item.started_at).toLocaleDateString()}
                        </Text>
                      </View>
                    </View>
                    <View className="flex-row items-center gap-1">
                      <Text className="font-jakarta-bold text-xs text-[#2563EB]">
                        {Math.max(1, Math.round(item.actual_seconds / 60))} min
                      </Text>
                      <ChevronRight size={14} color="#94A3B8" />
                    </View>
                  </SpringPressable>
                );
              })}
            </View>
          ) : (
            <Text className="mt-1.5 font-jakarta text-xs text-slate-500">
              Your completed focus sessions will appear here, even offline.
            </Text>
          )}
        </SurfaceCard>
      </AnimatedSection>
    </ScrollView>
  );
}

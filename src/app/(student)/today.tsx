import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  ArrowRight,
  Bell,
  BellRing,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Circle,
  Crown,
  Flame,
  Gift,
  GraduationCap,
  HelpCircle,
  Layers,
  Moon,
  Play,
  Settings,
  Sparkles,
  Sun,
  Target,
  Timer,
  Trophy,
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
  getDaysUntilEuee,
  getSubjectMeta,
} from '@/constants/curriculum';
import { CARD_SHADOW } from '@/constants/theme';
import { isProfilePro } from '@/lib/app-settings';
import { type ContinueStudyingState, loadContinueStudying } from '@/lib/continue-studying';
import { fetchReferralDashboardData } from '@/lib/referrals';
import { type DashboardStats, getDashboardStats, toggleStudyTask } from '@/lib/student-repo';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';
import { useAppTheme } from '@/providers/ThemeProvider';
import type { WeeklyChampionship } from '@/types/database';

function formatMockCountdown(diffMs: number): string {
  const totalSec = Math.max(0, Math.floor(diffMs / 1000));
  const days = Math.floor(totalSec / 86400);
  const hrs = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const hh = String(hrs).padStart(2, '0');
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return days > 0 ? `${days}d ${hh}h ${mm}m ${ss}s` : `${hh}h ${mm}m ${ss}s`;
}

export default function TodayScreen() {
  const router = useRouter();
  const { colors, isDark, toggleTheme } = useAppTheme();
  const {
    session,
    profile,
    appSettings,
    isOnline,
    dataVersion,
    notifyLocalChange,
  } = useApp();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [continueState, setContinueState] = useState<ContinueStudyingState | null>(null);
  const [referralBalanceEtb, setReferralBalanceEtb] = useState(0);
  const [scheduledMock, setScheduledMock] = useState<WeeklyChampionship | null>(null);
  const [mockNotified, setMockNotified] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const load = useCallback(async () => {
    if (!session?.user?.id) return;
    const [result, lastStudy, refStats, mockRes] = await Promise.all([
      getDashboardStats(session.user.id),
      loadContinueStudying(session.user.id),
      isOnline
        ? fetchReferralDashboardData(session.user.id)
        : Promise.resolve({ balanceEtb: 0, verifiedCount: 0, pendingCount: 0 }),
      isOnline && isSupabaseConfigured
        ? supabase
            .from('weekly_championships')
            .select('*')
            .eq('is_active', true)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    setStats(result);
    setContinueState(lastStudy);
    setReferralBalanceEtb(refStats.balanceEtb);
    if (mockRes.data) {
      const champ = mockRes.data as WeeklyChampionship;
      setScheduledMock(champ);
      await AsyncStorage.setItem(
        `@tinat_mock_exam_cache_${champ.id}`,
        JSON.stringify(champ)
      ).catch(() => {});
      await AsyncStorage.setItem('@tinat_mock_exam_latest_v1', JSON.stringify(champ)).catch(
        () => {}
      );
      const flagged = await AsyncStorage.getItem(`@tinat_mock_exam_notified_${champ.id}`).catch(
        () => null
      );
      setMockNotified(flagged === 'true');
    } else {
      setScheduledMock(null);
    }
  }, [isOnline, session?.user?.id]);

  useEffect(() => {
    if (!scheduledMock?.starts_at) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [scheduledMock?.starts_at]);

  async function handleNotifyMockExam() {
    if (!scheduledMock?.starts_at) return;
    const startsMs = new Date(scheduledMock.starts_at).getTime();
    if (!Number.isFinite(startsMs)) return;

    const { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') {
      const req = await Notifications.requestPermissionsAsync().catch(() => null);
      if (req?.status !== 'granted') return;
    }

    const tenMinBeforeMs = startsMs - 10 * 60_000;
    const fireAtMs =
      tenMinBeforeMs > Date.now() + 10_000 ? tenMinBeforeMs : Math.max(Date.now() + 10_000, startsMs - 5000);

    await Notifications.scheduleNotificationAsync({
      content: {
        title: `🏆 ${scheduledMock.title} starts in 10 minutes!`,
        body: 'The waiting lobby is open. Tap to pre-load questions before the timer begins!',
        sound: true,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(fireAtMs),
      },
    }).catch(() => {});

    await AsyncStorage.setItem(`@tinat_mock_exam_notified_${scheduledMock.id}`, 'true').catch(
      () => {}
    );
    setMockNotified(true);
  }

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
  const proActive = isProfilePro(profile);
  const displayName = profile?.full_name || profile?.nickname || 'Student';
  const visibleTasks = (stats?.todayTasks ?? []).slice(0, 3);
  const dueFlashcards = stats?.dueFlashcardsCount ?? 0;
  const tasksDone = stats?.todayCompletedTasks ?? 0;
  const tasksTotal = stats?.todayTotalTasks ?? 0;
  const taskPercent = tasksTotal > 0 ? Math.round((tasksDone / tasksTotal) * 100) : 0;
  const streakDays = stats?.studyStreakDays ?? 0;
  const streakPercent = Math.min(100, Math.round((streakDays / 7) * 100));
  const daysUntilEuee = getDaysUntilEuee();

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
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: 16, paddingBottom: 36 }}>
      {/* Header */}
      <AnimatedSection index={0}>
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center gap-2">
            <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
              Tinat · ጥናት
            </Text>
            <View
              style={{
                backgroundColor: proActive
                  ? isDark
                    ? '#422006'
                    : '#FEF3C7'
                  : isDark
                    ? '#1E293B'
                    : '#E2E8F0',
              }}
              className="rounded-full px-2.5 py-0.5">
              <Text
                style={{
                  color: proActive
                    ? isDark
                      ? '#FCD34D'
                      : '#92400E'
                    : isDark
                      ? '#CBD5E1'
                      : '#334155',
                }}
                className="font-jakarta-bold text-[10px] uppercase">
                {proActive ? 'Pro' : 'Basic'}
              </Text>
            </View>
          </View>

          <View className="flex-row items-center gap-2">
            <SpringPressable
              accessibilityRole="button"
              accessibilityLabel={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              hitSlop={8}
              onPress={() => void toggleTheme()}
              className="h-9 w-9 items-center justify-center rounded-full border"
              style={[
                CARD_SHADOW,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  shadowColor: colors.shadowColor,
                },
              ]}>
              {isDark ? <Sun size={16} color="#FBBF24" /> : <Moon size={16} color="#0F1E36" />}
            </SpringPressable>

            <SpringPressable
              accessibilityRole="button"
              accessibilityLabel="Settings"
              hitSlop={8}
              onPress={() => router.push('/settings')}
              className="flex-row items-center gap-1.5 rounded-full border px-3.5 py-2"
              style={[
                CARD_SHADOW,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  shadowColor: colors.shadowColor,
                },
              ]}>
              <Settings size={15} color={colors.text} />
              <Text style={{ color: colors.text }} className="font-jakarta-semibold text-xs">
                Settings
              </Text>
            </SpringPressable>
          </View>
        </View>

        <Text
          style={{ textTransform: 'capitalize', color: colors.text }}
          className="mt-2 font-jakarta-bold text-2xl">
          Keep going, {displayName}.
        </Text>
      </AnimatedSection>

      {/* EUEE Countdown Card */}
      <AnimatedSection index={1} className="mt-3">
        <View
          className="flex-row items-center justify-between gap-3 rounded-[18px] border px-4 py-3"
          style={[
            CARD_SHADOW,
            {
              backgroundColor: isDark ? '#172554' : '#EFF6FF',
              borderColor: isDark ? '#1E3A8A' : '#BFDBFE',
              shadowColor: colors.shadowColor,
            },
          ]}>
          <View className="flex-1 flex-row items-center gap-2.5">
            <View
              style={{ backgroundColor: isDark ? '#1E3A8A' : '#DBEAFE' }}
              className="h-10 w-10 items-center justify-center rounded-xl">
              <GraduationCap size={20} color={isDark ? '#FBBF24' : '#1D4ED8'} />
            </View>
            <View className="flex-1">
              <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
                {daysUntilEuee} Days Until EUEE
              </Text>
              <Text style={{ color: colors.textSecondary }} className="font-jakarta text-[11px]">
                Stay consistent · Past exams &amp; timer ready
              </Text>
            </View>
          </View>
          <SpringPressable
            onPress={() => router.push({ pathname: '/(student)/learn', params: { tab: 'euee' } })}
            style={{ backgroundColor: colors.accent }}
            className="rounded-xl px-3 py-2">
            <Text className="font-jakarta-bold text-xs text-white">Practice EUEE →</Text>
          </SpringPressable>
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
            className="rounded-[18px] border p-4"
            style={[
              CARD_SHADOW,
              {
                backgroundColor: isDark ? '#0E2421' : '#ECFDF5',
                borderColor: isDark ? '#145347' : '#A7F3D0',
                shadowColor: colors.shadowColor,
              },
            ]}>
            <View className="flex-row items-center justify-between">
              <View
                style={{ backgroundColor: isDark ? '#134E4A' : '#D1FAE5' }}
                className="h-10 w-10 items-center justify-center rounded-xl">
                <HelpCircle size={20} color={isDark ? '#34D399' : '#059669'} />
              </View>
              <ChevronRight size={16} color={isDark ? '#34D399' : '#059669'} />
            </View>
            <Text style={{ color: colors.text }} className="mt-3 font-jakarta-bold text-sm">
              Practice Quiz
            </Text>
            <Text
              style={{ color: isDark ? '#6EE7B7' : '#065F46' }}
              className="mt-0.5 font-jakarta text-xs">
              Test EUEE &amp; unit mastery
            </Text>
          </SpringPressable>

          <SpringPressable
            containerClassName="flex-1"
            onPress={() => router.push('/(student)/focus')}
            className="rounded-[18px] border p-4"
            style={[
              CARD_SHADOW,
              {
                backgroundColor: isDark ? '#101F3B' : '#EFF6FF',
                borderColor: isDark ? '#1E3A8A' : '#BFDBFE',
                shadowColor: colors.shadowColor,
              },
            ]}>
            <View className="flex-row items-center justify-between">
              <View
                style={{ backgroundColor: isDark ? '#1E3A8A' : '#DBEAFE' }}
                className="h-10 w-10 items-center justify-center rounded-xl">
                <Timer size={20} color={isDark ? '#60A5FA' : '#2563EB'} />
              </View>
              <ChevronRight size={16} color={isDark ? '#60A5FA' : '#2563EB'} />
            </View>
            <Text style={{ color: colors.text }} className="mt-3 font-jakarta-bold text-sm">
              Focus Timer
            </Text>
            <Text
              style={{ color: isDark ? '#93C5FD' : '#1E40AF' }}
              className="mt-0.5 font-jakarta text-xs">
              Deep study &amp; rooms
            </Text>
          </SpringPressable>
        </View>

        <View className="flex-row gap-3">
          <SpringPressable
            containerClassName="flex-1"
            onPress={() => router.push('/(student)/tutor')}
            className="rounded-[18px] border p-4"
            style={[
              CARD_SHADOW,
              {
                backgroundColor: isDark ? '#1E1635' : '#F5F3FF',
                borderColor: isDark ? '#4C1D95' : '#DDD6FE',
                shadowColor: colors.shadowColor,
              },
            ]}>
            <View className="flex-row items-center justify-between">
              <View
                style={{ backgroundColor: isDark ? '#3B0764' : '#EDE9FE' }}
                className="h-10 w-10 items-center justify-center rounded-xl">
                <Sparkles size={20} color={isDark ? '#A78BFA' : '#7C3AED'} />
              </View>
              <ChevronRight size={16} color={isDark ? '#A78BFA' : '#7C3AED'} />
            </View>
            <Text style={{ color: colors.text }} className="mt-3 font-jakarta-bold text-sm">
              Ask AI Tutor
            </Text>
            <Text
              style={{ color: isDark ? '#C4B5FD' : '#5B21B6' }}
              className="mt-0.5 font-jakarta text-xs">
              English &amp; አማርኛ help
            </Text>
          </SpringPressable>

          <SpringPressable
            containerClassName="flex-1"
            onPress={() =>
              router.push({ pathname: '/(student)/workspace', params: { tab: 'flashcards' } })
            }
            className="rounded-[18px] border p-4"
            style={[
              CARD_SHADOW,
              {
                backgroundColor: isDark ? '#261B0D' : '#FFFBEB',
                borderColor: isDark ? '#78350F' : '#FDE68A',
                shadowColor: colors.shadowColor,
              },
            ]}>
            <View className="flex-row items-center justify-between">
              <View
                style={{ backgroundColor: isDark ? '#451A03' : '#FEF3C7' }}
                className="h-10 w-10 items-center justify-center rounded-xl">
                <Layers size={20} color={isDark ? '#FBBF24' : '#D97706'} />
              </View>
              {dueFlashcards > 0 ? (
                <View className="rounded-full bg-[#D97706] px-2 py-0.5">
                  <Text className="font-jakarta-bold text-[10px] text-white">
                    {dueFlashcards} due
                  </Text>
                </View>
              ) : (
                <ChevronRight size={16} color={isDark ? '#FBBF24' : '#D97706'} />
              )}
            </View>
            <Text style={{ color: colors.text }} className="mt-3 font-jakarta-bold text-sm">
              Mistake Bank
            </Text>
            <Text
              style={{ color: isDark ? '#FCD34D' : '#78350F' }}
              className="mt-0.5 font-jakarta text-xs">
              {dueFlashcards > 0 ? `${dueFlashcards} missed Qs to master` : 'Review missed questions'}
            </Text>
          </SpringPressable>
        </View>
      </AnimatedSection>

      {/* Today's study tasks checklist */}
      <AnimatedSection index={3} className="mt-4">
        <SurfaceCard className="p-4">
          <View className="flex-row items-center justify-between">
            <Text style={{ color: colors.text }} className="font-jakarta-bold text-base">
              Today&apos;s study tasks
            </Text>
            <SpringPressable
              onPress={() => router.push('/(student)/workspace')}
              style={{ backgroundColor: colors.accentSoft }}
              className="flex-row items-center gap-1 rounded-full px-2.5 py-1">
              <Text style={{ color: colors.accent }} className="font-jakarta-semibold text-xs">
                Open planner
              </Text>
              <ChevronRight size={14} color={colors.accent} />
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
                    style={{
                      backgroundColor: colors.inputBg,
                      borderColor: colors.border,
                    }}
                    className="min-h-[48px] flex-row items-center gap-3 overflow-hidden rounded-xl border pr-3">
                    <View
                      style={{ backgroundColor: subjMeta?.accent ?? colors.accent }}
                      className="h-full w-1.5"
                    />
                    {task.completed ? (
                      <CheckCircle2 size={20} color="#16A34A" />
                    ) : (
                      <Circle size={20} color={colors.textSecondary} />
                    )}
                    <View className="flex-1 py-2.5">
                      <Text
                        style={{
                          color: task.completed ? colors.textSecondary : colors.text,
                        }}
                        className={`font-jakarta-semibold text-sm ${
                          task.completed ? 'line-through' : ''
                        }`}>
                        {task.title}
                      </Text>
                      <Text style={{ color: colors.textSecondary }} className="font-jakarta text-[11px]">
                        {task.duration_minutes}m
                        {task.subject ? ` · ${formatSubjectLabel(task.subject)}` : ''}
                        {task.source === 'wrong_answer' ? ' · Revision' : ''}
                      </Text>
                    </View>
                    <ChevronRight size={16} color={colors.textSecondary} />
                  </SpringPressable>
                );
              })}
            </View>
          ) : (
            <Text style={{ color: colors.textSecondary }} className="mt-2 font-jakarta text-xs">
              No tasks scheduled for today yet. Add one in your planner or generate a weekly plan.
            </Text>
          )}
        </SurfaceCard>
      </AnimatedSection>

      {/* Live Simultaneous National Mock Exam Banner */}
      {(() => {
        if (!scheduledMock?.starts_at) return null;
        const startsMs = new Date(scheduledMock.starts_at).getTime();
        const limitSec =
          scheduledMock.time_limit_seconds ?? scheduledMock.duration_seconds ?? 1200;
        const endsMs = scheduledMock.ends_at
          ? new Date(scheduledMock.ends_at).getTime()
          : startsMs + limitSec * 1000;

        if (!Number.isFinite(startsMs) || nowMs > endsMs) return null;

        const isUpcoming = nowMs < startsMs;
        const isLobbyOpen = isUpcoming && startsMs - nowMs <= 10 * 60_000;
        const isLiveNow = !isUpcoming && nowMs <= endsMs;

        return (
          <AnimatedSection index={3} className="mt-4">
            <View
              className="rounded-[18px] border border-amber-300 bg-[#0F1E36] p-4"
              style={CARD_SHADOW}>
              <View className="flex-row items-center justify-between gap-2">
                <View className="flex-1 flex-row items-center gap-2.5">
                  <View className="h-10 w-10 items-center justify-center rounded-xl bg-[#D9A441]/20">
                    <Trophy size={20} color="#D9A441" />
                  </View>
                  <View className="flex-1">
                    <Text className="font-jakarta-bold text-[10px] uppercase tracking-wider text-[#D9A441]">
                      {isLiveNow
                        ? 'LIVE NATIONAL MOCK EXAM'
                        : isLobbyOpen
                          ? 'LOBBY OPEN · PRE-LOADING'
                          : 'UPCOMING NATIONAL MOCK EXAM'}
                    </Text>
                    <Text className="mt-0.5 font-jakarta-bold text-sm text-white">
                      {scheduledMock.title}
                    </Text>
                  </View>
                </View>
              </View>

              <Text className="mt-2 font-jakarta-bold text-xs text-amber-200">
                {isUpcoming
                  ? `Live National Mock Exam — Starts in ${formatMockCountdown(startsMs - nowMs)}`
                  : `Live now! Time remaining: ${formatMockCountdown(endsMs - nowMs)}`}
              </Text>

              <View className="mt-3 flex-row gap-2">
                {isUpcoming ? (
                  <SpringPressable
                    containerClassName="flex-1"
                    onPress={() => void handleNotifyMockExam()}
                    disabled={mockNotified}
                    className={`min-h-[40px] flex-row items-center justify-center gap-1.5 rounded-xl px-3 ${
                      mockNotified ? 'bg-emerald-600' : 'bg-[#D9A441]'
                    }`}>
                    {mockNotified ? (
                      <BellRing size={14} color="#FFFFFF" />
                    ) : (
                      <Bell size={14} color="#0F1E36" />
                    )}
                    <Text
                      className={`font-jakarta-bold text-xs ${
                        mockNotified ? 'text-white' : 'text-[#0F1E36]'
                      }`}>
                      {mockNotified ? 'Reminder Set ✓' : 'Notify Me'}
                    </Text>
                  </SpringPressable>
                ) : null}

                {isLobbyOpen || isLiveNow ? (
                  <SpringPressable
                    containerClassName="flex-1"
                    onPress={() =>
                      router.push({
                        pathname: '/(student)/learn',
                        params: { tab: 'quizzes', subtab: 'championship' },
                      })
                    }
                    className="min-h-[40px] flex-row items-center justify-center gap-1.5 rounded-xl bg-[#2563EB] px-3">
                    <Text className="font-jakarta-bold text-xs text-white">
                      {isLiveNow ? 'Join Exam Now →' : 'Open Lobby →'}
                    </Text>
                  </SpringPressable>
                ) : null}
              </View>
            </View>
          </AnimatedSection>
        );
      })()}

      {/* Invite & Earn Banner Card */}
      {appSettings.referralsEnabled ? (
        <AnimatedSection index={4} className="mt-4">
          <SpringPressable
            onPress={() => router.push('/invite')}
            className="flex-row items-center gap-3 rounded-[18px] border p-4"
            style={[
              CARD_SHADOW,
              {
                backgroundColor: isDark ? '#0E2421' : '#ECFDF5',
                borderColor: isDark ? '#145347' : '#A7F3D0',
                shadowColor: colors.shadowColor,
              },
            ]}>
            <View
              style={{ backgroundColor: isDark ? '#134E4A' : '#D1FAE5' }}
              className="h-11 w-11 items-center justify-center rounded-xl">
              <Gift size={22} color={isDark ? '#34D399' : '#059669'} />
            </View>
            <View className="flex-1">
              <View className="flex-row items-center gap-2">
                <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
                  Invite &amp; Earn ({appSettings.referralRewardEtb} ETB)
                </Text>
                {referralBalanceEtb > 0 ? (
                  <View className="rounded-full bg-emerald-600 px-2 py-0.5">
                    <Text className="font-jakarta-bold text-[10px] text-white">
                      {referralBalanceEtb} ETB
                    </Text>
                  </View>
                ) : null}
              </View>
              <Text
                style={{ color: isDark ? '#6EE7B7' : '#064E3B' }}
                className="mt-0.5 font-jakarta text-xs">
                Invite friends to unlock {appSettings.proDurationDays} days of Tinat Pro Free!
              </Text>
            </View>
            <ChevronRight size={18} color={isDark ? '#34D399' : '#059669'} />
          </SpringPressable>
        </AnimatedSection>
      ) : null}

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
                Unlock Tinat Pro · {appSettings.proMonthlyPriceEtb} ETB / month
              </Text>
            </View>
            <View className="mt-2.5 gap-1">
              <Text className="font-jakarta text-xs text-slate-200">
                • Unlimited AI Tutor &amp; AI Quizzes (Free: {appSettings.freeAiTutorDailyLimit} Tutor,{' '}
                {appSettings.freeAiQuizDailyLimit} Quiz / day)
              </Text>
              <Text className="font-jakarta text-xs text-slate-200">
                • PDF to AI Notes &amp; Full Video Tutorials
              </Text>
              <Text className="font-jakarta text-xs text-slate-200">
                • Unlock free with invites or pay with Telebirr / CBE Birr
              </Text>
            </View>
            <SpringPressable
              onPress={() => router.push('/billing')}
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
            className="rounded-[18px] border p-4"
            style={[
              CARD_SHADOW,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                shadowColor: colors.shadowColor,
              },
            ]}>
            <View className="flex-row items-center justify-between">
              <View
                style={{ backgroundColor: isDark ? '#172554' : '#EFF6FF' }}
                className="h-8 w-8 items-center justify-center rounded-lg">
                <Timer size={16} color={colors.accent} />
              </View>
              <ChevronRight size={15} color={colors.textSecondary} />
            </View>
            <Text style={{ color: colors.textSecondary }} className="mt-2.5 font-jakarta-medium text-xs">
              Focus Today
            </Text>
            <Text style={{ color: colors.text }} className="mt-0.5 font-jakarta-bold text-xl">
              {focusMinutes} / {goalMinutes}m
            </Text>
            <View className="mt-2">
              <AnimatedProgressBar percent={progressPct} color={colors.accent} />
            </View>
          </SpringPressable>

          <SpringPressable
            containerClassName="flex-1"
            onPress={() => router.push('/(student)/workspace')}
            className="rounded-[18px] border p-4"
            style={[
              CARD_SHADOW,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                shadowColor: colors.shadowColor,
              },
            ]}>
            <View className="flex-row items-center justify-between">
              <View
                style={{ backgroundColor: isDark ? '#064E3B' : '#ECFDF5' }}
                className="h-8 w-8 items-center justify-center rounded-lg">
                <Target size={16} color={isDark ? '#34D399' : '#059669'} />
              </View>
              <ChevronRight size={15} color={colors.textSecondary} />
            </View>
            <Text style={{ color: colors.textSecondary }} className="mt-2.5 font-jakarta-medium text-xs">
              Today&apos;s Tasks
            </Text>
            <Text style={{ color: colors.text }} className="mt-0.5 font-jakarta-bold text-xl">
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
            className="rounded-[18px] border p-4"
            style={[
              CARD_SHADOW,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                shadowColor: colors.shadowColor,
              },
            ]}>
            <View className="flex-row items-center justify-between">
              <View
                style={{ backgroundColor: isDark ? '#431407' : '#FFF7ED' }}
                className="h-8 w-8 items-center justify-center rounded-lg">
                <Flame size={16} color="#EA580C" />
              </View>
              <ChevronRight size={15} color={colors.textSecondary} />
            </View>
            <Text style={{ color: colors.textSecondary }} className="mt-2.5 font-jakarta-medium text-xs">
              🔥 Study Streak
            </Text>
            <Text style={{ color: colors.text }} className="mt-0.5 font-jakarta-bold text-xl">
              {streakDays} {streakDays === 1 ? 'day' : 'days'}
            </Text>
            <View className="mt-2">
              <AnimatedProgressBar percent={streakPercent} color="#EA580C" />
            </View>
            <Text style={{ color: colors.textSecondary }} className="mt-1 font-jakarta text-[11px]">
              {streakDays > 0 ? 'Keep your daily habit going' : 'Complete a session today'}
            </Text>
          </SpringPressable>

          <SpringPressable
            containerClassName="flex-1"
            onPress={() =>
              router.push({ pathname: '/(student)/workspace', params: { tab: 'flashcards' } })
            }
            className="rounded-[18px] border p-4"
            style={[
              CARD_SHADOW,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                shadowColor: colors.shadowColor,
              },
            ]}>
            <View className="flex-row items-center justify-between">
              <View
                style={{ backgroundColor: isDark ? '#451A03' : '#FFFBEB' }}
                className="h-8 w-8 items-center justify-center rounded-lg">
                <Flame size={16} color="#D9A441" />
              </View>
              <ChevronRight size={15} color={colors.textSecondary} />
            </View>
            <Text style={{ color: colors.textSecondary }} className="mt-2.5 font-jakarta-medium text-xs">
              Tinat Points
            </Text>
            <Text style={{ color: colors.text }} className="mt-0.5 font-jakarta-bold text-xl">
              {profile?.points ?? 0}
            </Text>
            <View className="mt-2">
              <AnimatedProgressBar
                percent={Math.min(100, (profile?.points ?? 0) % 100 || (profile?.points ? 100 : 0))}
                color="#D9A441"
              />
            </View>
            <Text style={{ color: colors.textSecondary }} className="mt-1 font-jakarta text-[11px]">
              {dueFlashcards} cards due
            </Text>
          </SpringPressable>
        </View>
      </AnimatedSection>

      {/* Recent focus history */}
      <AnimatedSection index={6} className="mt-4">
        <SurfaceCard className="p-4">
          <View className="flex-row items-center justify-between">
            <Text style={{ color: colors.text }} className="font-jakarta-bold text-base">
              Recent focus history
            </Text>
            <SpringPressable
              onPress={() => router.push('/(student)/focus')}
              className="flex-row items-center gap-0.5">
              <Text style={{ color: colors.accent }} className="font-jakarta-semibold text-xs">
                Focus
              </Text>
              <ChevronRight size={14} color={colors.accent} />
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
                    style={{ backgroundColor: colors.inputBg }}
                    className="flex-row items-center justify-between rounded-xl px-3 py-2.5">
                    <View className="flex-row items-center gap-2.5">
                      <View
                        style={{ backgroundColor: subjMeta?.badgeBg ?? '#DBEAFE' }}
                        className="h-8 w-8 items-center justify-center rounded-lg">
                        <Timer size={14} color={subjMeta?.accent ?? '#2563EB'} />
                      </View>
                      <View>
                        <Text
                          style={{ color: colors.text }}
                          className="font-jakarta-semibold text-xs capitalize">
                          {item.mode.replace('_', ' ')}
                          {item.subject ? ` · ${formatSubjectLabel(item.subject)}` : ''}
                        </Text>
                        <Text style={{ color: colors.textSecondary }} className="font-jakarta text-[11px]">
                          {new Date(item.started_at).toLocaleDateString()}
                        </Text>
                      </View>
                    </View>
                    <View className="flex-row items-center gap-1">
                      <Text style={{ color: colors.accent }} className="font-jakarta-bold text-xs">
                        {Math.max(1, Math.round(item.actual_seconds / 60))} min
                      </Text>
                      <ChevronRight size={14} color={colors.textSecondary} />
                    </View>
                  </SpringPressable>
                );
              })}
            </View>
          ) : (
            <Text style={{ color: colors.textSecondary }} className="mt-1.5 font-jakarta text-xs">
              Your completed focus sessions will appear here, even offline.
            </Text>
          )}
        </SurfaceCard>
      </AnimatedSection>
    </ScrollView>
  );
}

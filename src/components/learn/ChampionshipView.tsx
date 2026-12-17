import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import {
  Award,
  Bell,
  BellRing,
  Building2,
  CheckCircle2,
  Clock,
  Crown,
  Lock,
  Medal,
  Play,
  RefreshCw,
  RotateCcw,
  Share2,
  Trophy,
  Users,
  WifiOff,
} from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Share, Text, View } from 'react-native';
import {
  AnimatedProgressBar,
  AnimatedSection,
  SpringPressable,
  SurfaceCard,
} from '@/components/ui/AnimatedPrimitives';
import { formatGradeLabel, formatSubjectLabel } from '@/constants/curriculum';
import { CARD_SHADOW } from '@/constants/theme';
import { triggerReferralQualification } from '@/lib/referrals';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';
import { useAppTheme } from '@/providers/ThemeProvider';
import type {
  ChampionshipAttempt,
  ChampionshipQuestion,
  WeeklyChampionship,
} from '@/types/database';
import { formatMathText } from '@/utils/formatMathText';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;
const LATE_ENTRY_GRACE_MS = 5 * 60 * 1000; // 5 minutes grace window
const LOBBY_WINDOW_MS = 10 * 60 * 1000; // 10 minutes pre-exam waiting lobby

interface EnrichedAttempt extends ChampionshipAttempt {
  displayName: string;
  displayGrade: string;
  schoolName: string;
}

interface SchoolRankRow {
  schoolName: string;
  totalPoints: number;
  studentCount: number;
}

interface PendingSubmission {
  championship_id: string;
  user_id: string;
  score: number;
  total_questions: number;
  time_taken_seconds: number;
  school_name: string | null;
}

function formatDurationClock(totalSec: number): string {
  const safe = Math.max(0, totalSec);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/** Deterministic per-user question shuffle so all phones unlock offline with unique order. */
function shuffleQuestionsForUser(
  list: ChampionshipQuestion[],
  seedKey: string
): ChampionshipQuestion[] {
  const copy = [...list];
  let seed = 2166136261;
  for (let i = 0; i < seedKey.length; i += 1) {
    seed ^= seedKey.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  for (let i = copy.length - 1; i > 0; i -= 1) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function ChampionshipView() {
  const { colors, isDark } = useAppTheme();
  const { session, profile, isOnline, notifyLocalChange } = useApp();
  const userId = session?.user?.id;

  const [championship, setChampionship] = useState<WeeklyChampionship | null>(null);
  const [leaderboard, setLeaderboard] = useState<EnrichedAttempt[]>([]);
  const [schoolBoard, setSchoolBoard] = useState<SchoolRankRow[]>([]);
  const [boardTab, setBoardTab] = useState<'students' | 'schools'>('students');
  const [myAttempt, setMyAttempt] = useState<EnrichedAttempt | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [notifySet, setNotifySet] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [pendingUpload, setPendingUpload] = useState<PendingSubmission | null>(null);

  // Active exam / practice replay state
  const [inProgress, setInProgress] = useState(false);
  const [practiceReplayMode, setPracticeReplayMode] = useState(false);
  const [practiceFinished, setPracticeFinished] = useState<{
    correct: number;
    total: number;
  } | null>(null);
  const [sessionQuestions, setSessionQuestions] = useState<ChampionshipQuestion[]>([]);
  const [qIndex, setQIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [remainingSec, setRemainingSec] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const startTimeRef = useRef<number>(0);

  const flushPendingSubmission = useCallback(
    async (champId: string) => {
      if (!isOnline || !isSupabaseConfigured) return;
      const pendingKey = `@tinat_pending_champ_submit_${champId}`;
      const raw = await AsyncStorage.getItem(pendingKey).catch(() => null);
      if (!raw) {
        setPendingUpload(null);
        return;
      }
      try {
        const parsed = JSON.parse(raw) as PendingSubmission;
        setPendingUpload(parsed);
        const { error } = await supabase.from('championship_attempts').insert(parsed);
        if (!error || error.code === '23505') {
          await AsyncStorage.removeItem(pendingKey).catch(() => {});
          setPendingUpload(null);
        }
      } catch {
        // Keep pending for retry
      }
    },
    [isOnline]
  );

  const loadChampionship = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      let normalizedChamp: WeeklyChampionship | null = null;

      if (isSupabaseConfigured && isOnline) {
        const { data: activeRow, error: champErr } = await supabase
          .from('weekly_championships')
          .select('*')
          .eq('is_active', true)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (champErr) {
          setErrorMsg(champErr.message);
        } else if (activeRow) {
          const rawChamp = activeRow as WeeklyChampionship;
          const parsedQuestions: ChampionshipQuestion[] = Array.isArray(rawChamp.questions)
            ? rawChamp.questions
            : [];
          const limitSec =
            rawChamp.time_limit_seconds ??
            rawChamp.duration_seconds ??
            Math.max(300, parsedQuestions.length * 60);
          normalizedChamp = {
            ...rawChamp,
            duration_seconds: limitSec,
            time_limit_seconds: limitSec,
            questions: parsedQuestions,
          };
          await AsyncStorage.setItem(
            `@tinat_mock_exam_cache_${normalizedChamp.id}`,
            JSON.stringify(normalizedChamp)
          ).catch(() => {});
          await AsyncStorage.setItem(
            '@tinat_mock_exam_latest_v1',
            JSON.stringify(normalizedChamp)
          ).catch(() => {});
        }
      }

      if (!normalizedChamp) {
        const cachedLatest = await AsyncStorage.getItem('@tinat_mock_exam_latest_v1').catch(
          () => null
        );
        if (cachedLatest) {
          normalizedChamp = JSON.parse(cachedLatest) as WeeklyChampionship;
        }
      }

      if (!normalizedChamp) {
        setChampionship(null);
        setLeaderboard([]);
        setSchoolBoard([]);
        setMyAttempt(null);
        return;
      }

      setChampionship(normalizedChamp);
      const flagged = await AsyncStorage.getItem(
        `@tinat_mock_exam_notified_${normalizedChamp.id}`
      ).catch(() => null);
      setNotifySet(flagged === 'true');

      await flushPendingSubmission(normalizedChamp.id);

      if (!isOnline || !isSupabaseConfigured) return;

      const { data: attemptRows, error: lbErr } = await supabase
        .from('championship_attempts')
        .select('*')
        .eq('championship_id', normalizedChamp.id)
        .order('score', { ascending: false })
        .order('time_taken_seconds', { ascending: true })
        .limit(50);

      if (lbErr) {
        setErrorMsg(lbErr.message);
        return;
      }

      const rawAttempts = (attemptRows ?? []) as ChampionshipAttempt[];
      const userIds = Array.from(new Set(rawAttempts.map((a) => a.user_id).filter(Boolean)));
      const profileMap = new Map<string, { name: string; grade: string; schoolName: string }>();

      if (userIds.length > 0) {
        const { data: profs } = await supabase
          .from('profiles')
          .select('id, full_name, nickname, grade, school_name')
          .in('id', userIds);

        for (const p of (profs ?? []) as {
          id: string;
          full_name?: string | null;
          nickname?: string | null;
          grade?: string | null;
          school_name?: string | null;
        }[]) {
          profileMap.set(p.id, {
            name: p.full_name || p.nickname || 'Student',
            grade: p.grade ? formatGradeLabel(p.grade) : '',
            schoolName: (p.school_name ?? '').trim(),
          });
        }
      }

      const enriched: EnrichedAttempt[] = rawAttempts.map((a) => {
        const info = profileMap.get(a.user_id);
        return {
          ...a,
          displayName: info?.name || 'Student',
          displayGrade: info?.grade || '',
          schoolName: (a.school_name ?? info?.schoolName ?? '').trim(),
        };
      });

      setLeaderboard(enriched);
      const mine = userId ? enriched.find((a) => a.user_id === userId) ?? null : null;
      setMyAttempt(mine);

      const { data: schoolProfs } = await supabase
        .from('profiles')
        .select('school_name, points')
        .not('school_name', 'is', null)
        .limit(250);

      const schoolAgg = new Map<string, { totalPoints: number; studentCount: number }>();
      for (const sp of (schoolProfs ?? []) as {
        school_name?: string | null;
        points?: number | null;
      }[]) {
        const sName = (sp.school_name ?? '').trim();
        if (!sName) continue;
        const curr = schoolAgg.get(sName) ?? { totalPoints: 0, studentCount: 0 };
        schoolAgg.set(sName, {
          totalPoints: curr.totalPoints + (sp.points ?? 0),
          studentCount: curr.studentCount + 1,
        });
      }
      for (const att of enriched) {
        if (!att.schoolName) continue;
        const curr = schoolAgg.get(att.schoolName) ?? { totalPoints: 0, studentCount: 0 };
        schoolAgg.set(att.schoolName, {
          totalPoints: curr.totalPoints + att.score * 10,
          studentCount: Math.max(1, curr.studentCount),
        });
      }
      const rankedSchools: SchoolRankRow[] = Array.from(schoolAgg.entries())
        .map(([schoolName, data]) => ({
          schoolName,
          totalPoints: data.totalPoints,
          studentCount: data.studentCount,
        }))
        .sort((a, b) => b.totalPoints - a.totalPoints)
        .slice(0, 30);
      setSchoolBoard(rankedSchools);
    } finally {
      setLoading(false);
    }
  }, [flushPendingSubmission, isOnline, userId]);

  useEffect(() => {
    void loadChampionship();
  }, [loadChampionship]);

  // 1-second clock tick for scheduled mock exam windows
  useEffect(() => {
    if (!championship?.starts_at) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [championship?.starts_at]);

  const startsMs = championship?.starts_at ? new Date(championship.starts_at).getTime() : null;
  const limitSec =
    championship?.time_limit_seconds ?? championship?.duration_seconds ?? 1200;
  const endsMs = championship?.ends_at
    ? new Date(championship.ends_at).getTime()
    : startsMs
      ? startsMs + limitSec * 1000
      : null;

  const isScheduled = startsMs !== null && Number.isFinite(startsMs);
  const isBeforeLobby = Boolean(isScheduled && startsMs && nowMs < startsMs - LOBBY_WINDOW_MS);
  const isInLobby = Boolean(
    isScheduled && startsMs && nowMs >= startsMs - LOBBY_WINDOW_MS && nowMs < startsMs
  );
  const isLiveWindow = Boolean(
    isScheduled && startsMs && endsMs && nowMs >= startsMs && nowMs <= endsMs
  );
  const isAfterExam = Boolean(isScheduled && endsMs && nowMs > endsMs);
  const isLateLocked = Boolean(
    isLiveWindow && startsMs && nowMs > startsMs + LATE_ENTRY_GRACE_MS
  );

  const submitChallenge = useCallback(
    async (answersMap: Record<number, number>) => {
      if (!championship || submitting) return;

      const activeList = sessionQuestions.length > 0 ? sessionQuestions : championship.questions;
      let correctCount = 0;
      for (let i = 0; i < activeList.length; i += 1) {
        if (answersMap[i] === activeList[i]?.correct_index) {
          correctCount += 1;
        }
      }

      if (practiceReplayMode) {
        setInProgress(false);
        setPracticeReplayMode(false);
        setPracticeFinished({ correct: correctCount, total: activeList.length });
        return;
      }

      if (!userId || myAttempt) return;
      setSubmitting(true);
      setErrorMsg('');

      const elapsed = Math.max(
        1,
        Math.min(limitSec, Math.round((Date.now() - startTimeRef.current) / 1000))
      );

      const payload: PendingSubmission = {
        championship_id: championship.id,
        user_id: userId,
        score: correctCount,
        total_questions: activeList.length,
        time_taken_seconds: elapsed,
        school_name: profile?.school_name?.trim() || null,
      };

      const pendingKey = `@tinat_pending_champ_submit_${championship.id}`;
      try {
        if (!isOnline || !isSupabaseConfigured) {
          await AsyncStorage.setItem(pendingKey, JSON.stringify(payload));
          setPendingUpload(payload);
          setInProgress(false);
          setErrorMsg(
            'You are offline right now — your score is saved locally and will upload once connected.'
          );
          return;
        }

        const { error: insertErr } = await supabase.from('championship_attempts').insert(payload);
        if (insertErr && insertErr.code !== '23505') {
          await AsyncStorage.setItem(pendingKey, JSON.stringify(payload));
          setPendingUpload(payload);
          setInProgress(false);
          throw new Error(insertErr.message);
        }

        await AsyncStorage.removeItem(pendingKey).catch(() => {});
        setPendingUpload(null);
        setInProgress(false);
        await triggerReferralQualification(userId);
        await notifyLocalChange();
        await loadChampionship();
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Unable to submit — saved locally for retry.'
        );
      } finally {
        setSubmitting(false);
      }
    },
    [
      championship,
      isOnline,
      limitSec,
      loadChampionship,
      myAttempt,
      notifyLocalChange,
      practiceReplayMode,
      profile?.school_name,
      sessionQuestions,
      submitting,
      userId,
    ]
  );

  const handleStartExam = useCallback(
    (asPracticeReplay = false) => {
      if (!championship || championship.questions.length === 0) return;
      if (!asPracticeReplay && (myAttempt || isLateLocked || isBeforeLobby || isInLobby)) return;

      const shuffled = shuffleQuestionsForUser(
        championship.questions,
        `${userId ?? 'anon'}:${championship.id}`
      );
      let durationToGive = limitSec;
      if (!asPracticeReplay && isLiveWindow && endsMs) {
        durationToGive = Math.max(15, Math.min(limitSec, Math.floor((endsMs - Date.now()) / 1000)));
      }

      setPracticeReplayMode(asPracticeReplay);
      setPracticeFinished(null);
      setSessionQuestions(shuffled);
      setAnswers({});
      setQIndex(0);
      setRemainingSec(durationToGive);
      startTimeRef.current = Date.now();
      setInProgress(true);
    },
    [
      championship,
      endsMs,
      isBeforeLobby,
      isInLobby,
      isLateLocked,
      isLiveWindow,
      limitSec,
      myAttempt,
      userId,
    ]
  );

  // Auto-unlock exam cleanly when waiting in lobby and starts_at arrives!
  const wasInLobbyRef = useRef(false);
  useEffect(() => {
    if (isInLobby) {
      wasInLobbyRef.current = true;
    } else if (wasInLobbyRef.current && isLiveWindow && !inProgress && !myAttempt && !isLateLocked) {
      wasInLobbyRef.current = false;
      handleStartExam(false);
    }
  }, [handleStartExam, inProgress, isInLobby, isLateLocked, isLiveWindow, myAttempt]);

  // Countdown tick during active timed challenge
  useEffect(() => {
    if (!inProgress || !championship) return;
    if (remainingSec <= 0) {
      void submitChallenge(answers);
      return;
    }
    const timer = setInterval(() => {
      setRemainingSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [answers, championship, inProgress, remainingSec, submitChallenge]);

  async function handleShareChampionshipScore(scoreNum: number, totalNum: number, rankNum?: number) {
    if (!championship) return;
    const refCode = (profile?.referral_code ?? '').trim();
    const rankLabel = rankNum && rankNum > 0 ? ` (Rank #${rankNum}!)` : '';
    const refLine = refCode ? `\nJoin with my code *${refCode}* and challenge me!` : '';
    const msg =
      `🏆 I just scored ${scoreNum}/${totalNum} in "${championship.title}"${rankLabel} on Tinat Pro! 🇪🇹📚${refLine}`;
    await Share.share({ message: msg, title: 'My Tinat Pro Championship Score' }).catch(
      () => {}
    );
  }

  async function handleNotifyMe() {
    if (!championship || !startsMs) return;
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') {
      const req = await Notifications.requestPermissionsAsync().catch(() => null);
      if (req?.status !== 'granted') return;
    }
    const tenMinBefore = startsMs - LOBBY_WINDOW_MS;
    const fireAt =
      tenMinBefore > Date.now() + 10_000 ? tenMinBefore : Math.max(Date.now() + 10_000, startsMs - 5000);
    await Notifications.scheduleNotificationAsync({
      content: {
        title: `🏆 ${championship.title} starts in 10 minutes!`,
        body: 'The waiting lobby is open. Open Tinat Pro to get ready!',
        sound: true,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(fireAt),
      },
    }).catch(() => {});
    await AsyncStorage.setItem(`@tinat_mock_exam_notified_${championship.id}`, 'true').catch(
      () => {}
    );
    setNotifySet(true);
  }

  if (loading && !championship) {
    return (
      <SurfaceCard className="items-center gap-3 p-6">
        <ActivityIndicator size="large" color={colors.accent} />
        <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
          Loading Weekly Championship...
        </Text>
      </SurfaceCard>
    );
  }

  if (!championship) {
    return (
      <SurfaceCard className="items-center gap-3 p-6">
        <View
          style={{ backgroundColor: isDark ? '#451A03' : '#FEF3C7' }}
          className="h-14 w-14 items-center justify-center rounded-2xl">
          <Crown size={28} color="#D9A441" />
        </View>
        <Text style={{ color: colors.text }} className="text-center font-jakarta-bold text-lg">
          No Active Championship Right Now
        </Text>
        <Text style={{ color: colors.textSecondary }} className="text-center font-jakarta text-xs leading-5">
          The next Weekly Championship will be published soon. Practice with AI Quizzes or EUEE
          meanwhile!
        </Text>
        <SpringPressable
          onPress={() => void loadChampionship()}
          style={{ backgroundColor: colors.accent }}
          className="mt-1 flex-row items-center gap-1.5 rounded-xl px-4 py-2.5">
          <RefreshCw size={14} color="#FFFFFF" />
          <Text className="font-jakarta-bold text-xs text-white">Check Again</Text>
        </SpringPressable>
      </SurfaceCard>
    );
  }

  const activeQuestions =
    sessionQuestions.length > 0 ? sessionQuestions : championship.questions;
  const activeQ = activeQuestions[qIndex];

  // Active Timed Challenge Runner (Works offline once started!)
  if (inProgress && activeQ) {
    const progressPct = Math.round(((qIndex + 1) / Math.max(1, activeQuestions.length)) * 100);
    const chosen = answers[qIndex];
    const isLast = qIndex + 1 >= activeQuestions.length;

    return (
      <View className="gap-4">
        <SurfaceCard className="gap-2.5 p-4">
          <View className="flex-row items-center justify-between">
            <Text className="font-jakarta-bold text-xs uppercase tracking-wider text-amber-500">
              {practiceReplayMode ? 'Practice Replay (Unranked)' : championship.title}
            </Text>
            <View
              style={{
                backgroundColor:
                  remainingSec < 60
                    ? isDark
                      ? '#4C0519'
                      : '#FFE4E6'
                    : colors.accentSoft,
              }}
              className="flex-row items-center gap-1.5 rounded-full px-3 py-1">
              <Clock size={13} color={remainingSec < 60 ? '#DC2626' : colors.accent} />
              <Text
                style={{ color: remainingSec < 60 ? '#EF4444' : colors.accent }}
                className="font-jakarta-bold text-xs">
                {formatDurationClock(remainingSec)}
              </Text>
            </View>
          </View>
          <AnimatedProgressBar percent={progressPct} color="#D9A441" height={6} />
          <View className="flex-row items-center justify-between">
            <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
              Question {qIndex + 1} of {activeQuestions.length} · {Object.keys(answers).length}{' '}
              answered
            </Text>
            {!isOnline ? (
              <View className="flex-row items-center gap-1">
                <WifiOff size={12} color="#D97706" />
                <Text className="font-jakarta-semibold text-[10px] text-amber-500">
                  Offline timer active
                </Text>
              </View>
            ) : null}
          </View>
        </SurfaceCard>

        <SurfaceCard className="gap-3 p-4">
          <Text style={{ color: colors.text }} className="font-jakarta-bold text-base leading-6">
            {formatMathText(activeQ.question)}
          </Text>

          <View className="gap-2">
            {activeQ.options.slice(0, 4).map((opt, idx) => {
              const isSelected = chosen === idx;
              return (
                <SpringPressable
                  key={`${qIndex}_${idx}`}
                  onPress={() => setAnswers((prev) => ({ ...prev, [qIndex]: idx }))}
                  style={{
                    backgroundColor: isSelected ? colors.accentSoft : colors.inputBg,
                    borderColor: isSelected ? colors.accent : colors.border,
                  }}
                  className="flex-row items-center gap-3 rounded-2xl border p-3.5">
                  <View
                    style={{
                      backgroundColor: isSelected ? colors.accent : colors.card,
                      borderColor: isSelected ? colors.accent : colors.border,
                    }}
                    className="h-7 w-7 items-center justify-center rounded-full border">
                    <Text
                      style={{ color: isSelected ? '#FFFFFF' : colors.textSecondary }}
                      className="font-jakarta-bold text-xs">
                      {OPTION_LETTERS[idx]}
                    </Text>
                  </View>
                  <Text style={{ color: colors.text }} className="flex-1 font-jakarta-medium text-sm">
                    {formatMathText(opt)}
                  </Text>
                </SpringPressable>
              );
            })}
          </View>

          <View className="mt-2 flex-row gap-2.5">
            {qIndex > 0 ? (
              <SpringPressable
                onPress={() => setQIndex((p) => p - 1)}
                style={{ backgroundColor: colors.card, borderColor: colors.border }}
                className="min-h-[46px] items-center justify-center rounded-xl border px-4">
                <Text style={{ color: colors.text }} className="font-jakarta-semibold text-xs">
                  Previous
                </Text>
              </SpringPressable>
            ) : null}

            {!isLast ? (
              <SpringPressable
                containerClassName="flex-1"
                onPress={() => setQIndex((p) => p + 1)}
                className="min-h-[46px] items-center justify-center rounded-xl bg-[#2563EB]">
                <Text className="font-jakarta-bold text-sm text-white">Next Question →</Text>
              </SpringPressable>
            ) : (
              <SpringPressable
                containerClassName="flex-1"
                onPress={() => void submitChallenge(answers)}
                disabled={submitting}
                className="min-h-[46px] items-center justify-center rounded-xl bg-[#059669]">
                {submitting ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text className="font-jakarta-bold text-sm text-white">
                    {practiceReplayMode ? 'Finish Practice' : 'Submit Championship'}
                  </Text>
                )}
              </SpringPressable>
            )}
          </View>
        </SurfaceCard>
      </View>
    );
  }

  const myRank = myAttempt ? leaderboard.findIndex((a) => a.user_id === userId) + 1 : 0;
  const totalQ = championship.questions.length;

  return (
    <View className="gap-4">
      {errorMsg ? (
        <View className="gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          <Text className="font-jakarta text-xs text-amber-900">{errorMsg}</Text>
          {pendingUpload && isOnline ? (
            <SpringPressable
              onPress={() => void loadChampionship()}
              className="self-start rounded-lg bg-[#2563EB] px-3 py-1.5">
              <Text className="font-jakarta-bold text-[11px] text-white">Retry Upload Now</Text>
            </SpringPressable>
          ) : null}
        </View>
      ) : null}

      {/* Active Challenge / Live National Mock Exam Card */}
      <AnimatedSection index={0}>
        <View
          className="rounded-[20px] border border-amber-300 bg-[#0F1E36] p-5"
          style={CARD_SHADOW}>
          <View className="flex-row items-start justify-between">
            <View className="flex-1 pr-3">
              <View className="self-start rounded-full bg-[#D9A441]/20 px-2.5 py-0.5">
                <Text className="font-jakarta-bold text-[10px] uppercase text-[#D9A441]">
                  {isScheduled ? 'LIVE NATIONAL MOCK EXAM' : 'FREE WEEKLY CONTEST'}
                </Text>
              </View>
              <Text className="mt-2 font-jakarta-bold text-xl text-white">
                {championship.title}
              </Text>
              <Text className="mt-1 font-jakarta text-xs text-slate-300">
                {championship.subject ? `${formatSubjectLabel(championship.subject)} · ` : ''}
                {totalQ} Questions · {Math.round(limitSec / 60)} min · 1 Attempt Only
              </Text>
            </View>
            <View className="h-12 w-12 items-center justify-center rounded-2xl bg-[#D9A441]/20">
              <Trophy size={24} color="#D9A441" />
            </View>
          </View>

          {myAttempt ? (
            <View className="mt-4 gap-2.5">
              <View className="flex-row items-center justify-between rounded-xl bg-white/10 px-4 py-3">
                <View className="flex-row items-center gap-2">
                  <CheckCircle2 size={18} color="#34D399" />
                  <View>
                    <Text className="font-jakarta-bold text-xs text-white">
                      Completed · Rank #{myRank > 0 ? myRank : '—'}
                    </Text>
                    <Text className="font-jakarta text-[11px] text-slate-300">
                      Score: {myAttempt.score}/{myAttempt.total_questions ?? totalQ} · Time:{' '}
                      {formatDurationClock(myAttempt.time_taken_seconds)}
                    </Text>
                  </View>
                </View>
                <SpringPressable
                  onPress={() => void loadChampionship()}
                  className="rounded-lg bg-white/15 px-3 py-1.5">
                  <Text className="font-jakarta-semibold text-[11px] text-white">Refresh</Text>
                </SpringPressable>
              </View>
              <SpringPressable
                onPress={() =>
                  void handleShareChampionshipScore(
                    myAttempt.score,
                    myAttempt.total_questions ?? totalQ,
                    myRank
                  )
                }
                className="min-h-[42px] flex-row items-center justify-center gap-2 rounded-xl bg-[#D9A441]">
                <Share2 size={15} color="#0F1E36" />
                <Text className="font-jakarta-bold text-xs text-[#0F1E36]">
                  Share My Score
                </Text>
              </SpringPressable>
            </View>
          ) : isBeforeLobby && startsMs ? (
            <View className="mt-4 gap-2.5 rounded-xl bg-white/10 p-3.5">
              <Text className="font-jakarta-bold text-xs text-amber-200">
                Starts in {formatDurationClock(Math.floor((startsMs - nowMs) / 1000))}
              </Text>
              <Text className="font-jakarta text-[11px] text-slate-300">
                Waiting lobby opens 10 minutes before start. Exam questions pre-load automatically!
              </Text>
              <SpringPressable
                onPress={() => void handleNotifyMe()}
                disabled={notifySet}
                className={`min-h-[42px] flex-row items-center justify-center gap-1.5 rounded-xl ${
                  notifySet ? 'bg-emerald-600' : 'bg-[#D9A441]'
                }`}>
                {notifySet ? (
                  <BellRing size={15} color="#FFFFFF" />
                ) : (
                  <Bell size={15} color="#0F1E36" />
                )}
                <Text
                  className={`font-jakarta-bold text-xs ${
                    notifySet ? 'text-white' : 'text-[#0F1E36]'
                  }`}>
                  {notifySet ? 'Reminder Set ✓' : 'Notify Me (10m Before)'}
                </Text>
              </SpringPressable>
            </View>
          ) : isInLobby && startsMs ? (
            <View className="mt-4 gap-2 rounded-xl border border-emerald-400/50 bg-emerald-500/15 p-3.5">
              <Text className="font-jakarta-bold text-sm text-emerald-300">
                Waiting Lobby Open · Unlocks in{' '}
                {formatDurationClock(Math.floor((startsMs - nowMs) / 1000))}
              </Text>
              <Text className="font-jakarta text-xs text-slate-200">
                Exam questions pre-loaded offline ✓ Stay on this screen—the exam begins
                automatically at start time with zero network drop risk.
              </Text>
            </View>
          ) : isLateLocked && endsMs ? (
            <View className="mt-4 gap-2 rounded-xl border border-rose-400/40 bg-rose-500/15 p-3.5">
              <View className="flex-row items-center gap-2">
                <Lock size={15} color="#FCA5A5" />
                <Text className="font-jakarta-bold text-xs text-rose-200">
                  Live Entry Locked (5-Minute Grace Window Passed)
                </Text>
              </View>
              <Text className="font-jakarta text-xs text-slate-200">
                Results &amp; Practice Replay unlock in{' '}
                {formatDurationClock(Math.floor((endsMs - nowMs) / 1000))}.
              </Text>
            </View>
          ) : isAfterExam ? (
            <View className="mt-4 gap-2.5">
              <View className="rounded-xl bg-white/10 px-3.5 py-2.5">
                <Text className="font-jakarta-semibold text-xs text-amber-200">
                  Official Exam Ended · Final Results Below
                </Text>
              </View>
              <SpringPressable
                onPress={() => handleStartExam(true)}
                disabled={totalQ === 0}
                className="min-h-[46px] flex-row items-center justify-center gap-2 rounded-xl bg-[#2563EB]">
                <RotateCcw size={16} color="#FFFFFF" />
                <Text className="font-jakarta-bold text-sm text-white">
                  Practice Replay (Unranked)
                </Text>
              </SpringPressable>
            </View>
          ) : (
            <SpringPressable
              onPress={() => handleStartExam(false)}
              disabled={totalQ === 0}
              className="mt-4 min-h-[48px] flex-row items-center justify-center gap-2 rounded-xl bg-[#D9A441]">
              <Play size={16} color="#0F1E36" fill="#0F1E36" />
              <Text className="font-jakarta-bold text-sm text-[#0F1E36]">
                {isLiveWindow ? 'Join Live National Exam Now' : 'Start Timed Championship'}
              </Text>
            </SpringPressable>
          )}

          {practiceFinished ? (
            <View className="mt-3 gap-2 rounded-xl border border-blue-300/40 bg-blue-500/20 px-3.5 py-2.5">
              <Text className="font-jakarta-bold text-xs text-white">
                Practice Replay Complete: {practiceFinished.correct}/{practiceFinished.total}{' '}
                correct
              </Text>
              <SpringPressable
                onPress={() =>
                  void handleShareChampionshipScore(
                    practiceFinished.correct,
                    practiceFinished.total
                  )
                }
                className="min-h-[36px] flex-row items-center justify-center gap-1.5 rounded-lg bg-[#D9A441]">
                <Share2 size={13} color="#0F1E36" />
                <Text className="font-jakarta-bold text-xs text-[#0F1E36]">
                  Share My Score
                </Text>
              </SpringPressable>
            </View>
          ) : null}
        </View>
      </AnimatedSection>

      {/* Live Weekly Leaderboard (Students | Schools) */}
      {!isLiveWindow || myAttempt || isAfterExam || !isScheduled ? (
        <AnimatedSection index={1}>
          <SurfaceCard className="gap-3 p-4">
            <View className="flex-row items-center justify-between">
              <View className="flex-row items-center gap-2">
                <Award size={18} color="#D9A441" />
                <Text style={{ color: colors.text }} className="font-jakarta-bold text-base">
                  Weekly Leaderboard
                </Text>
              </View>
              <SpringPressable onPress={() => void loadChampionship()} className="p-1.5">
                <RefreshCw size={15} color={loading ? colors.accent : colors.textSecondary} />
              </SpringPressable>
            </View>

            <View style={{ backgroundColor: colors.inputBg }} className="flex-row gap-2 rounded-xl p-1">
              <SpringPressable
                containerClassName="flex-1"
                onPress={() => setBoardTab('students')}
                style={{ backgroundColor: boardTab === 'students' ? colors.card : 'transparent' }}
                className="flex-row items-center justify-center gap-1.5 rounded-lg py-2">
                <Users size={13} color={boardTab === 'students' ? colors.accent : colors.textSecondary} />
                <Text
                  style={{ color: boardTab === 'students' ? colors.text : colors.textSecondary }}
                  className="font-jakarta-bold text-xs">
                  Students
                </Text>
              </SpringPressable>
              <SpringPressable
                containerClassName="flex-1"
                onPress={() => setBoardTab('schools')}
                style={{ backgroundColor: boardTab === 'schools' ? colors.card : 'transparent' }}
                className="flex-row items-center justify-center gap-1.5 rounded-lg py-2">
                <Building2 size={13} color={boardTab === 'schools' ? colors.accent : colors.textSecondary} />
                <Text
                  style={{ color: boardTab === 'schools' ? colors.text : colors.textSecondary }}
                  className="font-jakarta-bold text-xs">
                  Schools
                </Text>
              </SpringPressable>
            </View>

            {boardTab === 'schools' ? (
              schoolBoard.length > 0 ? (
                <View className="gap-2">
                  {schoolBoard.map((sc, idx) => {
                    const rank = idx + 1;
                    const isMySchool =
                      Boolean(profile?.school_name) &&
                      sc.schoolName.toLowerCase() === profile?.school_name?.trim().toLowerCase();
                    return (
                      <View
                        key={sc.schoolName}
                        style={{
                          backgroundColor: isMySchool
                            ? colors.accentSoft
                            : rank <= 3
                              ? isDark
                                ? '#261B0D'
                                : 'rgba(254, 243, 199, 0.35)'
                              : colors.inputBg,
                          borderColor: isMySchool
                            ? colors.accent
                            : rank <= 3
                              ? isDark
                                ? '#78350F'
                                : '#FDE68A'
                              : colors.border,
                        }}
                        className="flex-row items-center gap-3 rounded-xl border px-3 py-2.5">
                        <View
                          style={{
                            backgroundColor:
                              rank <= 3 ? (isDark ? '#451A03' : '#FEF3C7') : colors.card,
                            borderColor:
                              rank <= 3 ? (isDark ? '#B45309' : '#FCD34D') : colors.border,
                          }}
                          className="h-8 w-8 items-center justify-center rounded-full border">
                          <Text style={{ color: colors.text }} className="font-jakarta-bold text-xs">
                            #{rank}
                          </Text>
                        </View>
                        <View className="flex-1">
                          <Text style={{ color: colors.text }} className="font-jakarta-bold text-xs">
                            {sc.schoolName} {isMySchool ? '(Your School)' : ''}
                          </Text>
                          <Text style={{ color: colors.textSecondary }} className="font-jakarta text-[10px]">
                            {sc.studentCount} {sc.studentCount === 1 ? 'student' : 'students'}
                          </Text>
                        </View>
                        <Text style={{ color: colors.accent }} className="font-jakarta-bold text-sm">
                          {sc.totalPoints} pts
                        </Text>
                      </View>
                    );
                  })}
                </View>
              ) : (
                <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
                  Add your School Name in Profile &amp; Settings to put your school on the board!
                </Text>
              )
            ) : leaderboard.length > 0 ? (
              <View className="gap-2">
                {leaderboard.map((row, idx) => {
                  const rank = idx + 1;
                  const isMe = row.user_id === userId;
                  const badgeBg =
                    rank === 1
                      ? isDark
                        ? '#451A03'
                        : '#FEF3C7'
                      : rank === 2
                        ? isDark
                          ? '#334155'
                          : '#E2E8F0'
                        : rank === 3
                          ? isDark
                            ? '#431407'
                            : '#FFEDD5'
                          : colors.card;

                  return (
                    <View
                      key={row.id}
                      style={{
                        backgroundColor: isMe
                          ? colors.accentSoft
                          : rank <= 3
                            ? isDark
                              ? '#261B0D'
                              : 'rgba(254, 243, 199, 0.35)'
                            : colors.inputBg,
                        borderColor: isMe
                          ? colors.accent
                          : rank <= 3
                            ? isDark
                              ? '#78350F'
                              : '#FDE68A'
                            : colors.border,
                      }}
                      className="flex-row items-center gap-3 rounded-xl border px-3 py-2.5">
                      <View
                        style={{ backgroundColor: badgeBg, borderColor: colors.border }}
                        className="h-8 w-8 items-center justify-center rounded-full border">
                        {rank <= 3 ? (
                          <Medal
                            size={15}
                            color={rank === 1 ? '#F59E0B' : rank === 2 ? '#94A3B8' : '#EA580C'}
                          />
                        ) : (
                          <Text style={{ color: colors.textSecondary }} className="font-jakarta-bold text-xs">
                            #{rank}
                          </Text>
                        )}
                      </View>

                      <View className="flex-1">
                        <Text
                          style={{ textTransform: 'capitalize', color: colors.text }}
                          className="font-jakarta-bold text-xs">
                          {row.displayName} {isMe ? '(You)' : ''}
                        </Text>
                        <Text style={{ color: colors.textSecondary }} className="font-jakarta text-[10px]">
                          {rank <= 3
                            ? rank === 1
                              ? '🥇 Gold Champion'
                              : rank === 2
                                ? '🥈 Silver'
                                : '🥉 Bronze'
                            : `#${rank}`}
                          {row.displayGrade ? ` · ${row.displayGrade}` : ''}
                          {row.schoolName ? ` · ${row.schoolName}` : ''}
                        </Text>
                      </View>

                      <View className="items-end">
                        <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
                          {row.score}/{row.total_questions ?? totalQ}
                        </Text>
                        <Text style={{ color: colors.textSecondary }} className="font-jakarta text-[10px]">
                          {formatDurationClock(row.time_taken_seconds)}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : (
              <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
                No submissions yet — be the first champion on this week&apos;s board!
              </Text>
            )}
          </SurfaceCard>
        </AnimatedSection>
      ) : null}
    </View>
  );
}

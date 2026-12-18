import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import {
  BookOpenCheck,
  CheckCircle2,
  Crown,
  Download,
  GraduationCap,
  HelpCircle,
  Lock,
  MessageSquarePlus,
  Pause,
  Play,
  RotateCcw,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Timer,
  Trophy,
  XCircle,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, Share, Text, TextInput, View } from 'react-native';
import { ChampionshipView } from '@/components/learn/ChampionshipView';
import {
  AnimatedProgressBar,
  SpringPressable,
  SurfaceCard,
} from '@/components/ui/AnimatedPrimitives';
import { ProUnlockModal } from '@/components/ui/ProUnlockModal';
import {
  formatGradeLabel,
  formatSubjectLabel,
  getSubjectMeta,
  normalizeGradeValue,
  normalizeStreamValue,
  SUBJECTS,
} from '@/constants/curriculum';
import { isProfilePro } from '@/lib/app-settings';
import { invokeEdgeFunction } from '@/lib/edge-functions';
import { triggerReferralQualification } from '@/lib/referrals';
import {
  listPracticeQuestions,
  recordPracticeAttempt,
  recordTopicMastery,
  saveMistakeToBank,
} from '@/lib/student-repo';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import {
  canUseDailyFeature,
  getDailyUsageCounts,
  recordDailyFeatureUse,
} from '@/lib/usage-limits';
import { useApp } from '@/providers/AppProvider';
import { useAppTheme } from '@/providers/ThemeProvider';
import type { PracticeQuestion } from '@/types/database';
import { formatMathText } from '@/utils/formatMathText';

type QuestionItem = Omit<PracticeQuestion, 'review_status' | 'deleted_at'>;

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E'] as const;
const CHAPTER_OPTIONS = [
  'All-in-One',
  'Chapter 1',
  'Chapter 2',
  'Chapter 3',
  'Chapter 4',
  'Chapter 5',
  'Chapter 6',
  'Chapter 7',
  'Chapter 8',
  'Chapter 9',
  'Chapter 10',
] as const;
const EUEE_YEARS = [2014, 2015, 2016, 2017, 2018] as const;
const FREE_EUEE_SAMPLE_YEAR = 2014;
const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
const QUESTION_COUNTS = [5, 10, 15, 20] as const;
const SECONDS_PER_EUEE_QUESTION = 90; // 1.5 minutes per question
const FREE_EUEE_SAMPLE_LIMIT = 10;
const EUEE_OFFLINE_PACKS_KEY = '@tinat_euee_offline_packs_v1';

interface RawQuizPayload {
  questions?: {
    question?: string;
    options?: string[];
    correct_index?: number;
    explanation?: string;
  }[];
  reply?: string;
}

function parseAiQuizResponse(
  res: RawQuizPayload,
  subjectId: string,
  gradeId: string,
  topicLabel: string
): QuestionItem[] {
  let rawList = res.questions;
  if ((!rawList || rawList.length === 0) && res.reply) {
    const jsonMatch = res.reply.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]) as { questions?: RawQuizPayload['questions'] };
      rawList = parsed.questions;
    }
  }

  const now = new Date().toISOString();
  return (rawList ?? [])
    .filter(
      (q) =>
        typeof q.question === 'string' &&
        Array.isArray(q.options) &&
        q.options.length >= 2 &&
        typeof q.correct_index === 'number'
    )
    .map((q, idx) => ({
      id: `ai_${Date.now()}_${idx}`,
      subject: subjectId === 'all' ? 'mathematics' : subjectId,
      grade: (gradeId === 'all' ? '12' : gradeId) as PracticeQuestion['grade'],
      topic: topicLabel,
      chapter: topicLabel,
      exam_year: null,
      question: q.question!.trim(),
      options: q.options!.slice(0, 4).map((o) => String(o).trim()),
      correct_index: Math.max(0, Math.min(3, q.correct_index!)),
      explanation: (q.explanation ?? '').trim() || 'Review the core concept for this topic.',
      is_exam_question: gradeId === 'exam_prep',
      updated_at: now,
    }));
}

function formatClock(totalSec: number): string {
  const safe = Math.max(0, totalSec);
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function PracticeTab({
  mode,
  subject,
  grade,
  resumeIndex,
  initialSubTab,
}: {
  mode: 'quiz' | 'euee';
  subject: string;
  grade: string;
  resumeIndex?: number;
  initialSubTab?: 'ai' | 'championship';
}) {
  const router = useRouter();
  const { colors, isDark } = useAppTheme();
  const { session, profile, appSettings, aiLanguage, isOnline, dataVersion, notifyLocalChange } =
    useApp();
  const userId = session?.user?.id;
  const proActive = isProfilePro(profile);
  const isEueeMode = mode === 'euee';
  const [quizLimitReached, setQuizLimitReached] = useState(false);
  const [dailyQuizzesUsed, setDailyQuizzesUsed] = useState(0);

  // Quizzes top toggle: AI Quiz vs Weekly Championship
  const [quizSubTab, setQuizSubTab] = useState<'ai' | 'championship'>(
    initialSubTab === 'championship' ? 'championship' : 'ai'
  );

  useEffect(() => {
    if (initialSubTab === 'championship' || initialSubTab === 'ai') {
      setQuizSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  // AI Quiz Generator state (Grades 9-12)
  const resolvedInitialQuizGrade = (() => {
    const fromProp = normalizeGradeValue(grade);
    if (fromProp && fromProp !== 'exam_prep') return fromProp;
    const fromProfile = normalizeGradeValue(profile?.grade);
    if (fromProfile && fromProfile !== 'exam_prep') return fromProfile;
    return '12';
  })();
  const userPickedQuizGradeRef = useRef(false);
  const [quizGrade, setQuizGrade] = useState<string>(resolvedInitialQuizGrade);
  const [quizSubject, setQuizSubject] = useState<string>(
    subject !== 'all' ? subject : 'mathematics'
  );
  const [chapterChoice, setChapterChoice] = useState<string>('Chapter 1');
  const [customTopic, setCustomTopic] = useState<string>('');
  const [difficulty, setDifficulty] = useState<(typeof DIFFICULTIES)[number]>('medium');
  const [questionCount, setQuestionCount] = useState<number>(5);
  const [customCountMode, setCustomCountMode] = useState(false);
  const [customCountText, setCustomCountText] = useState('12');
  const [showGenerator, setShowGenerator] = useState<boolean>(true);
  const [generating, setGenerating] = useState<boolean>(false);
  const [genError, setGenError] = useState<string>('');

  // EUEE 2-step selector state (Subject + Year only)
  const studentStream = normalizeStreamValue(profile?.stream, '12');
  const eueeSubjects = useMemo(() => {
    const order =
      studentStream === 'social'
        ? [
            'aptitude',
            'english',
            'mathematics',
            'history',
            'geography',
            'economics',
            'physics',
            'chemistry',
            'biology',
          ]
        : [
            'aptitude',
            'mathematics',
            'physics',
            'chemistry',
            'biology',
            'english',
            'history',
            'geography',
            'economics',
          ];
    return order
      .map((id) => SUBJECTS.find((s) => s.id === id))
      .filter((s): s is (typeof SUBJECTS)[number] => Boolean(s));
  }, [studentStream]);

  const [eueeSubject, setEueeSubject] = useState<string>(
    subject !== 'all' ? subject : eueeSubjects[0]?.id ?? 'aptitude'
  );
  const [eueeYearFilter, setEueeYearFilter] = useState<number | 'all'>(FREE_EUEE_SAMPLE_YEAR);
  const [availableYears, setAvailableYears] = useState<number[]>([...EUEE_YEARS]);
  const [totalEueeFound, setTotalEueeFound] = useState(0);
  const [fullEueeList, setFullEueeList] = useState<QuestionItem[]>([]);
  const [savedOfflinePacks, setSavedOfflinePacks] = useState<Record<string, QuestionItem[]>>({});
  const [savingPack, setSavingPack] = useState(false);
  const [eueeLoading, setEueeLoading] = useState<boolean>(false);
  const [unlockReason, setUnlockReason] = useState<string | null>(null);

  // EUEE Real Exam Countdown Timer state
  const [examStarted, setExamStarted] = useState(false);
  const [examSubmitted, setExamSubmitted] = useState(false);
  const [examPaused, setExamPaused] = useState(false);
  const [examRemainingSec, setExamRemainingSec] = useState(0);

  // Shared Active Quiz Runner state
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [score, setScore] = useState({ correct: 0, total: 0 });
  const [deepExplanation, setDeepExplanation] = useState<string>('');
  const [deepBusy, setDeepBusy] = useState<boolean>(false);

  useEffect(() => {
    void getDailyUsageCounts(userId).then((c) => setDailyQuizzesUsed(c.ai_quiz));
  }, [userId]);

  useEffect(() => {
    if (userPickedQuizGradeRef.current) return;
    const fromProp = normalizeGradeValue(grade);
    const fromProfile = normalizeGradeValue(profile?.grade);
    const next =
      fromProp && fromProp !== 'exam_prep'
        ? fromProp
        : fromProfile && fromProfile !== 'exam_prep'
          ? fromProfile
          : '12';
    setQuizGrade(next);
  }, [grade, profile?.grade]);

  useEffect(() => {
    if (subject !== 'all') {
      setQuizSubject(subject);
      setEueeSubject(subject);
    }
  }, [subject]);

  const eueePackKey = `${eueeSubject}:year:${eueeYearFilter}`;

  const loadEueeQuestions = useCallback(async () => {
    if (!isEueeMode) return;
    setEueeLoading(true);
    setGenError('');
    try {
      let offlinePacks: Record<string, QuestionItem[]> = {};
      try {
        const rawPacks = await AsyncStorage.getItem(EUEE_OFFLINE_PACKS_KEY);
        if (rawPacks) {
          offlinePacks = JSON.parse(rawPacks) as Record<string, QuestionItem[]>;
        }
      } catch {
        offlinePacks = {};
      }
      setSavedOfflinePacks(offlinePacks);

      let remoteItems: QuestionItem[] = [];

      if (isOnline && isSupabaseConfigured) {
        const [pqRes, eqRes] = await Promise.all([
          supabase
            .from('practice_questions')
            .select('*')
            .eq('subject', eueeSubject)
            .or('grade.eq.exam_prep,is_exam_question.eq.true')
            .is('deleted_at', null)
            .limit(150),
          supabase
            .from('euee_questions')
            .select('*')
            .eq('subject', eueeSubject)
            .is('deleted_at', null)
            .limit(150),
        ]);

        const combinedRaw = [
          ...((pqRes.data ?? []) as PracticeQuestion[]),
          ...((!eqRes.error && eqRes.data ? eqRes.data : []) as PracticeQuestion[]),
        ];

        const deduped = new Map<string, QuestionItem>();
        for (const item of combinedRaw) {
          deduped.set(item.id, {
            id: item.id,
            subject: item.subject,
            grade: item.grade ?? 'exam_prep',
            topic: item.topic ?? (item.chapter || 'EUEE Exam'),
            chapter: item.chapter ?? null,
            exam_year: item.exam_year ?? null,
            question: item.question,
            options: Array.isArray(item.options) ? item.options : [],
            correct_index: item.correct_index,
            explanation: item.explanation ?? '',
            is_exam_question: true,
            updated_at: item.updated_at ?? new Date().toISOString(),
          });
        }
        remoteItems = Array.from(deduped.values());
      }

      const cached = await listPracticeQuestions({ subject: eueeSubject });
      const mergedMap = new Map<string, QuestionItem>();
      for (const c of cached) {
        if (c.grade === 'exam_prep' || c.is_exam_question) {
          mergedMap.set(c.id, c);
        }
      }
      for (const packItem of offlinePacks[eueePackKey] ?? []) {
        mergedMap.set(packItem.id, packItem);
      }
      for (const r of remoteItems) {
        mergedMap.set(r.id, r);
      }

      const allSubjectEuee = Array.from(mergedMap.values());
      const discoveredYears = new Set<number>(EUEE_YEARS);
      for (const q of allSubjectEuee) {
        if (typeof q.exam_year === 'number' && q.exam_year > 1900) {
          discoveredYears.add(q.exam_year);
        }
      }
      setAvailableYears(Array.from(discoveredYears).sort((a, b) => a - b));

      const filtered = allSubjectEuee.filter((q) => {
        if (eueeYearFilter === 'all') return true;
        return q.exam_year === eueeYearFilter;
      });

      setTotalEueeFound(filtered.length);
      setFullEueeList(filtered);
      const visibleList =
        proActive || eueeYearFilter === FREE_EUEE_SAMPLE_YEAR
          ? filtered
          : filtered.slice(0, FREE_EUEE_SAMPLE_LIMIT);

      setQuestions(visibleList);
      const safeStart =
        typeof resumeIndex === 'number' && resumeIndex >= 0 && resumeIndex < visibleList.length
          ? resumeIndex
          : 0;
      setIndex(safeStart);
      setSelected(null);
      setDeepExplanation('');
      setExamStarted(false);
      setExamSubmitted(false);
      setExamPaused(false);
      setExamRemainingSec(visibleList.length * SECONDS_PER_EUEE_QUESTION);
    } finally {
      setEueeLoading(false);
    }
  }, [
    eueePackKey,
    eueeSubject,
    eueeYearFilter,
    isEueeMode,
    isOnline,
    proActive,
    resumeIndex,
  ]);

  useEffect(() => {
    if (isEueeMode) {
      void loadEueeQuestions();
    } else {
      setShowGenerator(true);
      setQuestions([]);
      setSelected(null);
      setDeepExplanation('');
      setExamStarted(false);
      setExamSubmitted(false);
    }
  }, [isEueeMode, loadEueeQuestions, dataVersion]);

  // Live Countdown Timer for EUEE Exam Sessions
  useEffect(() => {
    if (!isEueeMode || !examStarted || examSubmitted || examPaused) return;
    if (examRemainingSec <= 0) {
      setExamSubmitted(true);
      return;
    }
    const id = setInterval(() => {
      setExamRemainingSec((prev) => {
        if (prev <= 1) {
          setExamSubmitted(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [isEueeMode, examStarted, examSubmitted, examPaused, examRemainingSec]);

  async function handleGenerateAiQuiz(append = false, eueeFallback = false) {
    if (!isOnline) {
      setQuizLimitReached(false);
      setGenError('Connect to the internet to generate AI practice questions.');
      return;
    }

    if (!eueeFallback) {
      const quota = await canUseDailyFeature(
        userId,
        'ai_quiz',
        appSettings.freeAiQuizDailyLimit,
        proActive
      );
      if (!quota.allowed) {
        setQuizLimitReached(true);
        setGenError(
          `You reached today's Free limit (${appSettings.freeAiQuizDailyLimit} AI Quiz/day). Invite friends for Free Pro or upgrade with Telebirr!`
        );
        return;
      }
    }

    const activeSubject = eueeFallback ? eueeSubject : quizSubject;
    const activeGrade = eueeFallback ? '12' : quizGrade;
    const activeCount = eueeFallback ? 5 : questionCount;
    const activeTopic = (
      eueeFallback
        ? eueeYearFilter === 'all'
          ? 'Mixed Grade 12 EUEE National Exam topics'
          : `Ethiopian EUEE ${eueeYearFilter} E.C. style exam questions`
        : customTopic.trim() || chapterChoice
    ).slice(0, 120);

    // Always supply a safe, bounded non-empty prompt (< 3500 chars)
    const fallbackPrompt =
      `Generate ${activeCount} multiple-choice questions for Grade ${activeGrade} ${formatSubjectLabel(activeSubject)} on "${activeTopic}" in ${aiLanguage === 'am' ? 'Amharic' : 'English'} as strict JSON {"questions":[{"question":"...","options":["...","...","...","..."],"correct_index":0,"explanation":"..."}]}. NEVER output LaTeX syntax or dollar signs ($, \\frac, \\lim, \\cdot); write all math/physics/chemistry expressions in clean readable Unicode text.`
        .trim()
        .slice(0, 3500);

    setGenerating(true);
    setGenError('');
    setQuizLimitReached(false);
    try {
      const res = await invokeEdgeFunction<RawQuizPayload>('ai-tutor', {
        mode: 'generate_quiz',
        prompt: fallbackPrompt,
        grade: activeGrade,
        subject: activeSubject,
        chapter: activeTopic,
        topic: activeTopic,
        difficulty: eueeFallback ? 'hard' : difficulty,
        count: activeCount,
        language: aiLanguage,
      });

      const generated = parseAiQuizResponse(
        res,
        activeSubject,
        eueeFallback ? 'exam_prep' : quizGrade,
        activeTopic
      );

      if (generated.length === 0) {
        throw new Error('AI returned no valid multiple-choice questions. Tap to try again.');
      }

      if (!eueeFallback && !proActive) {
        const nextCounts = await recordDailyFeatureUse(userId, 'ai_quiz');
        setDailyQuizzesUsed(nextCounts.ai_quiz);
      }

      if (append) {
        setQuestions((prev) => {
          const next = [...prev, ...generated];
          setIndex(prev.length);
          if (eueeFallback) {
            setExamRemainingSec((r) => r + generated.length * SECONDS_PER_EUEE_QUESTION);
          }
          return next;
        });
      } else {
        setQuestions(generated);
        setIndex(0);
        setScore({ correct: 0, total: 0 });
        if (eueeFallback) {
          setExamStarted(true);
          setExamSubmitted(false);
          setExamPaused(false);
          setExamRemainingSec(generated.length * SECONDS_PER_EUEE_QUESTION);
        }
      }
      setSelected(null);
      setDeepExplanation('');
      setShowGenerator(false);
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Could not generate quiz questions.');
    } finally {
      setGenerating(false);
    }
  }

  async function handleAnswer(optionIdx: number) {
    const current = questions[index];
    if (!current || selected !== null || examSubmitted) return;
    setSelected(optionIdx);
    setDeepExplanation('');
    const isCorrect = optionIdx === current.correct_index;
    setScore((prev) => ({
      correct: prev.correct + (isCorrect ? 1 : 0),
      total: prev.total + 1,
    }));

    if (userId) {
      await Promise.all([
        recordPracticeAttempt({
          userId,
          questionId: current.id,
          subject: current.subject,
          topic: current.topic,
          selectedIndex: optionIdx,
          isCorrect,
        }),
        recordTopicMastery({
          userId,
          subject: current.subject,
          topic: current.topic || current.chapter || formatSubjectLabel(current.subject),
          isCorrect,
        }),
        !isCorrect
          ? saveMistakeToBank({
              userId,
              subject: current.subject,
              question: current.question,
              options: current.options,
              correctIndex: current.correct_index,
              userWrongIndex: optionIdx,
              explanation: current.explanation,
            })
          : Promise.resolve(),
      ]);

      void triggerReferralQualification(userId);
      await notifyLocalChange();
    }
  }

  async function handleSaveEueeOfflinePack() {
    if (!proActive || fullEueeList.length === 0 || savingPack) return;
    setSavingPack(true);
    try {
      const nextPacks = { ...savedOfflinePacks, [eueePackKey]: fullEueeList };
      await AsyncStorage.setItem(EUEE_OFFLINE_PACKS_KEY, JSON.stringify(nextPacks));
      setSavedOfflinePacks(nextPacks);
    } finally {
      setSavingPack(false);
    }
  }

  async function handleNeedMoreExplanation(item: QuestionItem) {
    if (!isOnline) {
      setGenError('Connect to the internet to request a deeper AI explanation.');
      return;
    }
    setDeepBusy(true);
    setGenError('');
    try {
      const correctOpt = item.options[item.correct_index] ?? '';
      const langPrompt =
        aiLanguage === 'am'
          ? 'Explain step by step in clear Amharic why the correct answer is right and why the other options are wrong. NEVER output LaTeX syntax or dollar signs ($); use clean readable Unicode text.'
          : 'Give a clear step-by-step breakdown of why the correct answer is right and why the other choices are wrong. NEVER output LaTeX syntax or dollar signs ($); use clean readable Unicode text.';

      const boundedPrompt = `${langPrompt}\n\nQuestion: ${item.question}\nOptions: ${item.options.join(' | ')}\nCorrect Answer: ${correctOpt}`
        .trim()
        .slice(0, 3500);

      const { reply } = await invokeEdgeFunction<{ reply: string }>('ai-tutor', {
        mode: 'chat',
        subject: item.subject,
        grade: item.grade,
        language: aiLanguage,
        prompt: boundedPrompt,
      });
      setDeepExplanation(reply || item.explanation);
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Unable to fetch deeper explanation.');
    } finally {
      setDeepBusy(false);
    }
  }

  async function handleShareScore() {
    if (score.total <= 0) return;
    const pct = Math.round((score.correct / Math.max(1, score.total)) * 100);
    const subjName = formatSubjectLabel(isEueeMode ? eueeSubject : quizSubject);
    const refCode = (profile?.referral_code ?? '').trim();
    const refLine = refCode ? `\nUse my code *${refCode}* to join free!` : '';
    const msg =
      `🎯 I just scored ${score.correct}/${score.total} (${pct}%) on ${
        isEueeMode
          ? `${eueeYearFilter === 'all' ? 'All-Years Mix' : `${eueeYearFilter} E.C.`} EUEE ${subjName}`
          : `${subjName} AI Quiz`
      } in Tinat Pro! 📚🔥${refLine}`;
    await Share.share({ message: msg, title: 'My Tinat Pro Score' }).catch(() => {});
  }

  function openQuestionInTutor(item: QuestionItem, pickedIndex: number | null) {
    const correctOpt = item.options[item.correct_index] ?? '';
    const pickedOpt =
      pickedIndex !== null && item.options[pickedIndex]
        ? `${OPTION_LETTERS[pickedIndex]}: ${item.options[pickedIndex]}`
        : 'Not answered';
    const preset = [
      `Please explain this ${formatSubjectLabel(item.subject)} question clearly step-by-step:`,
      `Question: ${item.question}`,
      `My answer: ${pickedOpt}`,
      `Correct answer (${OPTION_LETTERS[item.correct_index] ?? 'A'}): ${correctOpt}`,
    ]
      .join('\n')
      .slice(0, 1400);
    router.push({
      pathname: '/(student)/tutor',
      params: {
        presetPrompt: preset,
        autoSend: '1',
        subject: item.subject,
      },
    });
  }

  // Quizzes mode: Top toggle between AI Quiz and Weekly Championship
  if (!isEueeMode && quizSubTab === 'championship') {
    return (
      <View className="gap-4">
        <View
          style={{ backgroundColor: isDark ? '#1E293B' : 'rgba(226, 232, 240, 0.8)' }}
          className="flex-row gap-2 rounded-2xl p-1">
          <SpringPressable
            containerClassName="flex-1"
            onPress={() => setQuizSubTab('ai')}
            className="items-center rounded-xl py-2.5">
            <Text style={{ color: colors.textSecondary }} className="font-jakarta-semibold text-xs">
              AI Quiz
            </Text>
          </SpringPressable>
          <SpringPressable
            containerClassName="flex-1"
            onPress={() => setQuizSubTab('championship')}
            style={{ backgroundColor: colors.card }}
            className="items-center rounded-xl py-2.5">
            <Text style={{ color: colors.text }} className="font-jakarta-bold text-xs">
              Weekly Championship
            </Text>
          </SpringPressable>
        </View>

        <ChampionshipView />
      </View>
    );
  }

  const current = questions[index] ?? null;
  const quizPercent =
    questions.length > 0
      ? Math.round(((index + (selected !== null ? 1 : 0)) / questions.length) * 100)
      : 0;
  const subjMeta = current
    ? getSubjectMeta(current.subject)
    : getSubjectMeta(isEueeMode ? eueeSubject : quizSubject);

  return (
    <View className="gap-4">
      {!isEueeMode ? (
        <View
          style={{ backgroundColor: isDark ? '#1E293B' : 'rgba(226, 232, 240, 0.8)' }}
          className="flex-row gap-2 rounded-2xl p-1">
          <SpringPressable
            containerClassName="flex-1"
            onPress={() => setQuizSubTab('ai')}
            style={{ backgroundColor: colors.card }}
            className="items-center rounded-xl py-2.5">
            <Text style={{ color: colors.text }} className="font-jakarta-bold text-xs">
              AI Quiz
            </Text>
          </SpringPressable>
          <SpringPressable
            containerClassName="flex-1"
            onPress={() => setQuizSubTab('championship')}
            className="items-center rounded-xl py-2.5">
            <Text style={{ color: colors.textSecondary }} className="font-jakarta-semibold text-xs">
              Weekly Championship
            </Text>
          </SpringPressable>
        </View>
      ) : null}

      {/* EUEE 2-Step Selector (No Grade 9-12 buttons) */}
      {isEueeMode ? (
        <SurfaceCard className="gap-3 p-4">
          <View className="flex-row items-center gap-2">
            <View
              style={{ backgroundColor: isDark ? '#451A03' : '#FEF3C7' }}
              className="h-9 w-9 items-center justify-center rounded-xl">
              <GraduationCap size={18} color={isDark ? '#FBBF24' : '#B45309'} />
            </View>
            <View className="flex-1">
              <Text style={{ color: colors.text }} className="font-jakarta-bold text-base">
                EUEE Exam Prep
              </Text>
              <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
                Step 1: Pick Subject · Step 2: Pick Exam Year
              </Text>
            </View>
          </View>

          <Text style={{ color: colors.textSecondary }} className="font-jakarta-semibold text-[11px] uppercase">
            1. Select Subject
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingRight: 16 }}>
            <View className="flex-row gap-1.5">
              {eueeSubjects.map((s) => (
                <SpringPressable
                  key={s.id}
                  onPress={() => setEueeSubject(s.id)}
                  style={{ backgroundColor: eueeSubject === s.id ? colors.accent : colors.inputBg }}
                  className="rounded-full px-3.5 py-1.5">
                  <Text
                    style={{ color: eueeSubject === s.id ? '#FFFFFF' : colors.text }}
                    className="font-jakarta-semibold text-xs">
                    {s.name}
                  </Text>
                </SpringPressable>
              ))}
            </View>
          </ScrollView>

          <Text style={{ color: colors.textSecondary }} className="font-jakarta-semibold text-[11px] uppercase">
            2. Select Exam Year
          </Text>
          <View className="flex-row flex-wrap gap-2">
            <SpringPressable
              onPress={() => setEueeYearFilter('all')}
              style={{
                backgroundColor: eueeYearFilter === 'all' ? colors.accent : colors.inputBg,
              }}
              className="flex-row items-center gap-1 rounded-xl px-3.5 py-2">
              <Text
                style={{ color: eueeYearFilter === 'all' ? '#FFFFFF' : colors.text }}
                className="font-jakarta-semibold text-xs">
                All Years Mix {!proActive ? '(10 Free)' : ''}
              </Text>
            </SpringPressable>

            {availableYears.map((yr) => {
              const active = eueeYearFilter === yr;
              const isLockedYear = !proActive && yr !== FREE_EUEE_SAMPLE_YEAR;
              return (
                <SpringPressable
                  key={yr}
                  onPress={() => {
                    if (isLockedYear) {
                      setUnlockReason(
                        `${yr} E.C. EUEE Past Exam is in Tinat Pro. Free students get ${FREE_EUEE_SAMPLE_YEAR} E.C. plus the first 10 mixed questions per subject.`
                      );
                      return;
                    }
                    setEueeYearFilter(yr);
                  }}
                  style={{
                    backgroundColor: active
                      ? colors.accent
                      : isLockedYear
                        ? isDark
                          ? '#1E293B'
                          : '#F8FAFC'
                        : colors.inputBg,
                    borderColor: isLockedYear ? '#D9A441' : 'transparent',
                    borderWidth: isLockedYear ? 1 : 0,
                  }}
                  className="flex-row items-center gap-1.5 rounded-xl px-3.5 py-2">
                  {isLockedYear ? <Lock size={12} color="#D9A441" /> : null}
                  <Text
                    style={{
                      color: active ? '#FFFFFF' : isLockedYear ? colors.textSecondary : colors.text,
                    }}
                    className="font-jakarta-semibold text-xs">
                    {yr} E.C.{!proActive && yr === FREE_EUEE_SAMPLE_YEAR ? ' (Free)' : ''}
                  </Text>
                </SpringPressable>
              );
            })}
          </View>
        </SurfaceCard>
      ) : (
        /* AI Quiz Generator */
        <SurfaceCard className="gap-3 p-4">
          <View className="flex-row items-center justify-between">
            <View className="flex-1 flex-row items-center gap-2">
              <View
                style={{ backgroundColor: colors.accentSoft }}
                className="h-9 w-9 items-center justify-center rounded-xl">
                <Sparkles size={18} color={colors.accent} />
              </View>
              <View className="flex-1">
                <Text style={{ color: colors.text }} className="font-jakarta-bold text-base">
                  AI Quiz Generator
                </Text>
                <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
                  {formatGradeLabel(quizGrade)} · AI: {aiLanguage === 'am' ? 'አማርኛ' : 'English'} ·{' '}
                  {proActive
                    ? 'Unlimited Pro'
                    : `${Math.max(0, appSettings.freeAiQuizDailyLimit - dailyQuizzesUsed)}/${appSettings.freeAiQuizDailyLimit} free left today`}
                </Text>
              </View>
            </View>
            {questions.length > 0 ? (
              <SpringPressable
                onPress={() => setShowGenerator((prev) => !prev)}
                style={{ backgroundColor: colors.inputBg }}
                className="flex-row items-center gap-1 rounded-xl px-3 py-1.5">
                <SlidersHorizontal size={13} color={colors.text} />
                <Text style={{ color: colors.text }} className="font-jakarta-semibold text-xs">
                  {showGenerator ? 'Hide' : 'Setup'}
                </Text>
              </SpringPressable>
            ) : null}
          </View>

          {showGenerator ? (
            <View className="gap-3 pt-1">
              <Text style={{ color: colors.textSecondary }} className="font-jakarta-semibold text-[11px] uppercase">
                Grade (9–12)
              </Text>
              <View className="flex-row gap-2">
                {(['9', '10', '11', '12'] as const).map((g) => (
                  <SpringPressable
                    key={g}
                    containerClassName="flex-1"
                    onPress={() => {
                      userPickedQuizGradeRef.current = true;
                      setQuizGrade(g);
                    }}
                    style={{ backgroundColor: quizGrade === g ? colors.accent : colors.inputBg }}
                    className="items-center rounded-xl py-2">
                    <Text
                      style={{ color: quizGrade === g ? '#FFFFFF' : colors.text }}
                      className="font-jakarta-semibold text-xs">
                      Grade {g}
                    </Text>
                  </SpringPressable>
                ))}
              </View>

              <Text style={{ color: colors.textSecondary }} className="font-jakarta-semibold text-[11px] uppercase">
                Subject / Book
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ paddingRight: 16 }}>
                <View className="flex-row gap-1.5">
                  {SUBJECTS.map((s) => (
                    <SpringPressable
                      key={s.id}
                      onPress={() => setQuizSubject(s.id)}
                      style={{ backgroundColor: quizSubject === s.id ? colors.accent : colors.inputBg }}
                      className="rounded-full px-3 py-1.5">
                      <Text
                        style={{ color: quizSubject === s.id ? '#FFFFFF' : colors.text }}
                        className="font-jakarta-semibold text-xs">
                        {s.name}
                      </Text>
                    </SpringPressable>
                  ))}
                </View>
              </ScrollView>

              <Text style={{ color: colors.textSecondary }} className="font-jakarta-semibold text-[11px] uppercase">
                Chapter or Topic
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ paddingRight: 16 }}>
                <View className="flex-row gap-1.5">
                  {CHAPTER_OPTIONS.slice(1).map((ch) => {
                    const active = !customTopic.trim() && chapterChoice === ch;
                    return (
                      <SpringPressable
                        key={ch}
                        onPress={() => {
                          setChapterChoice(ch);
                          setCustomTopic('');
                        }}
                        style={{ backgroundColor: active ? colors.accent : colors.inputBg }}
                        className="rounded-full px-3 py-1.5">
                        <Text
                          style={{ color: active ? '#FFFFFF' : colors.text }}
                          className="font-jakarta-semibold text-xs">
                          {ch}
                        </Text>
                      </SpringPressable>
                    );
                  })}
                </View>
              </ScrollView>

              <TextInput
                style={{
                  backgroundColor: colors.inputBg,
                  borderColor: colors.border,
                  color: colors.text,
                }}
                className="min-h-[44px] rounded-xl border px-3.5 font-jakarta text-sm"
                placeholder="Or enter a custom topic (e.g., Chemical Equilibrium)"
                placeholderTextColor="#94A3B8"
                value={customTopic}
                onChangeText={setCustomTopic}
              />

              <View className="gap-3">
                <View className="gap-1.5">
                  <Text style={{ color: colors.textSecondary }} className="font-jakarta-semibold text-[11px] uppercase">
                    Difficulty
                  </Text>
                  <View className="flex-row gap-2">
                    {DIFFICULTIES.map((d) => (
                      <SpringPressable
                        key={d}
                        containerClassName="flex-1"
                        onPress={() => setDifficulty(d)}
                        style={{ backgroundColor: difficulty === d ? colors.accent : colors.inputBg }}
                        className="items-center rounded-xl px-2 py-2.5">
                        <Text
                          numberOfLines={1}
                          style={{ color: difficulty === d ? '#FFFFFF' : colors.text }}
                          className="font-jakarta-semibold text-xs capitalize">
                          {d}
                        </Text>
                      </SpringPressable>
                    ))}
                  </View>
                </View>

                <View className="gap-1.5">
                  <Text style={{ color: colors.textSecondary }} className="font-jakarta-semibold text-[11px] uppercase">
                    Questions
                  </Text>
                  <View className="flex-row flex-wrap gap-1.5">
                    {QUESTION_COUNTS.map((cnt) => {
                      const active = !customCountMode && questionCount === cnt;
                      return (
                        <SpringPressable
                          key={cnt}
                          onPress={() => {
                            setCustomCountMode(false);
                            setQuestionCount(cnt);
                          }}
                          style={{ backgroundColor: active ? colors.accent : colors.inputBg }}
                          className="rounded-xl px-3 py-2">
                          <Text
                            style={{ color: active ? '#FFFFFF' : colors.text }}
                            className="font-jakarta-semibold text-[11px]">
                            {cnt}
                          </Text>
                        </SpringPressable>
                      );
                    })}
                    <SpringPressable
                      onPress={() => {
                        setCustomCountMode(true);
                        const parsed = Math.max(
                          1,
                          Math.min(25, Number.parseInt(customCountText, 10) || 12)
                        );
                        setQuestionCount(parsed);
                      }}
                      style={{ backgroundColor: customCountMode ? colors.accent : colors.inputBg }}
                      className="rounded-xl px-3 py-2">
                      <Text
                        style={{ color: customCountMode ? '#FFFFFF' : colors.text }}
                        className="font-jakarta-semibold text-[11px]">
                        Custom
                      </Text>
                    </SpringPressable>
                  </View>
                  {customCountMode ? (
                    <View className="mt-1 flex-row items-center gap-2">
                      <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
                        1–25 Qs:
                      </Text>
                      <TextInput
                        style={{
                          backgroundColor: colors.inputBg,
                          borderColor: colors.border,
                          color: colors.text,
                        }}
                        className="min-h-[36px] w-16 rounded-lg border px-2 text-center font-jakarta-bold text-xs"
                        keyboardType="numeric"
                        maxLength={2}
                        value={customCountText}
                        onChangeText={(txt) => {
                          const digits = txt.replace(/[^0-9]/g, '');
                          setCustomCountText(digits);
                          const parsed = Number.parseInt(digits, 10);
                          if (Number.isFinite(parsed) && parsed >= 1) {
                            setQuestionCount(Math.min(25, parsed));
                          }
                        }}
                      />
                    </View>
                  ) : null}
                </View>
              </View>

              <SpringPressable
                onPress={() => void handleGenerateAiQuiz(false, false)}
                disabled={generating}
                style={{ backgroundColor: colors.accent }}
                className="min-h-[48px] flex-row items-center justify-center gap-2 rounded-xl disabled:opacity-60">
                {generating ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <>
                    <Sparkles size={16} color="#FFFFFF" />
                    <Text className="font-jakarta-bold text-sm text-white">
                      Generate AI Quiz
                    </Text>
                  </>
                )}
              </SpringPressable>
            </View>
          ) : null}
        </SurfaceCard>
      )}

      {genError ? (
        <View className="gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
          <Text className="font-jakarta text-xs text-amber-900">{genError}</Text>
          {quizLimitReached ? (
            <View className="flex-row flex-wrap gap-2">
              {appSettings.referralsEnabled ? (
                <SpringPressable
                  onPress={() => router.push('/invite')}
                  className="self-start rounded-lg bg-[#059669] px-3 py-1.5">
                  <Text className="font-jakarta-bold text-[11px] text-white">
                    Invite Friends (Free Pro)
                  </Text>
                </SpringPressable>
              ) : null}
              <SpringPressable
                onPress={() => router.push('/billing')}
                className="self-start rounded-lg bg-[#0F1E36] px-3 py-1.5">
                <Text className="font-jakarta-bold text-[11px] text-[#D9A441]">
                  Upgrade with Telebirr
                </Text>
              </SpringPressable>
            </View>
          ) : (
            <SpringPressable
              onPress={() => void handleGenerateAiQuiz(false, isEueeMode)}
              className="self-start rounded-lg bg-[#0F1E36] px-3 py-1.5">
              <Text className="font-jakarta-bold text-[11px] text-white">Tap to Retry</Text>
            </SpringPressable>
          )}
        </View>
      ) : null}

      {eueeLoading || generating ? (
        <SurfaceCard className="items-center gap-2 p-6">
          <ActivityIndicator size="large" color={colors.accent} />
          <Text style={{ color: colors.textSecondary }} className="font-jakarta-semibold text-xs">
            {generating
              ? `Generating structured ${aiLanguage === 'am' ? 'Amharic' : 'English'} questions...`
              : 'Loading EUEE questions...'}
          </Text>
        </SurfaceCard>
      ) : !current ? (
        isEueeMode ? (
          <SurfaceCard className="items-center gap-3 p-5">
            <View
              style={{ backgroundColor: isDark ? '#451A03' : '#FFFBEB' }}
              className="h-11 w-11 items-center justify-center rounded-2xl">
              <BookOpenCheck size={22} color="#D97706" />
            </View>
            <Text style={{ color: colors.text }} className="text-center font-jakarta-bold text-sm">
              No stored EUEE questions for this filter yet
            </Text>
            <Text style={{ color: colors.textSecondary }} className="text-center font-jakarta text-xs">
              Generate instant EUEE-style {formatSubjectLabel(eueeSubject)} practice questions with AI.
            </Text>
            <SpringPressable
              containerClassName="w-full"
              onPress={() => void handleGenerateAiQuiz(false, true)}
              disabled={generating}
              style={{ backgroundColor: colors.accent }}
              className="mt-1 min-h-[48px] w-full flex-row items-center justify-center gap-2 rounded-xl px-4 py-3">
              <Sparkles size={15} color="#FFFFFF" />
              <Text className="text-center font-jakarta-bold text-xs text-white">
                Practice with AI EUEE Questions
              </Text>
            </SpringPressable>
          </SurfaceCard>
        ) : null
      ) : isEueeMode && !examStarted ? (
        /* Pre-start EUEE Real Exam Countdown Card */
        <SurfaceCard className="items-center gap-3 p-5">
          <View
            style={{ backgroundColor: colors.accentSoft }}
            className="h-12 w-12 items-center justify-center rounded-2xl">
            <Timer size={24} color={colors.accent} />
          </View>
          <Text style={{ color: colors.text }} className="text-center font-jakarta-bold text-base">
            {formatSubjectLabel(eueeSubject)} ·{' '}
            {eueeYearFilter === 'all' ? 'All Years Mix' : `${eueeYearFilter} E.C.`}
          </Text>
          <Text style={{ color: colors.textSecondary }} className="text-center font-jakarta text-xs">
            {questions.length} {questions.length === 1 ? 'question' : 'questions'}
            {!proActive && totalEueeFound > FREE_EUEE_SAMPLE_LIMIT
              ? ` (Free 10-question sample of ${totalEueeFound})`
              : ''}{' '}
            · {formatClock(questions.length * SECONDS_PER_EUEE_QUESTION)} exam timer (1.5 min/question)
          </Text>

          <SpringPressable
            containerClassName="w-full"
            onPress={() => {
              setExamStarted(true);
              setExamSubmitted(false);
              setExamPaused(false);
              setExamRemainingSec(questions.length * SECONDS_PER_EUEE_QUESTION);
            }}
            style={{ backgroundColor: colors.accent }}
            className="mt-1 min-h-[48px] w-full flex-row items-center justify-center gap-2 rounded-xl px-4">
            <Play size={16} color="#FFFFFF" />
            <Text className="font-jakarta-bold text-sm text-white">Start Timed EUEE Exam</Text>
          </SpringPressable>

          {proActive ? (
            <SpringPressable
              containerClassName="w-full"
              onPress={() => void handleSaveEueeOfflinePack()}
              disabled={savingPack}
              style={{
                backgroundColor: isDark ? '#064E3B' : '#ECFDF5',
                borderColor: isDark ? '#047857' : '#A7F3D0',
              }}
              className="min-h-[44px] w-full flex-row items-center justify-center gap-2 rounded-xl border px-4">
              <Download size={15} color={isDark ? '#34D399' : '#059669'} />
              <Text
                style={{ color: isDark ? '#6EE7B7' : '#065F46' }}
                className="font-jakarta-bold text-xs">
                {savedOfflinePacks[eueePackKey]
                  ? `Saved Offline (${savedOfflinePacks[eueePackKey].length} Qs) ✓`
                  : savingPack
                    ? 'Saving Offline Pack...'
                    : 'Save Exam Offline'}
              </Text>
            </SpringPressable>
          ) : totalEueeFound > FREE_EUEE_SAMPLE_LIMIT ? (
            <View className="mt-1 w-full rounded-2xl border border-amber-300 bg-[#0F1E36] p-4 gap-2">
              <View className="flex-row items-center gap-2">
                <Lock size={15} color="#D9A441" />
                <Text className="flex-1 font-jakarta-bold text-xs text-[#D9A441]">
                  {totalEueeFound - FREE_EUEE_SAMPLE_LIMIT} more EUEE questions in Pro Vault
                </Text>
              </View>
              <Text className="font-jakarta text-[11px] text-slate-200">
                Unlock all 2014–2018 E.C. EUEE years, chapters &amp; offline packs with Tinat Pro
              </Text>
              <SpringPressable
                onPress={() => router.push('/billing')}
                className="mt-1 min-h-[38px] items-center justify-center rounded-xl bg-[#D9A441]">
                <Text className="font-jakarta-bold text-xs text-[#0F1E36]">Unlock Pro Vault</Text>
              </SpringPressable>
            </View>
          ) : null}
        </SurfaceCard>
      ) : (
        <>
          {/* EUEE Live Exam Countdown Timer */}
          {isEueeMode ? (
            <SurfaceCard className="gap-2.5 px-4 py-3">
              <View className="flex-row items-center justify-between gap-2">
                <View className="flex-row items-center gap-2">
                  <View
                    style={{
                      backgroundColor:
                        examRemainingSec <= 60
                          ? isDark
                            ? '#450A0A'
                            : '#FEF2F2'
                          : colors.accentSoft,
                    }}
                    className="h-8 w-8 items-center justify-center rounded-lg">
                    <Timer
                      size={16}
                      color={examRemainingSec <= 60 ? '#DC2626' : colors.accent}
                    />
                  </View>
                  <View>
                    <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
                      {examSubmitted ? 'Exam Submitted' : formatClock(examRemainingSec)}
                    </Text>
                    <Text style={{ color: colors.textSecondary }} className="font-jakarta text-[10px]">
                      {examSubmitted
                        ? `Final Score: ${score.correct}/${questions.length}`
                        : examPaused
                          ? 'Timer paused'
                          : 'Exam countdown'}
                    </Text>
                  </View>
                </View>

                {!examSubmitted ? (
                  <View className="flex-row items-center gap-2">
                    <SpringPressable
                      onPress={() => setExamPaused((p) => !p)}
                      style={{ backgroundColor: colors.inputBg, borderColor: colors.border }}
                      className="flex-row items-center gap-1 rounded-xl border px-3 py-1.5">
                      {examPaused ? (
                        <Play size={13} color={colors.accent} />
                      ) : (
                        <Pause size={13} color={colors.text} />
                      )}
                      <Text style={{ color: colors.text }} className="font-jakarta-semibold text-xs">
                        {examPaused ? 'Resume' : 'Pause'}
                      </Text>
                    </SpringPressable>
                    <SpringPressable
                      onPress={() => setExamSubmitted(true)}
                      style={{ backgroundColor: colors.accent }}
                      className="rounded-xl px-3 py-1.5">
                      <Text className="font-jakarta-bold text-xs text-white">Submit</Text>
                    </SpringPressable>
                  </View>
                ) : (
                  <SpringPressable
                    onPress={() => {
                      setIndex(0);
                      setSelected(null);
                      setScore({ correct: 0, total: 0 });
                      setExamSubmitted(false);
                      setExamPaused(false);
                      setExamRemainingSec(questions.length * SECONDS_PER_EUEE_QUESTION);
                    }}
                    style={{ backgroundColor: colors.accent }}
                    className="rounded-xl px-3 py-1.5">
                    <Text className="font-jakarta-bold text-xs text-white">Retake</Text>
                  </SpringPressable>
                )}
              </View>
            </SurfaceCard>
          ) : null}

          <SurfaceCard className="gap-2.5 px-4 py-3.5">
            <View className="flex-row items-center justify-between">
              <View className="flex-row items-center gap-2">
                <View
                  style={{ backgroundColor: isDark ? '#451A03' : '#FFFBEB' }}
                  className="h-7 w-7 items-center justify-center rounded-lg">
                  <Trophy size={15} color="#D9A441" />
                </View>
                <Text style={{ color: colors.text }} className="font-jakarta-bold text-xs">
                  Question {index + 1} of {questions.length}
                </Text>
              </View>
              <View style={{ backgroundColor: colors.accentSoft }} className="rounded-full px-2.5 py-1">
                <Text style={{ color: colors.accent }} className="font-jakarta-bold text-xs">
                  Score: {score.correct} / {score.total}
                </Text>
              </View>
            </View>
            <AnimatedProgressBar percent={quizPercent} color={colors.accent} height={7} />
          </SurfaceCard>

          <SurfaceCard className="p-5">
            <View
              style={{ backgroundColor: subjMeta?.badgeBg ?? '#DBEAFE' }}
              className="self-start rounded-full px-2.5 py-0.5">
              <Text
                style={{ color: subjMeta?.accent ?? '#2563EB' }}
                className="font-jakarta-bold text-[10px] uppercase tracking-wider">
                {formatSubjectLabel(current.subject)} · {formatGradeLabel(current.grade)}
                {current.exam_year ? ` · ${current.exam_year} E.C.` : ''} ·{' '}
                {current.chapter || current.topic}
              </Text>
            </View>

            <Text style={{ color: colors.text }} className="mt-2.5 font-jakarta-bold text-base leading-6">
              {formatMathText(current.question)}
            </Text>

            <View className="mt-4 gap-2.5">
              {current.options.map((opt, idx) => {
                const isPicked = selected === idx;
                const isAnswer = idx === current.correct_index;
                let optBg = colors.inputBg;
                let optBorder = colors.border;
                let badgeBg = colors.card;
                let badgeBorder = colors.border;
                let badgeColor = colors.text;

                if (selected !== null) {
                  if (isAnswer) {
                    optBg = isDark ? '#064E3B' : '#ECFDF5';
                    optBorder = '#10B981';
                    badgeBg = '#059669';
                    badgeBorder = '#059669';
                    badgeColor = '#FFFFFF';
                  } else if (isPicked) {
                    optBg = isDark ? '#450A0A' : '#FEF2F2';
                    optBorder = '#F87171';
                    badgeBg = '#DC2626';
                    badgeBorder = '#DC2626';
                    badgeColor = '#FFFFFF';
                  }
                }

                return (
                  <SpringPressable
                    key={`${current.id}-${idx}`}
                    onPress={() => void handleAnswer(idx)}
                    disabled={selected !== null || examSubmitted}
                    style={{ backgroundColor: optBg, borderColor: optBorder }}
                    className="min-h-[52px] flex-row items-center gap-3 rounded-2xl border px-3.5 py-3">
                    <View
                      style={{ backgroundColor: badgeBg, borderColor: badgeBorder }}
                      className="h-8 w-8 items-center justify-center rounded-full border">
                      <Text style={{ color: badgeColor }} className="font-jakarta-bold text-xs">
                        {OPTION_LETTERS[idx] ?? idx + 1}
                      </Text>
                    </View>

                    <Text style={{ color: colors.text }} className="flex-1 font-jakarta-medium text-sm">
                      {formatMathText(opt)}
                    </Text>

                    {selected !== null && isAnswer ? (
                      <CheckCircle2 size={19} color="#16A34A" />
                    ) : selected !== null && isPicked && !isAnswer ? (
                      <XCircle size={19} color="#DC2626" />
                    ) : null}
                  </SpringPressable>
                );
              })}
            </View>

            {selected !== null ? (
              <View
                style={{
                  backgroundColor:
                    selected === current.correct_index
                      ? isDark
                        ? '#064E3B'
                        : 'rgba(236, 253, 245, 0.8)'
                      : isDark
                        ? '#450A0A'
                        : 'rgba(254, 242, 242, 0.8)',
                  borderColor:
                    selected === current.correct_index
                      ? isDark
                        ? '#10B981'
                        : '#A7F3D0'
                      : isDark
                        ? '#EF4444'
                        : '#FECACA',
                }}
                className="mt-4 rounded-2xl border p-4">
                <View className="flex-row items-center gap-2">
                  {selected === current.correct_index ? (
                    <CheckCircle2 size={16} color="#16A34A" />
                  ) : (
                    <XCircle size={16} color="#DC2626" />
                  )}
                  <Text
                    style={{
                      color:
                        selected === current.correct_index
                          ? isDark
                            ? '#6EE7B7'
                            : '#065F46'
                          : isDark
                            ? '#FECACA'
                            : '#991B1B',
                    }}
                    className="flex-1 font-jakarta-bold text-xs">
                    {selected === current.correct_index
                      ? 'Correct! Great work'
                      : `Incorrect · Saved to Mistake Bank (Answer: ${OPTION_LETTERS[current.correct_index]})`}
                  </Text>
                </View>

                <Text style={{ color: colors.text }} className="mt-1.5 font-jakarta text-xs leading-5">
                  {formatMathText(current.explanation)}
                </Text>

                {deepExplanation ? (
                  <View
                    style={{ backgroundColor: colors.card, borderColor: colors.border }}
                    className="mt-3 rounded-xl border p-3">
                    <Text style={{ color: colors.accent }} className="font-jakarta-bold text-[11px] uppercase">
                      Detailed AI Explanation
                    </Text>
                    <Text style={{ color: colors.text }} className="mt-1 font-jakarta text-xs leading-5">
                      {formatMathText(deepExplanation)}
                    </Text>
                  </View>
                ) : (
                  <View
                    style={{ backgroundColor: colors.card, borderColor: colors.border }}
                    className="mt-3 gap-2 rounded-xl border p-3">
                    <Text style={{ color: colors.text }} className="font-jakarta-semibold text-xs">
                      {isEueeMode ? 'Do you want more explanation?' : 'Need more explanation?'}
                    </Text>
                    <View className="flex-row gap-2">
                      <SpringPressable
                        containerClassName="flex-1"
                        onPress={() => void handleNeedMoreExplanation(current)}
                        disabled={deepBusy}
                        className="min-h-[38px] flex-row items-center justify-center gap-1.5 rounded-lg bg-[#0F1E36] px-2.5">
                        {deepBusy ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <>
                            <HelpCircle size={13} color="#D9A441" />
                            <Text className="font-jakarta-bold text-[11px] text-white">
                              Ask AI for more explanation
                            </Text>
                          </>
                        )}
                      </SpringPressable>
                      <SpringPressable
                        onPress={() => openQuestionInTutor(current, selected)}
                        style={{
                          backgroundColor: colors.accentSoft,
                          borderColor: isDark ? '#1E3A8A' : '#BFDBFE',
                        }}
                        className="min-h-[38px] flex-row items-center justify-center gap-1.5 rounded-lg border px-3">
                        <MessageSquarePlus size={13} color={colors.accent} />
                        <Text style={{ color: colors.accent }} className="font-jakarta-bold text-[11px]">
                          Ask AI Tutor to explain
                        </Text>
                      </SpringPressable>
                    </View>
                  </View>
                )}

                <View className="mt-3.5 flex-row gap-2.5">
                  <SpringPressable
                    containerClassName="flex-1"
                    onPress={() => {
                      setSelected(null);
                      setDeepExplanation('');
                      setIndex((prev) => (prev + 1 < questions.length ? prev + 1 : 0));
                    }}
                    style={{ backgroundColor: colors.accent }}
                    className="min-h-[44px] flex-row items-center justify-center gap-1.5 rounded-xl">
                    {index + 1 >= questions.length ? (
                      <RotateCcw size={15} color="#FFFFFF" />
                    ) : null}
                    <Text className="font-jakarta-bold text-xs text-white">
                      {index + 1 < questions.length ? 'Next Question →' : 'Restart Quiz'}
                    </Text>
                  </SpringPressable>

                  <SpringPressable
                    containerClassName="flex-1"
                    onPress={() => void handleGenerateAiQuiz(true, isEueeMode)}
                    disabled={generating}
                    style={{ backgroundColor: colors.card, borderColor: colors.border }}
                    className="min-h-[44px] flex-row items-center justify-center gap-1.5 rounded-xl border">
                    <Sparkles size={14} color={colors.accent} />
                    <Text style={{ color: colors.text }} className="font-jakarta-bold text-xs">
                      Generate More
                    </Text>
                  </SpringPressable>
                </View>

                {score.total > 0 && (index + 1 >= questions.length || examSubmitted) ? (
                  <SpringPressable
                    onPress={() => void handleShareScore()}
                    style={{
                      backgroundColor: isDark ? '#064E3B' : '#ECFDF5',
                      borderColor: isDark ? '#047857' : '#A7F3D0',
                    }}
                    className="mt-2.5 min-h-[42px] flex-row items-center justify-center gap-2 rounded-xl border">
                    <Share2 size={15} color={isDark ? '#34D399' : '#059669'} />
                    <Text
                      style={{ color: isDark ? '#6EE7B7' : '#065F46' }}
                      className="font-jakarta-bold text-xs">
                      Share My Score ({score.correct}/{score.total})
                    </Text>
                  </SpringPressable>
                ) : null}
              </View>
            ) : null}
          </SurfaceCard>
          {isEueeMode && !proActive && totalEueeFound > FREE_EUEE_SAMPLE_LIMIT && (index + 1 >= questions.length || examSubmitted) ? (
            <View className="rounded-[18px] border border-amber-300 bg-[#0F1E36] p-4 gap-2.5">
              <View className="flex-row items-center gap-2">
                <Crown size={18} color="#D9A441" />
                <Text className="flex-1 font-jakarta-bold text-sm text-[#D9A441]">
                  Free 10-Question Sample Complete
                </Text>
              </View>
              <Text className="font-jakarta text-xs leading-5 text-slate-200">
                Unlock all 2014–2018 E.C. EUEE years, chapters &amp; offline packs with Tinat Pro
              </Text>
              <View className="flex-row gap-2">
                <SpringPressable
                  containerClassName="flex-1"
                  onPress={() => router.push('/billing')}
                  className="min-h-[42px] items-center justify-center rounded-xl bg-[#D9A441]">
                  <Text className="font-jakarta-bold text-xs text-[#0F1E36]">Upgrade to Pro</Text>
                </SpringPressable>
                {appSettings.referralsEnabled ? (
                  <SpringPressable
                    containerClassName="flex-1"
                    onPress={() => router.push('/invite')}
                    className="min-h-[42px] items-center justify-center rounded-xl bg-[#059669]">
                    <Text className="font-jakarta-bold text-xs text-white">Invite Free</Text>
                  </SpringPressable>
                ) : null}
              </View>
            </View>
          ) : null}
        </>
      )}
      <ProUnlockModal
        visible={Boolean(unlockReason)}
        onClose={() => setUnlockReason(null)}
        reason={unlockReason ?? undefined}
      />
    </View>
  );
}

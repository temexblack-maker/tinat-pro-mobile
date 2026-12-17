import { useRouter } from 'expo-router';
import {
  Activity,
  CheckCircle2,
  Layers,
  RotateCcw,
  RotateCw,
  Sparkles,
  Stethoscope,
  X,
  XCircle,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import {
  AnimatedProgressBar,
  AnimatedSection,
  SpringPressable,
  SurfaceCard,
} from '@/components/ui/AnimatedPrimitives';
import { formatSubjectLabel, getSubjectMeta } from '@/constants/curriculum';
import { CARD_SHADOW } from '@/constants/theme';
import { isProfilePro } from '@/lib/app-settings';
import { invokeEdgeFunction } from '@/lib/edge-functions';
import {
  getWeakestTopic,
  listMistakeBank,
  markMistakeMastered,
  recordTopicMastery,
  saveMistakeToBank,
  type WeakestTopicSummary,
} from '@/lib/student-repo';
import { canUseDailyFeature, recordDailyFeatureUse } from '@/lib/usage-limits';
import { useApp } from '@/providers/AppProvider';
import { useAppTheme } from '@/providers/ThemeProvider';
import type { AiQuizQuestion, MistakeBankItem } from '@/types/database';
import { formatMathText } from '@/utils/formatMathText';

const DRILL_TIMEOUT_MS = 15_000;

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_resolve, reject) => {
      setTimeout(() => reject(new Error(message)), ms);
    }),
  ]);
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

export function FlashcardsTab() {
  const router = useRouter();
  const { colors, isDark } = useAppTheme();
  const { session, profile, aiLanguage, isOnline, dataVersion, notifyLocalChange } = useApp();
  const userId = session?.user?.id;
  const proActive = isProfilePro(profile);

  const [mistakes, setMistakes] = useState<MistakeBankItem[]>([]);
  const [weakest, setWeakest] = useState<WeakestTopicSummary | null>(null);
  const [selectedSubject, setSelectedSubject] = useState<string>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  // AI Weakness Doctor 5-Min Micro-Drill state
  const [drillQuestions, setDrillQuestions] = useState<AiQuizQuestion[]>([]);
  const [drillIdx, setDrillIdx] = useState(0);
  const [drillPicked, setDrillPicked] = useState<number | null>(null);
  const [drillScore, setDrillScore] = useState({ correct: 0, total: 0 });
  const [drillBusy, setDrillBusy] = useState(false);
  const [drillError, setDrillError] = useState('');

  const flipProgress = useSharedValue(0);

  const load = useCallback(async () => {
    if (!userId) return;
    const [list, weakTopic] = await Promise.all([
      listMistakeBank(userId),
      getWeakestTopic(userId, isOnline),
    ]);
    setMistakes(list);
    setWeakest(weakTopic);
  }, [isOnline, userId]);

  useEffect(() => {
    void load();
  }, [load, dataVersion]);

  const subjectsInBank = useMemo(() => {
    const seen = new Set<string>();
    for (const item of mistakes) {
      seen.add((item.subject || 'general').toLowerCase());
    }
    return Array.from(seen);
  }, [mistakes]);

  const visibleCards = useMemo(() => {
    if (selectedSubject === 'all') return mistakes;
    return mistakes.filter(
      (item) => (item.subject || 'general').toLowerCase() === selectedSubject
    );
  }, [mistakes, selectedSubject]);

  useEffect(() => {
    if (selectedSubject !== 'all' && !subjectsInBank.includes(selectedSubject)) {
      setSelectedSubject('all');
    }
  }, [selectedSubject, subjectsInBank]);

  useEffect(() => {
    if (activeIndex >= visibleCards.length && visibleCards.length > 0) {
      setActiveIndex(0);
    }
  }, [activeIndex, visibleCards.length]);

  const activeCard = visibleCards[activeIndex];
  const activeSubjectMeta = getSubjectMeta(activeCard?.subject);

  function resetFlip() {
    setFlipped(false);
    flipProgress.value = 0;
  }

  function handleFlip() {
    const next = !flipped;
    setFlipped(next);
    flipProgress.value = withSpring(next ? 180 : 0, {
      damping: 16,
      stiffness: 170,
    });
  }

  function handleReviewAgain() {
    if (visibleCards.length === 0) return;
    resetFlip();
    setActiveIndex((prev) => (prev + 1) % visibleCards.length);
  }

  async function handleMastered() {
    if (!userId || !activeCard || busyId) return;
    setBusyId(activeCard.id);
    try {
      await markMistakeMastered(userId, activeCard.id);
      resetFlip();
      await notifyLocalChange();
    } finally {
      setBusyId(null);
    }
  }

  async function handleStartWeaknessDrill() {
    if (!userId || !weakest || drillBusy) return;
    setDrillError('');
    if (!isOnline) {
      setDrillError('Connect to the internet to run your 5-Min AI Weakness Drill.');
      return;
    }

    const quota = await canUseDailyFeature(userId, 'weakness_drill', 1, proActive);
    if (!quota.allowed) {
      setDrillError(
        'Free students get 1 AI Weakness Drill per day. Upgrade or Invite friends for unlimited drills!'
      );
      return;
    }

    setDrillBusy(true);
    try {
      const isWeakness = weakest.accuracyPercent < 80;
      const subjectName = formatSubjectLabel(weakest.subject);
      const boundedPrompt =
        `Generate 5 ${isWeakness ? 'targeted' : 'challenging EUEE-level'} multiple-choice practice questions on "${weakest.topic}" (${subjectName}) for Ethiopian secondary school students in ${aiLanguage === 'am' ? 'Amharic' : 'English'} as strict JSON {"questions":[{"question":"...","options":["...","...","...","..."],"correct_index":0,"explanation":"..."}]}. NEVER output LaTeX syntax or dollar signs ($, \\frac, \\lim, \\cdot); use clean readable Unicode text.`
          .trim()
          .slice(0, 3500);

      const res = await withTimeout(
        invokeEdgeFunction<{
          questions?: Partial<AiQuizQuestion>[];
          reply?: string;
        }>(
          'ai-tutor',
          {
            mode: 'generate_quiz',
            prompt: boundedPrompt,
            subject: weakest.subject,
            grade: profile?.grade ?? '12',
            topic: weakest.topic,
            difficulty: isWeakness ? 'medium' : 'hard',
            count: 5,
            language: aiLanguage,
          },
          { timeoutMs: DRILL_TIMEOUT_MS }
        ),
        DRILL_TIMEOUT_MS,
        'Slow internet connection — tap to retry'
      );

      let rawList = res.questions;
      if ((!rawList || rawList.length === 0) && res.reply) {
        const match = res.reply.match(/\{[\s\S]*\}/);
        if (match) {
          const parsed = JSON.parse(match[0]) as { questions?: Partial<AiQuizQuestion>[] };
          rawList = parsed.questions;
        }
      }

      const valid = (rawList ?? [])
        .filter(
          (q) =>
            typeof q.question === 'string' &&
            Array.isArray(q.options) &&
            q.options.length >= 2 &&
            typeof q.correct_index === 'number'
        )
        .slice(0, 5)
        .map((q, i) => ({
          id: `drill_${Date.now()}_${i}`,
          question: q.question!.trim(),
          options: q.options!.slice(0, 4).map((o) => String(o).trim()),
          correct_index: Math.max(0, Math.min(3, q.correct_index!)),
          explanation: (q.explanation ?? '').trim() || 'Review this key concept.',
        }));

      if (valid.length === 0) {
        throw new Error('Could not generate drill questions. Tap to try again.');
      }

      if (!proActive) {
        await recordDailyFeatureUse(userId, 'weakness_drill');
      }

      setDrillQuestions(valid);
      setDrillIdx(0);
      setDrillPicked(null);
      setDrillScore({ correct: 0, total: 0 });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start AI Weakness Drill.';
      setDrillError(
        msg.toLowerCase().includes('timed out') || msg.toLowerCase().includes('slow internet')
          ? 'Slow internet connection — tap to retry'
          : msg
      );
    } finally {
      setDrillBusy(false);
    }
  }

  async function handleDrillAnswer(optIdx: number) {
    const q = drillQuestions[drillIdx];
    if (!q || drillPicked !== null || !userId || !weakest) return;
    setDrillPicked(optIdx);
    const isCorrect = optIdx === q.correct_index;
    setDrillScore((prev) => ({
      correct: prev.correct + (isCorrect ? 1 : 0),
      total: prev.total + 1,
    }));

    await recordTopicMastery({
      userId,
      subject: weakest.subject,
      topic: weakest.topic,
      isCorrect,
    });
    if (!isCorrect) {
      await saveMistakeToBank({
        userId,
        subject: weakest.subject,
        question: q.question,
        options: q.options,
        correctIndex: q.correct_index,
        userWrongIndex: optIdx,
        explanation: q.explanation,
      });
    }
    await notifyLocalChange();
  }

  const frontAnimatedStyle = useAnimatedStyle(() => {
    const rotateY = interpolate(flipProgress.value, [0, 180], [0, 180]);
    const opacity = flipProgress.value < 90 ? 1 : 0;
    return {
      opacity,
      transform: [{ perspective: 1000 }, { rotateY: `${rotateY}deg` }],
    };
  });

  const backAnimatedStyle = useAnimatedStyle(() => {
    const rotateY = interpolate(flipProgress.value, [0, 180], [180, 360]);
    const opacity = flipProgress.value >= 90 ? 1 : 0;
    return {
      opacity,
      transform: [{ perspective: 1000 }, { rotateY: `${rotateY}deg` }],
    };
  });

  const correctOptionText =
    activeCard && activeCard.options[activeCard.correct_index]
      ? activeCard.options[activeCard.correct_index]
      : '';
  const correctLetter =
    activeCard && OPTION_LETTERS[activeCard.correct_index]
      ? OPTION_LETTERS[activeCard.correct_index]
      : '';

  const activeDrillQ = drillQuestions[drillIdx];

  return (
    <View className="gap-4">
      {/* AI Weakness Doctor Card */}
      <AnimatedSection index={0}>
        <SurfaceCard style={{ borderColor: isDark ? '#881337' : '#FECDD3' }} className="gap-3 p-4">
          <View className="flex-row items-start justify-between gap-2">
            <View className="flex-1 flex-row items-center gap-2.5">
              <View
                style={{ backgroundColor: isDark ? '#4C0519' : '#FFF1F2' }}
                className="h-10 w-10 items-center justify-center rounded-xl">
                <Stethoscope size={20} color="#E11D48" />
              </View>
              <View className="flex-1">
                <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
                  AI Weakness Doctor
                </Text>
                {weakest ? (
                  weakest.accuracyPercent < 80 ? (
                    <Text
                      style={{ color: isDark ? '#FDA4AF' : '#BE123C' }}
                      className="mt-0.5 font-jakarta-semibold text-xs">
                      Weakest Area: {formatSubjectLabel(weakest.subject)} — {weakest.topic} (
                      {weakest.accuracyPercent}%)
                    </Text>
                  ) : (
                    <Text
                      style={{ color: isDark ? '#6EE7B7' : '#047857' }}
                      className="mt-0.5 font-jakarta-semibold text-xs">
                      Strongest Area: {formatSubjectLabel(weakest.subject)} — {weakest.topic} (
                      {weakest.accuracyPercent}%) · Ready for EUEE!
                    </Text>
                  )
                ) : (
                  <Text style={{ color: colors.textSecondary }} className="mt-0.5 font-jakarta text-xs">
                    Answer quizzes or EUEE questions to diagnose your weakest topic.
                  </Text>
                )}
              </View>
            </View>
            {weakest ? (
              <View
                style={{
                  backgroundColor:
                    weakest.accuracyPercent < 80
                      ? isDark
                        ? '#4C0519'
                        : '#FFF1F2'
                      : isDark
                        ? '#064E3B'
                        : '#ECFDF5',
                }}
                className="rounded-full px-2.5 py-1">
                <Text
                  style={{
                    color:
                      weakest.accuracyPercent < 80
                        ? isDark
                          ? '#FDA4AF'
                          : '#BE123C'
                        : isDark
                          ? '#6EE7B7'
                          : '#047857',
                  }}
                  className="font-jakarta-bold text-[10px]">
                  {weakest.correctCount}/{weakest.totalCount}
                </Text>
              </View>
            ) : null}
          </View>

          {weakest && drillQuestions.length === 0 ? (
            <SpringPressable
              onPress={() => void handleStartWeaknessDrill()}
              disabled={drillBusy}
              style={{ backgroundColor: isDark ? colors.accent : '#0F1E36' }}
              className="min-h-[44px] flex-row items-center justify-center gap-2 rounded-xl">
              {drillBusy ? (
                <ActivityIndicator color="#D9A441" />
              ) : (
                <>
                  <Activity size={15} color="#D9A441" />
                  <Text className="font-jakarta-bold text-xs text-white">
                    {weakest.accuracyPercent < 80
                      ? 'Cure Weakness (5-Min AI Drill)'
                      : 'Challenge Drill (Hard)'}
                  </Text>
                </>
              )}
            </SpringPressable>
          ) : null}

          {drillError ? (
            <View className="gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
              <Text className="font-jakarta text-xs text-amber-900">{drillError}</Text>
              <View className="flex-row flex-wrap gap-2">
                {drillError.includes('Upgrade') ? (
                  <SpringPressable
                    onPress={() => router.push('/billing')}
                    className="self-start rounded-lg bg-[#0F1E36] px-3 py-1.5">
                    <Text className="font-jakarta-bold text-[11px] text-[#D9A441]">
                      Upgrade to Pro
                    </Text>
                  </SpringPressable>
                ) : (
                  <SpringPressable
                    onPress={() => void handleStartWeaknessDrill()}
                    className="self-start rounded-lg bg-[#2563EB] px-3 py-1.5">
                    <Text className="font-jakarta-bold text-[11px] text-white">
                      Tap to Retry
                    </Text>
                  </SpringPressable>
                )}
              </View>
            </View>
          ) : null}

          {/* Active 5-Question Cure Weakness Micro-Drill */}
          {activeDrillQ ? (
            <View style={{ borderTopColor: colors.border }} className="gap-3 border-t pt-3">
              <View className="flex-row items-center justify-between">
                <Text style={{ color: colors.accent }} className="font-jakarta-bold text-xs">
                  Micro-Drill {drillIdx + 1}/{drillQuestions.length} · Score {drillScore.correct}/
                  {drillScore.total}
                </Text>
                <SpringPressable
                  onPress={() => setDrillQuestions([])}
                  style={{ backgroundColor: colors.inputBg }}
                  className="rounded-full p-1">
                  <X size={14} color={colors.textSecondary} />
                </SpringPressable>
              </View>
              <AnimatedProgressBar
                percent={Math.round(((drillIdx + 1) / drillQuestions.length) * 100)}
                color="#E11D48"
                height={5}
              />
              <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm leading-5">
                {formatMathText(activeDrillQ.question)}
              </Text>
              <View className="gap-2">
                {activeDrillQ.options.map((opt, idx) => {
                  const isPicked = drillPicked === idx;
                  const isAnswer = idx === activeDrillQ.correct_index;
                  const bg =
                    drillPicked !== null
                      ? isAnswer
                        ? isDark
                          ? '#064E3B'
                          : '#ECFDF5'
                        : isPicked
                          ? isDark
                            ? '#4C0519'
                            : '#FFF1F2'
                          : colors.inputBg
                      : colors.inputBg;
                  const border =
                    drillPicked !== null
                      ? isAnswer
                        ? '#10B981'
                        : isPicked
                          ? '#F43F5E'
                          : colors.border
                      : colors.border;
                  return (
                    <SpringPressable
                      key={`${activeDrillQ.id}_${idx}`}
                      disabled={drillPicked !== null}
                      onPress={() => void handleDrillAnswer(idx)}
                      style={{ backgroundColor: bg, borderColor: border }}
                      className="flex-row items-center gap-2.5 rounded-xl border p-3">
                      <Text
                        style={{ color: colors.textSecondary }}
                        className="font-jakarta-bold text-xs">
                        {OPTION_LETTERS[idx]}.
                      </Text>
                      <Text style={{ color: colors.text }} className="flex-1 font-jakarta-medium text-xs">
                        {formatMathText(opt)}
                      </Text>
                      {drillPicked !== null && isAnswer ? (
                        <CheckCircle2 size={15} color="#16A34A" />
                      ) : drillPicked !== null && isPicked ? (
                        <XCircle size={15} color="#DC2626" />
                      ) : null}
                    </SpringPressable>
                  );
                })}
              </View>
              {drillPicked !== null ? (
                <View style={{ backgroundColor: colors.inputBg }} className="gap-2 rounded-xl p-3">
                  <Text style={{ color: colors.text }} className="font-jakarta text-xs">
                    {formatMathText(activeDrillQ.explanation)}
                  </Text>
                  <SpringPressable
                    onPress={() => {
                      if (drillIdx + 1 < drillQuestions.length) {
                        setDrillPicked(null);
                        setDrillIdx((p) => p + 1);
                      } else {
                        setDrillQuestions([]);
                      }
                    }}
                    style={{ backgroundColor: colors.accent }}
                    className="min-h-[38px] items-center justify-center rounded-lg">
                    <Text className="font-jakarta-bold text-xs text-white">
                      {drillIdx + 1 < drillQuestions.length ? 'Next Drill Question →' : 'Finish Drill'}
                    </Text>
                  </SpringPressable>
                </View>
              ) : null}
            </View>
          ) : null}
        </SurfaceCard>
      </AnimatedSection>

      <AnimatedSection index={0}>
        <View className="flex-row items-center justify-between">
          <View className="flex-1">
            <Text style={{ color: colors.text }} className="font-jakarta-bold text-base">
              Personal Mistake Bank
            </Text>
            <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
              {mistakes.length === 0
                ? 'All missed questions mastered'
                : `${mistakes.length} ${mistakes.length === 1 ? 'mistake' : 'mistakes'} saved from Quizzes & EUEE`}
            </Text>
          </View>
          {visibleCards.length > 0 ? (
            <View
              style={{
                backgroundColor: isDark ? '#451A03' : '#FFFBEB',
                borderColor: isDark ? '#78350F' : '#FDE68A',
              }}
              className="rounded-full border px-3 py-1">
              <Text
                style={{ color: isDark ? '#FCD34D' : '#92400E' }}
                className="font-jakarta-bold text-xs">
                {activeIndex + 1} / {visibleCards.length}
              </Text>
            </View>
          ) : null}
        </View>
      </AnimatedSection>

      {subjectsInBank.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, paddingRight: 16 }}>
          <SpringPressable
            onPress={() => {
              resetFlip();
              setActiveIndex(0);
              setSelectedSubject('all');
            }}
            style={{
              backgroundColor: selectedSubject === 'all' ? colors.accent : colors.card,
              borderColor: selectedSubject === 'all' ? colors.accent : colors.border,
            }}
            className="rounded-full border px-3 py-1.5">
            <Text
              style={{ color: selectedSubject === 'all' ? '#FFFFFF' : colors.text }}
              className="font-jakarta-semibold text-xs">
              All ({mistakes.length})
            </Text>
          </SpringPressable>
          {subjectsInBank.map((subj) => (
            <SpringPressable
              key={subj}
              onPress={() => {
                resetFlip();
                setActiveIndex(0);
                setSelectedSubject(subj);
              }}
              style={{
                backgroundColor: selectedSubject === subj ? colors.accent : colors.card,
                borderColor: selectedSubject === subj ? colors.accent : colors.border,
              }}
              className="rounded-full border px-3 py-1.5">
              <Text
                style={{ color: selectedSubject === subj ? '#FFFFFF' : colors.text }}
                className="font-jakarta-semibold text-xs">
                {formatSubjectLabel(subj)}
              </Text>
            </SpringPressable>
          ))}
        </ScrollView>
      ) : null}

      {activeCard ? (
        <AnimatedSection index={1}>
          <View className="gap-3">
            {/* Top card metadata */}
            <View className="flex-row items-center justify-between px-1">
              <View
                style={{
                  backgroundColor: activeSubjectMeta?.badgeBg ?? '#E2E8F0',
                  borderColor: activeSubjectMeta?.accent ?? '#94A3B8',
                }}
                className="rounded-full border px-3 py-1">
                <Text
                  style={{ color: activeSubjectMeta?.accent ?? '#0F1E36' }}
                  className="font-jakarta-bold text-[11px]">
                  {formatSubjectLabel(activeCard.subject)}
                </Text>
              </View>
              <Text style={{ color: colors.textSecondary }} className="font-jakarta-semibold text-xs">
                Card {activeIndex + 1} of {visibleCards.length}
              </Text>
            </View>

            {/* Stacked Depth Layers + 3D Flip Card */}
            <View className="relative pb-2">
              {visibleCards.length > 2 ? (
                <View
                  style={{ backgroundColor: colors.inputBg, borderColor: colors.border }}
                  className="absolute bottom-0 left-5 right-5 top-3 rounded-[20px] border"
                />
              ) : null}
              {visibleCards.length > 1 ? (
                <View
                  style={{ backgroundColor: colors.cardAlt, borderColor: colors.border }}
                  className="absolute bottom-1 left-2.5 right-2.5 top-1.5 rounded-[20px] border"
                />
              ) : null}

              <Pressable onPress={handleFlip} className="min-h-[290px]">
                {/* Front Face: Question & Student's Wrong Choice */}
                <Animated.View
                  style={[
                    frontAnimatedStyle,
                    CARD_SHADOW,
                    {
                      backfaceVisibility: 'hidden',
                      backgroundColor: colors.card,
                      borderColor: colors.border,
                      shadowColor: colors.shadowColor,
                    },
                  ]}
                  pointerEvents={flipped ? 'none' : 'auto'}
                  className="min-h-[290px] justify-between rounded-[20px] border p-5">
                  <View className="gap-3">
                    <View className="flex-row items-center justify-between">
                      <Text className="font-jakarta-bold text-[11px] uppercase tracking-wider text-rose-500">
                        MISSED QUESTION
                      </Text>
                      <RotateCw size={15} color={colors.textSecondary} />
                    </View>
                    <Text style={{ color: colors.text }} className="font-jakarta-bold text-base leading-6">
                      {formatMathText(activeCard.question)}
                    </Text>

                    <View className="gap-1.5 pt-1">
                      {activeCard.options.map((opt, idx) => {
                        const isWrongPick = idx === activeCard.user_wrong_index;
                        return (
                          <View
                            key={`${activeCard.id}_opt_${idx}`}
                            style={{
                              backgroundColor: isWrongPick
                                ? isDark
                                  ? '#4C0519'
                                  : '#FFF1F2'
                                : colors.inputBg,
                              borderColor: isWrongPick
                                ? isDark
                                  ? '#9F1239'
                                  : '#FECDD3'
                                : colors.border,
                            }}
                            className="flex-row items-center gap-2 rounded-xl border px-3 py-2">
                            <Text
                              style={{
                                color: isWrongPick
                                  ? isDark
                                    ? '#FDA4AF'
                                    : '#BE123C'
                                  : colors.textSecondary,
                              }}
                              className="font-jakarta-bold text-xs">
                              {OPTION_LETTERS[idx] ?? idx + 1}.
                            </Text>
                            <Text
                              style={{
                                color: isWrongPick ? (isDark ? '#FFE4E6' : '#881337') : colors.text,
                              }}
                              className="flex-1 font-jakarta text-xs">
                              {formatMathText(opt)}
                            </Text>
                            {isWrongPick ? (
                              <Text className="font-jakarta-bold text-[10px] text-rose-500">
                                Your pick
                              </Text>
                            ) : null}
                          </View>
                        );
                      })}
                    </View>
                  </View>

                  <Text
                    style={{ color: colors.accent }}
                    className="mt-4 text-center font-jakarta-semibold text-xs">
                    Tap card to reveal answer &amp; explanation
                  </Text>
                </Animated.View>

                {/* Back Face: Correct Answer & Explanation */}
                <Animated.View
                  style={[
                    backAnimatedStyle,
                    CARD_SHADOW,
                    {
                      backfaceVisibility: 'hidden',
                      backgroundColor: isDark ? '#0B2922' : '#F0FDF4',
                      borderColor: isDark ? '#065F46' : '#BBF7D0',
                      shadowColor: colors.shadowColor,
                    },
                  ]}
                  pointerEvents={flipped ? 'auto' : 'none'}
                  className="absolute inset-0 min-h-[290px] justify-between rounded-[20px] border p-5">
                  <View className="gap-3">
                    <View className="flex-row items-center justify-between">
                      <Text
                        style={{ color: isDark ? '#34D399' : '#047857' }}
                        className="font-jakarta-bold text-[11px] uppercase tracking-wider">
                        CORRECT ANSWER
                      </Text>
                      <RotateCw size={15} color={isDark ? '#34D399' : '#059669'} />
                    </View>

                    <View
                      style={{
                        backgroundColor: colors.card,
                        borderColor: isDark ? '#10B981' : '#6EE7B7',
                      }}
                      className="rounded-xl border p-3.5">
                      <Text
                        style={{ color: isDark ? '#6EE7B7' : '#064E3B' }}
                        className="font-jakarta-bold text-sm">
                        {correctLetter ? `${correctLetter}. ` : ''}
                        {formatMathText(correctOptionText)}
                      </Text>
                    </View>

                    <View
                      style={{
                        backgroundColor: colors.card,
                        borderColor: isDark ? '#065F46' : '#A7F3D0',
                      }}
                      className="rounded-xl border p-3.5">
                      <Text
                        style={{ color: isDark ? '#34D399' : '#047857' }}
                        className="font-jakarta-bold text-[11px] uppercase tracking-wider">
                        Explanation
                      </Text>
                      <Text
                        style={{ color: colors.text }}
                        className="mt-1 font-jakarta text-xs leading-5">
                        {formatMathText(activeCard.explanation?.trim()) ||
                          'Review the formula or concept behind this choice, then mark it mastered when you feel confident.'}
                      </Text>
                    </View>
                  </View>

                  <Text
                    style={{ color: isDark ? '#34D399' : '#047857' }}
                    className="mt-3 text-center font-jakarta-semibold text-xs">
                    Tap card to flip back to question
                  </Text>
                </Animated.View>
              </Pressable>
            </View>

            {/* Action Buttons */}
            <View className="flex-row gap-2.5 pt-1">
              <SpringPressable
                containerClassName="flex-1"
                onPress={handleReviewAgain}
                disabled={busyId === activeCard.id}
                style={{
                  backgroundColor: isDark ? '#451A03' : '#FFFBEB',
                  borderColor: isDark ? '#78350F' : '#FDE68A',
                }}
                className="min-h-[48px] flex-row items-center justify-center gap-2 rounded-2xl border px-3 py-3">
                <RotateCcw size={16} color={isDark ? '#FBBF24' : '#B45309'} />
                <Text
                  style={{ color: isDark ? '#FDE68A' : '#78350F' }}
                  className="font-jakarta-bold text-xs">
                  Review Again
                </Text>
              </SpringPressable>

              <SpringPressable
                containerClassName="flex-1"
                onPress={() => void handleMastered()}
                disabled={busyId === activeCard.id}
                className="min-h-[48px] flex-row items-center justify-center gap-2 rounded-2xl bg-[#059669] px-3 py-3 disabled:opacity-60">
                <CheckCircle2 size={16} color="#FFFFFF" />
                <Text className="font-jakarta-bold text-xs text-white">
                  {busyId === activeCard.id ? 'Saving...' : 'Got it (Mastered)'}
                </Text>
              </SpringPressable>
            </View>
          </View>
        </AnimatedSection>
      ) : (
        <SurfaceCard className="items-center gap-3 p-6">
          <View
            style={{ backgroundColor: isDark ? '#451A03' : '#FFFBEB' }}
            className="h-14 w-14 items-center justify-center rounded-2xl">
            <Layers size={26} color="#D97706" />
          </View>
          <Text style={{ color: colors.text }} className="text-center font-jakarta-bold text-base">
            Mistake Bank is clear!
          </Text>
          <Text
            style={{ color: colors.textSecondary }}
            className="text-center font-jakarta text-xs leading-5">
            Any question you miss in AI Quizzes or EUEE Exam Prep is automatically saved here as a
            flashcard so you never repeat the same mistake twice.
          </Text>
          <SpringPressable
            onPress={() => router.push('/(student)/learn')}
            style={{ backgroundColor: colors.accent }}
            className="mt-1 flex-row items-center gap-2 rounded-xl px-4 py-2.5">
            <Sparkles size={15} color="#D9A441" />
            <Text className="font-jakarta-bold text-xs text-white">Practice in Learn</Text>
          </SpringPressable>
        </SurfaceCard>
      )}
    </View>
  );
}

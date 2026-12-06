import { CheckCircle2, RotateCcw, Trophy, XCircle } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import {
  AnimatedProgressBar,
  SpringPressable,
  SurfaceCard,
} from '@/components/ui/AnimatedPrimitives';
import { formatGradeLabel, formatSubjectLabel, getSubjectMeta } from '@/constants/curriculum';
import { saveContinueStudying } from '@/lib/continue-studying';
import { listPracticeQuestions, recordPracticeAttempt } from '@/lib/student-repo';
import { useApp } from '@/providers/AppProvider';
import type { PracticeQuestion } from '@/types/database';

type QuestionItem = Omit<PracticeQuestion, 'review_status' | 'deleted_at'>;

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E'] as const;

export function PracticeTab({
  subject,
  grade,
  resumeIndex,
}: {
  subject: string;
  grade: string;
  resumeIndex?: number;
}) {
  const { session, dataVersion, notifyLocalChange } = useApp();
  const userId = session?.user?.id;

  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [score, setScore] = useState({ correct: 0, total: 0 });

  const load = useCallback(async () => {
    const items = await listPracticeQuestions({ subject, grade });
    setQuestions(items);
    const safeStart =
      typeof resumeIndex === 'number' && resumeIndex >= 0 && resumeIndex < items.length
        ? resumeIndex
        : 0;
    setIndex(safeStart);
    setSelected(null);
  }, [subject, grade, resumeIndex]);

  useEffect(() => {
    void load();
  }, [load, dataVersion]);

  const current = questions[index] ?? null;
  const quizPercent =
    questions.length > 0
      ? Math.round(((index + (selected !== null ? 1 : 0)) / questions.length) * 100)
      : 0;

  async function handleAnswer(optionIdx: number) {
    if (!current || selected !== null || !userId) return;
    setSelected(optionIdx);
    const isCorrect = optionIdx === current.correct_index;
    setScore((prev) => ({
      correct: prev.correct + (isCorrect ? 1 : 0),
      total: prev.total + 1,
    }));

    await recordPracticeAttempt({
      userId,
      questionId: current.id,
      subject: current.subject,
      topic: current.topic,
      selectedIndex: optionIdx,
      isCorrect,
    });

    const nextIdx = index + 1 < questions.length ? index + 1 : 0;
    await saveContinueStudying(userId, {
      kind: 'quiz',
      subject: current.subject,
      grade: current.grade,
      title: `${formatSubjectLabel(current.subject)} · ${current.topic}`,
      itemId: current.id,
      currentIndex: nextIdx,
      totalItems: questions.length,
      progressPercent: Math.round(((index + 1) / Math.max(1, questions.length)) * 100),
      updatedAt: new Date().toISOString(),
    });

    await notifyLocalChange();
  }

  if (!current) {
    return (
      <SurfaceCard className="p-5">
        <Text className="font-jakarta-bold text-base text-[#0F1E36]">
          No questions for this filter
        </Text>
        <Text className="mt-1 font-jakarta text-xs text-slate-500">
          Switch Grade or Subject to &quot;All&quot; to practice cached offline questions.
        </Text>
      </SurfaceCard>
    );
  }

  const subjMeta = getSubjectMeta(current.subject);

  return (
    <View className="gap-4">
      <SurfaceCard className="gap-2.5 px-4 py-3.5">
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center gap-2">
            <View className="h-7 w-7 items-center justify-center rounded-lg bg-amber-50">
              <Trophy size={15} color="#D9A441" />
            </View>
            <Text className="font-jakarta-bold text-xs text-[#0F1E36]">
              Question {index + 1} of {questions.length}
            </Text>
          </View>
          <View className="rounded-full bg-blue-50 px-2.5 py-1">
            <Text className="font-jakarta-bold text-xs text-[#2563EB]">
              Score: {score.correct} / {score.total}
            </Text>
          </View>
        </View>
        <AnimatedProgressBar percent={quizPercent} color="#2563EB" height={7} />
      </SurfaceCard>

      <SurfaceCard className="p-5">
        <View
          style={{ backgroundColor: subjMeta?.badgeBg ?? '#DBEAFE' }}
          className="self-start rounded-full px-2.5 py-0.5">
          <Text
            style={{ color: subjMeta?.accent ?? '#2563EB' }}
            className="font-jakarta-bold text-[10px] uppercase tracking-wider">
            {formatSubjectLabel(current.subject)} · {formatGradeLabel(current.grade)} ·{' '}
            {current.topic}
          </Text>
        </View>

        <Text className="mt-2.5 font-jakarta-bold text-base leading-6 text-[#0F1E36]">
          {current.question}
        </Text>

        <View className="mt-4 gap-2.5">
          {current.options.map((opt, idx) => {
            const isPicked = selected === idx;
            const isAnswer = idx === current.correct_index;
            let containerClass = 'border-slate-200 bg-[#F4F6FB]';
            let badgeBg = 'bg-white border-slate-200';
            let badgeText = 'text-[#0F1E36]';

            if (selected !== null) {
              if (isAnswer) {
                containerClass = 'border-emerald-500 bg-emerald-50';
                badgeBg = 'bg-emerald-600 border-emerald-600';
                badgeText = 'text-white';
              } else if (isPicked) {
                containerClass = 'border-red-400 bg-red-50';
                badgeBg = 'bg-red-600 border-red-600';
                badgeText = 'text-white';
              }
            }

            return (
              <SpringPressable
                key={`${current.id}-${idx}`}
                onPress={() => void handleAnswer(idx)}
                disabled={selected !== null}
                className={`min-h-[52px] flex-row items-center gap-3 rounded-2xl border px-3.5 py-3 ${containerClass}`}>
                <View
                  className={`h-8 w-8 items-center justify-center rounded-full border ${badgeBg}`}>
                  <Text className={`font-jakarta-bold text-xs ${badgeText}`}>
                    {OPTION_LETTERS[idx] ?? idx + 1}
                  </Text>
                </View>

                <Text className="flex-1 font-jakarta-medium text-sm text-[#0F1E36]">{opt}</Text>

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
          <Animated.View
            entering={FadeInDown.duration(220).springify()}
            className={`mt-4 rounded-2xl border p-4 ${
              selected === current.correct_index
                ? 'border-emerald-200 bg-emerald-50/70'
                : 'border-red-200 bg-red-50/70'
            }`}>
            <View className="flex-row items-center gap-2">
              {selected === current.correct_index ? (
                <CheckCircle2 size={16} color="#16A34A" />
              ) : (
                <XCircle size={16} color="#DC2626" />
              )}
              <Text
                className={`font-jakarta-bold text-xs ${
                  selected === current.correct_index ? 'text-emerald-800' : 'text-red-800'
                }`}>
                {selected === current.correct_index ? 'Correct! Great work' : 'Explanation'}
              </Text>
            </View>

            <Text className="mt-1.5 font-jakarta text-xs leading-5 text-slate-700">
              {current.explanation}
            </Text>

            {selected !== current.correct_index ? (
              <Text className="mt-2 font-jakarta-semibold text-[11px] text-amber-800">
                Added a revision task for {current.topic} to your Study Planner.
              </Text>
            ) : null}

            <SpringPressable
              onPress={() => {
                setSelected(null);
                setIndex((prev) => (prev + 1 < questions.length ? prev + 1 : 0));
              }}
              className="mt-3.5 min-h-[44px] flex-row items-center justify-center gap-2 rounded-xl bg-[#2563EB]">
              {index + 1 >= questions.length ? <RotateCcw size={15} color="#FFFFFF" /> : null}
              <Text className="font-jakarta-semibold text-xs text-white">
                {index + 1 < questions.length ? 'Next question →' : 'Restart quiz'}
              </Text>
            </SpringPressable>
          </Animated.View>
        ) : null}
      </SurfaceCard>
    </View>
  );
}

import { CheckCircle2, RotateCcw, Trophy, XCircle } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { AnimatedProgressBar, SpringPressable } from '@/components/ui/AnimatedPrimitives';
import { saveContinueStudying } from '@/lib/continue-studying';
import { listPracticeQuestions, recordPracticeAttempt } from '@/lib/student-repo';
import { useApp } from '@/providers/AppProvider';
import type { PracticeQuestion } from '@/types/database';

type QuestionItem = Omit<PracticeQuestion, 'review_status' | 'deleted_at'>;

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
      title: `${current.subject.charAt(0).toUpperCase() + current.subject.slice(1)} · ${current.topic}`,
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
      <View className="rounded-2xl border border-slate-200 bg-white p-5">
        <Text className="text-base font-bold text-[#0F1E36]">No questions for this filter</Text>
        <Text className="mt-1 font-sans text-xs text-slate-500">
          Switch Grade or Subject to &quot;All&quot; to practice cached offline questions.
        </Text>
      </View>
    );
  }

  return (
    <View className="gap-4">
      <View className="rounded-2xl border border-slate-200 bg-white px-4 py-3 gap-2">
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center gap-2">
            <Trophy size={16} color="#D9A441" />
            <Text className="font-sans text-xs font-bold text-[#0F1E36]">
              Question {index + 1} of {questions.length}
            </Text>
          </View>
          <Text className="font-sans text-xs font-semibold text-[#2563EB]">
            Score: {score.correct} / {score.total}
          </Text>
        </View>
        <AnimatedProgressBar percent={quizPercent} />
      </View>

      <View className="rounded-2xl border border-slate-200 bg-white p-5">
        <Text className="font-sans text-[11px] font-bold uppercase tracking-wider text-[#2563EB]">
          {current.subject} · Grade {current.grade} · {current.topic}
        </Text>
        <Text className="mt-2 text-base font-bold leading-6 text-[#0F1E36]">
          {current.question}
        </Text>

        <View className="mt-4 gap-2.5">
          {current.options.map((opt, idx) => {
            const isPicked = selected === idx;
            const isAnswer = idx === current.correct_index;
            let containerClass = 'border-slate-200 bg-slate-50';
            if (selected !== null) {
              if (isAnswer) containerClass = 'border-green-500 bg-green-50';
              else if (isPicked) containerClass = 'border-red-400 bg-red-50';
            }

            return (
              <SpringPressable
                key={`${current.id}-${idx}`}
                onPress={() => void handleAnswer(idx)}
                disabled={selected !== null}
                className={`min-h-[48px] flex-row items-center justify-between rounded-xl border px-4 py-3 ${containerClass}`}>
                <Text className="flex-1 pr-2 font-sans text-sm font-medium text-[#0F1E36]">
                  {opt}
                </Text>
                {selected !== null && isAnswer ? (
                  <CheckCircle2 size={18} color="#16A34A" />
                ) : selected !== null && isPicked && !isAnswer ? (
                  <XCircle size={18} color="#DC2626" />
                ) : null}
              </SpringPressable>
            );
          })}
        </View>

        {selected !== null ? (
          <View className="mt-4 rounded-xl bg-slate-100 p-3.5">
            <Text className="text-xs font-bold text-[#0F1E36]">Explanation</Text>
            <Text className="mt-1 font-sans text-xs leading-4 text-slate-700">
              {current.explanation}
            </Text>
            {selected !== current.correct_index ? (
              <Text className="mt-2 font-sans text-[11px] font-semibold text-amber-800">
                Added a revision task for {current.topic} to your Study Planner.
              </Text>
            ) : null}

            <SpringPressable
              onPress={() => {
                setSelected(null);
                setIndex((prev) => (prev + 1 < questions.length ? prev + 1 : 0));
              }}
              className="mt-3 min-h-[44px] flex-row items-center justify-center gap-2 rounded-xl bg-[#2563EB]">
              {index + 1 >= questions.length ? <RotateCcw size={15} color="#FFFFFF" /> : null}
              <Text className="font-sans text-xs font-semibold text-white">
                {index + 1 < questions.length ? 'Next question →' : 'Restart quiz'}
              </Text>
            </SpringPressable>
          </View>
        ) : null}
      </View>
    </View>
  );
}

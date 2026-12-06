import { Layers, Plus, RotateCw } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import Animated, {
  FadeInDown,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import {
  AnimatedSection,
  SpringPressable,
  SurfaceCard,
} from '@/components/ui/AnimatedPrimitives';
import { formatSubjectLabel, getSubjectMeta, SUBJECTS } from '@/constants/curriculum';
import { CARD_SHADOW } from '@/constants/theme';
import { createFlashcard, listFlashcards, reviewFlashcard } from '@/lib/student-repo';
import { useApp } from '@/providers/AppProvider';
import type { Flashcard } from '@/types/database';

export function FlashcardsTab() {
  const { session, dataVersion, notifyLocalChange } = useApp();
  const userId = session?.user?.id;

  const [cards, setCards] = useState<Flashcard[]>([]);
  const [flipped, setFlipped] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [cardSubject, setCardSubject] = useState<string>('general');

  const flipProgress = useSharedValue(0);

  const load = useCallback(async () => {
    if (!userId) return;
    setCards(await listFlashcards(userId));
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load, dataVersion]);

  const nowIso = new Date().toISOString();
  const dueCards = cards.filter((c) => c.due_at <= nowIso);
  const activeCard = dueCards[0] ?? null;

  function handleToggleFlip() {
    const next = !flipped;
    setFlipped(next);
    flipProgress.value = withSpring(next ? 180 : 0, { damping: 15, stiffness: 120 });
  }

  async function handleAddCard() {
    if (!userId || !front.trim() || !back.trim()) return;
    await createFlashcard({
      userId,
      front,
      back,
      subject: cardSubject === 'general' ? null : cardSubject,
    });
    setFront('');
    setBack('');
    setShowAdd(false);
    await notifyLocalChange();
  }

  async function handleReview(rating: 'again' | 'good' | 'easy') {
    if (!userId || !activeCard) return;
    await reviewFlashcard(userId, activeCard.id, rating);
    setFlipped(false);
    flipProgress.value = 0;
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

  const activeSubjectMeta = getSubjectMeta(activeCard?.subject);

  return (
    <View className="gap-4">
      <AnimatedSection index={0}>
        <View className="flex-row items-center justify-between">
          <View>
            <Text className="font-jakarta-bold text-base text-[#0F1E36]">Flashcard Review</Text>
            <Text className="font-jakarta text-xs text-slate-500">
              {dueCards.length} due now · {cards.length} total
            </Text>
          </View>
          <SpringPressable
            onPress={() => setShowAdd(!showAdd)}
            className="flex-row items-center gap-1 rounded-xl bg-[#0F1E36] px-3 py-2">
            <Plus size={14} color="#FFFFFF" />
            <Text className="font-jakarta-semibold text-xs text-white">
              {showAdd ? 'Close' : 'Add card'}
            </Text>
          </SpringPressable>
        </View>
      </AnimatedSection>

      {showAdd ? (
        <Animated.View entering={FadeInDown.duration(200)}>
          <SurfaceCard className="gap-3 p-4">
            <TextInput
              className="min-h-[44px] rounded-xl border border-slate-200 bg-[#F4F6FB] px-3.5 font-jakarta text-sm text-slate-900"
              placeholder="Front (Question or term)"
              placeholderTextColor="#94A3B8"
              value={front}
              onChangeText={setFront}
            />
            <TextInput
              className="min-h-[70px] rounded-xl border border-slate-200 bg-[#F4F6FB] p-3.5 font-jakarta text-sm text-slate-900"
              placeholder="Back (Answer or formula)"
              placeholderTextColor="#94A3B8"
              multiline
              value={back}
              onChangeText={setBack}
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingRight: 16 }}>
              <View className="flex-row gap-1.5">
                <SpringPressable
                  onPress={() => setCardSubject('general')}
                  className={`rounded-full px-3 py-1.5 ${
                    cardSubject === 'general' ? 'bg-[#0F1E36]' : 'bg-[#F4F6FB]'
                  }`}>
                  <Text
                    className={`font-jakarta-medium text-xs ${
                      cardSubject === 'general' ? 'text-white' : 'text-slate-700'
                    }`}>
                    General
                  </Text>
                </SpringPressable>
                {SUBJECTS.map((s) => (
                  <SpringPressable
                    key={s.id}
                    onPress={() => setCardSubject(s.id)}
                    className={`rounded-full px-3 py-1.5 ${
                      cardSubject === s.id ? 'bg-[#2563EB]' : 'bg-[#F4F6FB]'
                    }`}>
                    <Text
                      className={`font-jakarta-medium text-xs ${
                        cardSubject === s.id ? 'text-white' : 'text-slate-700'
                      }`}>
                      {s.name}
                    </Text>
                  </SpringPressable>
                ))}
              </View>
            </ScrollView>
            <SpringPressable
              onPress={() => void handleAddCard()}
              className="min-h-[44px] items-center justify-center rounded-xl bg-[#2563EB]">
              <Text className="font-jakarta-semibold text-sm text-white">Save flashcard</Text>
            </SpringPressable>
          </SurfaceCard>
        </Animated.View>
      ) : null}

      {activeCard ? (
        <AnimatedSection index={1} className="gap-4">
          {/* Top header: Subject badge + Card count */}
          <View className="flex-row items-center justify-between px-1">
            <View
              style={{ backgroundColor: activeSubjectMeta?.badgeBg ?? '#DBEAFE' }}
              className="rounded-full px-3 py-1">
              <Text
                style={{ color: activeSubjectMeta?.accent ?? '#2563EB' }}
                className="font-jakarta-bold text-[11px] uppercase">
                {formatSubjectLabel(activeCard.subject)}
              </Text>
            </View>
            <Text className="font-jakarta-semibold text-xs text-slate-500">
              Card 1 of {dueCards.length}
            </Text>
          </View>

          {/* Stacked card depth layers + 3D Flip Card */}
          <View className="relative pb-3">
            {dueCards.length > 2 ? (
              <View
                className="absolute left-4 right-4 top-3 h-[220px] rounded-[20px] border border-slate-200 bg-slate-100"
              />
            ) : null}
            {dueCards.length > 1 ? (
              <View
                className="absolute left-2 right-2 top-1.5 h-[220px] rounded-[20px] border border-slate-200 bg-slate-50"
              />
            ) : null}

            <Pressable onPress={handleToggleFlip} className="min-h-[220px]">
              <View className="relative min-h-[220px]">
                <Animated.View
                  style={[
                    CARD_SHADOW,
                    frontAnimatedStyle,
                    { backfaceVisibility: 'hidden' },
                  ]}
                  className="absolute inset-0 items-center justify-center rounded-[20px] border border-slate-200 bg-white p-6">
                  <View className="mb-3 flex-row items-center gap-1.5 rounded-full bg-[#F4F6FB] px-3 py-1">
                    <RotateCw size={12} color="#475569" />
                    <Text className="font-jakarta-semibold text-[11px] uppercase text-slate-600">
                      Prompt · Tap to reveal
                    </Text>
                  </View>
                  <Text className="text-center font-jakarta-bold text-lg leading-6 text-[#0F1E36]">
                    {activeCard.front}
                  </Text>
                </Animated.View>

                <Animated.View
                  style={[
                    CARD_SHADOW,
                    backAnimatedStyle,
                    { backfaceVisibility: 'hidden' },
                  ]}
                  className="absolute inset-0 items-center justify-center rounded-[20px] border border-blue-200 bg-blue-50 p-6">
                  <View className="mb-3 flex-row items-center gap-1.5 rounded-full bg-white px-3 py-1">
                    <RotateCw size={12} color="#2563EB" />
                    <Text className="font-jakarta-semibold text-[11px] uppercase text-[#2563EB]">
                      Answer · Tap to flip
                    </Text>
                  </View>
                  <Text className="text-center font-jakarta-bold text-lg leading-6 text-[#0F1E36]">
                    {activeCard.back}
                  </Text>
                </Animated.View>
              </View>
            </Pressable>
          </View>

          {flipped ? (
            <Animated.View entering={FadeInDown.duration(180)} className="flex-row gap-2.5">
              <SpringPressable
                containerClassName="flex-1"
                onPress={() => void handleReview('again')}
                className="min-h-[48px] items-center justify-center rounded-xl border border-red-200 bg-red-50">
                <Text className="font-jakarta-bold text-xs text-red-700">Again (10m)</Text>
              </SpringPressable>
              <SpringPressable
                containerClassName="flex-1"
                onPress={() => void handleReview('good')}
                className="min-h-[48px] items-center justify-center rounded-xl bg-[#2563EB]">
                <Text className="font-jakarta-bold text-xs text-white">Good</Text>
              </SpringPressable>
              <SpringPressable
                containerClassName="flex-1"
                onPress={() => void handleReview('easy')}
                className="min-h-[48px] items-center justify-center rounded-xl bg-[#16A34A]">
                <Text className="font-jakarta-bold text-xs text-white">Easy</Text>
              </SpringPressable>
            </Animated.View>
          ) : (
            <Text className="text-center font-jakarta text-xs text-slate-400">
              Tap the card to flip and grade your recall
            </Text>
          )}
        </AnimatedSection>
      ) : (
        <SurfaceCard className="items-center p-6">
          <View className="h-12 w-12 items-center justify-center rounded-2xl bg-blue-50">
            <Layers size={24} color="#2563EB" />
          </View>
          <Text className="mt-3 font-jakarta-bold text-sm text-[#0F1E36]">All caught up!</Text>
          <Text className="mt-1 text-center font-jakarta text-xs text-slate-500">
            No flashcards are due right now. Add custom cards above or generate decks from notes.
          </Text>
        </SurfaceCard>
      )}
    </View>
  );
}

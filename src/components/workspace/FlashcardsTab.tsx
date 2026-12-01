import { Layers, Plus, RotateCw } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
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

  async function handleAddCard() {
    if (!userId || !front.trim() || !back.trim()) return;
    await createFlashcard({
      userId,
      front,
      back,
      subject: null,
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
    await notifyLocalChange();
  }

  return (
    <View className="gap-4">
      <View className="flex-row items-center justify-between">
        <View>
          <Text className="text-base font-bold text-[#0F1E36]">Flashcard Review</Text>
          <Text className="text-xs text-slate-500">
            {dueCards.length} due now · {cards.length} total
          </Text>
        </View>
        <Pressable
          onPress={() => setShowAdd(!showAdd)}
          className="flex-row items-center gap-1 rounded-xl bg-[#0F1E36] px-3 py-2">
          <Plus size={14} color="#FFFFFF" />
          <Text className="text-xs font-semibold text-white">
            {showAdd ? 'Close' : 'Add card'}
          </Text>
        </Pressable>
      </View>

      {showAdd ? (
        <View className="rounded-2xl border border-slate-200 bg-white p-4 gap-3">
          <TextInput
            className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900"
            placeholder="Front (Question or term)"
            placeholderTextColor="#94A3B8"
            value={front}
            onChangeText={setFront}
          />
          <TextInput
            className="min-h-[70px] rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm text-slate-900"
            placeholder="Back (Answer or formula)"
            placeholderTextColor="#94A3B8"
            multiline
            value={back}
            onChangeText={setBack}
          />
          <Pressable
            onPress={handleAddCard}
            className="min-h-[44px] items-center justify-center rounded-xl bg-[#2563EB]">
            <Text className="text-sm font-semibold text-white">Save flashcard</Text>
          </Pressable>
        </View>
      ) : null}

      {activeCard ? (
        <View className="gap-3">
          <Pressable
            onPress={() => setFlipped(!flipped)}
            className="min-h-[200px] items-center justify-center rounded-2xl border border-slate-200 bg-white p-6">
            <View className="mb-3 flex-row items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1">
              <RotateCw size={12} color="#475569" />
              <Text className="text-[11px] font-semibold uppercase text-slate-600">
                {flipped ? 'Answer · Tap to flip' : 'Prompt · Tap to reveal'}
              </Text>
            </View>
            <Text className="text-center text-lg font-bold leading-6 text-[#0F1E36]">
              {flipped ? activeCard.back : activeCard.front}
            </Text>
          </Pressable>

          {flipped ? (
            <View className="flex-row gap-2.5">
              <Pressable
                onPress={() => void handleReview('again')}
                className="flex-1 min-h-[46px] items-center justify-center rounded-xl border border-red-200 bg-red-50">
                <Text className="text-xs font-bold text-red-700">Again (10m)</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleReview('good')}
                className="flex-1 min-h-[46px] items-center justify-center rounded-xl bg-[#2563EB]">
                <Text className="text-xs font-bold text-white">Good</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleReview('easy')}
                className="flex-1 min-h-[46px] items-center justify-center rounded-xl bg-[#16A34A]">
                <Text className="text-xs font-bold text-white">Easy</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : (
        <View className="items-center rounded-2xl border border-slate-200 bg-white p-6">
          <Layers size={24} color="#2563EB" />
          <Text className="mt-2 text-sm font-bold text-[#0F1E36]">All caught up!</Text>
          <Text className="mt-1 text-center text-xs text-slate-500">
            No flashcards are due right now. Add custom cards above or generate decks from notes.
          </Text>
        </View>
      )}
    </View>
  );
}

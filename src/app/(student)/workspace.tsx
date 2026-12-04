import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { FlashcardsTab } from '@/components/workspace/FlashcardsTab';
import { NotesTab } from '@/components/workspace/NotesTab';
import { PlannerTab } from '@/components/workspace/PlannerTab';

type WorkspaceTab = 'planner' | 'notes' | 'flashcards';

export default function WorkspaceScreen() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<WorkspaceTab>('planner');

  useEffect(() => {
    if (params.tab === 'notes' || params.tab === 'flashcards' || params.tab === 'planner') {
      setTab(params.tab);
    }
  }, [params.tab]);

  return (
    <ScrollView
      className="flex-1 bg-[#F7F8FC]"
      contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
      keyboardShouldPersistTaps="handled">
      <Text className="text-2xl font-bold text-[#0F1E36]">Study Workspace</Text>
      <Text className="mt-1 text-sm text-slate-500">
        Offline-first planner, private notes &amp; spaced-repetition cards.
      </Text>

      <View className="mt-4 mb-4 flex-row rounded-xl bg-slate-200 p-1">
        {(
          [
            ['planner', 'Planner'],
            ['notes', 'Notes'],
            ['flashcards', 'Flashcards'],
          ] as [WorkspaceTab, string][]
        ).map(([key, label]) => (
          <Pressable
            key={key}
            onPress={() => setTab(key)}
            className={`flex-1 items-center rounded-lg py-2.5 ${tab === key ? 'bg-white' : ''}`}>
            <Text className="text-xs font-semibold text-[#0F1E36]">{label}</Text>
          </Pressable>
        ))}
      </View>

      {tab === 'planner' ? (
        <PlannerTab />
      ) : tab === 'notes' ? (
        <NotesTab />
      ) : (
        <FlashcardsTab />
      )}
    </ScrollView>
  );
}

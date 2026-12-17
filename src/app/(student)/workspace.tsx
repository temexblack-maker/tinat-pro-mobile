import { useLocalSearchParams } from 'expo-router';
import { CalendarDays, FileText, Layers } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { AnimatedSection, SpringPressable } from '@/components/ui/AnimatedPrimitives';
import { FlashcardsTab } from '@/components/workspace/FlashcardsTab';
import { NotesTab } from '@/components/workspace/NotesTab';
import { PlannerTab } from '@/components/workspace/PlannerTab';
import { CARD_SHADOW } from '@/constants/theme';
import { useAppTheme } from '@/providers/ThemeProvider';

type WorkspaceTab = 'planner' | 'notes' | 'flashcards';

export default function WorkspaceScreen() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const { colors } = useAppTheme();
  const [tab, setTab] = useState<WorkspaceTab>('planner');

  useEffect(() => {
    if (params.tab === 'notes' || params.tab === 'flashcards' || params.tab === 'planner') {
      setTab(params.tab);
    }
  }, [params.tab]);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: 16, paddingBottom: 36 }}
      keyboardShouldPersistTaps="handled">
      <AnimatedSection index={0}>
        <Text style={{ color: colors.text }} className="font-jakarta-bold text-2xl">
          Study Workspace
        </Text>
        <Text style={{ color: colors.textSecondary }} className="mt-1 font-jakarta text-sm">
          Offline-first planner, private notes &amp; spaced-repetition cards.
        </Text>
      </AnimatedSection>

      <AnimatedSection index={1} className="mt-4 mb-4">
        <View className="flex-row gap-2.5">
          {(
            [
              ['planner', 'Planner', CalendarDays, '#2563EB'],
              ['notes', 'Notes', FileText, '#059669'],
              ['flashcards', 'Flashcards', Layers, '#D97706'],
            ] as const
          ).map(([key, label, Icon, accent]) => {
            const active = tab === key;
            return (
              <SpringPressable
                key={key}
                containerClassName="flex-1"
                onPress={() => setTab(key)}
                style={[
                  {
                    minHeight: 52,
                    paddingVertical: 12,
                    gap: 8,
                    backgroundColor: active ? colors.accent : colors.card,
                    borderColor: active ? colors.accent : colors.border,
                    shadowColor: colors.shadowColor,
                  },
                  active ? CARD_SHADOW : undefined,
                ]}
                className="items-center justify-center rounded-2xl border px-2">
                <Icon size={18} color={active ? '#FFFFFF' : accent} />
                <Text
                  style={{ color: active ? '#FFFFFF' : colors.text }}
                  className="font-jakarta-bold text-xs">
                  {label}
                </Text>
              </SpringPressable>
            );
          })}
        </View>
      </AnimatedSection>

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

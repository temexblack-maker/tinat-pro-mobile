import { useRouter } from 'expo-router';
import { ArrowLeft, Bell } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SpringPressable, SurfaceCard } from '@/components/ui/AnimatedPrimitives';
import { formatGradeLabel } from '@/constants/curriculum';
import { CARD_SHADOW } from '@/constants/theme';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';
import { useAppTheme } from '@/providers/ThemeProvider';

interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  target_grade: string | null;
  created_at: string;
}

export default function NotificationsScreen() {
  const router = useRouter();
  const { isOnline } = useApp();
  const { colors } = useAppTheme();
  const [items, setItems] = useState<AnnouncementItem[]>([]);

  useEffect(() => {
    if (!isOnline || !isSupabaseConfigured) return;
    supabase
      .from('announcements')
      .select('id, title, body, target_grade, created_at')
      .order('created_at', { ascending: false })
      .limit(30)
      .then(({ data }) => {
        if (data) setItems(data as AnnouncementItem[]);
      });
  }, [isOnline]);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
      <View className="flex-row items-center gap-3">
        <SpringPressable
          onPress={() => router.back()}
          className="h-10 w-10 items-center justify-center rounded-xl border"
          style={[
            CARD_SHADOW,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              shadowColor: colors.shadowColor,
            },
          ]}>
          <ArrowLeft size={18} color={colors.text} />
        </SpringPressable>
        <Text style={{ color: colors.text }} className="font-jakarta-bold text-xl">
          Notifications
        </Text>
      </View>

      <View className="mt-4 gap-3">
        {items.length > 0 ? (
          items.map((a) => (
            <SurfaceCard key={a.id} className="p-4">
              <View className="flex-row items-center gap-2">
                <Bell size={15} color={colors.accent} />
                <Text style={{ color: colors.text }} className="flex-1 font-jakarta-bold text-sm">
                  {a.title}
                </Text>
              </View>
              <Text style={{ color: colors.textSecondary }} className="mt-1.5 font-jakarta text-xs leading-5">
                {a.body}
              </Text>
              <Text style={{ color: colors.textSecondary }} className="mt-2 font-jakarta text-[11px]">
                {new Date(a.created_at).toLocaleDateString()}
                {a.target_grade ? ` · ${formatGradeLabel(a.target_grade)}` : ''}
              </Text>
            </SurfaceCard>
          ))
        ) : (
          <SurfaceCard className="p-5">
            <Text style={{ color: colors.textSecondary }} className="font-jakarta text-sm">
              No announcements right now. Official updates and tutorials from Tinat Pro appear here.
            </Text>
          </SurfaceCard>
        )}
      </View>
    </ScrollView>
  );
}

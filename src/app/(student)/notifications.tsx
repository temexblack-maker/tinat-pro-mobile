import { useRouter } from 'expo-router';
import { ArrowLeft, Bell } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SpringPressable, SurfaceCard } from '@/components/ui/AnimatedPrimitives';
import { formatGradeLabel } from '@/constants/curriculum';
import { CARD_SHADOW } from '@/constants/theme';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';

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
      className="flex-1 bg-[#F4F6FB]"
      contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
      <View className="flex-row items-center gap-3">
        <SpringPressable
          onPress={() => router.back()}
          className="h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white"
          style={CARD_SHADOW}>
          <ArrowLeft size={18} color="#0F1E36" />
        </SpringPressable>
        <Text className="font-jakarta-bold text-xl text-[#0F1E36]">Notifications</Text>
      </View>

      <View className="mt-4 gap-3">
        {items.length > 0 ? (
          items.map((a) => (
            <SurfaceCard key={a.id} className="p-4">
              <View className="flex-row items-center gap-2">
                <Bell size={15} color="#2563EB" />
                <Text className="flex-1 font-jakarta-bold text-sm text-[#0F1E36]">{a.title}</Text>
              </View>
              <Text className="mt-1.5 font-jakarta text-xs leading-5 text-slate-600">{a.body}</Text>
              <Text className="mt-2 font-jakarta text-[11px] text-slate-400">
                {new Date(a.created_at).toLocaleDateString()}
                {a.target_grade ? ` · ${formatGradeLabel(a.target_grade)}` : ''}
              </Text>
            </SurfaceCard>
          ))
        ) : (
          <SurfaceCard className="p-5">
            <Text className="font-jakarta text-sm text-slate-500">
              No announcements right now. Official updates and tutorials from Tinat Pro appear here.
            </Text>
          </SurfaceCard>
        )}
      </View>
    </ScrollView>
  );
}

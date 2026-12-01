import { useRouter } from 'expo-router';
import { ArrowLeft, Bell } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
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
      className="flex-1 bg-[#F7F8FC]"
      contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
      <View className="flex-row items-center gap-3">
        <Pressable
          onPress={() => router.back()}
          className="h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white">
          <ArrowLeft size={18} color="#0F1E36" />
        </Pressable>
        <Text className="text-xl font-bold text-[#0F1E36]">Notifications</Text>
      </View>

      <View className="mt-4 gap-3">
        {items.length > 0 ? (
          items.map((a) => (
            <View key={a.id} className="rounded-2xl border border-slate-200 bg-white p-4">
              <View className="flex-row items-center gap-2">
                <Bell size={15} color="#2563EB" />
                <Text className="flex-1 text-sm font-bold text-[#0F1E36]">{a.title}</Text>
              </View>
              <Text className="mt-1.5 text-xs leading-5 text-slate-600">{a.body}</Text>
              <Text className="mt-2 text-[11px] text-slate-400">
                {new Date(a.created_at).toLocaleDateString()}
                {a.target_grade ? ` · Grade ${a.target_grade}` : ''}
              </Text>
            </View>
          ))
        ) : (
          <View className="rounded-2xl border border-slate-200 bg-white p-5">
            <Text className="text-sm text-slate-500">
              No announcements right now. Study reminders and admin updates appear here.
            </Text>
          </View>
        )}
      </View>
    </ScrollView>
  );
}

import { Redirect, Tabs, useRouter } from 'expo-router';
import { BookCheck, CreditCard, Eye, LayoutGrid, LogOut, ShieldAlert } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp } from '@/providers/AppProvider';

export default function AdminLayout() {
  const router = useRouter();
  const { session, profile, previewAsStudent, setPreviewAsStudent, signOut } = useApp();

  if (!session) {
    return <Redirect href="/(auth)/sign-in" />;
  }

  if (profile && profile.role !== 'admin') {
    return <Redirect href="/(student)/today" />;
  }

  if (previewAsStudent) {
    return <Redirect href="/(student)/today" />;
  }

  return (
    <SafeAreaView className="flex-1 bg-[#F7F8FC]" edges={['top']}>
      <View className="flex-row items-center justify-between bg-[#0F1E36] px-4 py-3">
        <View>
          <Text className="text-[11px] font-semibold uppercase tracking-wider text-[#D9A441]">
            Admin Dashboard
          </Text>
          <Text className="text-sm font-bold text-white">{profile?.email}</Text>
        </View>
        <View className="flex-row items-center gap-2">
          <Pressable
            onPress={async () => {
              await setPreviewAsStudent(true);
              router.replace('/(student)/today');
            }}
            className="flex-row items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-2">
            <Eye size={14} color="#FFFFFF" />
            <Text className="text-xs font-semibold text-white">Student View</Text>
          </Pressable>
          <Pressable
            onPress={async () => {
              await signOut();
              router.replace('/(auth)/sign-in');
            }}
            className="rounded-lg bg-[#1B3154] p-2">
            <LogOut size={16} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>

      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: '#0F1E36',
          tabBarInactiveTintColor: '#64748B',
          tabBarStyle: {
            height: 64,
            paddingBottom: 8,
            paddingTop: 6,
            backgroundColor: '#FFFFFF',
            borderTopColor: '#E2E8F0',
          },
          tabBarLabelStyle: {
            fontSize: 11,
            fontWeight: '600',
          },
        }}>
        <Tabs.Screen
          name="overview"
          options={{
            title: 'Overview',
            tabBarIcon: ({ color, size }) => <LayoutGrid color={color} size={size} />,
          }}
        />
        <Tabs.Screen
          name="payments"
          options={{
            title: 'Payments',
            tabBarIcon: ({ color, size }) => <CreditCard color={color} size={size} />,
          }}
        />
        <Tabs.Screen
          name="content"
          options={{
            title: 'Content',
            tabBarIcon: ({ color, size }) => <BookCheck color={color} size={size} />,
          }}
        />
        <Tabs.Screen
          name="moderation"
          options={{
            title: 'Moderation',
            tabBarIcon: ({ color, size }) => <ShieldAlert color={color} size={size} />,
          }}
        />
      </Tabs>
    </SafeAreaView>
  );
}

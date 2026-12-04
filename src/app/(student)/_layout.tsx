import { Redirect, Tabs, usePathname, useRouter } from 'expo-router';
import { BookOpen, CalendarDays, LayoutDashboard, Sparkles, Timer } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp } from '@/providers/AppProvider';

export default function StudentLayout() {
  const router = useRouter();
  const pathname = usePathname();
  const {
    session,
    profile,
    previewAsStudent,
    setPreviewAsStudent,
    isOnline,
    syncStatus,
    pendingSyncCount,
  } = useApp();

  if (!session) {
    return <Redirect href="/(auth)/sign-in" />;
  }

  if (profile?.role === 'admin' && !previewAsStudent) {
    return <Redirect href="/(admin)/overview" />;
  }

  const needsOnboarding =
    profile?.role === 'student' && (!profile.grade || !profile.stream);
  const onOnboardingRoute = pathname.endsWith('/onboarding');

  if (needsOnboarding && !onOnboardingRoute) {
    return <Redirect href="/(student)/onboarding" />;
  }

  return (
    <SafeAreaView className="flex-1 bg-[#F7F8FC]" edges={['top']}>
      {profile?.role === 'admin' && previewAsStudent ? (
        <View className="flex-row items-center justify-between bg-[#0F1E36] px-4 py-2">
          <Text className="text-xs font-semibold text-[#D9A441]">
            Previewing Student Interface
          </Text>
          <Pressable
            onPress={async () => {
              await setPreviewAsStudent(false);
              router.replace('/(admin)/overview');
            }}
            className="rounded-lg bg-[#2563EB] px-3 py-1.5">
            <Text className="text-xs font-semibold text-white">Back to Admin</Text>
          </Pressable>
        </View>
      ) : null}

      {!isOnline ? (
        <View className="bg-amber-100 px-4 py-1.5">
          <Text className="text-center text-xs font-medium text-amber-900">
            Offline mode
            {pendingSyncCount > 0
              ? ` · ${pendingSyncCount} queued for sync`
              : ' · Changes saved locally'}
          </Text>
        </View>
      ) : syncStatus === 'syncing' ? (
        <View className="bg-blue-50 px-4 py-1">
          <Text className="text-center text-[11px] font-medium text-blue-700">
            Syncing study data with Supabase...
          </Text>
        </View>
      ) : null}

      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: '#2563EB',
          tabBarInactiveTintColor: '#64748B',
          tabBarStyle: onOnboardingRoute
            ? { display: 'none' }
            : {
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
          name="today"
          options={{
            title: 'Today',
            tabBarIcon: ({ color, size }) => <LayoutDashboard color={color} size={size} />,
          }}
        />
        <Tabs.Screen
          name="learn"
          options={{
            title: 'Subjects',
            tabBarIcon: ({ color, size }) => <BookOpen color={color} size={size} />,
          }}
        />
        <Tabs.Screen
          name="focus"
          options={{
            title: 'Focus',
            tabBarIcon: ({ color, size }) => <Timer color={color} size={size} />,
          }}
        />
        <Tabs.Screen
          name="workspace"
          options={{
            title: 'Planner',
            tabBarIcon: ({ color, size }) => <CalendarDays color={color} size={size} />,
          }}
        />
        <Tabs.Screen
          name="tutor"
          options={{
            title: 'AI Tutor',
            tabBarIcon: ({ color, size }) => <Sparkles color={color} size={size} />,
          }}
        />
        <Tabs.Screen name="account" options={{ href: null }} />
        <Tabs.Screen name="billing" options={{ href: null }} />
        <Tabs.Screen name="notifications" options={{ href: null }} />
        <Tabs.Screen name="room" options={{ href: null }} />
        <Tabs.Screen name="onboarding" options={{ href: null }} />
      </Tabs>
    </SafeAreaView>
  );
}

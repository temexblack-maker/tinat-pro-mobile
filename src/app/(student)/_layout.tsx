import { Redirect, Tabs, usePathname, useRouter } from 'expo-router';
import { BookOpen, CalendarDays, LayoutDashboard, Sparkles, Timer } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CARD_SHADOW, FontFamily } from '@/constants/theme';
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

  const [showSyncedPill, setShowSyncedPill] = useState(false);
  const prevSyncStatus = useRef(syncStatus);

  useEffect(() => {
    if (prevSyncStatus.current === 'syncing' && syncStatus === 'idle' && isOnline) {
      setShowSyncedPill(true);
      const timer = setTimeout(() => setShowSyncedPill(false), 2000);
      prevSyncStatus.current = syncStatus;
      return () => clearTimeout(timer);
    }
    prevSyncStatus.current = syncStatus;
    return undefined;
  }, [syncStatus, isOnline]);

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
    <SafeAreaView className="flex-1 bg-[#F4F6FB]" edges={['top']}>
      {profile?.role === 'admin' && previewAsStudent ? (
        <View className="flex-row items-center justify-between bg-[#0F1E36] px-4 py-2">
          <Text className="font-jakarta-semibold text-xs text-[#D9A441]">
            Previewing Student Interface
          </Text>
          <Pressable
            onPress={async () => {
              await setPreviewAsStudent(false);
              router.replace('/(admin)/overview');
            }}
            className="rounded-lg bg-[#2563EB] px-3 py-1.5">
            <Text className="font-jakarta-semibold text-xs text-white">Back to Admin</Text>
          </Pressable>
        </View>
      ) : null}

      {!isOnline ? (
        <View className="bg-amber-100 px-4 py-1.5">
          <Text className="text-center font-jakarta-medium text-xs text-amber-900">
            Offline mode
            {pendingSyncCount > 0
              ? ` · ${pendingSyncCount} queued for sync`
              : ' · Changes saved locally'}
          </Text>
        </View>
      ) : syncStatus === 'syncing' ? (
        <Animated.View
          entering={FadeIn.duration(180)}
          exiting={FadeOut.duration(220)}
          className="items-center py-1">
          <View className="rounded-full bg-blue-50 px-3 py-0.5 border border-blue-100">
            <Text className="font-jakarta-medium text-[11px] text-[#2563EB]">
              Syncing study data...
            </Text>
          </View>
        </Animated.View>
      ) : showSyncedPill ? (
        <Animated.View
          entering={FadeIn.duration(180)}
          exiting={FadeOut.duration(300)}
          className="items-center py-1">
          <View className="rounded-full bg-emerald-50 px-3 py-0.5 border border-emerald-200">
            <Text className="font-jakarta-semibold text-[11px] text-emerald-700">
              Synced ✓
            </Text>
          </View>
        </Animated.View>
      ) : null}

      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: '#2563EB',
          tabBarInactiveTintColor: '#64748B',
          tabBarStyle: onOnboardingRoute
            ? { display: 'none' }
            : {
                height: 66,
                paddingBottom: 9,
                paddingTop: 7,
                backgroundColor: '#FFFFFF',
                borderTopColor: '#E2E8F0',
                ...CARD_SHADOW,
              },
          tabBarLabelStyle: {
            fontFamily: FontFamily.semibold,
            fontSize: 11,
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

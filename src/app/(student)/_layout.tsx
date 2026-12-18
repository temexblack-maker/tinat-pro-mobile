import { Redirect, Tabs, usePathname } from 'expo-router';
import { BookOpen, CalendarDays, LayoutDashboard, Sparkles, Timer } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { BootFallbackView } from '@/components/BootFallbackView';
import { CARD_SHADOW, FontFamily } from '@/constants/theme';
import { useApp } from '@/providers/AppProvider';
import { useAppTheme } from '@/providers/ThemeProvider';

export default function StudentLayout() {
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useAppTheme();
  const {
    loading,
    profileLoading,
    session,
    profile,
    previewAsStudent,
    isOnline,
    syncStatus,
    pendingSyncCount,
    forceUnblockLoading,
    signOut,
  } = useApp();

  const [dismissedError, setDismissedError] = useState(false);

  if (loading || (session && profileLoading && !profile)) {
    return (
      <BootFallbackView
        statusText={loading ? 'Checking session...' : 'Loading profile...'}
        onContinueAnyway={forceUnblockLoading}
        onSignOut={() => void signOut()}
      />
    );
  }

  if (!session) {
    return <Redirect href="/(auth)/sign-in" />;
  }

  if (profile?.role === 'admin' && !previewAsStudent) {
    return <Redirect href="/(admin)/overview" />;
  }

  const onOnboardingRoute = pathname.endsWith('/onboarding');
  const hideTabBar = onOnboardingRoute;
  const tabBottomPad = Math.max(insets.bottom, 8);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['top']}>
      {!isOnline ? (
        <View
          style={{
            backgroundColor: isDark ? '#422006' : '#FEF3C7',
          }}
          className="px-4 py-1.5">
          <Text
            style={{ color: isDark ? '#FDE68A' : '#78350F' }}
            className="text-center font-jakarta-medium text-xs">
            Offline mode
            {pendingSyncCount > 0
              ? ` · ${pendingSyncCount} queued for sync`
              : ' · Changes saved locally'}
          </Text>
        </View>
      ) : syncStatus === 'error' && !dismissedError ? (
        <Pressable
          onPress={() => setDismissedError(true)}
          style={{
            backgroundColor: isDark ? '#450A0A' : '#FEF2F2',
            borderBottomColor: isDark ? '#7F1D1D' : '#FEE2E2',
          }}
          className="border-b px-4 py-1.5">
          <Text
            style={{ color: isDark ? '#FECACA' : '#B91C1C' }}
            className="text-center font-jakarta-medium text-xs">
            Sync paused — your changes are saved locally. Tap to dismiss.
          </Text>
        </Pressable>
      ) : null}

      <Tabs
        backBehavior="history"
        screenOptions={{
          headerShown: false,
          tabBarHideOnKeyboard: true,
          tabBarActiveTintColor: colors.accent,
          tabBarInactiveTintColor: colors.textSecondary,
          tabBarStyle: hideTabBar
            ? { display: 'none' }
            : {
                height: 58 + tabBottomPad,
                paddingBottom: tabBottomPad,
                paddingTop: 7,
                backgroundColor: colors.tabBg,
                borderTopColor: colors.tabBorder,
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
            title: 'Learn',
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
        <Tabs.Screen name="notifications" options={{ href: null }} />
        <Tabs.Screen name="onboarding" options={{ href: null }} />
      </Tabs>
    </SafeAreaView>
  );
}

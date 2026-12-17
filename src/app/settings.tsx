import { Redirect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ProfileSettingsView } from '@/components/settings/ProfileSettingsView';
import { useApp } from '@/providers/AppProvider';
import { useAppTheme } from '@/providers/ThemeProvider';

export default function SettingsScreen() {
  const { session } = useApp();
  const { colors } = useAppTheme();

  if (!session) {
    return <Redirect href="/(auth)/sign-in" />;
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['top']}>
      <ProfileSettingsView />
    </SafeAreaView>
  );
}

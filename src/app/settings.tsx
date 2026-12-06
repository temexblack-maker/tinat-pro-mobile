import { Redirect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ProfileSettingsView } from '@/components/settings/ProfileSettingsView';
import { useApp } from '@/providers/AppProvider';

export default function SettingsScreen() {
  const { session } = useApp();

  if (!session) {
    return <Redirect href="/(auth)/sign-in" />;
  }

  return (
    <SafeAreaView className="flex-1 bg-[#F4F6FB]" edges={['top']}>
      <ProfileSettingsView />
    </SafeAreaView>
  );
}

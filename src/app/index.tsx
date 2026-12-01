import { Redirect } from 'expo-router';
import { ActivityIndicator, Text, View } from 'react-native';
import { useApp } from '@/providers/AppProvider';

export default function EntryGate() {
  const { loading, session, profile, previewAsStudent } = useApp();

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center bg-[#0F1E36] px-6">
        <Text className="text-3xl font-bold text-white">Tinat · ጥናት</Text>
        <Text className="mt-2 text-sm text-slate-300">Loading your learning space...</Text>
        <ActivityIndicator className="mt-6" size="large" color="#D9A441" />
      </View>
    );
  }

  if (!session) {
    return <Redirect href="/(auth)/sign-in" />;
  }

  if (profile?.role === 'admin' && !previewAsStudent) {
    return <Redirect href="/(admin)/overview" />;
  }

  return <Redirect href="/(student)/today" />;
}

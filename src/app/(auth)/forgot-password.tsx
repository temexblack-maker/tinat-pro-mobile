import { Link } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

export default function ForgotPasswordScreen() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  async function handleReset() {
    if (!isSupabaseConfigured) {
      setStatusMsg('Configure Supabase keys in .env first.');
      return;
    }
    setBusy(true);
    await supabase.auth.resetPasswordForEmail(email.trim()).catch(() => {});
    setBusy(false);
    setStatusMsg('If an account exists for that email, check your inbox for reset instructions.');
  }

  return (
    <SafeAreaView className="flex-1 bg-[#F7F8FC] px-6 pt-8">
      <Text className="text-2xl font-bold text-[#0F1E36]">Reset password</Text>
      <Text className="mt-1 text-sm text-slate-500">
        Enter your account email and we will send password reset instructions.
      </Text>

      <TextInput
        className="mt-6 min-h-[48px] rounded-xl border border-slate-200 bg-white px-4 text-base text-slate-900"
        placeholder="student@example.com"
        placeholderTextColor="#94A3B8"
        autoCapitalize="none"
        keyboardType="email-address"
        value={email}
        onChangeText={setEmail}
      />

      {statusMsg ? (
        <View className="mt-4 rounded-xl border border-slate-200 bg-white px-4 py-3">
          <Text className="text-sm text-slate-700">{statusMsg}</Text>
        </View>
      ) : null}

      <Pressable
        onPress={handleReset}
        disabled={busy || !email.trim()}
        className="mt-5 min-h-[50px] items-center justify-center rounded-xl bg-[#2563EB] disabled:opacity-50">
        {busy ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Text className="text-base font-semibold text-white">Send reset email</Text>
        )}
      </Pressable>

      <Link href="/(auth)/sign-in" asChild>
        <Pressable className="mt-4 items-center py-3">
          <Text className="text-sm font-semibold text-[#2563EB]">Back to Sign in</Text>
        </Pressable>
      </Link>
    </SafeAreaView>
  );
}

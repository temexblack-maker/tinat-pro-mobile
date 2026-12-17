import { Link, useRouter } from 'expo-router';
import { BookOpen } from 'lucide-react-native';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

export default function SignInScreen() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  async function handleSignIn() {
    if (!isSupabaseConfigured) {
      setErrorMsg('Configure EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in .env.');
      return;
    }
    if (!email.trim() || !password) {
      setErrorMsg('Enter both email and password.');
      return;
    }

    setBusy(true);
    setErrorMsg('');
    try {
      const result = await Promise.race([
        supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        }),
        new Promise<never>((_resolve, reject) => {
          setTimeout(() => reject(new Error('AUTH_TIMEOUT')), 12_000);
        }),
      ]);

      if (result.error) {
        setErrorMsg(result.error.message);
        return;
      }

      if (result.data?.session) {
        router.replace('/');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'AUTH_TIMEOUT' || msg.toLowerCase().includes('network')) {
        setErrorMsg(
          'Slow internet connection — check your mobile data and tap Sign In again.'
        );
      } else {
        setErrorMsg(msg || 'Unable to sign in right now. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView className="flex-1 bg-[#0F1E36]">
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled">
          <View className="px-6 pt-6 pb-8">
            <View className="flex-row items-center gap-2">
              <BookOpen size={22} color="#D9A441" />
              <Text className="text-xl font-bold text-white">Tinat · ጥናት</Text>
            </View>
            <View className="mt-5 self-start rounded-full bg-[#1B3154] px-3 py-1">
              <Text className="text-[11px] font-semibold tracking-wider text-[#D9A441]">
                YOUR NEXT CHAPTER
              </Text>
            </View>
            <Text className="mt-3 text-3xl font-bold leading-9 text-white">
              A stronger foundation.{'\n'}
              <Text className="text-[#D9A441]">A brighter future.</Text>
            </Text>
            <Text className="mt-2 text-sm leading-5 text-slate-300">
              Build your foundation. Study consistently. Prepare for Grade 12 & National Exams.
            </Text>
          </View>

          <View className="flex-1 rounded-t-3xl bg-[#F7F8FC] px-6 pt-7 pb-10">
            <Text className="text-2xl font-bold text-[#0F1E36]">Welcome back</Text>
            <Text className="mt-1 text-sm text-slate-500">
              Your private notes and payment evidence are never shown to other students.
            </Text>

            <View className="mt-6 gap-4">
              <View>
                <Text className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Email
                </Text>
                <TextInput
                  className="min-h-[48px] rounded-xl border border-slate-200 bg-white px-4 text-base text-slate-900"
                  placeholder="student@example.com"
                  placeholderTextColor="#94A3B8"
                  autoCapitalize="none"
                  keyboardType="email-address"
                  value={email}
                  onChangeText={setEmail}
                />
              </View>

              <View>
                <Text className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Password
                </Text>
                <TextInput
                  className="min-h-[48px] rounded-xl border border-slate-200 bg-white px-4 text-base text-slate-900"
                  placeholder="Minimum 8 characters"
                  placeholderTextColor="#94A3B8"
                  secureTextEntry
                  value={password}
                  onChangeText={setPassword}
                />
              </View>

              {errorMsg ? (
                <View className="rounded-xl border border-red-200 bg-red-50 px-4 py-3">
                  <Text className="text-sm text-red-700">{errorMsg}</Text>
                </View>
              ) : null}

              <Pressable
                onPress={handleSignIn}
                disabled={busy}
                className="mt-1 min-h-[50px] items-center justify-center rounded-xl bg-[#2563EB] active:opacity-90">
                {busy ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text className="text-base font-semibold text-white">Sign in</Text>
                )}
              </Pressable>

              <View className="mt-2 flex-row items-center justify-between">
                <Link href="/(auth)/sign-up" asChild>
                  <Pressable className="py-2">
                    <Text className="text-sm font-semibold text-[#2563EB]">Create an account</Text>
                  </Pressable>
                </Link>
                <Link href="/(auth)/forgot-password" asChild>
                  <Pressable className="py-2">
                    <Text className="text-sm font-medium text-slate-600">Reset password</Text>
                  </Pressable>
                </Link>
              </View>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

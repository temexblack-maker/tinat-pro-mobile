import { Link, useRouter } from 'expo-router';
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

export default function SignUpScreen() {
  const router = useRouter();
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function handleSignUp() {
    if (!isSupabaseConfigured) {
      setMessage('Configure EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in .env.');
      return;
    }
    const cleanName = fullName.trim();
    const cleanPhone = phone.replace(/\s+/g, '').trim();
    if (cleanName.length < 2) {
      setMessage('Please enter your Full Name.');
      return;
    }
    if (!/^(09|07|\+?251[79])\d{8}$/.test(cleanPhone)) {
      setMessage('Enter a valid Ethiopian phone number (e.g. 0911223344 or 0711223344).');
      return;
    }
    if (password.length < 8) {
      setMessage('Password must be at least 8 characters.');
      return;
    }

    setBusy(true);
    setMessage('');
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: {
          full_name: cleanName,
          phone: cleanPhone,
        },
      },
    });

    if (error) {
      setBusy(false);
      setMessage(error.message);
      return;
    }

    if (data.session?.user) {
      await supabase
        .from('profiles')
        .update({
          full_name: cleanName,
          nickname: cleanName,
        })
        .eq('id', data.session.user.id);
      setBusy(false);
      router.replace('/');
    } else {
      setBusy(false);
      setMessage('Account created! Check your email to confirm, then sign in.');
    }
  }

  return (
    <SafeAreaView className="flex-1 bg-[#F7F8FC]">
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 24 }} keyboardShouldPersistTaps="handled">
          <Text className="mt-4 text-2xl font-bold text-[#0F1E36]">Create your account</Text>
          <Text className="mt-1 text-sm text-slate-500">
            Choose your grade and stream after signing in.
          </Text>

          <View className="mt-6 gap-4">
            <View>
              <Text className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
                Full Name
              </Text>
              <TextInput
                className="min-h-[48px] rounded-xl border border-slate-200 bg-white px-4 text-base text-slate-900"
                placeholder="Abebe Bikila"
                placeholderTextColor="#94A3B8"
                value={fullName}
                onChangeText={setFullName}
              />
            </View>

            <View>
              <Text className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
                Phone Number (Telebirr / CBE)
              </Text>
              <TextInput
                className="min-h-[48px] rounded-xl border border-slate-200 bg-white px-4 text-base text-slate-900"
                placeholder="0911223344 or 0711223344"
                placeholderTextColor="#94A3B8"
                keyboardType="phone-pad"
                value={phone}
                onChangeText={setPhone}
              />
            </View>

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
                placeholder="At least 8 characters"
                placeholderTextColor="#94A3B8"
                secureTextEntry
                value={password}
                onChangeText={setPassword}
              />
            </View>

            {message ? (
              <View className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3">
                <Text className="text-sm text-blue-800">{message}</Text>
              </View>
            ) : null}

            <Pressable
              onPress={handleSignUp}
              disabled={busy}
              className="min-h-[50px] items-center justify-center rounded-xl bg-[#2563EB] active:opacity-90">
              {busy ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text className="text-base font-semibold text-white">Create account</Text>
              )}
            </Pressable>

            <Link href="/(auth)/sign-in" asChild>
              <Pressable className="items-center py-3">
                <Text className="text-sm font-semibold text-slate-600">
                  Already have an account? Sign in
                </Text>
              </Pressable>
            </Link>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

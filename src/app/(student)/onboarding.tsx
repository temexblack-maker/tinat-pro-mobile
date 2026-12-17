import { useRouter } from 'expo-router';
import { BookOpen, Check, Clock, Compass, GraduationCap } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { GRADES } from '@/constants/curriculum';
import { getPendingReferralCode, registerPendingReferral } from '@/lib/referrals';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';
import type { GradeLevel, StudyStream } from '@/types/database';

const ONBOARDING_STREAMS: { id: StudyStream; title: string; subtitle: string }[] = [
  {
    id: 'natural',
    title: 'Natural Science',
    subtitle: 'Mathematics, Physics, Chemistry, Biology & English',
  },
  {
    id: 'social',
    title: 'Social Science',
    subtitle: 'Mathematics, History, Geography, Economics & English',
  },
  {
    id: 'general',
    title: 'General (Grades 9–10)',
    subtitle: 'Balanced foundation across all core subjects',
  },
];

const DAILY_GOALS = [
  { minutes: 30, label: '30m', note: 'Light daily habit' },
  { minutes: 60, label: '1h', note: 'Recommended steady pace' },
  { minutes: 120, label: '2h', note: 'Intensive exam prep' },
];

export default function OnboardingScreen() {
  const router = useRouter();
  const { session, profile, refreshProfile, isOnline } = useApp();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [grade, setGrade] = useState<GradeLevel>(profile?.grade ?? '12');
  const [stream, setStream] = useState<StudyStream>(profile?.stream ?? 'natural');
  const [goalMinutes, setGoalMinutes] = useState<number>(profile?.daily_goal_minutes ?? 60);
  const [referralCode, setReferralCode] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    void getPendingReferralCode().then((code) => {
      if (code) setReferralCode(code);
    });
  }, []);

  async function handleFinish() {
    const userId = profile?.id ?? session?.user?.id;
    if (!userId) return;
    if (!isOnline) {
      setErrorMsg('Please connect to the internet once to save your learning profile.');
      return;
    }

    setSaving(true);
    setErrorMsg('');
    const metaName =
      typeof session?.user?.user_metadata?.full_name === 'string'
        ? session.user.user_metadata.full_name
        : '';
    const displayName = profile?.full_name || metaName || 'Student';
    const { error } = await supabase
      .from('profiles')
      .upsert(
        {
          id: userId,
          email: profile?.email || session?.user?.email || '',
          full_name: displayName,
          nickname: profile?.nickname || displayName,
          role: profile?.role ?? 'student',
          grade,
          stream,
          daily_goal_minutes: goalMinutes,
        },
        { onConflict: 'id' }
      );

    if (error) {
      setSaving(false);
      setErrorMsg(error.message);
      return;
    }

    if (referralCode.trim()) {
      await registerPendingReferral(userId, referralCode.trim());
    }

    setSaving(false);
    await refreshProfile();
    router.replace('/(student)/today');
  }

  return (
    <ScrollView
      className="flex-1 bg-[#F7F8FC]"
      contentContainerStyle={{ flexGrow: 1, padding: 20, paddingBottom: 36 }}>
      <View className="mt-2 flex-row items-center gap-2">
        <BookOpen size={20} color="#2563EB" />
        <Text className="text-base font-bold text-[#0F1E36]">Tinat · ጥናት</Text>
      </View>

      {/* Progress indicator */}
      <View className="mt-5 flex-row gap-2">
        {[1, 2, 3].map((n) => (
          <View
            key={n}
            className={`h-1.5 flex-1 rounded-full ${step >= n ? 'bg-[#2563EB]' : 'bg-slate-200'}`}
          />
        ))}
      </View>
      <Text className="mt-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
        Step {step} of 3
      </Text>

      {step === 1 ? (
        <View className="mt-5 flex-1">
          <View className="flex-row items-center gap-2">
            <GraduationCap size={22} color="#0F1E36" />
            <Text className="text-2xl font-bold text-[#0F1E36]">Which grade are you in?</Text>
          </View>
          <Text className="mt-1 text-sm text-slate-500">
            We will tailor your lessons, quizzes, and AI study coach.
          </Text>

          <View className="mt-5 gap-3">
            {GRADES.map((g) => {
              const active = grade === g.id;
              return (
                <Pressable
                  key={g.id}
                  onPress={() => setGrade(g.id)}
                  className={`min-h-[54px] flex-row items-center justify-between rounded-2xl border px-4 py-3 ${
                    active ? 'border-[#2563EB] bg-blue-50' : 'border-slate-200 bg-white'
                  }`}>
                  <Text
                    className={`text-base font-semibold ${active ? 'text-[#2563EB]' : 'text-[#0F1E36]'}`}>
                    {g.label}
                  </Text>
                  {active ? <Check size={18} color="#2563EB" /> : null}
                </Pressable>
              );
            })}
          </View>

          <Pressable
            onPress={() => setStep(2)}
            className="mt-auto pt-6">
            <View className="min-h-[50px] items-center justify-center rounded-xl bg-[#2563EB]">
              <Text className="text-base font-semibold text-white">Continue →</Text>
            </View>
          </Pressable>
        </View>
      ) : step === 2 ? (
        <View className="mt-5 flex-1">
          <View className="flex-row items-center gap-2">
            <Compass size={22} color="#0F1E36" />
            <Text className="text-2xl font-bold text-[#0F1E36]">Choose your stream</Text>
          </View>
          <Text className="mt-1 text-sm text-slate-500">
            You can change this anytime in Profile &amp; Settings.
          </Text>

          <View className="mt-5 gap-3">
            {ONBOARDING_STREAMS.map((s) => {
              const active = stream === s.id;
              return (
                <Pressable
                  key={s.id}
                  onPress={() => setStream(s.id)}
                  className={`rounded-2xl border p-4 ${
                    active ? 'border-[#2563EB] bg-blue-50' : 'border-slate-200 bg-white'
                  }`}>
                  <View className="flex-row items-center justify-between">
                    <Text
                      className={`text-base font-bold ${active ? 'text-[#2563EB]' : 'text-[#0F1E36]'}`}>
                      {s.title}
                    </Text>
                    {active ? <Check size={18} color="#2563EB" /> : null}
                  </View>
                  <Text className="mt-1 text-xs text-slate-600">{s.subtitle}</Text>
                </Pressable>
              );
            })}
          </View>

          <View className="mt-auto flex-row gap-3 pt-6">
            <Pressable
              onPress={() => setStep(1)}
              className="min-h-[50px] items-center justify-center rounded-xl border border-slate-200 bg-white px-5">
              <Text className="text-sm font-semibold text-[#0F1E36]">Back</Text>
            </Pressable>
            <Pressable
              onPress={() => setStep(3)}
              className="flex-1 min-h-[50px] items-center justify-center rounded-xl bg-[#2563EB]">
              <Text className="text-base font-semibold text-white">Continue →</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <View className="mt-5 flex-1">
          <View className="flex-row items-center gap-2">
            <Clock size={22} color="#0F1E36" />
            <Text className="text-2xl font-bold text-[#0F1E36]">Daily study goal</Text>
          </View>
          <Text className="mt-1 text-sm text-slate-500">
            Small, consistent daily steps beat cramming.
          </Text>

          <View className="mt-5 gap-3">
            {DAILY_GOALS.map((g) => {
              const active = goalMinutes === g.minutes;
              return (
                <Pressable
                  key={g.minutes}
                  onPress={() => setGoalMinutes(g.minutes)}
                  className={`flex-row items-center justify-between rounded-2xl border p-4 ${
                    active ? 'border-[#2563EB] bg-blue-50' : 'border-slate-200 bg-white'
                  }`}>
                  <View>
                    <Text
                      className={`text-lg font-bold ${active ? 'text-[#2563EB]' : 'text-[#0F1E36]'}`}>
                      {g.label} / day
                    </Text>
                    <Text className="text-xs text-slate-500">{g.note}</Text>
                  </View>
                  {active ? <Check size={18} color="#2563EB" /> : null}
                </Pressable>
              );
            })}
          </View>

          {errorMsg ? (
            <View className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5">
              <Text className="text-xs text-red-700">{errorMsg}</Text>
            </View>
          ) : null}

          <View className="mt-5">
            <Text className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
              Referral Code (Optional)
            </Text>
            <TextInput
              className="min-h-[48px] rounded-xl border border-slate-200 bg-white px-4 text-sm uppercase tracking-wider text-slate-900"
              placeholder="Got an invite code from a friend?"
              placeholderTextColor="#94A3B8"
              autoCapitalize="characters"
              value={referralCode}
              onChangeText={setReferralCode}
            />
          </View>

          <View className="mt-auto flex-row gap-3 pt-6">
            <Pressable
              onPress={() => setStep(2)}
              className="min-h-[50px] items-center justify-center rounded-xl border border-slate-200 bg-white px-5">
              <Text className="text-sm font-semibold text-[#0F1E36]">Back</Text>
            </Pressable>
            <Pressable
              onPress={() => void handleFinish()}
              disabled={saving}
              className="flex-1 min-h-[50px] items-center justify-center rounded-xl bg-[#0F1E36]">
              {saving ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text className="text-base font-semibold text-white">Start Studying</Text>
              )}
            </Pressable>
          </View>
        </View>
      )}
    </ScrollView>
  );
}

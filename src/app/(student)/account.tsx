import { useRouter } from 'expo-router';
import { ArrowLeft, Bell, Check, CreditCard, LogOut, ShieldCheck } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { GRADES, STREAMS, SUBJECTS } from '@/constants/curriculum';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';
import type { AppLanguage, GradeLevel, StudyStream } from '@/types/database';

export default function AccountScreen() {
  const router = useRouter();
  const { profile, refreshProfile, signOut, isOnline } = useApp();

  const [nickname, setNickname] = useState(profile?.nickname ?? 'Student');
  const [grade, setGrade] = useState<GradeLevel | null>(profile?.grade ?? null);
  const [stream, setStream] = useState<StudyStream | null>(profile?.stream ?? null);
  const [language, setLanguage] = useState<AppLanguage>(profile?.language ?? 'en');
  const [dailyGoal, setDailyGoal] = useState(String(profile?.daily_goal_minutes ?? 60));
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>(
    profile?.selected_subjects ?? []
  );
  const [championshipOptIn, setChampionshipOptIn] = useState(
    profile?.championship_opt_in ?? false
  );
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    if (!profile) return;
    setNickname(profile.nickname);
    setGrade(profile.grade);
    setStream(profile.stream);
    setLanguage(profile.language);
    setDailyGoal(String(profile.daily_goal_minutes));
    setSelectedSubjects(profile.selected_subjects ?? []);
    setChampionshipOptIn(profile.championship_opt_in);
  }, [profile]);

  function toggleSubject(subjectId: string) {
    setSelectedSubjects((prev) =>
      prev.includes(subjectId) ? prev.filter((s) => s !== subjectId) : [...prev, subjectId]
    );
  }

  async function handleSavePreferences() {
    if (!profile?.id) return;
    if (!isOnline) {
      setStatusMsg('Connect to the internet to save profile preferences to Supabase.');
      return;
    }

    const goalNum = Math.max(10, Math.min(600, Number.parseInt(dailyGoal, 10) || 60));
    setSaving(true);
    setStatusMsg('');

    const { error } = await supabase
      .from('profiles')
      .update({
        nickname: nickname.trim() || 'Student',
        grade,
        stream,
        language,
        daily_goal_minutes: goalNum,
        selected_subjects: selectedSubjects,
        championship_opt_in: championshipOptIn,
      })
      .eq('id', profile.id);

    setSaving(false);
    if (error) {
      setStatusMsg(error.message);
      return;
    }
    await refreshProfile();
    setStatusMsg('Preferences saved.');
  }

  async function handleRequestDeletion() {
    if (!profile?.id || !isOnline) return;
    Alert.alert(
      'Request account deletion',
      'Your deletion request will be logged for administrator review.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Submit request',
          style: 'destructive',
          onPress: async () => {
            await supabase
              .from('profiles')
              .update({ deletion_requested_at: new Date().toISOString() })
              .eq('id', profile.id);
            await refreshProfile();
            setStatusMsg('Account deletion request recorded.');
          },
        },
      ]
    );
  }

  return (
    <ScrollView
      className="flex-1 bg-[#F7F8FC]"
      contentContainerStyle={{ padding: 16, paddingBottom: 36 }}>
      <View className="flex-row items-center gap-3">
        <Pressable
          onPress={() => router.back()}
          className="h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white">
          <ArrowLeft size={18} color="#0F1E36" />
        </Pressable>
        <Text className="text-xl font-bold text-[#0F1E36]">Profile & Settings</Text>
      </View>

      <View className="mt-4 rounded-2xl border border-slate-200 bg-white p-4">
        <View className="flex-row items-center justify-between">
          <View>
            <Text className="text-base font-bold text-[#0F1E36]">
              {profile?.nickname ?? 'Student'}
            </Text>
            <Text className="text-xs text-slate-500">{profile?.email}</Text>
          </View>
          <View className="rounded-full bg-blue-50 px-3 py-1">
            <Text className="text-xs font-bold uppercase text-[#2563EB]">
              {profile?.tier ?? 'free'}
            </Text>
          </View>
        </View>
      </View>

      {/* Learning preferences */}
      <View className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 gap-4">
        <Text className="text-base font-bold text-[#0F1E36]">Make Tinat yours</Text>

        <View>
          <Text className="mb-1.5 text-xs font-semibold uppercase text-slate-500">Nickname</Text>
          <TextInput
            className="min-h-[46px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900"
            value={nickname}
            onChangeText={setNickname}
          />
        </View>

        <View>
          <Text className="mb-1.5 text-xs font-semibold uppercase text-slate-500">
            Daily Goal (Minutes)
          </Text>
          <View className="flex-row gap-2">
            {['30', '60', '90', '120'].map((m) => (
              <Pressable
                key={m}
                onPress={() => setDailyGoal(m)}
                className={`flex-1 items-center rounded-xl border py-2.5 ${dailyGoal === m ? 'border-[#2563EB] bg-blue-50' : 'border-slate-200 bg-white'}`}>
                <Text
                  className={`text-xs font-semibold ${dailyGoal === m ? 'text-[#2563EB]' : 'text-slate-700'}`}>
                  {m}m
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View>
          <Text className="mb-1.5 text-xs font-semibold uppercase text-slate-500">Language</Text>
          <View className="flex-row gap-2">
            {(
              [
                ['en', 'English'],
                ['am', 'አማርኛ (Amharic)'],
              ] as [AppLanguage, string][]
            ).map(([code, label]) => (
              <Pressable
                key={code}
                onPress={() => setLanguage(code)}
                className={`flex-1 items-center rounded-xl border py-2.5 ${language === code ? 'border-[#0F1E36] bg-[#0F1E36]' : 'border-slate-200 bg-white'}`}>
                <Text
                  className={`text-xs font-semibold ${language === code ? 'text-white' : 'text-slate-700'}`}>
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View>
          <Text className="mb-1.5 text-xs font-semibold uppercase text-slate-500">Grade</Text>
          <View className="flex-row flex-wrap gap-2">
            {GRADES.map((g) => (
              <Pressable
                key={g.id}
                onPress={() => setGrade(g.id)}
                className={`rounded-full px-3.5 py-2 ${grade === g.id ? 'bg-[#0F1E36]' : 'border border-slate-200 bg-white'}`}>
                <Text
                  className={`text-xs font-semibold ${grade === g.id ? 'text-white' : 'text-slate-700'}`}>
                  {g.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View>
          <Text className="mb-1.5 text-xs font-semibold uppercase text-slate-500">Stream</Text>
          <View className="flex-row flex-wrap gap-2">
            {STREAMS.map((s) => (
              <Pressable
                key={s.id}
                onPress={() => setStream(s.id)}
                className={`rounded-full px-3.5 py-2 ${stream === s.id ? 'bg-[#2563EB]' : 'border border-slate-200 bg-white'}`}>
                <Text
                  className={`text-xs font-semibold ${stream === s.id ? 'text-white' : 'text-slate-700'}`}>
                  {s.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View>
          <Text className="mb-1.5 text-xs font-semibold uppercase text-slate-500">
            Personal Subjects
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {SUBJECTS.map((subj) => {
              const active = selectedSubjects.includes(subj.id);
              return (
                <Pressable
                  key={subj.id}
                  onPress={() => toggleSubject(subj.id)}
                  className={`flex-row items-center gap-1.5 rounded-full px-3 py-2 ${active ? 'bg-blue-50 border border-[#2563EB]' : 'bg-slate-50 border border-slate-200'}`}>
                  {active ? <Check size={13} color="#2563EB" /> : null}
                  <Text
                    className={`text-xs font-medium ${active ? 'text-[#2563EB]' : 'text-slate-700'}`}>
                    {subj.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View className="flex-row items-center justify-between pt-1">
          <View className="flex-1 pr-3">
            <Text className="text-sm font-semibold text-[#0F1E36]">Weekly Championship</Text>
            <Text className="text-xs text-slate-500">
              Show your nickname & Tinat Points on the opt-in leaderboard.
            </Text>
          </View>
          <Switch value={championshipOptIn} onValueChange={setChampionshipOptIn} />
        </View>

        {statusMsg ? (
          <View className="rounded-xl bg-slate-100 px-3.5 py-2.5">
            <Text className="text-xs text-slate-700">{statusMsg}</Text>
          </View>
        ) : null}

        <Pressable
          onPress={handleSavePreferences}
          disabled={saving}
          className="min-h-[48px] items-center justify-center rounded-xl bg-[#2563EB]">
          {saving ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text className="text-sm font-semibold text-white">Save preferences</Text>
          )}
        </Pressable>
      </View>

      {/* Plans & Privacy */}
      <View className="mt-4 gap-3">
        <Pressable
          onPress={() => router.push('/(student)/billing')}
          className="flex-row items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 active:bg-slate-50">
          <CreditCard size={20} color="#2563EB" />
          <View className="flex-1">
            <Text className="text-sm font-bold text-[#0F1E36]">Plans & Payments (ETB)</Text>
            <Text className="text-xs text-slate-500">
              Upgrade to Pro (300 ETB) or VIP+ (800 ETB) via Telebirr / CBE / Amole
            </Text>
          </View>
          <Text className="text-xs font-semibold text-[#2563EB]">Open →</Text>
        </Pressable>

        <Pressable
          onPress={() => router.push('/(student)/notifications')}
          className="flex-row items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 active:bg-slate-50">
          <Bell size={20} color="#D9A441" />
          <View className="flex-1">
            <Text className="text-sm font-bold text-[#0F1E36]">Announcements & Updates</Text>
            <Text className="text-xs text-slate-500">
              View messages published by Tinat administrators
            </Text>
          </View>
          <Text className="text-xs font-semibold text-[#2563EB]">View →</Text>
        </Pressable>

        <View className="rounded-2xl border border-slate-200 bg-white p-4">
          <View className="flex-row items-center gap-2">
            <ShieldCheck size={18} color="#16A34A" />
            <Text className="text-sm font-bold text-[#0F1E36]">Privacy & your data</Text>
          </View>
          <Text className="mt-1 text-xs leading-4 text-slate-500">
            Private notes and payment receipts are never shown to other students and are enforced by Supabase RLS.
          </Text>
          <Pressable
            onPress={handleRequestDeletion}
            className="mt-3 self-start rounded-lg border border-slate-200 px-3 py-2">
            <Text className="text-xs font-semibold text-slate-700">
              {profile?.deletion_requested_at
                ? 'Deletion request submitted'
                : 'Request account & data deletion'}
            </Text>
          </Pressable>
        </View>

        <Pressable
          onPress={async () => {
            await signOut();
            router.replace('/(auth)/sign-in');
          }}
          className="mt-1 min-h-[48px] flex-row items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50">
          <LogOut size={18} color="#DC2626" />
          <Text className="text-sm font-semibold text-red-700">Log out</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  Bell,
  Check,
  Crown,
  KeyRound,
  LogOut,
  Phone,
  ShieldCheck,
} from 'lucide-react-native';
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
import { isProTier } from '@/lib/app-settings';
import { getDailyRemindersEnabled, setDailyRemindersEnabled } from '@/lib/study-reminders';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';
import type { AppLanguage, GradeLevel, StudyStream } from '@/types/database';

export function ProfileSettingsView() {
  const router = useRouter();
  const { session, profile, appSettings, refreshProfile, signOut, isOnline } = useApp();

  const authPhone =
    profile?.phone ||
    session?.user?.phone ||
    (typeof session?.user?.user_metadata?.phone === 'string'
      ? session.user.user_metadata.phone
      : '') ||
    '';

  const [fullName, setFullName] = useState(profile?.full_name ?? profile?.nickname ?? '');
  const [phone, setPhone] = useState(authPhone);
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
  const [dailyReminders, setDailyReminders] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  // Change password state
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState('');

  const proActive = isProTier(profile?.tier);
  const displayEmail = profile?.email || session?.user?.email || 'No email';
  const displayName = profile?.full_name || profile?.nickname || 'Student';

  useEffect(() => {
    if (profile) {
      setFullName(profile.full_name ?? profile.nickname);
      setGrade(profile.grade);
      setStream(profile.stream);
      setLanguage(profile.language);
      setDailyGoal(String(profile.daily_goal_minutes));
      setSelectedSubjects(profile.selected_subjects ?? []);
      setChampionshipOptIn(profile.championship_opt_in);
    }
    setPhone(authPhone);
  }, [authPhone, profile]);

  useEffect(() => {
    void getDailyRemindersEnabled().then(setDailyReminders);
  }, []);

  function toggleSubject(subjectId: string) {
    setSelectedSubjects((prev) =>
      prev.includes(subjectId) ? prev.filter((s) => s !== subjectId) : [...prev, subjectId]
    );
  }

  async function handleSavePreferences() {
    const userId = profile?.id ?? session?.user?.id;
    if (!userId) return;
    if (!isOnline) {
      setStatusMsg('Connect to the internet to save profile preferences.');
      return;
    }

    const cleanName = fullName.trim() || 'Student';
    const cleanPhone = phone.trim();
    const goalNum = Math.max(10, Math.min(600, Number.parseInt(dailyGoal, 10) || 60));
    setSaving(true);
    setStatusMsg('');

    const [{ error: profileErr }, { error: metaErr }] = await Promise.all([
      supabase
        .from('profiles')
        .update({
          full_name: cleanName,
          nickname: cleanName,
          grade,
          stream,
          language,
          daily_goal_minutes: goalNum,
          selected_subjects: selectedSubjects,
          championship_opt_in: championshipOptIn,
        })
        .eq('id', userId),
      cleanPhone !== authPhone
        ? supabase.auth.updateUser({ data: { phone: cleanPhone } })
        : Promise.resolve({ error: null }),
    ]);

    setSaving(false);
    if (profileErr) {
      setStatusMsg(profileErr.message);
      return;
    }
    if (metaErr) {
      setStatusMsg(metaErr.message);
      return;
    }

    await refreshProfile();
    setStatusMsg('Profile & preferences saved.');
  }

  async function handleChangePassword() {
    if (!isOnline) {
      setPwMsg('Connect to the internet to update your password.');
      return;
    }
    if (newPassword.length < 8) {
      setPwMsg('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwMsg('Passwords do not match.');
      return;
    }

    setPwBusy(true);
    setPwMsg('');
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setPwBusy(false);

    if (error) {
      setPwMsg(error.message);
      return;
    }
    setNewPassword('');
    setConfirmPassword('');
    setPwMsg('Password updated successfully.');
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

  async function handleLogout() {
    await signOut();
    router.replace('/(auth)/sign-in');
  }

  return (
    <ScrollView
      className="flex-1 bg-[#F7F8FC]"
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
      keyboardShouldPersistTaps="handled">
      <View className="flex-row items-center gap-3">
        <Pressable
          onPress={() => {
            if (router.canGoBack()) {
              router.back();
            } else {
              router.replace('/(student)/today');
            }
          }}
          className="h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white">
          <ArrowLeft size={18} color="#0F1E36" />
        </Pressable>
        <Text className="text-xl font-bold text-[#0F1E36]">Profile &amp; Settings</Text>
      </View>

      {/* Account details: Name, Email, Phone, Free/Pro badge + Upgrade to Pro */}
      <View className="mt-4 rounded-2xl border border-slate-200 bg-white p-4">
        <View className="flex-row items-start justify-between">
          <View className="flex-1 pr-2">
            <Text className="text-base font-bold text-[#0F1E36]">{displayName}</Text>
            <Text className="mt-0.5 text-xs text-slate-500">{displayEmail}</Text>
            <View className="mt-1.5 flex-row items-center gap-1.5">
              <Phone size={12} color="#64748B" />
              <Text className="text-xs text-slate-600">
                {phone ? phone : 'No phone number added'}
              </Text>
            </View>
          </View>
          <View className={`rounded-full px-3 py-1 ${proActive ? 'bg-amber-100' : 'bg-slate-100'}`}>
            <Text className={`text-xs font-bold ${proActive ? 'text-amber-800' : 'text-slate-700'}`}>
              {proActive ? 'Pro' : 'Free'}
            </Text>
          </View>
        </View>

        <Pressable
          onPress={() => router.push('/(student)/billing')}
          className="mt-3.5 min-h-[44px] flex-row items-center justify-center gap-2 rounded-xl bg-[#0F1E36]">
          <Crown size={16} color="#D9A441" />
          <Text className="text-xs font-bold text-white">
            {proActive
              ? 'View Plan & Payment History'
              : `Upgrade to Pro (${appSettings.proPriceEtb} ETB / month)`}
          </Text>
        </Pressable>
      </View>

      {/* Quick preferences: Name, Phone, Grade (9-12), Stream, Language */}
      <View className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 gap-4">
        <Text className="text-base font-bold text-[#0F1E36]">Quick Preferences</Text>

        <View>
          <Text className="mb-1.5 text-xs font-semibold uppercase text-slate-500">Full Name</Text>
          <TextInput
            className="min-h-[46px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900"
            placeholder="Your full name"
            placeholderTextColor="#94A3B8"
            value={fullName}
            onChangeText={setFullName}
          />
        </View>

        <View>
          <Text className="mb-1.5 text-xs font-semibold uppercase text-slate-500">
            Phone Number
          </Text>
          <TextInput
            className="min-h-[46px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900"
            placeholder="e.g. +251 911 000 000"
            placeholderTextColor="#94A3B8"
            keyboardType="phone-pad"
            value={phone}
            onChangeText={setPhone}
          />
        </View>

        <View>
          <Text className="mb-1.5 text-xs font-semibold uppercase text-slate-500">App Language</Text>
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
          <Text className="mb-1.5 text-xs font-semibold uppercase text-slate-500">
            Grade (9–12)
          </Text>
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
              Show your name &amp; Tinat Points on the opt-in leaderboard.
            </Text>
          </View>
          <Switch value={championshipOptIn} onValueChange={setChampionshipOptIn} />
        </View>

        <View className="flex-row items-center justify-between pt-1">
          <View className="flex-1 pr-3">
            <Text className="text-sm font-semibold text-[#0F1E36]">Daily Study Reminders</Text>
            <Text className="text-xs text-slate-500">
              Playful 8:00 PM reminder when you haven&apos;t studied yet today.
            </Text>
          </View>
          <Switch
            value={dailyReminders}
            onValueChange={(val) => {
              setDailyReminders(val);
              void setDailyRemindersEnabled(val);
            }}
          />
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
            <Text className="text-sm font-semibold text-white">Save Profile &amp; Preferences</Text>
          )}
        </Pressable>
      </View>

      {/* Change Password */}
      <View className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 gap-3">
        <View className="flex-row items-center gap-2">
          <KeyRound size={17} color="#0F1E36" />
          <Text className="text-base font-bold text-[#0F1E36]">Change Password</Text>
        </View>
        <TextInput
          className="min-h-[46px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900"
          placeholder="New password (min 8 characters)"
          placeholderTextColor="#94A3B8"
          secureTextEntry
          value={newPassword}
          onChangeText={setNewPassword}
        />
        <TextInput
          className="min-h-[46px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900"
          placeholder="Confirm new password"
          placeholderTextColor="#94A3B8"
          secureTextEntry
          value={confirmPassword}
          onChangeText={setConfirmPassword}
        />
        {pwMsg ? (
          <View className="rounded-xl bg-slate-100 px-3.5 py-2.5">
            <Text className="text-xs text-slate-700">{pwMsg}</Text>
          </View>
        ) : null}
        <Pressable
          onPress={handleChangePassword}
          disabled={pwBusy}
          className="min-h-[46px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50">
          {pwBusy ? (
            <ActivityIndicator color="#0F1E36" />
          ) : (
            <Text className="text-xs font-bold text-[#0F1E36]">Update Password</Text>
          )}
        </Pressable>
      </View>

      {/* Announcements, Privacy & Logout */}
      <View className="mt-4 gap-3">
        <Pressable
          onPress={() => router.push('/(student)/notifications')}
          className="flex-row items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 active:bg-slate-50">
          <Bell size={20} color="#D9A441" />
          <View className="flex-1">
            <Text className="text-sm font-bold text-[#0F1E36]">Announcements &amp; Updates</Text>
            <Text className="text-xs text-slate-500">
              View messages published by Tinat administrators
            </Text>
          </View>
          <Text className="text-xs font-semibold text-[#2563EB]">View →</Text>
        </Pressable>

        <View className="rounded-2xl border border-slate-200 bg-white p-4">
          <View className="flex-row items-center gap-2">
            <ShieldCheck size={18} color="#16A34A" />
            <Text className="text-sm font-bold text-[#0F1E36]">Privacy &amp; your data</Text>
          </View>
          <Text className="mt-1 text-xs leading-4 text-slate-500">
            Private notes and payment evidence are never shown to other students and are enforced by Supabase RLS.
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
          onPress={() => void handleLogout()}
          className="mt-1 min-h-[48px] flex-row items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50">
          <LogOut size={18} color="#DC2626" />
          <Text className="text-sm font-semibold text-red-700">Log out</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

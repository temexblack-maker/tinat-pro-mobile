import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  Bell,
  Check,
  ChevronRight,
  Crown,
  KeyRound,
  LogOut,
  MessageCircle,
  Phone,
  ShieldCheck,
} from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  AnimatedSection,
  SpringPressable,
  SurfaceCard,
} from '@/components/ui/AnimatedPrimitives';
import {
  GRADES,
  normalizeGradeValue,
  normalizeSubjectId,
  STREAMS,
  SUBJECTS,
} from '@/constants/curriculum';
import { CARD_SHADOW } from '@/constants/theme';
import { isProTier } from '@/lib/app-settings';
import { getDailyRemindersEnabled, setDailyRemindersEnabled } from '@/lib/study-reminders';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';
import type { AppLanguage, GradeLevel, StudyStream } from '@/types/database';

function normalizeSubjectList(list?: string[] | null): string[] {
  if (!Array.isArray(list)) return [];
  return Array.from(new Set(list.map((s) => normalizeSubjectId(s)).filter(Boolean)));
}

function normalizeStreamValue(raw?: string | null): StudyStream | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === 'natural' || cleaned === 'natural_science') return 'natural';
  if (cleaned === 'social' || cleaned === 'social_science') return 'social';
  if (cleaned === 'general') return 'general';
  return null;
}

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
  const [grade, setGrade] = useState<GradeLevel | null>(normalizeGradeValue(profile?.grade));
  const [stream, setStream] = useState<StudyStream | null>(normalizeStreamValue(profile?.stream));
  const [language, setLanguage] = useState<AppLanguage>(profile?.language ?? 'en');
  const [dailyGoal, setDailyGoal] = useState(String(profile?.daily_goal_minutes ?? 60));
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>(
    normalizeSubjectList(profile?.selected_subjects)
  );
  const [championshipOptIn, setChampionshipOptIn] = useState(
    profile?.championship_opt_in ?? false
  );
  const [dailyReminders, setDailyReminders] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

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
      const nextGrade = normalizeGradeValue(profile.grade);
      const nextStream = normalizeStreamValue(profile.stream);
      setGrade(nextGrade);
      if (nextGrade === '9' || nextGrade === '10') {
        setStream('general');
      } else if (nextStream === 'general' && (nextGrade === '11' || nextGrade === '12' || nextGrade === 'exam_prep')) {
        setStream('natural');
      } else {
        setStream(nextStream);
      }
      setLanguage(profile.language);
      setDailyGoal(String(profile.daily_goal_minutes));
      setSelectedSubjects(normalizeSubjectList(profile.selected_subjects));
      setChampionshipOptIn(profile.championship_opt_in);
    }
    setPhone(authPhone);
  }, [authPhone, profile]);

  useEffect(() => {
    void getDailyRemindersEnabled().then(setDailyReminders);
  }, []);

  const isLowerSecondary = grade === '9' || grade === '10';
  const availableStreams = useMemo(() => {
    if (isLowerSecondary) {
      return STREAMS.filter((s) => s.id === 'general');
    }
    return STREAMS.filter((s) => s.id === 'natural' || s.id === 'social');
  }, [isLowerSecondary]);

  function handleSelectGrade(nextGrade: GradeLevel) {
    setGrade(nextGrade);
    if (nextGrade === '9' || nextGrade === '10') {
      setStream('general');
    } else if (stream === 'general' || !stream) {
      setStream('natural');
    }
  }

  function toggleSubject(subjectId: string) {
    const norm = normalizeSubjectId(subjectId);
    setSelectedSubjects((prev) =>
      prev.includes(norm) ? prev.filter((s) => s !== norm) : [...prev, norm]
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
    const effectiveStream: StudyStream | null =
      grade === '9' || grade === '10'
        ? 'general'
        : stream === 'general'
          ? 'natural'
          : stream;

    setSaving(true);
    setStatusMsg('');

    const [{ error: profileErr }, { error: metaErr }] = await Promise.all([
      supabase
        .from('profiles')
        .update({
          full_name: cleanName,
          nickname: cleanName,
          grade,
          stream: effectiveStream,
          language,
          daily_goal_minutes: goalNum,
          selected_subjects: normalizeSubjectList(selectedSubjects),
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
      'Your deletion request will be logged for team review.',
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

  async function handleOpenSupport() {
    const supportUrl = 'https://t.me/temex28';
    try {
      const supported = await Linking.canOpenURL(supportUrl);
      if (supported) {
        await Linking.openURL(supportUrl);
        return;
      }
    } catch {
      // Fall back to clipboard if Telegram/browser cannot be launched
    }
    await Clipboard.setStringAsync('@temex28').catch(() => {});
    Alert.alert(
      'Help & Support',
      'Telegram handle "@temex28" copied to clipboard. Message us anytime for help!'
    );
  }

  async function handleLogout() {
    await signOut();
    router.replace('/(auth)/sign-in');
  }

  return (
    <ScrollView
      className="flex-1 bg-[#F4F6FB]"
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
      keyboardShouldPersistTaps="handled">
      <AnimatedSection index={0}>
        <View className="flex-row items-center gap-3">
          <SpringPressable
            onPress={() => {
              if (router.canGoBack()) {
                router.back();
              } else {
                router.replace('/(student)/today');
              }
            }}
            className="h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white"
            style={CARD_SHADOW}>
            <ArrowLeft size={18} color="#0F1E36" />
          </SpringPressable>
          <Text className="font-jakarta-bold text-xl text-[#0F1E36]">Profile &amp; Settings</Text>
        </View>
      </AnimatedSection>

      {/* Account details */}
      <AnimatedSection index={1} className="mt-4">
        <SurfaceCard className="p-4">
          <View className="flex-row items-start justify-between">
            <View className="flex-1 pr-2">
              <Text
                style={{ textTransform: 'capitalize' }}
                className="font-jakarta-bold text-base text-[#0F1E36]">
                {displayName}
              </Text>
              <Text className="mt-0.5 font-jakarta text-xs text-slate-500">{displayEmail}</Text>
              <View className="mt-1.5 flex-row items-center gap-1.5">
                <Phone size={12} color="#64748B" />
                <Text className="font-jakarta text-xs text-slate-600">
                  {phone ? phone : 'No phone number added'}
                </Text>
              </View>
            </View>
            <View
              className={`rounded-full px-3 py-1 ${proActive ? 'bg-amber-100' : 'bg-slate-100'}`}>
              <Text
                className={`font-jakarta-bold text-xs ${
                  proActive ? 'text-amber-800' : 'text-slate-700'
                }`}>
                {proActive ? 'Pro' : 'Free'}
              </Text>
            </View>
          </View>

          <SpringPressable
            onPress={() => router.push('/(student)/billing')}
            className="mt-3.5 min-h-[44px] flex-row items-center justify-center gap-2 rounded-xl bg-[#0F1E36]">
            <Crown size={16} color="#D9A441" />
            <Text className="font-jakarta-bold text-xs text-white">
              {proActive
                ? 'View Plan & Payment History'
                : `Upgrade to Pro (${appSettings.proPriceEtb} ETB / month)`}
            </Text>
          </SpringPressable>
        </SurfaceCard>
      </AnimatedSection>

      {/* Quick preferences */}
      <AnimatedSection index={2} className="mt-4">
        <SurfaceCard className="gap-4 p-4">
          <Text className="font-jakarta-bold text-base text-[#0F1E36]">Quick Preferences</Text>

          <View>
            <Text className="mb-1.5 font-jakarta-semibold text-xs uppercase text-slate-500">
              Full Name
            </Text>
            <TextInput
              className="min-h-[46px] rounded-xl border border-slate-200 bg-[#F4F6FB] px-3.5 font-jakarta text-sm text-slate-900"
              placeholder="Your full name"
              placeholderTextColor="#94A3B8"
              value={fullName}
              onChangeText={setFullName}
            />
          </View>

          <View>
            <Text className="mb-1.5 font-jakarta-semibold text-xs uppercase text-slate-500">
              Phone Number
            </Text>
            <TextInput
              className="min-h-[46px] rounded-xl border border-slate-200 bg-[#F4F6FB] px-3.5 font-jakarta text-sm text-slate-900"
              placeholder="e.g. +251 911 000 000"
              placeholderTextColor="#94A3B8"
              keyboardType="phone-pad"
              value={phone}
              onChangeText={setPhone}
            />
          </View>

          <View>
            <Text className="mb-1.5 font-jakarta-semibold text-xs uppercase text-slate-500">
              App Language
            </Text>
            <View className="flex-row gap-2">
              {(
                [
                  ['en', 'English'],
                  ['am', 'አማርኛ (Amharic)'],
                ] as [AppLanguage, string][]
              ).map(([code, label]) => {
                const active = language === code;
                return (
                  <SpringPressable
                    key={code}
                    containerClassName="flex-1"
                    onPress={() => setLanguage(code)}
                    className={`flex-row items-center justify-center gap-1.5 rounded-xl border py-2.5 ${
                      active ? 'border-[#0F1E36] bg-[#0F1E36]' : 'border-slate-200 bg-white'
                    }`}>
                    {active ? <Check size={13} color="#FFFFFF" /> : null}
                    <Text
                      className={`font-jakarta-semibold text-xs ${
                        active ? 'text-white' : 'text-slate-700'
                      }`}>
                      {label}
                    </Text>
                  </SpringPressable>
                );
              })}
            </View>
          </View>

          <View>
            <Text className="mb-1.5 font-jakarta-semibold text-xs uppercase text-slate-500">
              Grade (9–12 &amp; EUEE)
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {GRADES.map((g) => {
                const active = grade === g.id;
                return (
                  <SpringPressable
                    key={g.id}
                    onPress={() => handleSelectGrade(g.id)}
                    className={`flex-row items-center gap-1.5 rounded-full px-3.5 py-2 ${
                      active ? 'bg-[#0F1E36]' : 'border border-slate-200 bg-white'
                    }`}>
                    {active ? <Check size={13} color="#FFFFFF" /> : null}
                    <Text
                      className={`font-jakarta-semibold text-xs ${
                        active ? 'text-white' : 'text-slate-700'
                      }`}>
                      {g.label}
                    </Text>
                  </SpringPressable>
                );
              })}
            </View>
          </View>

          <View>
            <View className="mb-1.5 flex-row items-center justify-between">
              <Text className="font-jakarta-semibold text-xs uppercase text-slate-500">
                Stream
              </Text>
              {isLowerSecondary ? (
                <Text className="font-jakarta text-[11px] text-slate-400">
                  Grades 9–10 follow General
                </Text>
              ) : null}
            </View>
            <View className="flex-row flex-wrap gap-2">
              {availableStreams.map((s) => {
                const active = stream === s.id;
                return (
                  <SpringPressable
                    key={s.id}
                    onPress={() => setStream(s.id)}
                    className={`flex-row items-center gap-1.5 rounded-full px-3.5 py-2 ${
                      active ? 'bg-[#2563EB]' : 'border border-slate-200 bg-white'
                    }`}>
                    {active ? <Check size={13} color="#FFFFFF" /> : null}
                    <Text
                      className={`font-jakarta-semibold text-xs ${
                        active ? 'text-white' : 'text-slate-700'
                      }`}>
                      {s.label}
                    </Text>
                  </SpringPressable>
                );
              })}
            </View>
          </View>

          <View>
            <Text className="mb-1.5 font-jakarta-semibold text-xs uppercase text-slate-500">
              Daily Goal (Minutes)
            </Text>
            <View className="flex-row gap-2">
              {['30', '60', '90', '120'].map((m) => {
                const active = dailyGoal === m;
                return (
                  <SpringPressable
                    key={m}
                    containerClassName="flex-1"
                    onPress={() => setDailyGoal(m)}
                    className={`items-center rounded-xl border py-2.5 ${
                      active ? 'border-[#2563EB] bg-blue-50' : 'border-slate-200 bg-white'
                    }`}>
                    <Text
                      className={`font-jakarta-semibold text-xs ${
                        active ? 'text-[#2563EB]' : 'text-slate-700'
                      }`}>
                      {m}m
                    </Text>
                  </SpringPressable>
                );
              })}
            </View>
          </View>

          <View>
            <Text className="mb-1.5 font-jakarta-semibold text-xs uppercase text-slate-500">
              Personal Subjects
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {SUBJECTS.map((subj) => {
                const active = selectedSubjects.includes(subj.id);
                return (
                  <SpringPressable
                    key={subj.id}
                    onPress={() => toggleSubject(subj.id)}
                    className={`flex-row items-center gap-1.5 rounded-full px-3.5 py-2 ${
                      active
                        ? 'bg-[#2563EB]'
                        : 'border border-slate-200 bg-[#F4F6FB]'
                    }`}>
                    {active ? <Check size={13} color="#FFFFFF" /> : null}
                    <Text
                      className={`font-jakarta-semibold text-xs ${
                        active ? 'text-white' : 'text-slate-700'
                      }`}>
                      {subj.name}
                    </Text>
                  </SpringPressable>
                );
              })}
            </View>
          </View>

          <View className="flex-row items-center justify-between pt-1">
            <View className="flex-1 pr-3">
              <Text className="font-jakarta-semibold text-sm text-[#0F1E36]">
                Weekly Championship
              </Text>
              <Text className="font-jakarta text-xs text-slate-500">
                Show your name &amp; Tinat Points on the opt-in leaderboard.
              </Text>
            </View>
            <Switch value={championshipOptIn} onValueChange={setChampionshipOptIn} />
          </View>

          <View className="flex-row items-center justify-between pt-1">
            <View className="flex-1 pr-3">
              <Text className="font-jakarta-semibold text-sm text-[#0F1E36]">
                Daily Study Reminders
              </Text>
              <Text className="font-jakarta text-xs text-slate-500">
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
            <View className="rounded-xl bg-[#F4F6FB] px-3.5 py-2.5">
              <Text className="font-jakarta-medium text-xs text-slate-700">{statusMsg}</Text>
            </View>
          ) : null}

          <SpringPressable
            onPress={handleSavePreferences}
            disabled={saving}
            className="min-h-[48px] items-center justify-center rounded-xl bg-[#2563EB]">
            {saving ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text className="font-jakarta-semibold text-sm text-white">
                Save Profile &amp; Preferences
              </Text>
            )}
          </SpringPressable>
        </SurfaceCard>
      </AnimatedSection>

      {/* Change Password */}
      <AnimatedSection index={3} className="mt-4">
        <SurfaceCard className="gap-3 p-4">
          <View className="flex-row items-center gap-2">
            <KeyRound size={17} color="#0F1E36" />
            <Text className="font-jakarta-bold text-base text-[#0F1E36]">Change Password</Text>
          </View>
          <TextInput
            className="min-h-[46px] rounded-xl border border-slate-200 bg-[#F4F6FB] px-3.5 font-jakarta text-sm text-slate-900"
            placeholder="New password (min 8 characters)"
            placeholderTextColor="#94A3B8"
            secureTextEntry
            value={newPassword}
            onChangeText={setNewPassword}
          />
          <TextInput
            className="min-h-[46px] rounded-xl border border-slate-200 bg-[#F4F6FB] px-3.5 font-jakarta text-sm text-slate-900"
            placeholder="Confirm new password"
            placeholderTextColor="#94A3B8"
            secureTextEntry
            value={confirmPassword}
            onChangeText={setConfirmPassword}
          />
          {pwMsg ? (
            <View className="rounded-xl bg-[#F4F6FB] px-3.5 py-2.5">
              <Text className="font-jakarta text-xs text-slate-700">{pwMsg}</Text>
            </View>
          ) : null}
          <SpringPressable
            onPress={handleChangePassword}
            disabled={pwBusy}
            className="min-h-[46px] items-center justify-center rounded-xl border border-slate-200 bg-[#F4F6FB]">
            {pwBusy ? (
              <ActivityIndicator color="#0F1E36" />
            ) : (
              <Text className="font-jakarta-bold text-xs text-[#0F1E36]">Update Password</Text>
            )}
          </SpringPressable>
        </SurfaceCard>
      </AnimatedSection>

      {/* Announcements, Privacy & Logout */}
      <AnimatedSection index={4} className="mt-4 gap-3">
        <SpringPressable
          onPress={() => router.push('/(student)/notifications')}
          className="flex-row items-center gap-3 rounded-[18px] border border-slate-200 bg-white p-4"
          style={CARD_SHADOW}>
          <View className="h-10 w-10 items-center justify-center rounded-xl bg-amber-50">
            <Bell size={20} color="#D9A441" />
          </View>
          <View className="flex-1">
            <Text className="font-jakarta-bold text-sm text-[#0F1E36]">
              Announcements &amp; Updates
            </Text>
            <Text className="font-jakarta text-xs text-slate-500">
              Official updates and tutorials from Tinat Pro
            </Text>
          </View>
          <ChevronRight size={18} color="#2563EB" />
        </SpringPressable>

        <SpringPressable
          onPress={() => void handleOpenSupport()}
          className="flex-row items-center gap-3 rounded-[18px] border border-slate-200 bg-white p-4"
          style={CARD_SHADOW}>
          <View className="h-10 w-10 items-center justify-center rounded-xl bg-blue-50">
            <MessageCircle size={20} color="#2563EB" />
          </View>
          <View className="flex-1">
            <Text className="font-jakarta-bold text-sm text-[#0F1E36]">
              Help &amp; Support (@temex28)
            </Text>
            <Text className="font-jakarta text-xs text-slate-500">
              Message Tinat Pro support directly on Telegram
            </Text>
          </View>
          <ChevronRight size={18} color="#2563EB" />
        </SpringPressable>

        <SurfaceCard className="p-4">
          <View className="flex-row items-center gap-2">
            <ShieldCheck size={18} color="#16A34A" />
            <Text className="font-jakarta-bold text-sm text-[#0F1E36]">
              Privacy &amp; your data
            </Text>
          </View>
          <Text className="mt-1 font-jakarta text-xs leading-4 text-slate-500">
            Your private notes and receipts are encrypted and visible only to you.
          </Text>
          <SpringPressable
            onPress={handleRequestDeletion}
            className="mt-3 self-start rounded-xl border border-slate-200 px-3 py-2">
            <Text className="font-jakarta-semibold text-xs text-slate-700">
              {profile?.deletion_requested_at
                ? 'Deletion request submitted'
                : 'Request account & data deletion'}
            </Text>
          </SpringPressable>
        </SurfaceCard>

        <SpringPressable
          onPress={() => void handleLogout()}
          className="mt-1 min-h-[48px] flex-row items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50">
          <LogOut size={18} color="#DC2626" />
          <Text className="font-jakarta-semibold text-sm text-red-700">Log out</Text>
        </SpringPressable>
      </AnimatedSection>
    </ScrollView>
  );
}

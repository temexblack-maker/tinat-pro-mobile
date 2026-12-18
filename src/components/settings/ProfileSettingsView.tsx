import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  Bell,
  Check,
  ChevronRight,
  Crown,
  FileText,
  Gift,
  KeyRound,
  LogOut,
  MessageCircle,
  Moon,
  Phone,
  ShieldCheck,
  Sparkles,
  Sun,
  X,
} from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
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
import { GRADES, normalizeGradeValue, normalizeStreamValue, STREAMS } from '@/constants/curriculum';
import { CARD_SHADOW } from '@/constants/theme';
import { isProfilePro } from '@/lib/app-settings';
import { getDailyRemindersEnabled, setDailyRemindersEnabled } from '@/lib/study-reminders';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';
import { useAppTheme } from '@/providers/ThemeProvider';
import type { AppLanguage, GradeLevel, StudyStream } from '@/types/database';

export function ProfileSettingsView() {
  const router = useRouter();
  const { isDark, colors, setTheme } = useAppTheme();
  const {
    session,
    profile,
    appSettings,
    aiLanguage,
    setAiLanguage,
    previewAsStudent,
    setPreviewAsStudent,
    refreshProfile,
    signOut,
    isOnline,
  } = useApp();

  const authPhone =
    profile?.phone ||
    session?.user?.phone ||
    (typeof session?.user?.user_metadata?.phone === 'string'
      ? session.user.user_metadata.phone
      : '') ||
    '';

  const [fullName, setFullName] = useState(profile?.full_name ?? profile?.nickname ?? '');
  const [phone, setPhone] = useState(authPhone);
  const [schoolName, setSchoolName] = useState(profile?.school_name ?? '');
  const initialGrade = normalizeGradeValue(profile?.grade) ?? '12';
  const [grade, setGrade] = useState<GradeLevel | null>(initialGrade);
  const [stream, setStream] = useState<StudyStream | null>(
    normalizeStreamValue(profile?.stream, initialGrade)
  );
  const [language, setLanguage] = useState<AppLanguage>(aiLanguage);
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
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);

  const proActive = isProfilePro(profile);
  const displayEmail = profile?.email || session?.user?.email || 'No email';
  const displayName = profile?.full_name || profile?.nickname || 'Student';

  useEffect(() => {
    if (profile) {
      setFullName(profile.full_name ?? profile.nickname);
      const nextGrade = normalizeGradeValue(profile.grade) ?? '12';
      const nextStream = normalizeStreamValue(profile.stream, nextGrade);
      setGrade(nextGrade);
      setStream(nextStream);
      setLanguage(aiLanguage);
      setSchoolName(profile.school_name ?? '');
      setChampionshipOptIn(profile.championship_opt_in);
    }
    setPhone(authPhone);
  }, [aiLanguage, authPhone, profile]);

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

  async function handleSavePreferences() {
    const userId = profile?.id ?? session?.user?.id;
    if (!userId) return;
    if (!isOnline) {
      setStatusMsg('Connect to the internet to save profile preferences.');
      return;
    }

    const cleanName = fullName.trim() || 'Student';
    const cleanPhone = phone.trim();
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
          school_name: schoolName.trim() || null,
          grade,
          stream: effectiveStream,
          language,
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

    await setAiLanguage(language);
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

  async function handleCallSupport() {
    const telUrl = 'tel:0928406343';
    try {
      const supported = await Linking.canOpenURL(telUrl);
      if (supported) {
        await Linking.openURL(telUrl);
        return;
      }
    } catch {
      // Fall back to clipboard if dialer cannot be launched
    }
    await Clipboard.setStringAsync('0928406343').catch(() => {});
    Alert.alert(
      'Support Phone Copied',
      'Support phone number "0928406343" copied to clipboard.'
    );
  }

  async function handleLogout() {
    await signOut();
    router.replace('/(auth)/sign-in');
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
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
            className="h-10 w-10 items-center justify-center rounded-xl border"
            style={[
              CARD_SHADOW,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                shadowColor: colors.shadowColor,
              },
            ]}>
            <ArrowLeft size={18} color={colors.text} />
          </SpringPressable>
          <Text style={{ color: colors.text }} className="font-jakarta-bold text-xl">
            Profile &amp; Settings
          </Text>
        </View>
      </AnimatedSection>

      {/* Account details */}
      <AnimatedSection index={1} className="mt-4">
        <SurfaceCard className="p-4">
          <View className="flex-row items-start justify-between">
            <View className="flex-1 pr-2">
              <Text
                style={{ textTransform: 'capitalize', color: colors.text }}
                className="font-jakarta-bold text-base">
                {displayName}
              </Text>
              <Text style={{ color: colors.textSecondary }} className="mt-0.5 font-jakarta text-xs">
                {displayEmail}
              </Text>
              <View className="mt-1.5 flex-row items-center gap-1.5">
                <Phone size={12} color={colors.textSecondary} />
                <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
                  {phone ? phone : 'No phone number added'}
                </Text>
              </View>
            </View>
            <View
              style={{
                backgroundColor: proActive
                  ? isDark
                    ? '#422006'
                    : '#FEF3C7'
                  : colors.inputBg,
              }}
              className="rounded-full px-3 py-1">
              <Text
                style={{
                  color: proActive ? (isDark ? '#FCD34D' : '#92400E') : colors.textSecondary,
                }}
                className="font-jakarta-bold text-xs">
                {proActive ? 'Pro' : 'Free'}
              </Text>
            </View>
          </View>

          <SpringPressable
            onPress={() => router.push('/billing')}
            style={{ backgroundColor: isDark ? colors.accent : '#0F1E36' }}
            className="mt-3.5 min-h-[44px] flex-row items-center justify-center gap-2 rounded-xl">
            <Crown size={16} color="#D9A441" />
            <Text className="font-jakarta-bold text-xs text-white">
              {proActive
                ? 'View Plan & Payment History'
                : `Upgrade to Pro (${appSettings.proMonthlyPriceEtb} ETB / month)`}
            </Text>
          </SpringPressable>
        </SurfaceCard>
      </AnimatedSection>

      {/* Dark Mode Toggle Card */}
      <AnimatedSection index={1} className="mt-4">
        <SurfaceCard className="p-4">
          <View className="flex-row items-center justify-between gap-3">
            <View className="flex-1 flex-row items-center gap-3">
              <View
                style={{ backgroundColor: isDark ? '#1E293B' : '#EFF6FF' }}
                className="h-10 w-10 items-center justify-center rounded-xl">
                {isDark ? <Moon size={18} color="#FBBF24" /> : <Sun size={18} color="#2563EB" />}
              </View>
              <View className="flex-1">
                <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
                  Dark Mode
                </Text>
                <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
                  {isDark
                    ? 'Night-study dark theme active (saved offline)'
                    : 'Switch to comfortable night-study dark theme'}
                </Text>
              </View>
            </View>
            <Switch
              value={isDark}
              onValueChange={(next) => {
                void setTheme(next ? 'dark' : 'light');
              }}
            />
          </View>
        </SurfaceCard>
      </AnimatedSection>

      {/* Quick preferences */}
      <AnimatedSection index={2} className="mt-4">
        <SurfaceCard className="gap-4 p-4">
          <Text style={{ color: colors.text }} className="font-jakarta-bold text-base">
            Quick Preferences
          </Text>

          <View>
            <Text
              style={{ color: colors.textSecondary }}
              className="mb-1.5 font-jakarta-semibold text-xs uppercase">
              Full Name
            </Text>
            <TextInput
              style={{
                backgroundColor: colors.inputBg,
                borderColor: colors.border,
                color: colors.text,
              }}
              className="min-h-[46px] rounded-xl border px-3.5 font-jakarta text-sm"
              placeholder="Your full name"
              placeholderTextColor="#94A3B8"
              value={fullName}
              onChangeText={setFullName}
            />
          </View>

          <View>
            <Text
              style={{ color: colors.textSecondary }}
              className="mb-1.5 font-jakarta-semibold text-xs uppercase">
              Phone Number
            </Text>
            <TextInput
              style={{
                backgroundColor: colors.inputBg,
                borderColor: colors.border,
                color: colors.text,
              }}
              className="min-h-[46px] rounded-xl border px-3.5 font-jakarta text-sm"
              placeholder="e.g. +251 911 000 000"
              placeholderTextColor="#94A3B8"
              keyboardType="phone-pad"
              value={phone}
              onChangeText={setPhone}
            />
          </View>

          <View>
            <Text
              style={{ color: colors.textSecondary }}
              className="mb-1.5 font-jakarta-semibold text-xs uppercase">
              School Name (Optional)
            </Text>
            <TextInput
              style={{
                backgroundColor: colors.inputBg,
                borderColor: colors.border,
                color: colors.text,
              }}
              className="min-h-[46px] rounded-xl border px-3.5 font-jakarta text-sm"
              placeholder="e.g. Menelik II Secondary School"
              placeholderTextColor="#94A3B8"
              value={schoolName}
              onChangeText={setSchoolName}
            />
          </View>

          <View>
            <Text
              style={{ color: colors.textSecondary }}
              className="mb-1 font-jakarta-semibold text-xs uppercase">
              AI Language: English / አማርኛ
            </Text>
            <Text style={{ color: colors.textSecondary }} className="mb-2 font-jakarta text-[11px]">
              App interface stays in English; AI Tutor, Quizzes &amp; EUEE explanations use this language.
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
                    onPress={() => {
                      setLanguage(code);
                      void setAiLanguage(code);
                    }}
                    style={{
                      backgroundColor: active ? colors.accent : colors.card,
                      borderColor: active ? colors.accent : colors.border,
                    }}
                    className="flex-row items-center justify-center gap-1.5 rounded-xl border py-2.5">
                    {active ? <Check size={13} color="#FFFFFF" /> : null}
                    <Text
                      style={{ color: active ? '#FFFFFF' : colors.text }}
                      className="font-jakarta-semibold text-xs">
                      {label}
                    </Text>
                  </SpringPressable>
                );
              })}
            </View>
          </View>

          <View>
            <Text
              style={{ color: colors.textSecondary }}
              className="mb-1.5 font-jakarta-semibold text-xs uppercase">
              Grade (9–12 &amp; EUEE)
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {GRADES.map((g) => {
                const active = grade === g.id;
                return (
                  <SpringPressable
                    key={g.id}
                    onPress={() => handleSelectGrade(g.id)}
                    style={{
                      backgroundColor: active ? colors.accent : colors.card,
                      borderColor: active ? colors.accent : colors.border,
                    }}
                    className="flex-row items-center gap-1.5 rounded-full border px-3.5 py-2">
                    {active ? <Check size={13} color="#FFFFFF" /> : null}
                    <Text
                      style={{ color: active ? '#FFFFFF' : colors.text }}
                      className="font-jakarta-semibold text-xs">
                      {g.label}
                    </Text>
                  </SpringPressable>
                );
              })}
            </View>
          </View>

          <View>
            <View className="mb-1.5 flex-row items-center justify-between">
              <Text
                style={{ color: colors.textSecondary }}
                className="font-jakarta-semibold text-xs uppercase">
                Stream
              </Text>
              {isLowerSecondary ? (
                <Text style={{ color: colors.textSecondary }} className="font-jakarta text-[11px]">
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
                    style={{
                      backgroundColor: active ? colors.accent : colors.card,
                      borderColor: active ? colors.accent : colors.border,
                    }}
                    className="flex-row items-center gap-1.5 rounded-full border px-3.5 py-2">
                    {active ? <Check size={13} color="#FFFFFF" /> : null}
                    <Text
                      style={{ color: active ? '#FFFFFF' : colors.text }}
                      className="font-jakarta-semibold text-xs">
                      {s.label}
                    </Text>
                  </SpringPressable>
                );
              })}
            </View>
          </View>

          <View className="flex-row items-center justify-between pt-1">
            <View className="flex-1 pr-3">
              <Text style={{ color: colors.text }} className="font-jakarta-semibold text-sm">
                Weekly Championship
              </Text>
              <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
                Show your name &amp; Tinat Points on the opt-in leaderboard.
              </Text>
            </View>
            <Switch value={championshipOptIn} onValueChange={setChampionshipOptIn} />
          </View>

          <View
            style={{ backgroundColor: colors.inputBg, borderColor: colors.border }}
            className="rounded-2xl border p-3.5">
            <View className="flex-row items-center justify-between">
              <View className="flex-1 pr-3">
                <View className="flex-row items-center gap-1.5">
                  <Sparkles size={14} color={colors.accent} />
                  <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
                    Study Reminders
                  </Text>
                </View>
                <Text style={{ color: colors.textSecondary }} className="mt-0.5 font-jakarta text-xs">
                  Playful study nudges, planner alerts &amp; streak warnings.
                </Text>
              </View>
              <Switch
                value={dailyReminders}
                onValueChange={(val) => {
                  setDailyReminders(val);
                  void setDailyRemindersEnabled(val, session?.user?.id);
                }}
              />
            </View>
          </View>

          {statusMsg ? (
            <View style={{ backgroundColor: colors.inputBg }} className="rounded-xl px-3.5 py-2.5">
              <Text style={{ color: colors.text }} className="font-jakarta-medium text-xs">
                {statusMsg}
              </Text>
            </View>
          ) : null}

          <SpringPressable
            onPress={handleSavePreferences}
            disabled={saving}
            style={{ backgroundColor: colors.accent }}
            className="min-h-[48px] items-center justify-center rounded-xl">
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
            <KeyRound size={17} color={colors.text} />
            <Text style={{ color: colors.text }} className="font-jakarta-bold text-base">
              Change Password
            </Text>
          </View>
          <TextInput
            style={{
              backgroundColor: colors.inputBg,
              borderColor: colors.border,
              color: colors.text,
            }}
            className="min-h-[46px] rounded-xl border px-3.5 font-jakarta text-sm"
            placeholder="New password (min 8 characters)"
            placeholderTextColor="#94A3B8"
            secureTextEntry
            value={newPassword}
            onChangeText={setNewPassword}
          />
          <TextInput
            style={{
              backgroundColor: colors.inputBg,
              borderColor: colors.border,
              color: colors.text,
            }}
            className="min-h-[46px] rounded-xl border px-3.5 font-jakarta text-sm"
            placeholder="Confirm new password"
            placeholderTextColor="#94A3B8"
            secureTextEntry
            value={confirmPassword}
            onChangeText={setConfirmPassword}
          />
          {pwMsg ? (
            <View style={{ backgroundColor: colors.inputBg }} className="rounded-xl px-3.5 py-2.5">
              <Text style={{ color: colors.text }} className="font-jakarta text-xs">
                {pwMsg}
              </Text>
            </View>
          ) : null}
          <SpringPressable
            onPress={handleChangePassword}
            disabled={pwBusy}
            style={{ backgroundColor: colors.inputBg, borderColor: colors.border }}
            className="min-h-[46px] items-center justify-center rounded-xl border">
            {pwBusy ? (
              <ActivityIndicator color={colors.text} />
            ) : (
              <Text style={{ color: colors.text }} className="font-jakarta-bold text-xs">
                Update Password
              </Text>
            )}
          </SpringPressable>
        </SurfaceCard>
      </AnimatedSection>

      {/* Announcements, Admin Toggle, Privacy & Logout */}
      <AnimatedSection index={4} className="mt-4 gap-3">
        {profile?.role === 'admin' ? (
          <SurfaceCard className="p-4">
            <View className="flex-row items-center justify-between gap-3">
              <View className="flex-1">
                <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
                  Admin Mode Switcher
                </Text>
                <Text style={{ color: colors.textSecondary }} className="mt-0.5 font-jakarta text-xs">
                  Switch back to the Admin overview, content, and moderation tools.
                </Text>
              </View>
              <SpringPressable
                onPress={async () => {
                  await setPreviewAsStudent(!previewAsStudent);
                  if (previewAsStudent) {
                    router.replace('/(admin)/overview');
                  }
                }}
                className="rounded-xl bg-[#0F1E36] px-3.5 py-2.5">
                <Text className="font-jakarta-bold text-xs text-[#D9A441]">
                  {previewAsStudent ? 'Back to Admin' : 'Admin View'}
                </Text>
              </SpringPressable>
            </View>
          </SurfaceCard>
        ) : null}

        {appSettings.referralsEnabled ? (
          <SpringPressable
            onPress={() => router.push('/invite')}
            className="flex-row items-center gap-3 rounded-[18px] border p-4"
            style={[
              CARD_SHADOW,
              {
                backgroundColor: isDark ? '#0E2421' : '#ECFDF5',
                borderColor: isDark ? '#145347' : '#A7F3D0',
                shadowColor: colors.shadowColor,
              },
            ]}>
            <View
              style={{ backgroundColor: isDark ? '#134E4A' : '#D1FAE5' }}
              className="h-10 w-10 items-center justify-center rounded-xl">
              <Gift size={20} color={isDark ? '#34D399' : '#059669'} />
            </View>
            <View className="flex-1">
              <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
                Invite &amp; Earn ({appSettings.referralRewardEtb} ETB)
              </Text>
              <Text
                style={{ color: isDark ? '#6EE7B7' : '#064E3B' }}
                className="font-jakarta text-xs">
                Invite friends to earn Free Tinat Pro
              </Text>
            </View>
            <ChevronRight size={18} color={isDark ? '#34D399' : '#059669'} />
          </SpringPressable>
        ) : null}

        <SpringPressable
          onPress={() => router.push('/(student)/notifications')}
          className="flex-row items-center gap-3 rounded-[18px] border p-4"
          style={[
            CARD_SHADOW,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              shadowColor: colors.shadowColor,
            },
          ]}>
          <View
            style={{ backgroundColor: isDark ? '#451A03' : '#FFFBEB' }}
            className="h-10 w-10 items-center justify-center rounded-xl">
            <Bell size={20} color="#D9A441" />
          </View>
          <View className="flex-1">
            <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
              Announcements &amp; Updates
            </Text>
            <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
              Official updates and tutorials from Tinat Pro
            </Text>
          </View>
          <ChevronRight size={18} color={colors.accent} />
        </SpringPressable>

        <SurfaceCard className="gap-3 p-4">
          <View className="flex-row items-center gap-2">
            <MessageCircle size={18} color={colors.accent} />
            <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
              Help &amp; Support Desk
            </Text>
          </View>
          <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
            Questions, Telebirr verification, or school partnerships — reach us directly:
          </Text>
          <View className="flex-row gap-2.5">
            <SpringPressable
              containerClassName="flex-1"
              onPress={() => void handleOpenSupport()}
              style={{
                backgroundColor: isDark ? '#172554' : '#EFF6FF',
                borderColor: isDark ? '#1E3A8A' : '#BFDBFE',
              }}
              className="flex-row items-center justify-center gap-1.5 rounded-xl border py-2.5 px-3">
              <MessageCircle size={15} color={colors.accent} />
              <Text style={{ color: colors.accent }} className="font-jakarta-bold text-xs">
                Telegram @temex28
              </Text>
            </SpringPressable>
            <SpringPressable
              containerClassName="flex-1"
              onPress={() => void handleCallSupport()}
              style={{
                backgroundColor: isDark ? '#064E3B' : '#ECFDF5',
                borderColor: isDark ? '#047857' : '#A7F3D0',
              }}
              className="flex-row items-center justify-center gap-1.5 rounded-xl border py-2.5 px-3">
              <Phone size={15} color={isDark ? '#34D399' : '#059669'} />
              <Text
                style={{ color: isDark ? '#6EE7B7' : '#065F46' }}
                className="font-jakarta-bold text-xs">
                Call 0928406343
              </Text>
            </SpringPressable>
          </View>
        </SurfaceCard>

        <SurfaceCard className="p-4">
          <View className="flex-row items-center gap-2">
            <ShieldCheck size={18} color="#16A34A" />
            <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
              Privacy &amp; your data
            </Text>
          </View>
          <Text style={{ color: colors.textSecondary }} className="mt-1 font-jakarta text-xs leading-4">
            Your private notes and receipts are encrypted and visible only to you.
          </Text>
          <SpringPressable
            onPress={() => setShowPrivacyModal(true)}
            style={{ backgroundColor: colors.inputBg, borderColor: colors.border }}
            className="mt-3 flex-row items-center justify-between rounded-xl border px-3.5 py-2.5">
            <View className="flex-row items-center gap-2">
              <FileText size={15} color={colors.accent} />
              <Text style={{ color: colors.text }} className="font-jakarta-semibold text-xs">
                Privacy Policy &amp; Terms of Use
              </Text>
            </View>
            <ChevronRight size={15} color={colors.accent} />
          </SpringPressable>
          <SpringPressable
            onPress={handleRequestDeletion}
            style={{ borderColor: colors.border }}
            className="mt-2.5 self-start rounded-xl border px-3 py-2">
            <Text style={{ color: colors.textSecondary }} className="font-jakarta-semibold text-xs">
              {profile?.deletion_requested_at
                ? 'Deletion request submitted'
                : 'Request account & data deletion'}
            </Text>
          </SpringPressable>
        </SurfaceCard>

        <SpringPressable
          onPress={() => void handleLogout()}
          style={{
            backgroundColor: isDark ? '#450A0A' : '#FEF2F2',
            borderColor: isDark ? '#7F1D1D' : '#FECACA',
          }}
          className="mt-1 min-h-[48px] flex-row items-center justify-center gap-2 rounded-xl border">
          <LogOut size={18} color={isDark ? '#FCA5A5' : '#DC2626'} />
          <Text
            style={{ color: isDark ? '#FCA5A5' : '#B91C1C' }}
            className="font-jakarta-semibold text-sm">
            Log out
          </Text>
        </SpringPressable>
      </AnimatedSection>

      <Modal
        visible={showPrivacyModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowPrivacyModal(false)}>
        <View className="flex-1 justify-end bg-black/50">
          <View
            style={{ backgroundColor: colors.card }}
            className="max-h-[82%] rounded-t-3xl p-5">
            <View
              style={{ borderBottomColor: colors.border }}
              className="flex-row items-center justify-between border-b pb-3">
              <Text style={{ color: colors.text }} className="font-jakarta-bold text-lg">
                Privacy Policy &amp; Terms of Use
              </Text>
              <SpringPressable
                onPress={() => setShowPrivacyModal(false)}
                style={{ backgroundColor: colors.inputBg }}
                className="h-8 w-8 items-center justify-center rounded-full">
                <X size={16} color={colors.text} />
              </SpringPressable>
            </View>

            <ScrollView
              className="mt-3"
              contentContainerStyle={{ gap: 12, paddingBottom: 20 }}>
              <View>
                <Text style={{ color: colors.accent }} className="font-jakarta-bold text-xs uppercase">
                  1. Student Data &amp; Zero Selling
                </Text>
                <Text style={{ color: colors.textSecondary }} className="mt-1 font-jakarta text-xs leading-5">
                  Your name, email, phone number, school name, study planner, and mistake bank are
                  used strictly to power your learning experience inside Tinat Pro. We never sell,
                  rent, or share your personal information with third-party advertisers.
                </Text>
              </View>

              <View>
                <Text style={{ color: colors.accent }} className="font-jakarta-bold text-xs uppercase">
                  2. Telebirr &amp; CBE Birr Payment Receipts
                </Text>
                <Text style={{ color: colors.textSecondary }} className="mt-1 font-jakarta text-xs leading-5">
                  Transaction references and receipt screenshots uploaded during Pro upgrades are
                  stored privately and reviewed solely by Tinat Pro administrators to verify your
                  payment. Other students cannot view your receipts.
                </Text>
              </View>

              <View>
                <Text style={{ color: colors.accent }} className="font-jakarta-bold text-xs uppercase">
                  3. AI Tutor &amp; Snap &amp; Solve Queries
                </Text>
                <Text style={{ color: colors.textSecondary }} className="mt-1 font-jakarta text-xs leading-5">
                  Text questions and cropped study photos sent to Tinat AI are processed securely to
                  generate educational explanations in English or Amharic. Please avoid uploading
                  sensitive personal documents or ID cards.
                </Text>
              </View>

              <View>
                <Text style={{ color: colors.accent }} className="font-jakarta-bold text-xs uppercase">
                  4. Community Study Chat &amp; Account Deletion
                </Text>
                <Text style={{ color: colors.textSecondary }} className="mt-1 font-jakarta text-xs leading-5">
                  Be respectful in subject Study Chat channels. Spam or abusive content is removed by
                  administrators. You may delete your own messages anytime or request full account
                  and data deletion right from Profile &amp; Settings.
                </Text>
              </View>
            </ScrollView>

            <SpringPressable
              onPress={() => setShowPrivacyModal(false)}
              style={{ backgroundColor: colors.accent }}
              className="mt-2 min-h-[46px] items-center justify-center rounded-xl">
              <Text className="font-jakarta-bold text-sm text-white">Close</Text>
            </SpringPressable>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

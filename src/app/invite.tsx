import * as Clipboard from 'expo-clipboard';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import {
  ArrowLeft,
  Check,
  Copy,
  Crown,
  Gift,
  RefreshCw,
  Share2,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Share, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BootFallbackView } from '@/components/BootFallbackView';
import {
  AnimatedProgressBar,
  AnimatedSection,
  SpringPressable,
  SurfaceCard,
} from '@/components/ui/AnimatedPrimitives';
import { CARD_SHADOW } from '@/constants/theme';
import { isProfilePro } from '@/lib/app-settings';
import {
  ensureUserReferralCode,
  fetchReferralDashboardData,
  redeemReferralForPro,
  type ReferralDashboardStats,
} from '@/lib/referrals';
import { useApp } from '@/providers/AppProvider';
import { useAppTheme } from '@/providers/ThemeProvider';

export default function InviteEarnScreen() {
  const router = useRouter();
  const { colors, isDark } = useAppTheme();
  const {
    loading: authLoading,
    session,
    profile,
    appSettings,
    isOnline,
    refreshProfile,
    refreshSettings,
    forceUnblockLoading,
    signOut,
  } = useApp();
  const userId = session?.user?.id;
  const proActive = isProfilePro(profile);

  const [resolvedCode, setResolvedCode] = useState((profile?.referral_code ?? '').trim());
  const [stats, setStats] = useState<ReferralDashboardStats>({
    balanceEtb: 0,
    verifiedCount: 0,
    pendingCount: 0,
  });
  const [loading, setLoading] = useState(false);
  const [redeeming, setRedeeming] = useState(false);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    const existing = (profile?.referral_code ?? '').trim();
    if (existing) {
      setResolvedCode(existing);
    } else if (userId) {
      void ensureUserReferralCode(userId, existing).then((code) => {
        setResolvedCode(code);
      });
    }
  }, [profile?.referral_code, userId]);

  const loadData = useCallback(async () => {
    if (!userId || !isOnline) return;
    setLoading(true);
    try {
      const [nextStats] = await Promise.all([
        fetchReferralDashboardData(userId),
        refreshSettings(),
      ]);
      setStats(nextStats);
    } finally {
      setLoading(false);
    }
  }, [isOnline, refreshSettings, userId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useFocusEffect(
    useCallback(() => {
      void loadData();
    }, [loadData])
  );

  const referralCode = resolvedCode || (profile?.referral_code ?? '').trim();
  const targetPrice = Math.max(1, appSettings.proMonthlyPriceEtb || 100);
  const rewardPerStudent = Math.max(1, appSettings.referralRewardEtb || 10);
  const progressPct = Math.min(100, Math.round((stats.balanceEtb / targetPrice) * 100));
  const remainingEtb = Math.max(0, targetPrice - stats.balanceEtb);
  const moreNeeded = remainingEtb === 0 ? 0 : Math.ceil(remainingEtb / rewardPerStudent);
  const canRedeem = stats.balanceEtb >= targetPrice && appSettings.referralsEnabled;

  async function handleCopyCode() {
    if (!referralCode) return;
    await Clipboard.setStringAsync(referralCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  async function handleShareInvite() {
    if (!referralCode) return;
    const shareMessage =
      `Study smarter for Grades 9–12 & EUEE with Tinat Pro (ጥናት)! 📚🚀\n\n` +
      `Download Tinat Pro, use my referral code *${referralCode}* during sign up, and finish 1 quick quiz or textbook download.\n\n` +
      `Code: ${referralCode}`;
    try {
      await Share.share({
        message: shareMessage,
        title: 'Join me on Tinat Pro!',
      });
    } catch {
      // Ignore cancelled share sheet
    }
  }

  async function handleRedeem() {
    if (!canRedeem || redeeming) return;
    setRedeeming(true);
    setFeedback('');
    try {
      const res = await redeemReferralForPro();
      setFeedback(res.message);
      if (res.ok) {
        await Promise.all([refreshProfile(), loadData()]);
      }
    } finally {
      setRedeeming(false);
    }
  }

  if (authLoading) {
    return (
      <BootFallbackView
        statusText="Checking session..."
        onContinueAnyway={forceUnblockLoading}
        onSignOut={() => void signOut()}
      />
    );
  }

  if (!session) {
    return <Redirect href="/(auth)/sign-in" />;
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['top']}>
      <ScrollView
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
      <AnimatedSection index={0}>
        <View className="flex-row items-center justify-between">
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
            <View>
              <Text style={{ color: colors.text }} className="font-jakarta-bold text-xl">
                Invite &amp; Earn
              </Text>
              <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
                Earn {rewardPerStudent} ETB per verified friend → Free Pro
              </Text>
            </View>
          </View>
          <SpringPressable
            onPress={() => void loadData()}
            className="h-10 w-10 items-center justify-center rounded-xl border"
            style={[
              CARD_SHADOW,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                shadowColor: colors.shadowColor,
              },
            ]}>
            <RefreshCw size={17} color={loading ? colors.accent : colors.textSecondary} />
          </SpringPressable>
        </View>
      </AnimatedSection>

      {!appSettings.referralsEnabled ? (
        <AnimatedSection index={1} className="mt-4">
          <SurfaceCard className="border-amber-200 bg-amber-50 p-4">
            <Text className="font-jakarta-bold text-sm text-amber-900">
              Referral rewards are temporarily paused
            </Text>
            <Text className="mt-1 font-jakarta text-xs text-amber-800">
              You can still upgrade to Tinat Pro anytime using Telebirr or CBE Birr.
            </Text>
          </SurfaceCard>
        </AnimatedSection>
      ) : null}

      {/* Hero Wallet Progress Card */}
      <AnimatedSection index={1} className="mt-4">
        <View
          className="rounded-[20px] border border-emerald-300 bg-[#0F1E36] p-5"
          style={CARD_SHADOW}>
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center gap-2">
              <View className="h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/20">
                <Gift size={20} color="#34D399" />
              </View>
              <View>
                <Text className="font-jakarta-bold text-[11px] uppercase tracking-wider text-emerald-300">
                  Referral Wallet Balance
                </Text>
                <Text className="font-jakarta-bold text-2xl text-white">
                  {stats.balanceEtb} / {targetPrice} ETB
                </Text>
              </View>
            </View>

            <View className="items-end">
              <View className="rounded-full bg-white/10 px-3 py-1">
                <Text className="font-jakarta-bold text-xs text-[#D9A441]">
                  {stats.verifiedCount} verified
                </Text>
              </View>
              {stats.pendingCount > 0 ? (
                <Text className="mt-1 font-jakarta text-[10px] text-slate-300">
                  +{stats.pendingCount} pending
                </Text>
              ) : null}
            </View>
          </View>

          <View className="mt-4">
            <AnimatedProgressBar
              percent={progressPct}
              color="#34D399"
              trackColor="rgba(255,255,255,0.16)"
              height={8}
            />
          </View>

          <Text className="mt-2.5 font-jakarta-medium text-xs leading-5 text-slate-200">
            {stats.balanceEtb} / {targetPrice} ETB — {stats.verifiedCount}{' '}
            {stats.verifiedCount === 1 ? 'student' : 'students'} invited
            {moreNeeded > 0
              ? ` • Invite ${moreNeeded} more to unlock ${appSettings.proDurationDays} days of Pro!`
              : ' • Ready to unlock 1 Month Pro!'}
          </Text>

          <SpringPressable
            onPress={() => void handleRedeem()}
            disabled={!canRedeem || redeeming}
            className={`mt-4 min-h-[48px] flex-row items-center justify-center gap-2 rounded-xl ${
              canRedeem ? 'bg-[#D9A441]' : 'bg-white/10'
            }`}>
            {redeeming ? (
              <ActivityIndicator color={canRedeem ? '#0F1E36' : '#FFFFFF'} />
            ) : (
              <>
                <Crown size={17} color={canRedeem ? '#0F1E36' : '#94A3B8'} />
                <Text
                  className={`font-jakarta-bold text-sm ${
                    canRedeem ? 'text-[#0F1E36]' : 'text-slate-300'
                  }`}>
                  {proActive && !canRedeem
                    ? 'Pro Active — Keep Earning for Next Month'
                    : canRedeem
                      ? 'Unlock 1 Month Pro Now'
                      : `Need ${remainingEtb} More ETB to Unlock Pro`}
                </Text>
              </>
            )}
          </SpringPressable>
        </View>
      </AnimatedSection>

      {feedback ? (
        <View className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
          <Text className="font-jakarta-semibold text-xs text-emerald-900">{feedback}</Text>
        </View>
      ) : null}

      {/* Share Referral Code Card */}
      <AnimatedSection index={2} className="mt-4">
        <SurfaceCard className="gap-3.5 p-4">
          <Text style={{ color: colors.text }} className="font-jakarta-bold text-base">
            Your Personal Referral Code
          </Text>

          <View
            style={{
              backgroundColor: colors.accentSoft,
              borderColor: isDark ? '#1E3A8A' : '#BFDBFE',
            }}
            className="flex-row items-center justify-between rounded-2xl border px-4 py-3.5">
            <View>
              <Text
                style={{ color: colors.accent }}
                className="font-jakarta-semibold text-[10px] uppercase tracking-wider">
                Share This Code
              </Text>
              <Text
                style={{ color: colors.text }}
                className="mt-0.5 font-jakarta-bold text-2xl tracking-widest">
                {referralCode || 'LOADING...'}
              </Text>
            </View>
            <SpringPressable
              onPress={() => void handleCopyCode()}
              disabled={!referralCode}
              style={{
                backgroundColor: colors.card,
                borderColor: colors.border,
              }}
              className="flex-row items-center gap-1.5 rounded-xl border px-3.5 py-2.5">
              {copied ? <Check size={15} color="#16A34A" /> : <Copy size={15} color={colors.accent} />}
              <Text style={{ color: colors.text }} className="font-jakarta-bold text-xs">
                {copied ? 'Copied' : 'Copy Code'}
              </Text>
            </SpringPressable>
          </View>

          <SpringPressable
            onPress={() => void handleShareInvite()}
            disabled={!referralCode}
            style={{ backgroundColor: colors.accent }}
            className="min-h-[48px] flex-row items-center justify-center gap-2 rounded-xl">
            <Share2 size={17} color="#FFFFFF" />
            <Text className="font-jakarta-bold text-sm text-white">
              Share to Telegram / WhatsApp
            </Text>
          </SpringPressable>
        </SurfaceCard>
      </AnimatedSection>

      {/* How It Works */}
      <AnimatedSection index={3} className="mt-4">
        <SurfaceCard className="gap-3 p-4">
          <Text style={{ color: colors.text }} className="font-jakarta-bold text-base">
            How It Works
          </Text>
          <View className="flex-row items-start gap-3">
            <View
              style={{ backgroundColor: isDark ? '#172554' : '#EFF6FF' }}
              className="h-8 w-8 items-center justify-center rounded-lg">
              <Users size={16} color={colors.accent} />
            </View>
            <View className="flex-1">
              <Text style={{ color: colors.text }} className="font-jakarta-bold text-xs">
                1. Friend signs up with your code
              </Text>
              <Text style={{ color: colors.textSecondary }} className="mt-0.5 font-jakarta text-xs">
                They enter {referralCode || 'your code'} on their Create Account or Onboarding screen.
              </Text>
            </View>
          </View>

          <View className="flex-row items-start gap-3">
            <View
              style={{ backgroundColor: isDark ? '#064E3B' : '#ECFDF5' }}
              className="h-8 w-8 items-center justify-center rounded-lg">
              <ShieldCheck size={16} color="#059669" />
            </View>
            <View className="flex-1">
              <Text style={{ color: colors.text }} className="font-jakarta-bold text-xs">
                2. Friend completes 1 quiz or downloads 1 textbook
              </Text>
              <Text style={{ color: colors.textSecondary }} className="mt-0.5 font-jakarta text-xs">
                Once verified on their device, {rewardPerStudent} ETB is credited automatically to your wallet.
              </Text>
            </View>
          </View>

          <View className="flex-row items-start gap-3">
            <View
              style={{ backgroundColor: isDark ? '#451A03' : '#FFFBEB' }}
              className="h-8 w-8 items-center justify-center rounded-lg">
              <Sparkles size={16} color="#D97706" />
            </View>
            <View className="flex-1">
              <Text style={{ color: colors.text }} className="font-jakarta-bold text-xs">
                3. Redeem {targetPrice} ETB for Free Pro
              </Text>
              <Text style={{ color: colors.textSecondary }} className="mt-0.5 font-jakarta text-xs">
                Tap &quot;Unlock 1 Month Pro Now&quot; to get {appSettings.proDurationDays} days of unlimited AI Tutor &amp; AI Quizzes!
              </Text>
            </View>
          </View>
        </SurfaceCard>
      </AnimatedSection>
      </ScrollView>
    </SafeAreaView>
  );
}

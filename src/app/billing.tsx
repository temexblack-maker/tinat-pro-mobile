import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { Redirect, useRouter } from 'expo-router';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  Gift,
  ImagePlus,
  MessageCircle,
  Wallet,
  XCircle,
} from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BootFallbackView } from '@/components/BootFallbackView';
import { AnimatedProgressBar, SpringPressable } from '@/components/ui/AnimatedPrimitives';
import { CARD_SHADOW } from '@/constants/theme';
import { PRO_MONTHLY_PRICE_ETB, PRO_YEARLY_PRICE_ETB } from '@/constants/curriculum';
import { isProfilePro } from '@/lib/app-settings';
import { uriToArrayBuffer } from '@/lib/edge-functions';
import {
  fetchReferralDashboardData,
  redeemReferralForPro,
  type ReferralDashboardStats,
} from '@/lib/referrals';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';
import { useAppTheme } from '@/providers/ThemeProvider';
import type { PaymentRequestRecord } from '@/types/database';

const PAYMENT_METHODS = ['Telebirr', 'CBE Birr'] as const;
type BillingTab = 'invite' | 'pay';

export default function BillingScreen() {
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

  const [activeTab, setActiveTab] = useState<BillingTab>('pay');
  const [selectedPlan, setSelectedPlan] = useState<'monthly' | 'yearly'>('monthly');
  const [history, setHistory] = useState<PaymentRequestRecord[]>([]);
  const [refStats, setRefStats] = useState<ReferralDashboardStats>({
    balanceEtb: 0,
    verifiedCount: 0,
    pendingCount: 0,
  });
  const [redeeming, setRedeeming] = useState(false);

  const [method, setMethod] = useState<(typeof PAYMENT_METHODS)[number]>('Telebirr');
  const [txRef, setTxRef] = useState('');
  const [receiptUri, setReceiptUri] = useState<string | null>(null);
  const [receiptMime, setReceiptMime] = useState<string>('image/jpeg');
  const [copiedKey, setCopiedKey] = useState<'telebirr' | 'cbe' | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedSuccess, setSubmittedSuccess] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const proActive = isProfilePro(profile);
  const monthlyPriceEtb =
    appSettings.proMonthlyPriceEtb >= PRO_MONTHLY_PRICE_ETB
      ? appSettings.proMonthlyPriceEtb
      : PRO_MONTHLY_PRICE_ETB;
  const yearlyPriceEtb =
    appSettings.proYearlyPriceEtb > 0 ? appSettings.proYearlyPriceEtb : PRO_YEARLY_PRICE_ETB;
  const selectedAmountEtb = selectedPlan === 'yearly' ? yearlyPriceEtb : monthlyPriceEtb;

  const loadBilling = useCallback(async () => {
    if (!userId || !isOnline || !isSupabaseConfigured) return;

    const [, reqRes, nextRefStats] = await Promise.all([
      refreshSettings(),
      supabase
        .from('payment_requests')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),
      fetchReferralDashboardData(userId),
    ]);

    if (!reqRes.error && reqRes.data) {
      setHistory(reqRes.data as PaymentRequestRecord[]);
    }
    setRefStats(nextRefStats);
  }, [isOnline, refreshSettings, userId]);

  useEffect(() => {
    void loadBilling();
  }, [loadBilling]);

  async function handleCopyAccount(kind: 'telebirr' | 'cbe', value: string) {
    if (!value) return;
    await Clipboard.setStringAsync(value);
    setCopiedKey(kind);
    setTimeout(() => setCopiedKey(null), 1800);
  }

  async function pickReceiptImage() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setStatusMsg('Gallery permission is needed to attach a receipt screenshot.');
      return;
    }

    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      quality: 0.35,
    });

    if (!res.canceled && res.assets[0]) {
      const picked = res.assets[0];
      if (picked.fileSize && picked.fileSize > 900_000) {
        setStatusMsg(
          'Large image selected — cropped/compressed before upload for faster verification.'
        );
      } else {
        setStatusMsg('');
      }
      setReceiptUri(picked.uri);
      setReceiptMime(picked.mimeType ?? 'image/jpeg');
    }
  }

  async function handleSubmitPayment() {
    if (!userId) return;
    if (!isOnline) {
      setStatusMsg('Connect to the internet to submit your payment transaction reference.');
      return;
    }
    if (!txRef.trim()) {
      setStatusMsg('Enter your Transaction ID / Reference from Telebirr or CBE Birr.');
      return;
    }

    setSubmitting(true);
    setStatusMsg('');

    try {
      let storagePath: string | null = null;
      if (receiptUri) {
        const ext = receiptMime.includes('png') ? 'png' : 'jpg';
        storagePath = `${userId}/${Date.now()}_receipt.${ext}`;
        const fileBuffer = await uriToArrayBuffer(receiptUri);

        const { error: uploadErr } = await supabase.storage
          .from('payment-receipts')
          .upload(storagePath, fileBuffer, {
            contentType: receiptMime,
            upsert: false,
          });

        if (uploadErr) {
          throw new Error(uploadErr.message);
        }
      }

      const cleanRef = txRef.trim();
      let { error: insertErr } = await supabase.from('payment_requests').insert({
        user_id: userId,
        payment_method: method,
        transaction_ref: cleanRef,
        amount_etb: selectedAmountEtb,
        receipt_path: storagePath,
        status: 'pending',
      });

      if (insertErr && insertErr.message.includes('column')) {
        const retry = await supabase.from('payment_requests').insert({
          user_id: userId,
          payment_method: method,
          transaction_id: cleanRef,
          amount_etb: selectedAmountEtb,
          screenshot_url: storagePath,
          status: 'pending',
        });
        insertErr = retry.error;
      }

      if (insertErr) {
        throw new Error(insertErr.message);
      }

      setTxRef('');
      setReceiptUri(null);
      setSubmittedSuccess(true);
      setStatusMsg('');
      await Promise.all([loadBilling(), refreshProfile()]);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to submit payment.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRedeemReferral() {
    if (redeeming) return;
    setRedeeming(true);
    setStatusMsg('');
    try {
      const res = await redeemReferralForPro();
      setStatusMsg(res.message);
      if (res.ok) {
        await Promise.all([refreshProfile(), loadBilling()]);
      }
    } finally {
      setRedeeming(false);
    }
  }

  const targetPrice = Math.max(1, monthlyPriceEtb || PRO_MONTHLY_PRICE_ETB);
  const rewardEach = Math.max(1, appSettings.referralRewardEtb || 10);
  const refProgress = Math.min(100, Math.round((refStats.balanceEtb / targetPrice) * 100));
  const moreNeeded = Math.max(0, Math.ceil((targetPrice - refStats.balanceEtb) / rewardEach));
  const canRedeemRef = refStats.balanceEtb >= targetPrice && appSettings.referralsEnabled;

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
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled">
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
        <View className="flex-1">
          <Text style={{ color: colors.text }} className="font-jakarta-bold text-xl">
            Upgrade to Pro
          </Text>
          <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
            Current plan: {proActive ? 'Pro Active' : 'Basic (Free)'}
            {proActive && profile?.pro_expires_at
              ? ` · Expires ${new Date(profile.pro_expires_at).toLocaleDateString()}`
              : ''}
          </Text>
        </View>
      </View>

      {/* Plan Comparison */}
      <View className="mt-4 flex-row gap-3">
        <View
          className="flex-1 rounded-[18px] border p-4"
          style={[
            CARD_SHADOW,
            {
              backgroundColor: colors.card,
              borderColor: !proActive ? colors.accent : colors.border,
              shadowColor: colors.shadowColor,
            },
          ]}>
          <Text style={{ color: colors.textSecondary }} className="font-jakarta-bold text-xs uppercase">
            Basic (Free)
          </Text>
          <Text style={{ color: colors.text }} className="mt-1 font-jakarta-bold text-xl">
            0 ETB
          </Text>
          <View className="mt-2.5 gap-1">
            <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
              • {appSettings.freeAiTutorDailyLimit} AI Tutor / day
            </Text>
            <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
              • {appSettings.freeAiQuizDailyLimit} AI Quiz / day
            </Text>
            <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
              • Free Offline Textbooks &amp; Championship
            </Text>
          </View>
          {!proActive ? (
            <Text style={{ color: colors.accent }} className="mt-3 font-jakarta-bold text-[11px]">
              CURRENT PLAN
            </Text>
          ) : null}
        </View>

        <View
          className="flex-1 rounded-[18px] border-2 border-[#D9A441] bg-[#0F1E36] p-4"
          style={CARD_SHADOW}>
          <View className="flex-row items-center gap-1.5">
            <Crown size={14} color="#D9A441" />
            <Text className="font-jakarta-bold text-xs uppercase text-[#D9A441]">Pro</Text>
          </View>
          <Text className="mt-1 font-jakarta-bold text-xl text-white">
            {monthlyPriceEtb} ETB
            <Text className="font-jakarta text-xs text-slate-300"> / month</Text>
          </Text>
          <Text className="font-jakarta-semibold text-[11px] text-[#D9A441]">
            or {yearlyPriceEtb} ETB / year (Best Value)
          </Text>
          <View className="mt-2.5 gap-1">
            <Text className="font-jakarta text-xs text-slate-200">
              • Unlimited AI Tutor &amp; Snap &amp; Solve Camera
            </Text>
            <Text className="font-jakarta text-xs text-slate-200">
              • All EUEE Years + Offline Packs
            </Text>
            <Text className="font-jakarta text-xs text-slate-200">
              • AI Weakness Doctor &amp; Full Videos
            </Text>
          </View>
          {proActive ? (
            <Text className="mt-3 font-jakarta-bold text-[11px] text-green-400">ACTIVE PLAN</Text>
          ) : null}
        </View>
      </View>

      {/* Two Clear Upgrade Tabs */}
      <View
        style={{ backgroundColor: isDark ? '#1E293B' : 'rgba(226, 232, 240, 0.8)' }}
        className="mt-4 flex-row gap-2 rounded-2xl p-1">
        <SpringPressable
          containerClassName="flex-1"
          onPress={() => setActiveTab('invite')}
          style={{ backgroundColor: activeTab === 'invite' ? colors.card : 'transparent' }}
          className="flex-row items-center justify-center gap-1.5 rounded-xl py-2.5">
          <Gift size={14} color={activeTab === 'invite' ? '#059669' : colors.textSecondary} />
          <Text
            style={{ color: activeTab === 'invite' ? colors.text : colors.textSecondary }}
            className="font-jakarta-bold text-xs">
            Get Pro Free — Invite
          </Text>
        </SpringPressable>

        <SpringPressable
          containerClassName="flex-1"
          onPress={() => setActiveTab('pay')}
          style={{ backgroundColor: activeTab === 'pay' ? colors.card : 'transparent' }}
          className="flex-row items-center justify-center gap-1.5 rounded-xl py-2.5">
          <Wallet size={14} color={activeTab === 'pay' ? colors.accent : colors.textSecondary} />
          <Text
            style={{ color: activeTab === 'pay' ? colors.text : colors.textSecondary }}
            className="font-jakarta-bold text-xs">
            Telebirr / CBE Birr
          </Text>
        </SpringPressable>
      </View>

      {activeTab === 'invite' ? (
        <View
          className="mt-4 gap-3.5 rounded-[18px] border p-4"
          style={[
            CARD_SHADOW,
            {
              backgroundColor: colors.card,
              borderColor: isDark ? '#145347' : '#A7F3D0',
              shadowColor: colors.shadowColor,
            },
          ]}>
          <View className="flex-row items-center gap-2.5">
            <View
              style={{ backgroundColor: isDark ? '#064E3B' : '#ECFDF5' }}
              className="h-10 w-10 items-center justify-center rounded-xl">
              <Gift size={20} color="#059669" />
            </View>
            <View className="flex-1">
              <Text style={{ color: colors.text }} className="font-jakarta-bold text-base">
                Earn Pro Free by Inviting Friends
              </Text>
              <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
                {rewardEach} ETB per verified student · {monthlyPriceEtb} ETB unlocks{' '}
                {appSettings.proDurationDays} days Pro
              </Text>
            </View>
          </View>

          <View style={{ backgroundColor: colors.inputBg }} className="rounded-xl p-3.5">
            <View className="flex-row items-center justify-between">
              <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
                {refStats.balanceEtb} / {targetPrice} ETB
              </Text>
              <Text className="font-jakarta-semibold text-xs text-emerald-500">
                {refStats.verifiedCount} verified invites
              </Text>
            </View>
            <View className="mt-2">
              <AnimatedProgressBar percent={refProgress} color="#059669" height={7} />
            </View>
            <Text style={{ color: colors.textSecondary }} className="mt-2 font-jakarta text-xs">
              {moreNeeded > 0
                ? `Invite ${moreNeeded} more verified students to unlock 1 Month Pro!`
                : 'You have enough balance to unlock 1 Month Pro right now!'}
            </Text>
          </View>

          {canRedeemRef ? (
            <SpringPressable
              onPress={() => void handleRedeemReferral()}
              disabled={redeeming}
              className="min-h-[46px] flex-row items-center justify-center gap-2 rounded-xl bg-[#D9A441]">
              {redeeming ? (
                <ActivityIndicator color="#0F1E36" />
              ) : (
                <>
                  <Crown size={16} color="#0F1E36" />
                  <Text className="font-jakarta-bold text-sm text-[#0F1E36]">
                    Unlock 1 Month Pro Now
                  </Text>
                </>
              )}
            </SpringPressable>
          ) : null}

          <SpringPressable
            onPress={() => router.push('/invite')}
            className="min-h-[46px] items-center justify-center rounded-xl bg-[#059669]">
            <Text className="font-jakarta-bold text-sm text-white">
              Open Invite &amp; Earn Page →
            </Text>
          </SpringPressable>
        </View>
      ) : (
        <>
          {/* Choose Monthly or Yearly Plan */}
          <View
            className="mt-4 gap-2.5 rounded-[18px] border p-4"
            style={[
              CARD_SHADOW,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                shadowColor: colors.shadowColor,
              },
            ]}>
            <Text
              style={{ color: colors.textSecondary }}
              className="font-jakarta-bold text-xs uppercase tracking-wider">
              1. Choose Your Plan
            </Text>
            <View className="flex-row gap-2.5">
              <SpringPressable
                containerClassName="flex-1"
                onPress={() => setSelectedPlan('monthly')}
                style={{
                  backgroundColor: selectedPlan === 'monthly' ? colors.accent : colors.inputBg,
                  borderColor: selectedPlan === 'monthly' ? colors.accent : colors.border,
                }}
                className="rounded-xl border p-3">
                <Text
                  style={{ color: selectedPlan === 'monthly' ? '#FFFFFF' : colors.text }}
                  className="font-jakarta-bold text-sm">
                  {monthlyPriceEtb} ETB
                </Text>
                <Text
                  style={{
                    color: selectedPlan === 'monthly' ? '#DBEAFE' : colors.textSecondary,
                  }}
                  className="font-jakarta text-[11px]">
                  Monthly
                </Text>
              </SpringPressable>

              <SpringPressable
                containerClassName="flex-1"
                onPress={() => setSelectedPlan('yearly')}
                style={{
                  backgroundColor: selectedPlan === 'yearly' ? '#0F1E36' : colors.inputBg,
                  borderColor: selectedPlan === 'yearly' ? '#D9A441' : colors.border,
                }}
                className="rounded-xl border p-3">
                <View className="flex-row items-center justify-between">
                  <Text
                    style={{ color: selectedPlan === 'yearly' ? '#FFFFFF' : colors.text }}
                    className="font-jakarta-bold text-sm">
                    {yearlyPriceEtb} ETB
                  </Text>
                  <View className="rounded bg-[#D9A441] px-1.5 py-0.5">
                    <Text className="font-jakarta-bold text-[8px] uppercase text-[#0F1E36]">
                      Best Value
                    </Text>
                  </View>
                </View>
                <Text
                  style={{
                    color: selectedPlan === 'yearly' ? '#CBD5E1' : colors.textSecondary,
                  }}
                  className="font-jakarta text-[11px]">
                  Yearly (Save 52%)
                </Text>
              </SpringPressable>
            </View>
          </View>

          {/* Admin Telebirr & CBE Account Numbers */}
          <View
            className="mt-4 gap-3 rounded-[18px] border p-4"
            style={[
              CARD_SHADOW,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                shadowColor: colors.shadowColor,
              },
            ]}>
            <Text
              style={{ color: colors.textSecondary }}
              className="font-jakarta-bold text-xs uppercase tracking-wider">
              2. Transfer {selectedAmountEtb} ETB to one of these accounts
            </Text>

            <View
              style={{ backgroundColor: colors.inputBg, borderColor: colors.border }}
              className="flex-row items-center justify-between rounded-xl border px-3.5 py-3">
              <View className="flex-1 pr-2">
                <Text style={{ color: colors.text }} className="font-jakarta-bold text-xs">
                  Telebirr {appSettings.telebirrName ? `· ${appSettings.telebirrName}` : ''}
                </Text>
                <Text style={{ color: colors.accent }} className="mt-0.5 font-jakarta-semibold text-sm">
                  {appSettings.telebirrNumber || 'Not configured yet'}
                </Text>
              </View>
              {appSettings.telebirrNumber ? (
                <Pressable
                  onPress={() => void handleCopyAccount('telebirr', appSettings.telebirrNumber)}
                  style={{ backgroundColor: colors.card, borderColor: colors.border }}
                  className="flex-row items-center gap-1 rounded-lg border px-3 py-2">
                  {copiedKey === 'telebirr' ? (
                    <Check size={14} color="#16A34A" />
                  ) : (
                    <Copy size={14} color={colors.text} />
                  )}
                  <Text style={{ color: colors.text }} className="font-jakarta-semibold text-xs">
                    {copiedKey === 'telebirr' ? 'Copied' : 'Copy'}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            <View
              style={{ backgroundColor: colors.inputBg, borderColor: colors.border }}
              className="flex-row items-center justify-between rounded-xl border px-3.5 py-3">
              <View className="flex-1 pr-2">
                <Text style={{ color: colors.text }} className="font-jakarta-bold text-xs">
                  CBE Birr Number
                </Text>
                <Text style={{ color: colors.accent }} className="mt-0.5 font-jakarta-semibold text-sm">
                  {appSettings.cbeBirrNumber || 'Not configured yet'}
                </Text>
              </View>
              {appSettings.cbeBirrNumber ? (
                <Pressable
                  onPress={() => void handleCopyAccount('cbe', appSettings.cbeBirrNumber)}
                  style={{ backgroundColor: colors.card, borderColor: colors.border }}
                  className="flex-row items-center gap-1 rounded-lg border px-3 py-2">
                  {copiedKey === 'cbe' ? (
                    <Check size={14} color="#16A34A" />
                  ) : (
                    <Copy size={14} color={colors.text} />
                  )}
                  <Text style={{ color: colors.text }} className="font-jakarta-semibold text-xs">
                    {copiedKey === 'cbe' ? 'Copied' : 'Copy'}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          {submittedSuccess ? (
            <View className="mt-4 gap-3 rounded-[18px] border border-green-300 bg-green-50 p-4">
              <View className="flex-row items-center gap-2">
                <CheckCircle2 size={20} color="#16A34A" />
                <Text className="flex-1 font-jakarta-bold text-sm text-green-900">
                  Payment request submitted — usually verified within 30 minutes
                </Text>
              </View>
              <Text className="font-jakarta text-xs leading-4 text-green-800">
                Your transaction ID is in the admin approval queue. Pro unlocks automatically once
                approved.
              </Text>
              <Pressable
                onPress={() => void Linking.openURL('https://t.me/temex28').catch(() => {})}
                className="min-h-[44px] flex-row items-center justify-center gap-2 rounded-xl bg-[#0088CC]">
                <MessageCircle size={16} color="#FFFFFF" />
                <Text className="font-jakarta-bold text-xs text-white">
                  Need help? Message Support on Telegram
                </Text>
              </Pressable>
            </View>
          ) : null}

          {/* Submission form */}
          <View
            className="mt-4 gap-3.5 rounded-[18px] border p-4"
            style={[
              CARD_SHADOW,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                shadowColor: colors.shadowColor,
              },
            ]}>
            <Text style={{ color: colors.text }} className="font-jakarta-bold text-base">
              Submit Payment Reference ({selectedAmountEtb} ETB)
            </Text>

            <View className="flex-row gap-2">
              {PAYMENT_METHODS.map((m) => (
                <SpringPressable
                  key={m}
                  containerClassName="flex-1"
                  onPress={() => setMethod(m)}
                  style={{
                    backgroundColor: method === m ? colors.accent : colors.inputBg,
                    borderColor: method === m ? colors.accent : colors.border,
                  }}
                  className="items-center rounded-xl border py-2.5">
                  <Text
                    style={{ color: method === m ? '#FFFFFF' : colors.text }}
                    className="font-jakarta-semibold text-xs">
                    {m}
                  </Text>
                </SpringPressable>
              ))}
            </View>

            <View>
              <Text style={{ color: colors.textSecondary }} className="mb-1 font-jakarta-semibold text-xs">
                Transaction ID / Reference
              </Text>
              <TextInput
                style={{
                  backgroundColor: colors.inputBg,
                  borderColor: colors.border,
                  color: colors.text,
                }}
                className="min-h-[46px] rounded-xl border px-3.5 font-jakarta text-sm"
                placeholder="e.g. FT26120ABC or Telebirr TX ID"
                placeholderTextColor="#94A3B8"
                value={txRef}
                onChangeText={setTxRef}
              />
            </View>

            <Pressable
              onPress={pickReceiptImage}
              style={{ backgroundColor: colors.inputBg, borderColor: colors.border }}
              className="min-h-[46px] flex-row items-center justify-center gap-2 rounded-xl border border-dashed">
              <ImagePlus size={18} color={colors.accent} />
              <Text style={{ color: colors.text }} className="font-jakarta-semibold text-xs">
                {receiptUri ? 'Change payment screenshot' : 'Upload Payment Screenshot'}
              </Text>
            </Pressable>

            {receiptUri ? (
              <Image
                source={{ uri: receiptUri }}
                className="h-44 w-full rounded-xl bg-slate-800"
                resizeMode="cover"
              />
            ) : null}

            {statusMsg ? (
              <View style={{ backgroundColor: colors.inputBg }} className="rounded-xl px-3.5 py-2.5">
                <Text style={{ color: colors.text }} className="font-jakarta text-xs">
                  {statusMsg}
                </Text>
              </View>
            ) : null}

            <SpringPressable
              onPress={() => void handleSubmitPayment()}
              disabled={submitting}
              style={{ backgroundColor: colors.accent }}
              className="min-h-[48px] items-center justify-center rounded-xl disabled:opacity-50">
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text className="font-jakarta-bold text-sm text-white">
                  Submit Payment for Approval
                </Text>
              )}
            </SpringPressable>
          </View>
        </>
      )}

      {/* Payment history */}
      <View
        className="mt-4 gap-2.5 rounded-[18px] border p-4"
        style={[
          CARD_SHADOW,
          {
            backgroundColor: colors.card,
            borderColor: colors.border,
            shadowColor: colors.shadowColor,
          },
        ]}>
        <Text style={{ color: colors.text }} className="font-jakarta-bold text-base">
          Your payment requests
        </Text>
        {history.length > 0 ? (
          history.map((item) => {
            const refText = item.transaction_ref || item.transaction_id || '—';
            return (
              <View
                key={item.id}
                style={{ backgroundColor: colors.inputBg, borderColor: colors.border }}
                className="rounded-xl border p-3">
                <View className="flex-row items-center justify-between">
                  <Text style={{ color: colors.text }} className="font-jakarta-bold text-xs uppercase">
                    {item.amount_etb} ETB · {item.payment_method}
                  </Text>
                  <View className="flex-row items-center gap-1">
                    {item.status === 'approved' ? (
                      <CheckCircle2 size={14} color="#16A34A" />
                    ) : item.status === 'rejected' ? (
                      <XCircle size={14} color="#DC2626" />
                    ) : (
                      <Clock size={14} color="#D97706" />
                    )}
                    <Text
                      style={{ color: colors.textSecondary }}
                      className="font-jakarta-bold text-[11px] uppercase">
                      {item.status === 'pending'
                        ? 'Pending Review'
                        : item.status === 'approved'
                          ? 'Approved'
                          : item.status === 'rejected'
                            ? 'Rejected'
                            : item.status}
                    </Text>
                  </View>
                </View>
                <Text style={{ color: colors.textSecondary }} className="mt-1 font-jakarta text-[11px]">
                  Ref: {refText} · {new Date(item.created_at).toLocaleDateString()}
                </Text>
                {item.admin_note ? (
                  <Text style={{ color: colors.text }} className="mt-1 font-jakarta text-xs">
                    Note: {item.admin_note}
                  </Text>
                ) : null}
              </View>
            );
          })
        ) : (
          <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
            Submitted references and approval decisions will appear here.
          </Text>
        )}
      </View>
      </ScrollView>
    </SafeAreaView>
  );
}

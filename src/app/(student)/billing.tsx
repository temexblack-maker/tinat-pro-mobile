import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  ImagePlus,
  MessageCircle,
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
import { addisTodayKey } from '@/constants/curriculum';
import { isProTier } from '@/lib/app-settings';
import { uriToArrayBuffer } from '@/lib/edge-functions';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';
import type { PaymentRecord } from '@/types/database';

const PAYMENT_METHODS = ['Telebirr', 'CBE', 'Amole'] as const;

export default function BillingScreen() {
  const router = useRouter();
  const { session, profile, appSettings, isOnline, refreshProfile, refreshSettings } = useApp();
  const userId = session?.user?.id;

  const [history, setHistory] = useState<PaymentRecord[]>([]);
  const [method, setMethod] = useState<(typeof PAYMENT_METHODS)[number]>('Telebirr');
  const [txRef, setTxRef] = useState('');
  const [paymentDate, setPaymentDate] = useState(addisTodayKey());
  const [receiptUri, setReceiptUri] = useState<string | null>(null);
  const [receiptMime, setReceiptMime] = useState<string>('image/jpeg');
  const [copiedKey, setCopiedKey] = useState<'telebirr' | 'cbe' | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedSuccess, setSubmittedSuccess] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const proActive = isProTier(profile?.tier);

  const loadBilling = useCallback(async () => {
    if (!userId || !isOnline || !isSupabaseConfigured) return;

    const [, paymentsRes] = await Promise.all([
      refreshSettings(),
      supabase
        .from('payments')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),
    ]);

    if (paymentsRes.data) {
      setHistory(paymentsRes.data as PaymentRecord[]);
    }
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
      quality: 0.85,
    });

    if (!res.canceled && res.assets[0]) {
      setReceiptUri(res.assets[0].uri);
      setReceiptMime(res.assets[0].mimeType ?? 'image/jpeg');
      setStatusMsg('');
    }
  }

  async function handleSubmitPayment() {
    if (!userId) return;
    if (!isOnline) {
      setStatusMsg('Connect to the internet to submit your payment transaction reference.');
      return;
    }
    if (!txRef.trim()) {
      setStatusMsg('Enter your SMS Transaction Reference ID from Telebirr, CBE, or Amole.');
      return;
    }

    setSubmitting(true);
    setStatusMsg('');

    try {
      let storagePath = '';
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

      const { error: insertErr } = await supabase.from('payments').insert({
        user_id: userId,
        requested_tier: 'pro',
        amount_etb: appSettings.proPriceEtb,
        payment_method: method,
        transaction_ref: txRef.trim(),
        payment_date: paymentDate.trim() || addisTodayKey(),
        receipt_path: storagePath,
        status: 'pending',
      });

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
        <View>
          <Text className="text-xl font-bold text-[#0F1E36]">Upgrade to Pro</Text>
          <Text className="text-xs text-slate-500">
            Current plan: {proActive ? 'Pro' : 'Basic (Free)'}
          </Text>
        </View>
      </View>

      {/* Plan Comparison: Basic (Free) vs Pro */}
      <View className="mt-4 flex-row gap-3">
        <View
          className={`flex-1 rounded-2xl border p-4 ${!proActive ? 'border-[#0F1E36] bg-white' : 'border-slate-200 bg-white'}`}>
          <Text className="text-xs font-bold uppercase text-slate-500">Basic (Free)</Text>
          <Text className="mt-1 text-xl font-bold text-[#0F1E36]">0 ETB</Text>
          <View className="mt-2.5 gap-1">
            <Text className="text-xs text-slate-600">
              • {appSettings.basicDailyAiLimit} AI Tutor / day
            </Text>
            <Text className="text-xs text-slate-600">• Offline Planner &amp; Notes</Text>
            <Text className="text-xs text-slate-600">• Practice Quizzes</Text>
          </View>
          {!proActive ? (
            <Text className="mt-3 text-[11px] font-bold text-[#2563EB]">CURRENT PLAN</Text>
          ) : null}
        </View>

        <View className="flex-1 rounded-2xl border-2 border-[#D9A441] bg-[#0F1E36] p-4">
          <View className="flex-row items-center gap-1.5">
            <Crown size={14} color="#D9A441" />
            <Text className="text-xs font-bold uppercase text-[#D9A441]">Pro</Text>
          </View>
          <Text className="mt-1 text-xl font-bold text-white">
            {appSettings.proPriceEtb} ETB
            <Text className="text-xs font-normal text-slate-300"> /mo</Text>
          </Text>
          <View className="mt-2.5 gap-1">
            <Text className="text-xs text-slate-200">
              • {appSettings.proDailyAiLimit} AI requests / day
            </Text>
            <Text className="text-xs text-slate-200">• PDF → AI Notes &amp; Cards</Text>
            <Text className="text-xs text-slate-200">• Full YouTube Tutorials</Text>
          </View>
          {proActive ? (
            <Text className="mt-3 text-[11px] font-bold text-green-400">ACTIVE PLAN</Text>
          ) : null}
        </View>
      </View>

      {/* Admin Telebirr & CBE Account Numbers with Copy button */}
      <View className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 gap-3">
        <Text className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Transfer {appSettings.proPriceEtb} ETB to one of these accounts
        </Text>

        <View className="flex-row items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-3">
          <View className="flex-1 pr-2">
            <Text className="text-xs font-bold text-[#0F1E36]">Telebirr Account</Text>
            <Text className="mt-0.5 text-sm font-semibold text-[#2563EB]">
              {appSettings.telebirrAccount || 'Not configured yet'}
            </Text>
          </View>
          {appSettings.telebirrAccount ? (
            <Pressable
              onPress={() => void handleCopyAccount('telebirr', appSettings.telebirrAccount)}
              className="flex-row items-center gap-1 rounded-lg bg-white border border-slate-200 px-3 py-2">
              {copiedKey === 'telebirr' ? (
                <Check size={14} color="#16A34A" />
              ) : (
                <Copy size={14} color="#0F1E36" />
              )}
              <Text className="text-xs font-semibold text-[#0F1E36]">
                {copiedKey === 'telebirr' ? 'Copied' : 'Copy'}
              </Text>
            </Pressable>
          ) : null}
        </View>

        <View className="flex-row items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-3">
          <View className="flex-1 pr-2">
            <Text className="text-xs font-bold text-[#0F1E36]">CBE Account</Text>
            <Text className="mt-0.5 text-sm font-semibold text-[#2563EB]">
              {appSettings.cbeAccount || 'Not configured yet'}
            </Text>
          </View>
          {appSettings.cbeAccount ? (
            <Pressable
              onPress={() => void handleCopyAccount('cbe', appSettings.cbeAccount)}
              className="flex-row items-center gap-1 rounded-lg bg-white border border-slate-200 px-3 py-2">
              {copiedKey === 'cbe' ? (
                <Check size={14} color="#16A34A" />
              ) : (
                <Copy size={14} color="#0F1E36" />
              )}
              <Text className="text-xs font-semibold text-[#0F1E36]">
                {copiedKey === 'cbe' ? 'Copied' : 'Copy'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Submission confirmation card */}
      {submittedSuccess ? (
        <View className="mt-4 rounded-2xl border border-green-300 bg-green-50 p-4 gap-3">
          <View className="flex-row items-center gap-2">
            <CheckCircle2 size={20} color="#16A34A" />
            <Text className="flex-1 text-sm font-bold text-green-900">
              Payment submitted — usually verified within 30 minutes
            </Text>
          </View>
          <Text className="text-xs leading-4 text-green-800">
            Your transaction reference is in the admin review queue. Pro features unlock automatically once approved.
          </Text>
          <Pressable
            onPress={() => void Linking.openURL('https://t.me/temextech')}
            className="min-h-[44px] flex-row items-center justify-center gap-2 rounded-xl bg-[#0088CC]">
            <MessageCircle size={16} color="#FFFFFF" />
            <Text className="text-xs font-bold text-white">
              Need help? Message Support on Telegram
            </Text>
          </Pressable>
        </View>
      ) : null}

      {/* Submission form */}
      <View className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 gap-3.5">
        <Text className="text-base font-bold text-[#0F1E36]">
          Submit Payment Reference ({appSettings.proPriceEtb} ETB)
        </Text>

        <View className="flex-row gap-2">
          {PAYMENT_METHODS.map((m) => (
            <Pressable
              key={m}
              onPress={() => setMethod(m)}
              className={`flex-1 items-center rounded-xl border py-2.5 ${method === m ? 'border-[#0F1E36] bg-[#0F1E36]' : 'border-slate-200 bg-slate-50'}`}>
              <Text
                className={`text-xs font-semibold ${method === m ? 'text-white' : 'text-slate-700'}`}>
                {m}
              </Text>
            </Pressable>
          ))}
        </View>

        <View>
          <Text className="mb-1 text-xs font-semibold text-slate-600">
            SMS Transaction Reference ID
          </Text>
          <TextInput
            className="min-h-[46px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900"
            placeholder="e.g. FT26120ABC or Telebirr TX ID"
            placeholderTextColor="#94A3B8"
            value={txRef}
            onChangeText={setTxRef}
          />
        </View>

        <View>
          <Text className="mb-1 text-xs font-semibold text-slate-600">
            Payment Date (YYYY-MM-DD)
          </Text>
          <TextInput
            className="min-h-[46px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900"
            value={paymentDate}
            onChangeText={setPaymentDate}
          />
        </View>

        <Pressable
          onPress={pickReceiptImage}
          className="min-h-[46px] flex-row items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50">
          <ImagePlus size={18} color="#2563EB" />
          <Text className="text-xs font-semibold text-[#0F1E36]">
            {receiptUri ? 'Change receipt screenshot' : 'Attach receipt screenshot (optional)'}
          </Text>
        </Pressable>

        {receiptUri ? (
          <Image
            source={{ uri: receiptUri }}
            className="h-44 w-full rounded-xl bg-slate-100"
            resizeMode="cover"
          />
        ) : null}

        {statusMsg ? (
          <View className="rounded-xl bg-slate-100 px-3.5 py-2.5">
            <Text className="text-xs text-slate-800">{statusMsg}</Text>
          </View>
        ) : null}

        <Pressable
          onPress={handleSubmitPayment}
          disabled={submitting}
          className="min-h-[48px] items-center justify-center rounded-xl bg-[#2563EB] disabled:opacity-50">
          {submitting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text className="text-sm font-semibold text-white">Submit Payment for Review</Text>
          )}
        </Pressable>

        <Pressable
          onPress={() => void Linking.openURL('https://t.me/temextech')}
          className="min-h-[44px] flex-row items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50">
          <MessageCircle size={15} color="#0088CC" />
          <Text className="text-xs font-semibold text-[#0F1E36]">
            Need help? Message Support on Telegram
          </Text>
        </Pressable>
      </View>

      {/* Payment history */}
      <View className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 gap-2.5">
        <Text className="text-base font-bold text-[#0F1E36]">Your payment history</Text>
        {history.length > 0 ? (
          history.map((item) => (
            <View
              key={item.id}
              className="rounded-xl border border-slate-100 bg-slate-50 p-3">
              <View className="flex-row items-center justify-between">
                <Text className="text-xs font-bold uppercase text-[#0F1E36]">
                  {item.requested_tier} · {item.amount_etb} ETB · {item.payment_method}
                </Text>
                <View className="flex-row items-center gap-1">
                  {item.status === 'approved' ? (
                    <CheckCircle2 size={14} color="#16A34A" />
                  ) : item.status === 'rejected' ? (
                    <XCircle size={14} color="#DC2626" />
                  ) : (
                    <Clock size={14} color="#D97706" />
                  )}
                  <Text className="text-[11px] font-bold uppercase text-slate-700">
                    {item.status}
                  </Text>
                </View>
              </View>
              <Text className="mt-1 text-[11px] text-slate-500">
                Ref: {item.transaction_ref} · Date: {item.payment_date}
              </Text>
              {item.admin_note ? (
                <Text className="mt-1 text-xs text-slate-700">Note: {item.admin_note}</Text>
              ) : null}
            </View>
          ))
        ) : (
          <Text className="text-xs text-slate-500">
            Submitted references and approval decisions will appear here.
          </Text>
        )}
      </View>
    </ScrollView>
  );
}

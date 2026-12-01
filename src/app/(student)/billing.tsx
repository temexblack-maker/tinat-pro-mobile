import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { ArrowLeft, CheckCircle2, Clock, ImagePlus, XCircle } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { addisTodayKey } from '@/constants/curriculum';
import { uriToArrayBuffer } from '@/lib/edge-functions';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';
import type { AppSettings, PaymentRecord, PlanConfig } from '@/types/database';

const FALLBACK_PLANS: PlanConfig[] = [
  { tier: 'free', price: 0, period: 'forever', ai: 2, live: 1 },
  { tier: 'pro', price: 300, period: 'monthly', ai: 20, live: 10 },
  { tier: 'vip', price: 800, period: 'monthly', ai: 100, live: 50 },
];

const PAYMENT_METHODS = ['Telebirr', 'CBE', 'Amole'] as const;

export default function BillingScreen() {
  const router = useRouter();
  const { session, profile, isOnline, refreshProfile } = useApp();
  const userId = session?.user?.id;

  const [plans, setPlans] = useState<PlanConfig[]>(FALLBACK_PLANS);
  const [instructions, setInstructions] = useState<
    Record<string, { label: string; account: string }>
  >({});
  const [history, setHistory] = useState<PaymentRecord[]>([]);

  const [requestedTier, setRequestedTier] = useState<'pro' | 'vip'>('pro');
  const [method, setMethod] = useState<(typeof PAYMENT_METHODS)[number]>('Telebirr');
  const [txRef, setTxRef] = useState('');
  const [paymentDate, setPaymentDate] = useState(addisTodayKey());
  const [receiptUri, setReceiptUri] = useState<string | null>(null);
  const [receiptMime, setReceiptMime] = useState<string>('image/jpeg');
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const loadBilling = useCallback(async () => {
    if (!userId || !isOnline || !isSupabaseConfigured) return;

    const [{ data: settingsData }, { data: paymentsData }] = await Promise.all([
      supabase.from('app_settings').select('*').eq('id', 'global').maybeSingle(),
      supabase
        .from('payments')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),
    ]);

    if (settingsData) {
      const s = settingsData as AppSettings;
      if (Array.isArray(s.plans) && s.plans.length > 0) setPlans(s.plans);
      if (s.payment_instructions) setInstructions(s.payment_instructions);
    }
    if (paymentsData) {
      setHistory(paymentsData as PaymentRecord[]);
    }
  }, [isOnline, userId]);

  useEffect(() => {
    void loadBilling();
  }, [loadBilling]);

  const selectedPlan = plans.find((p) => p.tier === requestedTier) ?? {
    tier: requestedTier,
    price: requestedTier === 'pro' ? 300 : 800,
    period: 'monthly',
    ai: 20,
    live: 10,
  };

  async function pickReceiptImage() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setStatusMsg('Gallery permission is needed to attach your payment receipt.');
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
      setStatusMsg('Connect to the internet to submit payment evidence.');
      return;
    }
    if (!txRef.trim()) {
      setStatusMsg('Enter your Telebirr, CBE, or Amole transaction reference.');
      return;
    }
    if (!receiptUri) {
      setStatusMsg('Attach a screenshot or photo of your payment receipt.');
      return;
    }

    setSubmitting(true);
    setStatusMsg('');

    try {
      const ext = receiptMime.includes('png') ? 'png' : 'jpg';
      const storagePath = `${userId}/${Date.now()}_receipt.${ext}`;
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

      const { error: insertErr } = await supabase.from('payments').insert({
        user_id: userId,
        requested_tier: requestedTier,
        amount_etb: selectedPlan.price,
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
      setStatusMsg('Payment receipt submitted for administrator review.');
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
          <Text className="text-xl font-bold text-[#0F1E36]">Plans & Payments</Text>
          <Text className="text-xs text-slate-500">
            Current tier: {(profile?.tier ?? 'free').toUpperCase()}
          </Text>
        </View>
      </View>

      {/* Plan comparison cards */}
      <View className="mt-4 gap-2.5">
        {plans.map((p) => {
          const isCurrent = profile?.tier === p.tier;
          const isSelected = p.tier !== 'free' && requestedTier === p.tier;
          return (
            <Pressable
              key={p.tier}
              onPress={() => {
                if (p.tier === 'pro' || p.tier === 'vip') {
                  setRequestedTier(p.tier);
                }
              }}
              className={`rounded-2xl border p-4 ${isSelected ? 'border-[#2563EB] bg-blue-50' : 'border-slate-200 bg-white'}`}>
              <View className="flex-row items-center justify-between">
                <Text className="text-base font-bold uppercase text-[#0F1E36]">
                  {p.tier === 'vip' ? 'VIP+' : p.tier}
                </Text>
                <Text className="text-base font-bold text-[#2563EB]">
                  {p.price} ETB{' '}
                  <Text className="text-xs font-normal text-slate-500">/ {p.period}</Text>
                </Text>
              </View>
              <Text className="mt-1 text-xs text-slate-600">
                {p.ai} AI documents/day · {p.live} Live study sessions/day
              </Text>
              {isCurrent ? (
                <Text className="mt-1.5 text-[11px] font-bold text-green-700">ACTIVE PLAN</Text>
              ) : null}
            </Pressable>
          );
        })}
      </View>

      {/* Payment instructions */}
      {Object.keys(instructions).length > 0 ? (
        <View className="mt-4 rounded-2xl border border-slate-200 bg-white p-4">
          <Text className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Transfer Instructions
          </Text>
          <View className="mt-2 gap-1.5">
            {Object.entries(instructions).map(([key, info]) => (
              <View key={key} className="flex-row justify-between">
                <Text className="text-xs font-semibold text-[#0F1E36]">{info.label}</Text>
                <Text className="text-xs text-slate-600">{info.account}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {/* Submission form */}
      <View className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 gap-3.5">
        <Text className="text-base font-bold text-[#0F1E36]">
          Upgrade to {requestedTier === 'vip' ? 'VIP+' : 'PRO'} ({selectedPlan.price} ETB)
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
          <Text className="mb-1 text-xs font-semibold text-slate-600">Transaction Reference</Text>
          <TextInput
            className="min-h-[46px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900"
            placeholder="e.g. FT26120ABC..."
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
          className="min-h-[48px] flex-row items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50">
          <ImagePlus size={18} color="#2563EB" />
          <Text className="text-xs font-semibold text-[#0F1E36]">
            {receiptUri ? 'Change receipt screenshot' : 'Attach receipt screenshot'}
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
            <Text className="text-sm font-semibold text-white">Submit for review</Text>
          )}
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
            Submitted receipts and review decisions will appear here.
          </Text>
        )}
      </View>
    </ScrollView>
  );
}

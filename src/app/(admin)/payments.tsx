import { Check, ExternalLink, RefreshCw, X } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { PaymentRecord } from '@/types/database';

interface AdminPaymentRow extends PaymentRecord {
  profiles?: { email: string; nickname: string } | null;
}

type StatusFilter = 'pending' | 'approved' | 'rejected' | 'all';

export default function AdminPaymentsScreen() {
  const [filter, setFilter] = useState<StatusFilter>('pending');
  const [rows, setRows] = useState<AdminPaymentRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [receiptModalUrl, setReceiptModalUrl] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');

  const loadPayments = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    setLoading(true);
    try {
      let q = supabase
        .from('payments')
        .select('*, profiles:profiles!payments_user_id_fkey(email, nickname)')
        .order('created_at', { ascending: false })
        .limit(60);

      if (filter !== 'all') {
        q = q.eq('status', filter);
      }

      const { data, error } = await q;
      if (error) {
        setFeedback(error.message);
      } else if (data) {
        setRows(data as AdminPaymentRow[]);
      }
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    void loadPayments();
  }, [loadPayments]);

  async function handleViewReceipt(path: string) {
    setFeedback('');
    const { data, error } = await supabase.storage
      .from('payment-receipts')
      .createSignedUrl(path, 300);
    if (error || !data?.signedUrl) {
      setFeedback(error?.message ?? 'Could not generate signed URL for receipt.');
      return;
    }
    setReceiptModalUrl(data.signedUrl);
  }

  async function handleDecision(paymentId: string, approve: boolean) {
    setBusyId(paymentId);
    setFeedback('');
    const { error } = await supabase.rpc('approve_payment', {
      p_payment_id: paymentId,
      p_approve: approve,
      p_admin_note: notes[paymentId]?.trim() || null,
    });
    setBusyId(null);

    if (error) {
      setFeedback(error.message);
      return;
    }
    setFeedback(approve ? 'Payment approved and student tier upgraded.' : 'Payment rejected.');
    await loadPayments();
  }

  return (
    <ScrollView
      className="flex-1 bg-[#F7F8FC]"
      contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
      <View className="flex-row items-center justify-between">
        <View>
          <Text className="text-2xl font-bold text-[#0F1E36]">Payment Approvals</Text>
          <Text className="mt-0.5 text-xs text-slate-500">
            Verify Telebirr / CBE / Amole receipts via `approve_payment`.
          </Text>
        </View>
        <Pressable
          onPress={() => void loadPayments()}
          className="h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white">
          <RefreshCw size={18} color={loading ? '#2563EB' : '#475569'} />
        </Pressable>
      </View>

      <View className="mt-4 flex-row gap-2">
        {(['pending', 'approved', 'rejected', 'all'] as StatusFilter[]).map((s) => (
          <Pressable
            key={s}
            onPress={() => setFilter(s)}
            className={`rounded-full px-3.5 py-2 ${filter === s ? 'bg-[#0F1E36]' : 'border border-slate-200 bg-white'}`}>
            <Text
              className={`text-xs font-semibold capitalize ${filter === s ? 'text-white' : 'text-slate-700'}`}>
              {s}
            </Text>
          </Pressable>
        ))}
      </View>

      {feedback ? (
        <View className="mt-3 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5">
          <Text className="text-xs text-blue-900">{feedback}</Text>
        </View>
      ) : null}

      <View className="mt-4 gap-3">
        {rows.length > 0 ? (
          rows.map((item) => (
            <View key={item.id} className="rounded-2xl border border-slate-200 bg-white p-4 gap-2.5">
              <View className="flex-row items-start justify-between">
                <View className="flex-1 pr-2">
                  <Text className="text-sm font-bold text-[#0F1E36]">
                    {item.profiles?.nickname ?? 'Student'} · {item.profiles?.email ?? item.user_id}
                  </Text>
                  <Text className="mt-0.5 text-xs font-semibold text-[#2563EB]">
                    {item.requested_tier.toUpperCase()} · {item.amount_etb} ETB · {item.payment_method}
                  </Text>
                  <Text className="mt-0.5 text-xs text-slate-500">
                    Ref: {item.transaction_ref} · Date: {item.payment_date}
                  </Text>
                </View>
                <View className="rounded-full bg-slate-100 px-2.5 py-1">
                  <Text className="text-[10px] font-bold uppercase text-slate-700">
                    {item.status}
                  </Text>
                </View>
              </View>

              {item.receipt_path ? (
                <Pressable
                  onPress={() => void handleViewReceipt(item.receipt_path!)}
                  className="flex-row items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 py-2.5">
                  <ExternalLink size={14} color="#0F1E36" />
                  <Text className="text-xs font-semibold text-[#0F1E36]">View Receipt Image</Text>
                </Pressable>
              ) : (
                <View className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2">
                  <Text className="text-center text-[11px] text-slate-500">
                    SMS Reference submission (no receipt screenshot attached)
                  </Text>
                </View>
              )}

              {item.status === 'pending' ? (
                <>
                  <TextInput
                    className="min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900"
                    placeholder="Optional admin note (shown to student)"
                    placeholderTextColor="#94A3B8"
                    value={notes[item.id] ?? ''}
                    onChangeText={(txt) => setNotes((prev) => ({ ...prev, [item.id]: txt }))}
                  />
                  <View className="flex-row gap-2.5">
                    <Pressable
                      onPress={() => void handleDecision(item.id, true)}
                      disabled={busyId === item.id}
                      className="flex-1 min-h-[44px] flex-row items-center justify-center gap-1.5 rounded-xl bg-[#16A34A]">
                      {busyId === item.id ? (
                        <ActivityIndicator color="#FFFFFF" />
                      ) : (
                        <>
                          <Check size={16} color="#FFFFFF" />
                          <Text className="text-xs font-bold text-white">Approve</Text>
                        </>
                      )}
                    </Pressable>
                    <Pressable
                      onPress={() => void handleDecision(item.id, false)}
                      disabled={busyId === item.id}
                      className="flex-1 min-h-[44px] flex-row items-center justify-center gap-1.5 rounded-xl bg-[#DC2626]">
                      <X size={16} color="#FFFFFF" />
                      <Text className="text-xs font-bold text-white">Reject</Text>
                    </Pressable>
                  </View>
                </>
              ) : item.admin_note ? (
                <Text className="text-xs text-slate-600">Note: {item.admin_note}</Text>
              ) : null}
            </View>
          ))
        ) : (
          <View className="rounded-2xl border border-slate-200 bg-white p-5">
            <Text className="text-sm text-slate-500">No payments in this queue.</Text>
          </View>
        )}
      </View>

      <Modal visible={Boolean(receiptModalUrl)} transparent animationType="fade">
        <View className="flex-1 items-center justify-center bg-black/85 p-4">
          {receiptModalUrl ? (
            <Image
              source={{ uri: receiptModalUrl }}
              className="h-[72%] w-full rounded-2xl bg-slate-900"
              resizeMode="contain"
            />
          ) : null}
          <Pressable
            onPress={() => setReceiptModalUrl(null)}
            className="mt-4 rounded-xl bg-white px-6 py-3">
            <Text className="text-sm font-bold text-[#0F1E36]">Close Receipt</Text>
          </Pressable>
        </View>
      </Modal>
    </ScrollView>
  );
}

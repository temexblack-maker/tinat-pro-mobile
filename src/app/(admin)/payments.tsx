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
import { useApp } from '@/providers/AppProvider';
import type { PaymentRequestRecord } from '@/types/database';

interface AdminPaymentRequestRow extends PaymentRequestRecord {
  studentEmail?: string;
  studentName?: string;
}

type StatusFilter = 'pending' | 'approved' | 'rejected' | 'all';

export default function AdminPaymentsScreen() {
  const { session, appSettings } = useApp();
  const [filter, setFilter] = useState<StatusFilter>('pending');
  const [rows, setRows] = useState<AdminPaymentRequestRow[]>([]);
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
        .from('payment_requests')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(60);

      if (filter !== 'all') {
        q = q.eq('status', filter);
      }

      const { data, error } = await q;
      if (error) {
        setFeedback(error.message);
        return;
      }

      const rawRows = (data ?? []) as PaymentRequestRecord[];
      const userIds = Array.from(new Set(rawRows.map((r) => r.user_id).filter(Boolean)));
      const profileMap = new Map<string, { email: string; name: string }>();

      if (userIds.length > 0) {
        const { data: profs } = await supabase
          .from('profiles')
          .select('id, email, full_name, nickname')
          .in('id', userIds);

        for (const p of (profs ?? []) as {
          id: string;
          email?: string | null;
          full_name?: string | null;
          nickname?: string | null;
        }[]) {
          profileMap.set(p.id, {
            email: p.email ?? '',
            name: p.full_name || p.nickname || 'Student',
          });
        }
      }

      setRows(
        rawRows.map((r) => {
          const info = profileMap.get(r.user_id);
          return {
            ...r,
            studentEmail: info?.email || r.user_id,
            studentName: info?.name || 'Student',
          };
        })
      );
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    void loadPayments();
  }, [loadPayments]);

  async function handleViewReceipt(pathOrUrl: string) {
    setFeedback('');
    if (pathOrUrl.startsWith('http://') || pathOrUrl.startsWith('https://')) {
      setReceiptModalUrl(pathOrUrl);
      return;
    }
    const { data, error } = await supabase.storage
      .from('payment-receipts')
      .createSignedUrl(pathOrUrl, 300);
    if (error || !data?.signedUrl) {
      setFeedback(error?.message ?? 'Could not generate signed URL for receipt.');
      return;
    }
    setReceiptModalUrl(data.signedUrl);
  }

  async function handleDecision(item: AdminPaymentRequestRow, approve: boolean) {
    setBusyId(item.id);
    setFeedback('');

    try {
      const nowIso = new Date().toISOString();
      const adminNote = notes[item.id]?.trim() || null;

      const { error: reqErr } = await supabase
        .from('payment_requests')
        .update({
          status: approve ? 'approved' : 'rejected',
          admin_note: adminNote,
          reviewed_by: session?.user?.id ?? null,
          reviewed_at: nowIso,
        })
        .eq('id', item.id);

      if (reqErr) {
        throw new Error(reqErr.message);
      }

      if (approve) {
        const durationDays = Math.max(1, appSettings.proDurationDays || 30);
        const expiresAt = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString();
        const { error: profErr } = await supabase
          .from('profiles')
          .update({
            is_pro: true,
            pro_expires_at: expiresAt,
            tier: 'pro',
            tier_expires_at: expiresAt,
          })
          .eq('id', item.user_id);

        if (profErr) {
          throw new Error(profErr.message);
        }
      }

      await supabase.from('audit_logs').insert({
        actor_id: session?.user?.id ?? null,
        action: approve ? 'payment_request_approved' : 'payment_request_rejected',
        entity_type: 'payment_requests',
        entity_id: item.id,
        metadata: { user_id: item.user_id, amount_etb: item.amount_etb },
      });

      setFeedback(
        approve
          ? `Approved Pro (${appSettings.proDurationDays} days) for ${item.studentName}!`
          : 'Payment request rejected.'
      );
      await loadPayments();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to process payment decision.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <ScrollView
      className="flex-1 bg-[#F7F8FC]"
      contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
      <View className="flex-row items-center justify-between">
        <View>
          <Text className="text-2xl font-bold text-[#0F1E36]">Pending Payments</Text>
          <Text className="mt-0.5 text-xs text-slate-500">
            Verify Telebirr &amp; CBE Birr payment_requests with one tap.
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
          rows.map((item) => {
            const receiptPath = item.receipt_path || item.screenshot_url || '';
            const txId = item.transaction_ref || item.transaction_id || '—';
            return (
              <View key={item.id} className="gap-2.5 rounded-2xl border border-slate-200 bg-white p-4">
                <View className="flex-row items-start justify-between">
                  <View className="flex-1 pr-2">
                    <Text className="text-sm font-bold text-[#0F1E36]">
                      {item.studentName} · {item.studentEmail}
                    </Text>
                    <Text className="mt-0.5 text-xs font-semibold text-[#2563EB]">
                      PRO ({appSettings.proDurationDays}d) · {item.amount_etb} ETB ·{' '}
                      {item.payment_method}
                    </Text>
                    <Text className="mt-0.5 text-xs text-slate-500">
                      Ref: {txId} · {new Date(item.created_at).toLocaleString()}
                    </Text>
                  </View>
                  <View className="rounded-full bg-slate-100 px-2.5 py-1">
                    <Text className="text-[10px] font-bold uppercase text-slate-700">
                      {item.status}
                    </Text>
                  </View>
                </View>

                {receiptPath ? (
                  <Pressable
                    onPress={() => void handleViewReceipt(receiptPath)}
                    className="flex-row items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 py-2.5">
                    <ExternalLink size={14} color="#0F1E36" />
                    <Text className="text-xs font-semibold text-[#0F1E36]">View Receipt Image</Text>
                  </Pressable>
                ) : (
                  <View className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2">
                    <Text className="text-center text-[11px] text-slate-500">
                      Reference ID submission (no screenshot attached)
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
                        onPress={() => void handleDecision(item, true)}
                        disabled={busyId === item.id}
                        className="min-h-[44px] flex-1 flex-row items-center justify-center gap-1.5 rounded-xl bg-[#16A34A]">
                        {busyId === item.id ? (
                          <ActivityIndicator color="#FFFFFF" />
                        ) : (
                          <>
                            <Check size={16} color="#FFFFFF" />
                            <Text className="text-xs font-bold text-white">Approve Pro</Text>
                          </>
                        )}
                      </Pressable>
                      <Pressable
                        onPress={() => void handleDecision(item, false)}
                        disabled={busyId === item.id}
                        className="min-h-[44px] flex-1 flex-row items-center justify-center gap-1.5 rounded-xl bg-[#DC2626]">
                        <X size={16} color="#FFFFFF" />
                        <Text className="text-xs font-bold text-white">Reject</Text>
                      </Pressable>
                    </View>
                  </>
                ) : item.admin_note ? (
                  <Text className="text-xs text-slate-600">Note: {item.admin_note}</Text>
                ) : null}
              </View>
            );
          })
        ) : (
          <View className="rounded-2xl border border-slate-200 bg-white p-5">
            <Text className="text-sm text-slate-500">No payment requests in this queue.</Text>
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

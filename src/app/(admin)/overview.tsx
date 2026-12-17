import { useRouter } from 'expo-router';
import { CreditCard, RefreshCw, ShieldAlert, Sparkles, Users } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { addisTodayKey } from '@/constants/curriculum';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

interface AuditItem {
  id: string;
  action: string;
  entity_type: string;
  created_at: string;
}

export default function AdminOverviewScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [studentCount, setStudentCount] = useState<number>(0);
  const [pendingPayments, setPendingPayments] = useState<number>(0);
  const [openReports, setOpenReports] = useState<number>(0);
  const [aiUsedToday, setAiUsedToday] = useState<number>(0);
  const [aiBudgetCap, setAiBudgetCap] = useState<number>(500);
  const [recentAudit, setRecentAudit] = useState<AuditItem[]>([]);

  const loadMetrics = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    setLoading(true);
    const dayKey = addisTodayKey();

    try {
      const [studentsRes, paymentsRes, reportsRes, budgetRes, settingsRes, auditRes] =
        await Promise.all([
          supabase
            .from('profiles')
            .select('*', { count: 'exact', head: true })
            .eq('role', 'student'),
          supabase
            .from('payment_requests')
            .select('*', { count: 'exact', head: true })
            .eq('status', 'pending'),
          supabase
            .from('reports')
            .select('*', { count: 'exact', head: true })
            .eq('status', 'open'),
          supabase
            .from('ai_daily_budgets')
            .select('count')
            .eq('day_key', dayKey)
            .maybeSingle(),
          supabase
            .from('app_settings')
            .select('daily_ai_budget')
            .eq('id', 1)
            .maybeSingle(),
          supabase
            .from('audit_logs')
            .select('id, action, entity_type, created_at')
            .order('created_at', { ascending: false })
            .limit(8),
        ]);

      setStudentCount(studentsRes.count ?? 0);
      setPendingPayments(paymentsRes.count ?? 0);
      setOpenReports(reportsRes.count ?? 0);
      setAiUsedToday(budgetRes.data?.count ?? 0);
      setAiBudgetCap(settingsRes.data?.daily_ai_budget ?? 500);
      if (auditRes.data) setRecentAudit(auditRes.data as AuditItem[]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMetrics();
  }, [loadMetrics]);

  return (
    <ScrollView
      className="flex-1 bg-[#F7F8FC]"
      contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
      <View className="flex-row items-center justify-between">
        <View>
          <Text className="text-2xl font-bold text-[#0F1E36]">Platform Overview</Text>
          <Text className="mt-0.5 text-xs text-slate-500">
            Addis Ababa day: {addisTodayKey()}
          </Text>
        </View>
        <Pressable
          onPress={() => void loadMetrics()}
          className="h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white">
          <RefreshCw size={18} color={loading ? '#2563EB' : '#475569'} />
        </Pressable>
      </View>

      <View className="mt-4 flex-row gap-3">
        <Pressable
          onPress={() => router.push('/(admin)/payments')}
          className="flex-1 rounded-2xl border border-slate-200 bg-white p-4">
          <CreditCard size={18} color="#D97706" />
          <Text className="mt-2 text-xs font-medium text-slate-500">Pending Payments</Text>
          <Text className="mt-0.5 text-2xl font-bold text-[#0F1E36]">{pendingPayments}</Text>
        </Pressable>

        <Pressable
          onPress={() => router.push('/(admin)/moderation')}
          className="flex-1 rounded-2xl border border-slate-200 bg-white p-4">
          <ShieldAlert size={18} color="#DC2626" />
          <Text className="mt-2 text-xs font-medium text-slate-500">Open Reports</Text>
          <Text className="mt-0.5 text-2xl font-bold text-[#0F1E36]">{openReports}</Text>
        </Pressable>
      </View>

      <View className="mt-3 flex-row gap-3">
        <View className="flex-1 rounded-2xl border border-slate-200 bg-white p-4">
          <Users size={18} color="#2563EB" />
          <Text className="mt-2 text-xs font-medium text-slate-500">Total Students</Text>
          <Text className="mt-0.5 text-2xl font-bold text-[#0F1E36]">{studentCount}</Text>
        </View>

        <View className="flex-1 rounded-2xl border border-slate-200 bg-white p-4">
          <Sparkles size={18} color="#16A34A" />
          <Text className="mt-2 text-xs font-medium text-slate-500">AI Budget Today</Text>
          <Text className="mt-0.5 text-2xl font-bold text-[#0F1E36]">
            {aiUsedToday} / {aiBudgetCap}
          </Text>
        </View>
      </View>

      <View className="mt-4 rounded-2xl border border-slate-200 bg-white p-4">
        <Text className="text-base font-bold text-[#0F1E36]">Recent Audit Trail</Text>
        {recentAudit.length > 0 ? (
          <View className="mt-2.5 gap-2">
            {recentAudit.map((item) => (
              <View
                key={item.id}
                className="flex-row items-center justify-between rounded-xl bg-slate-50 px-3 py-2">
                <Text className="text-xs font-semibold text-[#0F1E36]">
                  {item.action} · {item.entity_type}
                </Text>
                <Text className="text-[11px] text-slate-400">
                  {new Date(item.created_at).toLocaleDateString()}
                </Text>
              </View>
            ))}
          </View>
        ) : (
          <Text className="mt-1.5 text-xs text-slate-500">
            Admin payment approvals, report resolutions, and tier updates appear here.
          </Text>
        )}
      </View>
    </ScrollView>
  );
}

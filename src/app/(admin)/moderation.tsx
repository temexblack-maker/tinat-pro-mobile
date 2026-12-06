import { CheckCircle2, Search, XCircle } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { isProTier, normalizeAppSettings } from '@/lib/app-settings';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';
import type { AppSettings, Profile, SubscriptionTier } from '@/types/database';

type ModTab = 'reports' | 'users' | 'settings';

interface ReportItem {
  id: string;
  target_type: string;
  target_id: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  created_at: string;
}

export default function AdminModerationScreen() {
  const { session, refreshSettings } = useApp();
  const [tab, setTab] = useState<ModTab>('reports');
  const [statusMsg, setStatusMsg] = useState('');

  // Reports
  const [reports, setReports] = useState<ReportItem[]>([]);
  // Users
  const [userQuery, setUserQuery] = useState('');
  const [users, setUsers] = useState<Profile[]>([]);
  // Settings
  const [proPriceEtb, setProPriceEtb] = useState('300');
  const [basicDailyAiLimit, setBasicDailyAiLimit] = useState('2');
  const [proDailyAiLimit, setProDailyAiLimit] = useState('20');
  const [dailyAiBudget, setDailyAiBudget] = useState('500');
  const [maxPdfPages, setMaxPdfPages] = useState('30');
  const [telebirrAcct, setTelebirrAcct] = useState('');
  const [cbeAcct, setCbeAcct] = useState('');

  const loadData = useCallback(async () => {
    const [rRes, uRes, sRes] = await Promise.all([
      supabase.from('reports').select('*').order('created_at', { ascending: false }).limit(40),
      supabase.from('profiles').select('*').order('created_at', { ascending: false }).limit(40),
      supabase.from('app_settings').select('*').eq('id', 'global').maybeSingle(),
    ]);

    if (rRes.data) setReports(rRes.data as ReportItem[]);
    if (uRes.data) setUsers(uRes.data as Profile[]);
    if (sRes.data) {
      const raw = sRes.data as AppSettings;
      const norm = normalizeAppSettings(raw);
      setProPriceEtb(String(norm.proPriceEtb));
      setBasicDailyAiLimit(String(norm.basicDailyAiLimit));
      setProDailyAiLimit(String(norm.proDailyAiLimit));
      setDailyAiBudget(String(norm.dailyAiBudget));
      setMaxPdfPages(String(norm.maxPdfPages));
      setTelebirrAcct(norm.telebirrAccount);
      setCbeAcct(norm.cbeAccount);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function resolveReport(reportId: string, nextStatus: 'resolved' | 'dismissed') {
    await supabase
      .from('reports')
      .update({
        status: nextStatus,
        reviewed_by: session?.user?.id ?? null,
        resolved_at: new Date().toISOString(),
      })
      .eq('id', reportId);

    await supabase.from('audit_logs').insert({
      actor_id: session?.user?.id ?? null,
      action: `report_${nextStatus}`,
      entity_type: 'reports',
      entity_id: reportId,
    });
    await loadData();
  }

  async function updateUserTier(userId: string, nextTier: SubscriptionTier) {
    const previousUsers = users;
    setUsers((prev) =>
      prev.map((u) => (u.id === userId ? { ...u, tier: nextTier } : u))
    );
    setStatusMsg(
      `Updated user plan to ${nextTier === 'pro' ? 'PRO' : 'BASIC (FREE)'}.`
    );

    const { error } = await supabase
      .from('profiles')
      .update({ tier: nextTier })
      .eq('id', userId);

    if (error) {
      setUsers(previousUsers);
      setStatusMsg(error.message);
      return;
    }

    await supabase.from('audit_logs').insert({
      actor_id: session?.user?.id ?? null,
      action: 'tier_updated',
      entity_type: 'profiles',
      entity_id: userId,
      metadata: { tier: nextTier },
    });
  }

  async function saveSettings() {
    const parsedPrice = Math.max(1, Number.parseInt(proPriceEtb, 10) || 300);
    const parsedBasicLimit = Math.max(0, Number.parseInt(basicDailyAiLimit, 10) || 2);
    const parsedProLimit = Math.max(1, Number.parseInt(proDailyAiLimit, 10) || 20);
    const parsedBudget = Math.max(1, Number.parseInt(dailyAiBudget, 10) || 500);
    const parsedMaxPages = Math.max(1, Number.parseInt(maxPdfPages, 10) || 30);
    const cleanTelebirr = telebirrAcct.trim();
    const cleanCbe = cbeAcct.trim();

    const { error } = await supabase
      .from('app_settings')
      .upsert(
        {
          id: 'global',
          pro_price_etb: parsedPrice,
          basic_daily_ai_limit: parsedBasicLimit,
          pro_daily_ai_limit: parsedProLimit,
          telebirr_account: cleanTelebirr,
          cbe_account: cleanCbe,
          daily_ai_budget: parsedBudget,
          max_pdf_pages: parsedMaxPages,
          plans: [
            { tier: 'free', price: 0, period: 'forever', ai: parsedBasicLimit, live: 1 },
            { tier: 'pro', price: parsedPrice, period: 'monthly', ai: parsedProLimit, live: 10 },
          ],
          payment_instructions: {
            telebirr: { label: 'Telebirr', account: cleanTelebirr },
            cbe: { label: 'CBE', account: cleanCbe },
          },
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );

    if (error) {
      setStatusMsg(error.message);
      return;
    }

    await refreshSettings();
    setStatusMsg('Pricing, AI limits & payment accounts saved.');
  }

  const filteredUsers = users.filter(
    (u) =>
      u.email.toLowerCase().includes(userQuery.trim().toLowerCase()) ||
      (u.full_name ?? u.nickname).toLowerCase().includes(userQuery.trim().toLowerCase())
  );

  return (
    <ScrollView
      className="flex-1 bg-[#F7F8FC]"
      contentContainerStyle={{ padding: 16, paddingBottom: 36 }}
      keyboardShouldPersistTaps="handled">
      <Text className="text-2xl font-bold text-[#0F1E36]">Moderation &amp; Controls</Text>

      <View className="mt-4 flex-row rounded-xl bg-slate-200 p-1">
        {(
          [
            ['reports', 'Reports'],
            ['users', 'Users'],
            ['settings', 'Settings'],
          ] as [ModTab, string][]
        ).map(([key, label]) => (
          <Pressable
            key={key}
            onPress={() => setTab(key)}
            className={`flex-1 items-center rounded-lg py-2.5 ${tab === key ? 'bg-white' : ''}`}>
            <Text className="text-xs font-semibold text-[#0F1E36]">{label}</Text>
          </Pressable>
        ))}
      </View>

      {statusMsg ? (
        <View className="mt-3 rounded-xl bg-blue-50 px-3.5 py-2.5">
          <Text className="text-xs text-blue-900">{statusMsg}</Text>
        </View>
      ) : null}

      {tab === 'reports' ? (
        <View className="mt-4 gap-3">
          {reports.length > 0 ? (
            reports.map((r) => (
              <View key={r.id} className="rounded-2xl border border-slate-200 bg-white p-4 gap-2">
                <View className="flex-row items-center justify-between">
                  <Text className="text-xs font-bold uppercase text-[#2563EB]">
                    {r.target_type}
                  </Text>
                  <Text className="text-[11px] font-bold uppercase text-slate-600">
                    {r.status}
                  </Text>
                </View>
                <Text className="text-sm text-[#0F1E36]">{r.reason}</Text>
                {r.status === 'open' ? (
                  <View className="mt-1 flex-row gap-2">
                    <Pressable
                      onPress={() => void resolveReport(r.id, 'resolved')}
                      className="flex-1 min-h-[40px] flex-row items-center justify-center gap-1 rounded-xl bg-[#16A34A]">
                      <CheckCircle2 size={14} color="#FFFFFF" />
                      <Text className="text-xs font-bold text-white">Resolve</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void resolveReport(r.id, 'dismissed')}
                      className="flex-1 min-h-[40px] flex-row items-center justify-center gap-1 rounded-xl bg-slate-200">
                      <XCircle size={14} color="#334155" />
                      <Text className="text-xs font-bold text-slate-700">Dismiss</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            ))
          ) : (
            <View className="rounded-2xl border border-slate-200 bg-white p-5">
              <Text className="text-sm text-slate-500">No moderation reports submitted.</Text>
            </View>
          )}
        </View>
      ) : tab === 'users' ? (
        <View className="mt-4 gap-3">
          <View className="flex-row items-center rounded-xl border border-slate-200 bg-white px-3">
            <Search size={18} color="#64748B" />
            <TextInput
              className="ml-2 min-h-[44px] flex-1 text-sm text-slate-900"
              placeholder="Search student email or name..."
              placeholderTextColor="#94A3B8"
              value={userQuery}
              onChangeText={setUserQuery}
            />
          </View>

          {filteredUsers.map((u) => {
            const userIsPro = isProTier(u.tier);
            return (
              <View key={u.id} className="rounded-2xl border border-slate-200 bg-white p-4 gap-2">
                <View className="flex-row items-center justify-between">
                  <View className="flex-1 pr-2">
                    <Text className="text-sm font-bold text-[#0F1E36]">
                      {u.full_name || u.nickname}
                    </Text>
                    <Text className="text-xs text-slate-500">{u.email}</Text>
                  </View>
                  <Text className="text-xs font-bold uppercase text-[#2563EB]">{u.role}</Text>
                </View>
                {u.deletion_requested_at ? (
                  <Text className="text-[11px] font-semibold text-red-600">
                    Deletion requested: {new Date(u.deletion_requested_at).toLocaleDateString()}
                  </Text>
                ) : null}
                <View className="flex-row gap-2">
                  <Pressable
                    onPress={() => void updateUserTier(u.id, 'free')}
                    className={`flex-1 items-center rounded-lg py-2.5 ${!userIsPro ? 'bg-[#0F1E36]' : 'bg-slate-100'}`}>
                    <Text
                      className={`text-xs font-bold uppercase ${!userIsPro ? 'text-white' : 'text-slate-700'}`}>
                      BASIC (FREE)
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void updateUserTier(u.id, 'pro')}
                    className={`flex-1 items-center rounded-lg py-2.5 ${userIsPro ? 'bg-[#D9A441]' : 'bg-slate-100'}`}>
                    <Text
                      className={`text-xs font-bold uppercase ${userIsPro ? 'text-[#0F1E36]' : 'text-slate-700'}`}>
                      PRO
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
        </View>
      ) : (
        <View className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 gap-3">
          <Text className="text-base font-bold text-[#0F1E36]">
            Pricing, AI Limits &amp; Payment Accounts
          </Text>
          <View>
            <Text className="mb-1 text-xs font-semibold text-slate-600">Pro Price (ETB)</Text>
            <TextInput
              className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
              keyboardType="numeric"
              value={proPriceEtb}
              onChangeText={setProPriceEtb}
            />
          </View>
          <View className="flex-row gap-3">
            <View className="flex-1">
              <Text className="mb-1 text-xs font-semibold text-slate-600">
                Basic Daily AI Limit
              </Text>
              <TextInput
                className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                keyboardType="numeric"
                value={basicDailyAiLimit}
                onChangeText={setBasicDailyAiLimit}
              />
            </View>
            <View className="flex-1">
              <Text className="mb-1 text-xs font-semibold text-slate-600">
                Pro Daily AI Limit
              </Text>
              <TextInput
                className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                keyboardType="numeric"
                value={proDailyAiLimit}
                onChangeText={setProDailyAiLimit}
              />
            </View>
          </View>
          <View>
            <Text className="mb-1 text-xs font-semibold text-slate-600">Telebirr Account</Text>
            <TextInput
              className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
              placeholder="e.g. 0911xxxxxx (Tinat Pro)"
              placeholderTextColor="#94A3B8"
              value={telebirrAcct}
              onChangeText={setTelebirrAcct}
            />
          </View>
          <View>
            <Text className="mb-1 text-xs font-semibold text-slate-600">CBE Account</Text>
            <TextInput
              className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
              placeholder="e.g. 1000xxxxxxxxx"
              placeholderTextColor="#94A3B8"
              value={cbeAcct}
              onChangeText={setCbeAcct}
            />
          </View>
          <View className="flex-row gap-3">
            <View className="flex-1">
              <Text className="mb-1 text-xs font-semibold text-slate-600">
                Daily AI Operating Budget
              </Text>
              <TextInput
                className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                keyboardType="numeric"
                value={dailyAiBudget}
                onChangeText={setDailyAiBudget}
              />
            </View>
            <View className="flex-1">
              <Text className="mb-1 text-xs font-semibold text-slate-600">Max PDF Pages</Text>
              <TextInput
                className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                keyboardType="numeric"
                value={maxPdfPages}
                onChangeText={setMaxPdfPages}
              />
            </View>
          </View>
          <Pressable
            onPress={saveSettings}
            className="min-h-[48px] items-center justify-center rounded-xl bg-[#2563EB]">
            <Text className="text-sm font-semibold text-white">Save Global Settings</Text>
          </Pressable>
        </View>
      )}
    </ScrollView>
  );
}

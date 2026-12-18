import { CheckCircle2, Search, XCircle } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { isProfilePro, normalizeAppSettings } from '@/lib/app-settings';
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

  // Pricing & Referrals (app_settings id = 1)
  const [settingsRowId, setSettingsRowId] = useState<string | number>(1);
  const [proMonthlyPriceEtb, setProMonthlyPriceEtb] = useState('120');
  const [proYearlyPriceEtb, setProYearlyPriceEtb] = useState('690');
  const [referralRewardEtb, setReferralRewardEtb] = useState('10');
  const [proDurationDays, setProDurationDays] = useState('30');
  const [freeAiTutorLimit, setFreeAiTutorLimit] = useState('5');
  const [freeAiQuizLimit, setFreeAiQuizLimit] = useState('1');
  const [telebirrNumber, setTelebirrNumber] = useState('');
  const [telebirrName, setTelebirrName] = useState('');
  const [cbeBirrNumber, setCbeBirrNumber] = useState('');
  const [referralsEnabled, setReferralsEnabled] = useState(true);

  const loadData = useCallback(async () => {
    const [rRes, uRes, sResOne] = await Promise.all([
      supabase.from('reports').select('*').order('created_at', { ascending: false }).limit(40),
      supabase.from('profiles').select('*').order('created_at', { ascending: false }).limit(60),
      supabase.from('app_settings').select('*').eq('id', 1).maybeSingle(),
    ]);

    let sData = sResOne.data;
    if (!sData) {
      const fallback = await supabase.from('app_settings').select('*').limit(1).maybeSingle();
      sData = fallback.data;
    }

    if (rRes.data) setReports(rRes.data as ReportItem[]);
    if (uRes.data) setUsers(uRes.data as Profile[]);
    if (sData) {
      const raw = sData as AppSettings;
      const norm = normalizeAppSettings(raw);
      setSettingsRowId(norm.settingsRowId);
      setProMonthlyPriceEtb(String(norm.proMonthlyPriceEtb));
      setProYearlyPriceEtb(String(norm.proYearlyPriceEtb));
      setReferralRewardEtb(String(norm.referralRewardEtb));
      setProDurationDays(String(norm.proDurationDays));
      setFreeAiTutorLimit(String(norm.freeAiTutorDailyLimit));
      setFreeAiQuizLimit(String(norm.freeAiQuizDailyLimit));
      setTelebirrNumber(norm.telebirrNumber);
      setTelebirrName(norm.telebirrName);
      setCbeBirrNumber(norm.cbeBirrNumber);
      setReferralsEnabled(norm.referralsEnabled);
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
    const nextIsPro = nextTier === 'pro';
    const days = Math.max(1, Number.parseInt(proDurationDays, 10) || 30);
    const expiresAt = nextIsPro
      ? new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString()
      : null;

    setUsers((prev) =>
      prev.map((u) =>
        u.id === userId
          ? {
              ...u,
              tier: nextTier,
              is_pro: nextIsPro,
              pro_expires_at: expiresAt,
              tier_expires_at: expiresAt,
            }
          : u
      )
    );
    setStatusMsg(`Updated user plan to ${nextIsPro ? 'PRO' : 'BASIC (FREE)'}.`);

    const { error } = await supabase
      .from('profiles')
      .update({
        tier: nextTier,
        is_pro: nextIsPro,
        pro_expires_at: expiresAt,
        tier_expires_at: expiresAt,
      })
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
      metadata: { tier: nextTier, is_pro: nextIsPro },
    });
  }

  async function saveSettings() {
    const parsedPrice = Math.max(1, Number.parseInt(proMonthlyPriceEtb, 10) || 120);
    const parsedYearlyPrice = Math.max(1, Number.parseInt(proYearlyPriceEtb, 10) || 690);
    const parsedReward = Math.max(0, Number.parseInt(referralRewardEtb, 10) || 10);
    const parsedDuration = Math.max(1, Number.parseInt(proDurationDays, 10) || 30);
    const parsedTutorLimit = Math.max(0, Number.parseInt(freeAiTutorLimit, 10) || 5);
    const parsedQuizLimit = Math.max(0, Number.parseInt(freeAiQuizLimit, 10) || 1);
    const cleanTelebirrNumber = telebirrNumber.trim();
    const cleanTelebirrName = telebirrName.trim();
    const cleanCbeNumber = cbeBirrNumber.trim();

    const { error } = await supabase.from('app_settings').upsert(
      {
        id: settingsRowId,
        pro_monthly_price_etb: parsedPrice,
        pro_yearly_price_etb: parsedYearlyPrice,
        referral_reward_etb: parsedReward,
        pro_duration_days: parsedDuration,
        free_ai_tutor_daily_limit: parsedTutorLimit,
        free_ai_quiz_daily_limit: parsedQuizLimit,
        telebirr_number: cleanTelebirrNumber,
        telebirr_name: cleanTelebirrName,
        cbe_birr_number: cleanCbeNumber,
        referrals_enabled: referralsEnabled,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );

    if (error) {
      setStatusMsg(error.message);
      return;
    }

    await refreshSettings();
    setStatusMsg('Pricing, referrals & payment settings saved live.');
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
            ['settings', 'Pricing & Referrals'],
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
              <View key={r.id} className="gap-2 rounded-2xl border border-slate-200 bg-white p-4">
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
                      className="min-h-[40px] flex-1 flex-row items-center justify-center gap-1 rounded-xl bg-[#16A34A]">
                      <CheckCircle2 size={14} color="#FFFFFF" />
                      <Text className="text-xs font-bold text-white">Resolve</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void resolveReport(r.id, 'dismissed')}
                      className="min-h-[40px] flex-1 flex-row items-center justify-center gap-1 rounded-xl bg-slate-200">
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
            const userIsPro = isProfilePro(u);
            return (
              <View key={u.id} className="gap-2 rounded-2xl border border-slate-200 bg-white p-4">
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
        <View className="mt-4 gap-3.5 rounded-2xl border border-slate-200 bg-white p-4">
          <Text className="text-base font-bold text-[#0F1E36]">
            Pricing &amp; Referrals (Live Remote Config)
          </Text>

          <View className="flex-row gap-3">
            <View className="flex-1">
              <Text className="mb-1 text-xs font-semibold text-slate-600">
                Pro Monthly Price (ETB)
              </Text>
              <TextInput
                className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                keyboardType="numeric"
                value={proMonthlyPriceEtb}
                onChangeText={setProMonthlyPriceEtb}
              />
            </View>
            <View className="flex-1">
              <Text className="mb-1 text-xs font-semibold text-slate-600">
                Pro Yearly Price (ETB)
              </Text>
              <TextInput
                className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                keyboardType="numeric"
                value={proYearlyPriceEtb}
                onChangeText={setProYearlyPriceEtb}
              />
            </View>
          </View>

          <View className="flex-row gap-3">
            <View className="flex-1">
              <Text className="mb-1 text-xs font-semibold text-slate-600">
                Referral Reward (ETB)
              </Text>
              <TextInput
                className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                keyboardType="numeric"
                value={referralRewardEtb}
                onChangeText={setReferralRewardEtb}
              />
            </View>
            <View className="flex-1">
              <Text className="mb-1 text-xs font-semibold text-slate-600">
                Pro Duration (Days)
              </Text>
              <TextInput
                className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                keyboardType="numeric"
                value={proDurationDays}
                onChangeText={setProDurationDays}
              />
            </View>
          </View>

          <View className="flex-row gap-3">
            <View className="flex-1">
              <Text className="mb-1 text-xs font-semibold text-slate-600">
                Free AI Tutor Daily Limit
              </Text>
              <TextInput
                className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                keyboardType="numeric"
                value={freeAiTutorLimit}
                onChangeText={setFreeAiTutorLimit}
              />
            </View>
            <View className="flex-1">
              <Text className="mb-1 text-xs font-semibold text-slate-600">
                Free AI Quiz Daily Limit
              </Text>
              <TextInput
                className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                keyboardType="numeric"
                value={freeAiQuizLimit}
                onChangeText={setFreeAiQuizLimit}
              />
            </View>
          </View>

          <View>
            <Text className="mb-1 text-xs font-semibold text-slate-600">Telebirr Number</Text>
            <TextInput
              className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
              placeholder="e.g. 0911xxxxxx"
              placeholderTextColor="#94A3B8"
              value={telebirrNumber}
              onChangeText={setTelebirrNumber}
            />
          </View>

          <View>
            <Text className="mb-1 text-xs font-semibold text-slate-600">
              Telebirr Account Name
            </Text>
            <TextInput
              className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
              placeholder="e.g. Temesgen Wondimu"
              placeholderTextColor="#94A3B8"
              value={telebirrName}
              onChangeText={setTelebirrName}
            />
          </View>

          <View>
            <Text className="mb-1 text-xs font-semibold text-slate-600">CBE Birr Number</Text>
            <TextInput
              className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
              placeholder="e.g. 1000xxxxxxxxx"
              placeholderTextColor="#94A3B8"
              value={cbeBirrNumber}
              onChangeText={setCbeBirrNumber}
            />
          </View>

          <View className="flex-row items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <View className="flex-1 pr-3">
              <Text className="text-xs font-bold text-[#0F1E36]">Referrals Enabled</Text>
              <Text className="text-[11px] text-slate-500">
                Kill-switch for Invite &amp; Earn rewards and redemptions.
              </Text>
            </View>
            <Switch value={referralsEnabled} onValueChange={setReferralsEnabled} />
          </View>

          <Pressable
            onPress={() => void saveSettings()}
            className="min-h-[48px] items-center justify-center rounded-xl bg-[#2563EB]">
            <Text className="text-sm font-semibold text-white">Save Pricing &amp; Referrals</Text>
          </Pressable>
        </View>
      )}
    </ScrollView>
  );
}

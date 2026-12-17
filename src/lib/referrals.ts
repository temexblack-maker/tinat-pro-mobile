import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { generateUuid } from '@/lib/offline-db';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

const DEVICE_FINGERPRINT_KEY = 'tinat:device_fingerprint_v1';
const PENDING_REFERRAL_CODE_KEY = 'tinat:pending_referral_code_v1';
const QUALIFIED_USER_PREFIX = 'tinat:referral_reward_checked_';

export interface ReferralDashboardStats {
  balanceEtb: number;
  verifiedCount: number;
  pendingCount: number;
}

const REFERRAL_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateReferralCode(): string {
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += REFERRAL_ALPHABET[Math.floor(Math.random() * REFERRAL_ALPHABET.length)];
  }
  return `TINAT-${suffix}`;
}

export async function ensureUserReferralCode(
  userId: string,
  currentCode?: string | null
): Promise<string> {
  const existing = (currentCode ?? '').trim().toUpperCase();
  if (existing) return existing;

  const generated = generateReferralCode();
  if (!isSupabaseConfigured) return generated;

  try {
    const { error } = await supabase
      .from('profiles')
      .update({ referral_code: generated })
      .eq('id', userId);
    if (!error) return generated;
  } catch {
    // Non-fatal fallback
  }
  return generated;
}

export async function getOrCreateDeviceFingerprint(): Promise<string> {
  const existing = await AsyncStorage.getItem(DEVICE_FINGERPRINT_KEY).catch(() => null);
  if (existing && existing.length >= 12) return existing;

  const created = `${Platform.OS}-${generateUuid()}`;
  await AsyncStorage.setItem(DEVICE_FINGERPRINT_KEY, created).catch(() => {});
  return created;
}

export async function storePendingReferralCode(code: string): Promise<void> {
  const clean = code.trim().toUpperCase();
  if (!clean) {
    await AsyncStorage.removeItem(PENDING_REFERRAL_CODE_KEY).catch(() => {});
    return;
  }
  await AsyncStorage.setItem(PENDING_REFERRAL_CODE_KEY, clean).catch(() => {});
}

export async function getPendingReferralCode(): Promise<string> {
  return (await AsyncStorage.getItem(PENDING_REFERRAL_CODE_KEY).catch(() => null)) ?? '';
}

export async function registerPendingReferral(
  newUserId: string,
  rawCode?: string
): Promise<{ ok: boolean; error?: string }> {
  const cleanCode = (rawCode ?? (await getPendingReferralCode())).trim().toUpperCase();
  if (!cleanCode || !isSupabaseConfigured) {
    return { ok: true };
  }

  try {
    const { data: referrer, error: refErr } = await supabase
      .from('profiles')
      .select('id, referral_code')
      .ilike('referral_code', cleanCode)
      .maybeSingle();

    if (refErr || !referrer) {
      return { ok: false, error: 'Referral code not found.' };
    }

    if (referrer.id === newUserId) {
      await AsyncStorage.removeItem(PENDING_REFERRAL_CODE_KEY).catch(() => {});
      return { ok: false, error: 'You cannot use your own referral code.' };
    }

    const { data: existing } = await supabase
      .from('referrals')
      .select('id')
      .eq('referred_id', newUserId)
      .maybeSingle();

    if (existing) {
      await AsyncStorage.removeItem(PENDING_REFERRAL_CODE_KEY).catch(() => {});
      return { ok: true };
    }

    const fingerprint = await getOrCreateDeviceFingerprint();
    const { error: insertErr } = await supabase.from('referrals').insert({
      referrer_id: referrer.id,
      referred_id: newUserId,
      status: 'pending',
      device_fingerprint: fingerprint,
    });

    if (insertErr) {
      return { ok: false, error: insertErr.message };
    }

    await AsyncStorage.removeItem(PENDING_REFERRAL_CODE_KEY).catch(() => {});
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to apply referral code.',
    };
  }
}

/**
 * Anti-fraud qualification trigger:
 * Called automatically when a student completes 1 quiz or downloads 1 textbook.
 * Does NOT award credit on signup.
 */
export async function triggerReferralQualification(userId?: string): Promise<void> {
  if (!userId || !isSupabaseConfigured) return;

  const flagKey = `${QUALIFIED_USER_PREFIX}${userId}`;
  const alreadyChecked = await AsyncStorage.getItem(flagKey).catch(() => null);
  if (alreadyChecked === 'done') return;

  try {
    const fingerprint = await getOrCreateDeviceFingerprint();
    let rpcRes = await supabase.rpc('complete_referral_reward', {
      device_fingerprint: fingerprint,
    });

    if (rpcRes.error && rpcRes.error.message.toLowerCase().includes('complete_referral_reward')) {
      rpcRes = await supabase.rpc('complete_referral_reward', {
        p_device_fingerprint: fingerprint,
      });
    }

    if (!rpcRes.error) {
      await AsyncStorage.setItem(flagKey, 'done').catch(() => {});
    }
  } catch {
    // Non-blocking: retry next time user completes a quiz or downloads a textbook
  }
}

export async function fetchReferralDashboardData(
  userId?: string
): Promise<ReferralDashboardStats> {
  const empty: ReferralDashboardStats = { balanceEtb: 0, verifiedCount: 0, pendingCount: 0 };
  if (!userId || !isSupabaseConfigured) return empty;

  try {
    const [ledgerRes, referralsRes] = await Promise.all([
      supabase.from('referral_ledger').select('amount_etb').eq('user_id', userId),
      supabase.from('referrals').select('id, status').eq('referrer_id', userId),
    ]);

    const balanceEtb = (ledgerRes.data ?? []).reduce((sum, row) => {
      const amt = Number((row as { amount_etb?: number }).amount_etb ?? 0);
      return sum + (Number.isFinite(amt) ? amt : 0);
    }, 0);

    const rows = (referralsRes.data ?? []) as { id: string; status: string }[];
    const verifiedCount = rows.filter(
      (r) => r.status === 'completed' || r.status === 'verified'
    ).length;
    const pendingCount = rows.filter((r) => r.status === 'pending').length;

    return { balanceEtb, verifiedCount, pendingCount };
  } catch {
    return empty;
  }
}

export async function redeemReferralForPro(): Promise<{ ok: boolean; message: string }> {
  if (!isSupabaseConfigured) {
    return { ok: false, message: 'Connect to the internet to redeem your referral balance.' };
  }
  const { error } = await supabase.rpc('redeem_referral_for_pro');
  if (error) {
    return { ok: false, message: error.message };
  }
  return {
    ok: true,
    message: '1 Month of Tinat Pro has been unlocked from your referral wallet!',
  };
}

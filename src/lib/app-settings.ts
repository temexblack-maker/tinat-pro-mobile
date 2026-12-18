import AsyncStorage from '@react-native-async-storage/async-storage';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { AppSettings, Profile, SubscriptionTier } from '@/types/database';

const SETTINGS_CACHE_KEY = 'tinat:cached_app_settings_v2';

export interface NormalizedAppSettings {
  settingsRowId: string | number;
  proMonthlyPriceEtb: number;
  proYearlyPriceEtb: number;
  referralRewardEtb: number;
  proDurationDays: number;
  freeAiTutorDailyLimit: number;
  freeAiQuizDailyLimit: number;
  telebirrNumber: string;
  telebirrName: string;
  cbeBirrNumber: string;
  referralsEnabled: boolean;
  // Legacy aliases retained so existing UI callers remain compatible
  proPriceEtb: number;
  basicDailyAiLimit: number;
  proDailyAiLimit: number;
  telebirrAccount: string;
  cbeAccount: string;
  dailyAiBudget: number;
  maxPdfPages: number;
}

export const DEFAULT_APP_SETTINGS: NormalizedAppSettings = {
  settingsRowId: 1,
  proMonthlyPriceEtb: 120,
  proYearlyPriceEtb: 690,
  referralRewardEtb: 10,
  proDurationDays: 30,
  freeAiTutorDailyLimit: 5,
  freeAiQuizDailyLimit: 1,
  telebirrNumber: '',
  telebirrName: '',
  cbeBirrNumber: '',
  referralsEnabled: true,
  proPriceEtb: 120,
  basicDailyAiLimit: 5,
  proDailyAiLimit: 50,
  telebirrAccount: '',
  cbeAccount: '',
  dailyAiBudget: 500,
  maxPdfPages: 30,
};

export function isProTier(tier?: SubscriptionTier | string | null): boolean {
  return tier === 'pro' || tier === 'vip';
}

export function isProfilePro(
  profile?: Pick<Profile, 'is_pro' | 'pro_expires_at' | 'tier' | 'tier_expires_at'> | null
): boolean {
  if (!profile) return false;
  const nowMs = Date.now();

  if (typeof profile.is_pro === 'boolean') {
    if (!profile.is_pro) {
      // Also check legacy tier fallback in case only tier was set by admin tool
      if (isProTier(profile.tier)) {
        return !profile.tier_expires_at || new Date(profile.tier_expires_at).getTime() > nowMs;
      }
      return false;
    }
    if (!profile.pro_expires_at) return true;
    return new Date(profile.pro_expires_at).getTime() > nowMs;
  }

  if (isProTier(profile.tier)) {
    if (!profile.tier_expires_at) return true;
    return new Date(profile.tier_expires_at).getTime() > nowMs;
  }

  return false;
}

export function normalizeAppSettings(
  raw: Partial<AppSettings> | null | undefined
): NormalizedAppSettings {
  if (!raw) return DEFAULT_APP_SETTINGS;

  const plans = Array.isArray(raw.plans) ? raw.plans : [];
  const freePlan = plans.find((p) => p.tier === 'free');
  const proPlan = plans.find((p) => p.tier === 'pro');

  const telebirrFromJson = raw.payment_instructions?.telebirr?.account ?? '';
  const telebirrNameFromJson = raw.payment_instructions?.telebirr?.name ?? '';
  const cbeFromJson = raw.payment_instructions?.cbe?.account ?? '';

  const proMonthlyPriceEtb =
    typeof raw.pro_monthly_price_etb === 'number' && raw.pro_monthly_price_etb > 0
      ? raw.pro_monthly_price_etb
      : typeof raw.pro_price_etb === 'number' && raw.pro_price_etb > 0
        ? raw.pro_price_etb
        : (proPlan?.price ?? DEFAULT_APP_SETTINGS.proMonthlyPriceEtb);

  const proYearlyPriceEtb =
    typeof raw.pro_yearly_price_etb === 'number' && raw.pro_yearly_price_etb > 0
      ? raw.pro_yearly_price_etb
      : DEFAULT_APP_SETTINGS.proYearlyPriceEtb;

  const referralRewardEtb =
    typeof raw.referral_reward_etb === 'number' && raw.referral_reward_etb >= 0
      ? raw.referral_reward_etb
      : DEFAULT_APP_SETTINGS.referralRewardEtb;

  const proDurationDays =
    typeof raw.pro_duration_days === 'number' && raw.pro_duration_days > 0
      ? raw.pro_duration_days
      : DEFAULT_APP_SETTINGS.proDurationDays;

  const rawFreeAiTutorDailyLimit =
    typeof raw.free_ai_tutor_daily_limit === 'number' && raw.free_ai_tutor_daily_limit >= 0
      ? raw.free_ai_tutor_daily_limit
      : typeof raw.basic_daily_ai_limit === 'number' && raw.basic_daily_ai_limit >= 0
        ? raw.basic_daily_ai_limit
        : (freePlan?.ai ?? DEFAULT_APP_SETTINGS.freeAiTutorDailyLimit);
  const freeAiTutorDailyLimit = Math.max(5, rawFreeAiTutorDailyLimit);

  const freeAiQuizDailyLimit =
    typeof raw.free_ai_quiz_daily_limit === 'number' && raw.free_ai_quiz_daily_limit >= 0
      ? raw.free_ai_quiz_daily_limit
      : DEFAULT_APP_SETTINGS.freeAiQuizDailyLimit;

  const telebirrNumber =
    (raw.telebirr_number ?? raw.telebirr_account ?? telebirrFromJson ?? '').trim();
  const telebirrName = (raw.telebirr_name ?? telebirrNameFromJson ?? '').trim();
  const cbeBirrNumber = (raw.cbe_birr_number ?? raw.cbe_account ?? cbeFromJson ?? '').trim();
  const referralsEnabled =
    typeof raw.referrals_enabled === 'boolean'
      ? raw.referrals_enabled
      : DEFAULT_APP_SETTINGS.referralsEnabled;

  const proDailyAiLimit =
    typeof raw.pro_daily_ai_limit === 'number' && raw.pro_daily_ai_limit > 0
      ? raw.pro_daily_ai_limit
      : (proPlan?.ai ?? DEFAULT_APP_SETTINGS.proDailyAiLimit);

  return {
    settingsRowId: raw.id ?? 1,
    proMonthlyPriceEtb,
    proYearlyPriceEtb,
    referralRewardEtb,
    proDurationDays,
    freeAiTutorDailyLimit,
    freeAiQuizDailyLimit,
    telebirrNumber,
    telebirrName,
    cbeBirrNumber,
    referralsEnabled,
    proPriceEtb: proMonthlyPriceEtb,
    basicDailyAiLimit: freeAiTutorDailyLimit,
    proDailyAiLimit,
    telebirrAccount: telebirrName ? `${telebirrNumber} (${telebirrName})` : telebirrNumber,
    cbeAccount: cbeBirrNumber,
    dailyAiBudget: raw.daily_ai_budget ?? DEFAULT_APP_SETTINGS.dailyAiBudget,
    maxPdfPages: raw.max_pdf_pages ?? DEFAULT_APP_SETTINGS.maxPdfPages,
  };
}

export async function getCachedAppSettings(): Promise<NormalizedAppSettings> {
  const cached = await AsyncStorage.getItem(SETTINGS_CACHE_KEY).catch(() => null);
  if (cached) {
    try {
      return {
        ...DEFAULT_APP_SETTINGS,
        ...(JSON.parse(cached) as Partial<NormalizedAppSettings>),
      };
    } catch {
      return DEFAULT_APP_SETTINGS;
    }
  }
  return DEFAULT_APP_SETTINGS;
}

export async function fetchGlobalAppSettings(): Promise<NormalizedAppSettings> {
  if (isSupabaseConfigured) {
    try {
      const { data: rowOne, error } = await supabase
        .from('app_settings')
        .select('*')
        .eq('id', 1)
        .maybeSingle();

      let selectedRow = !error && rowOne ? rowOne : null;

      if (!selectedRow) {
        const { data: fallbackRow } = await supabase
          .from('app_settings')
          .select('*')
          .limit(1)
          .maybeSingle();
        if (fallbackRow) {
          selectedRow = fallbackRow;
        }
      }

      if (selectedRow) {
        const normalized = normalizeAppSettings(selectedRow as AppSettings);
        await AsyncStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(normalized)).catch(() => {});
        return normalized;
      }
    } catch {
      // Fallback cleanly to AsyncStorage cache offline
    }
  }

  const cached = await AsyncStorage.getItem(SETTINGS_CACHE_KEY).catch(() => null);
  if (cached) {
    try {
      return {
        ...DEFAULT_APP_SETTINGS,
        ...(JSON.parse(cached) as Partial<NormalizedAppSettings>),
      };
    } catch {
      return DEFAULT_APP_SETTINGS;
    }
  }
  return DEFAULT_APP_SETTINGS;
}

/**
 * Accepts a full YouTube URL (watch, youtu.be, shorts, embed) or a raw 11-char ID.
 */
export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }

  const patterns = [
    /[?&]v=([a-zA-Z0-9_-]{11})/,
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/live\/([a-zA-Z0-9_-]{11})/,
  ];

  for (const re of patterns) {
    const match = trimmed.match(re);
    if (match?.[1]) return match[1];
  }
  return null;
}

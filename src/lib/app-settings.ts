import AsyncStorage from '@react-native-async-storage/async-storage';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { AppSettings, SubscriptionTier } from '@/types/database';

const SETTINGS_CACHE_KEY = 'tinat:cached_app_settings_v1';

export interface NormalizedAppSettings {
  proPriceEtb: number;
  basicDailyAiLimit: number;
  proDailyAiLimit: number;
  telebirrAccount: string;
  cbeAccount: string;
  dailyAiBudget: number;
  maxPdfPages: number;
}

export const DEFAULT_APP_SETTINGS: NormalizedAppSettings = {
  proPriceEtb: 300,
  basicDailyAiLimit: 2,
  proDailyAiLimit: 20,
  telebirrAccount: '',
  cbeAccount: '',
  dailyAiBudget: 500,
  maxPdfPages: 30,
};

export function isProTier(tier?: SubscriptionTier | string | null): boolean {
  return tier === 'pro' || tier === 'vip';
}

export function normalizeAppSettings(raw: Partial<AppSettings> | null | undefined): NormalizedAppSettings {
  if (!raw) return DEFAULT_APP_SETTINGS;
  const plans = Array.isArray(raw.plans) ? raw.plans : [];
  const freePlan = plans.find((p) => p.tier === 'free');
  const proPlan = plans.find((p) => p.tier === 'pro');

  const telebirrFromJson = raw.payment_instructions?.telebirr?.account ?? '';
  const cbeFromJson = raw.payment_instructions?.cbe?.account ?? '';

  return {
    proPriceEtb:
      typeof raw.pro_price_etb === 'number' && raw.pro_price_etb > 0
        ? raw.pro_price_etb
        : (proPlan?.price ?? DEFAULT_APP_SETTINGS.proPriceEtb),
    basicDailyAiLimit:
      typeof raw.basic_daily_ai_limit === 'number' && raw.basic_daily_ai_limit >= 0
        ? raw.basic_daily_ai_limit
        : (freePlan?.ai ?? DEFAULT_APP_SETTINGS.basicDailyAiLimit),
    proDailyAiLimit:
      typeof raw.pro_daily_ai_limit === 'number' && raw.pro_daily_ai_limit > 0
        ? raw.pro_daily_ai_limit
        : (proPlan?.ai ?? DEFAULT_APP_SETTINGS.proDailyAiLimit),
    telebirrAccount: raw.telebirr_account || telebirrFromJson || '',
    cbeAccount: raw.cbe_account || cbeFromJson || '',
    dailyAiBudget: raw.daily_ai_budget ?? DEFAULT_APP_SETTINGS.dailyAiBudget,
    maxPdfPages: raw.max_pdf_pages ?? DEFAULT_APP_SETTINGS.maxPdfPages,
  };
}

export async function fetchGlobalAppSettings(): Promise<NormalizedAppSettings> {
  if (isSupabaseConfigured) {
    const { data, error } = await supabase
      .from('app_settings')
      .select('*')
      .eq('id', 'global')
      .maybeSingle();

    if (!error && data) {
      const normalized = normalizeAppSettings(data as AppSettings);
      await AsyncStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(normalized)).catch(() => {});
      return normalized;
    }
  }

  const cached = await AsyncStorage.getItem(SETTINGS_CACHE_KEY).catch(() => null);
  if (cached) {
    try {
      return JSON.parse(cached) as NormalizedAppSettings;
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

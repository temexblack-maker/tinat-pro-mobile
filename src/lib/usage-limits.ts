import AsyncStorage from '@react-native-async-storage/async-storage';
import { addisTodayKey } from '@/constants/curriculum';

export type DailyUsageKind = 'ai_tutor' | 'ai_quiz' | 'weakness_drill';

interface DailyUsageState {
  dayKey: string;
  ai_tutor: number;
  ai_quiz: number;
  weakness_drill: number;
}

function getStorageKey(userId: string): string {
  return `tinat:daily_usage_${userId}_v1`;
}

export async function getDailyUsageCounts(userId?: string): Promise<DailyUsageState> {
  const today = addisTodayKey();
  const empty: DailyUsageState = { dayKey: today, ai_tutor: 0, ai_quiz: 0, weakness_drill: 0 };
  if (!userId) return empty;

  try {
    const raw = await AsyncStorage.getItem(getStorageKey(userId));
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<DailyUsageState>;
    if (parsed.dayKey !== today) {
      await AsyncStorage.setItem(getStorageKey(userId), JSON.stringify(empty)).catch(() => {});
      return empty;
    }
    return {
      dayKey: today,
      ai_tutor: typeof parsed.ai_tutor === 'number' ? parsed.ai_tutor : 0,
      ai_quiz: typeof parsed.ai_quiz === 'number' ? parsed.ai_quiz : 0,
      weakness_drill: typeof parsed.weakness_drill === 'number' ? parsed.weakness_drill : 0,
    };
  } catch {
    return empty;
  }
}

export async function canUseDailyFeature(
  userId: string | undefined,
  kind: DailyUsageKind,
  limit: number,
  isPro: boolean
): Promise<{ allowed: boolean; used: number; remaining: number }> {
  if (isPro) {
    return { allowed: true, used: 0, remaining: Number.POSITIVE_INFINITY };
  }
  const state = await getDailyUsageCounts(userId);
  const used = state[kind];
  const safeLimit = Math.max(0, limit);
  const remaining = Math.max(0, safeLimit - used);
  return {
    allowed: used < safeLimit,
    used,
    remaining,
  };
}

export async function recordDailyFeatureUse(
  userId: string | undefined,
  kind: DailyUsageKind
): Promise<DailyUsageState> {
  const current = await getDailyUsageCounts(userId);
  const next: DailyUsageState = {
    ...current,
    [kind]: current[kind] + 1,
  };
  if (userId) {
    await AsyncStorage.setItem(getStorageKey(userId), JSON.stringify(next)).catch(() => {});
  }
  return next;
}

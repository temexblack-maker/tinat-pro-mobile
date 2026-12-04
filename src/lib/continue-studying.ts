import AsyncStorage from '@react-native-async-storage/async-storage';

export interface ContinueStudyingState {
  kind: 'quiz' | 'lesson';
  subject: string;
  grade: string;
  title: string;
  itemId?: string;
  currentIndex: number; // 0-based index for resume
  totalItems: number;
  progressPercent: number;
  updatedAt: string;
}

function keyFor(userId: string): string {
  return `tinat:continue_studying_v1:${userId}`;
}

export async function saveContinueStudying(
  userId: string,
  state: ContinueStudyingState
): Promise<void> {
  await AsyncStorage.setItem(keyFor(userId), JSON.stringify(state)).catch(() => {});
}

export async function loadContinueStudying(
  userId: string
): Promise<ContinueStudyingState | null> {
  const raw = await AsyncStorage.getItem(keyFor(userId)).catch(() => null);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ContinueStudyingState;
  } catch {
    return null;
  }
}

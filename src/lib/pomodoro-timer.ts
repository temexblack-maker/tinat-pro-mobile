import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

const TIMER_STORAGE_KEY = 'tinat:active_pomodoro_v1';

export type PomodoroMode = 'focus' | 'short_break' | 'long_break';

export interface ActivePomodoroState {
  sessionId: string;
  mode: PomodoroMode;
  plannedSeconds: number;
  startedAtMs: number;
  endTimestampMs: number | null; // null when paused
  pausedRemainingSeconds: number | null;
  subject: string | null;
  taskId: string | null;
  ambientSound: string;
  notificationId: string | null;
}

export async function ensureNotificationChannel(): Promise<void> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('pomodoro-timer', {
      name: 'Study Focus Timer',
      importance: Notifications.AndroidImportance.HIGH,
      sound: 'default',
      vibrationPattern: [0, 250, 250, 250],
    });
  }
}

async function scheduleCompletionNotification(
  mode: PomodoroMode,
  endTimestampMs: number
): Promise<string | null> {
  await ensureNotificationChannel();
  const { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') {
    await Notifications.requestPermissionsAsync().catch(() => {});
  }
  try {
    return await Notifications.scheduleNotificationAsync({
      content: {
        title:
          mode === 'focus'
            ? 'Focus session complete!'
            : 'Break finished — ready to study?',
        body:
          mode === 'focus'
            ? 'Great consistency. Log your session or take a short break.'
            : 'Time for your next small step in Tinat.',
        sound: true,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(endTimestampMs),
        channelId: 'pomodoro-timer',
      },
    });
  } catch {
    return null;
  }
}

export async function loadActivePomodoro(): Promise<ActivePomodoroState | null> {
  const raw = await AsyncStorage.getItem(TIMER_STORAGE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ActivePomodoroState;
  } catch {
    return null;
  }
}

export async function startPomodoroTimer(params: {
  sessionId: string;
  mode: PomodoroMode;
  plannedSeconds: number;
  subject: string | null;
  taskId: string | null;
  ambientSound?: string;
}): Promise<ActivePomodoroState> {
  const now = Date.now();
  const endTimestampMs = now + params.plannedSeconds * 1000;
  const notificationId = await scheduleCompletionNotification(params.mode, endTimestampMs);

  const state: ActivePomodoroState = {
    sessionId: params.sessionId,
    mode: params.mode,
    plannedSeconds: params.plannedSeconds,
    startedAtMs: now,
    endTimestampMs,
    pausedRemainingSeconds: null,
    subject: params.subject,
    taskId: params.taskId,
    ambientSound: params.ambientSound ?? 'off',
    notificationId,
  };
  await AsyncStorage.setItem(TIMER_STORAGE_KEY, JSON.stringify(state));
  return state;
}

export async function pausePomodoroTimer(): Promise<ActivePomodoroState | null> {
  const current = await loadActivePomodoro();
  if (!current || current.endTimestampMs === null) return current;

  if (current.notificationId) {
    await Notifications.cancelScheduledNotificationAsync(current.notificationId).catch(() => {});
  }
  const remaining = getRemainingSeconds(current);
  const paused: ActivePomodoroState = {
    ...current,
    endTimestampMs: null,
    pausedRemainingSeconds: remaining,
    notificationId: null,
  };
  await AsyncStorage.setItem(TIMER_STORAGE_KEY, JSON.stringify(paused));
  return paused;
}

export async function resumePomodoroTimer(): Promise<ActivePomodoroState | null> {
  const current = await loadActivePomodoro();
  if (!current || current.pausedRemainingSeconds === null) return current;

  const endTimestampMs = Date.now() + current.pausedRemainingSeconds * 1000;
  const notificationId = await scheduleCompletionNotification(current.mode, endTimestampMs);
  const resumed: ActivePomodoroState = {
    ...current,
    endTimestampMs,
    pausedRemainingSeconds: null,
    notificationId,
  };
  await AsyncStorage.setItem(TIMER_STORAGE_KEY, JSON.stringify(resumed));
  return resumed;
}

export async function clearPomodoroTimer(notificationId?: string | null): Promise<void> {
  if (notificationId) {
    await Notifications.cancelScheduledNotificationAsync(notificationId).catch(() => {});
  }
  await AsyncStorage.removeItem(TIMER_STORAGE_KEY);
}

export function getRemainingSeconds(state: ActivePomodoroState, nowMs = Date.now()): number {
  if (state.pausedRemainingSeconds !== null) {
    return Math.max(0, state.pausedRemainingSeconds);
  }
  if (!state.endTimestampMs) return 0;
  return Math.max(0, Math.ceil((state.endTimestampMs - nowMs) / 1000));
}

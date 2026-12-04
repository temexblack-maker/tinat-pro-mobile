import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

const REMINDERS_ENABLED_KEY = 'tinat:daily_reminders_enabled_v1';
const REMINDER_IDS_KEY = 'tinat:daily_reminder_ids_v1';

const DUOLINGO_REMINDER_MESSAGES = [
  {
    title: 'Tinat · ጥናት',
    body: '😭 ባዮሎጂ እየጠበቀህ ነው... 5 EUEE ጥያቄ ብቻ ስራና ተኛ!',
  },
  {
    title: 'Keep your streak alive!',
    body: '🔥 Streak-ህ ሊቃጠል ነው! 5 ደቂቃ Focus ገብተህ አድነው!',
  },
  {
    title: 'Quick 10-minute review',
    body: '📚 ፈተናው እየቀረበ ነው—ዛሬ 10 ደቂቃ አጥና!',
  },
  {
    title: 'Your AI Tutor misses you',
    body: '👀 AI Tutor ናፍቆሃል... ዛሬ ምንም አልጠየቅከኝም እኮ!',
  },
  {
    title: 'One small step today',
    body: '✨ 3 flashcards or 1 quiz question tonight keeps your Grade 12 goal strong!',
  },
];

async function ensureReminderChannel(): Promise<void> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('daily-study-reminders', {
      name: 'Daily Study Reminders',
      importance: Notifications.AndroidImportance.DEFAULT,
      sound: 'default',
    });
  }
}

export async function getDailyRemindersEnabled(): Promise<boolean> {
  const raw = await AsyncStorage.getItem(REMINDERS_ENABLED_KEY);
  if (raw === null) return true; // Default ON
  return raw === 'true';
}

export async function setDailyRemindersEnabled(enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(REMINDERS_ENABLED_KEY, enabled ? 'true' : 'false');
  await syncDailyStudyReminders({ completedToday: false, forceOverrideEnabled: enabled });
}

async function cancelExistingReminders(): Promise<void> {
  const raw = await AsyncStorage.getItem(REMINDER_IDS_KEY);
  if (raw) {
    try {
      const ids = JSON.parse(raw) as string[];
      await Promise.all(
        ids.map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => {}))
      );
    } catch {
      // ignore malformed storage
    }
  }
  await AsyncStorage.removeItem(REMINDER_IDS_KEY);
}

/**
 * Schedules rotating 8:00 PM local reminders for the next 7 days.
 * When `completedToday` is true (student already completed a task, focus session,
 * or quiz today), today's 8:00 PM slot is skipped so reminders start tomorrow.
 */
export async function syncDailyStudyReminders(options?: {
  completedToday?: boolean;
  forceOverrideEnabled?: boolean;
}): Promise<void> {
  try {
    const enabled =
      options?.forceOverrideEnabled !== undefined
        ? options.forceOverrideEnabled
        : await getDailyRemindersEnabled();

    await cancelExistingReminders();
    if (!enabled) return;

    await ensureReminderChannel();
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') {
      const req = await Notifications.requestPermissionsAsync().catch(() => null);
      if (req?.status !== 'granted') return;
    }

    const now = new Date();
    const todayEightPm = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      20,
      0,
      0,
      0
    );

    const pastEightPm = now.getTime() >= todayEightPm.getTime();
    const startOffset = options?.completedToday || pastEightPm ? 1 : 0;

    const scheduledIds: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      const dayOffset = startOffset + i;
      const fireAt = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + dayOffset,
        20,
        0,
        0,
        0
      );
      const msg = DUOLINGO_REMINDER_MESSAGES[(dayOffset + i) % DUOLINGO_REMINDER_MESSAGES.length];

      const id = await Notifications.scheduleNotificationAsync({
        content: {
          title: msg.title,
          body: msg.body,
          sound: true,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: fireAt,
          channelId: 'daily-study-reminders',
        },
      });
      scheduledIds.push(id);
    }

    await AsyncStorage.setItem(REMINDER_IDS_KEY, JSON.stringify(scheduledIds));
  } catch {
    // Non-fatal on web or simulators without notification permissions
  }
}

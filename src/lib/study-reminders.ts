import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { getOfflineDb } from '@/lib/offline-db';
import type { NotificationFrequency } from '@/types/database';

const REMINDERS_ENABLED_KEY = 'tinat:daily_reminders_enabled_v1';
const REMINDER_FREQ_KEY = 'tinat:notification_frequency_v1';
const REMINDER_IDS_KEY = 'tinat:daily_reminder_ids_v1';

const FUNNY_STUDY_MESSAGES: { title: string; body: string }[] = [
  {
    title: 'Your Chemistry notes called 📞',
    body: 'Your Grade 12 Chemistry notes just asked if you ghosted them 👀',
  },
  {
    title: 'EUEE Reality Check 😭',
    body: "EUEE won't solve itself bro 😭 5 quick questions?",
  },
  {
    title: 'Priorities Check 🚀',
    body: "TikTok can wait, your university seat can't 🚀 Open Tinat Pro!",
  },
  {
    title: 'Streak Emergency 🔥',
    body: 'Your streak is hanging by a thread 🔥 Come save it in 3 minutes!',
  },
  {
    title: 'Tinat · ጥናት',
    body: '😭 ባዮሎጂ እየጠበቀህ ነው... 5 EUEE ጥያቄ ብቻ ስራና ተኛ!',
  },
  {
    title: 'Physics says Hi ⚡',
    body: "Newton's laws are still true even if you ignore them today. Quick 10-min review?",
  },
  {
    title: 'AI Tutor misses you 🤖',
    body: 'Your AI Tutor is literally staring at the chat box waiting for a question 👀',
  },
  {
    title: 'Future Doctor / Engineer alert 🎓',
    body: 'Top scorers do one small review even on lazy days. Just 3 flashcards!',
  },
  {
    title: 'Math Alert 📐',
    body: 'Derivatives are lonely without you. Solve 2 problems before dinner!',
  },
  {
    title: 'Keep your streak alive!',
    body: '🔥 Streak-ህ ሊቃጠል ነው! 5 ደቂቃ Focus ገብተህ አድነው!',
  },
  {
    title: 'Phone battery = 80%, Focus = 0% 😅',
    body: 'Trade 5 minutes of scrolling for 5 EUEE questions. Deal?',
  },
  {
    title: 'Flashcard Check 🃏',
    body: 'Your flashcards are piling up like laundry. Knock out 5 cards right now!',
  },
  {
    title: 'Gentle (ish) Nudge 🦉',
    body: 'Not to be dramatic, but your exam date just got 1 day closer 📅',
  },
  {
    title: 'History Buff Moment 📜',
    body: "Don't let today become history without opening your notes!",
  },
  {
    title: 'English Power-Up ✍️',
    body: '5 minutes of grammar & reading practice today = free points on exam day.',
  },
  {
    title: 'Quick 10-minute review',
    body: '📚 ፈተናው እየቀረበ ነው—ዛሬ 10 ደቂቃ አጥና!',
  },
  {
    title: 'Brain Gains 💪',
    body: 'One 25-minute Focus session hits harder than 3 hours of panic before exams.',
  },
  {
    title: 'Aptitude Check 🧠',
    body: 'Can you solve 3 quantitative reasoning questions faster than yesterday?',
  },
  {
    title: 'Economics 101 📈',
    body: 'High opportunity cost alert: every scroll minute costs study points!',
  },
  {
    title: 'Night Owl Check-in 🌙',
    body: 'Before you sleep, lock in just 1 quick quiz to keep your momentum alive.',
  },
  {
    title: 'Comeback Time 🏆',
    body: "Haven't seen you in a bit! Tap in for a fast 5-minute win.",
  },
  {
    title: 'Pocket Library Ready 📥',
    body: 'Even without data, your offline notes and exams are waiting for you.',
  },
];

async function ensureReminderChannel(): Promise<void> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('daily-study-reminders', {
      name: 'Study & Streak Reminders',
      importance: Notifications.AndroidImportance.DEFAULT,
      sound: 'default',
    });
  }
}

export async function getDailyRemindersEnabled(): Promise<boolean> {
  const raw = await AsyncStorage.getItem(REMINDERS_ENABLED_KEY);
  if (raw === null) return true;
  return raw === 'true';
}

export async function setDailyRemindersEnabled(
  enabled: boolean,
  userId?: string
): Promise<void> {
  await AsyncStorage.setItem(REMINDERS_ENABLED_KEY, enabled ? 'true' : 'false');
  await syncDailyStudyReminders({
    completedToday: false,
    forceOverrideEnabled: enabled,
    userId,
  });
}

export async function getNotificationFrequency(): Promise<NotificationFrequency> {
  return 'duolingo';
}

export async function setNotificationFrequency(
  freq: NotificationFrequency,
  userId?: string
): Promise<void> {
  await AsyncStorage.setItem(REMINDER_FREQ_KEY, freq);
  await syncDailyStudyReminders({
    completedToday: false,
    forceOverrideFrequency: freq,
    userId,
  });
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

function parsePlannerDateTime(dateStr: string, timeStr?: string | null): Date | null {
  const dParts = dateStr.split('-').map((n) => Number.parseInt(n, 10));
  if (dParts.length !== 3 || dParts.some((n) => !Number.isFinite(n))) return null;
  let hh = 17;
  let mm = 0;
  if (timeStr && /^\d{2}:\d{2}$/.test(timeStr)) {
    const tParts = timeStr.split(':').map((n) => Number.parseInt(n, 10));
    if (Number.isFinite(tParts[0]) && Number.isFinite(tParts[1])) {
      hh = tParts[0];
      mm = tParts[1];
    }
  }
  return new Date(dParts[0], dParts[1] - 1, dParts[2], hh, mm, 0, 0);
}

/**
 * Schedules:
 * 1) Upcoming Planner session reminders (5-10 min before / at start time)
 * 2) Inactivity come-back nudges (Chill / Normal / Duolingo cadence)
 * 3) Evening streak-at-risk alerts
 */
export async function syncDailyStudyReminders(options?: {
  completedToday?: boolean;
  forceOverrideEnabled?: boolean;
  forceOverrideFrequency?: NotificationFrequency;
  userId?: string;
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

    const freq = options?.forceOverrideFrequency ?? (await getNotificationFrequency());
    const now = new Date();
    const nowMs = now.getTime();
    const scheduledIds: string[] = [];

    const scheduleOne = async (title: string, body: string, fireAt: Date) => {
      if (fireAt.getTime() <= nowMs + 15_000) return;
      const id = await Notifications.scheduleNotificationAsync({
        content: { title, body, sound: true },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: fireAt,
          channelId: 'daily-study-reminders',
        },
      });
      scheduledIds.push(id);
    };

    // 1. Planner session reminders for upcoming uncompleted tasks
    if (options?.userId) {
      const db = await getOfflineDb();
      const upcomingTasks = await db.getAllAsync<{
        title: string;
        subject: string | null;
        scheduled_date: string;
        scheduled_time: string | null;
      }>(
        `SELECT title, subject, scheduled_date, scheduled_time
         FROM study_tasks
         WHERE user_id = ? AND completed = 0 AND deleted_at IS NULL
         ORDER BY scheduled_date ASC LIMIT 10`,
        options.userId
      );

      for (const task of upcomingTasks) {
        const startDt = parsePlannerDateTime(task.scheduled_date, task.scheduled_time);
        if (!startDt) continue;
        const tenMinBefore = new Date(startDt.getTime() - 10 * 60 * 1000);
        const fireAt = tenMinBefore.getTime() > nowMs + 30_000 ? tenMinBefore : startDt;
        if (fireAt.getTime() > nowMs + 15_000) {
          await scheduleOne(
            `Study Session Soon: ${task.title}`,
            `⏰ Starting${task.scheduled_time ? ` at ${task.scheduled_time}` : ''} — open Tinat Pro and crush it!`,
            fireAt
          );
        }
      }
    }

    // 2. Inactivity come-back nudges (reset whenever app is opened/used)
    const inactivityHours =
      freq === 'chill' ? [24, 48] : freq === 'normal' ? [8, 24] : [4, 10, 24];
    for (let i = 0; i < inactivityHours.length; i += 1) {
      const hrs = inactivityHours[i];
      const msg = FUNNY_STUDY_MESSAGES[(hrs + i * 3) % FUNNY_STUDY_MESSAGES.length];
      await scheduleOne(msg.title, msg.body, new Date(nowMs + hrs * 3600 * 1000));
    }

    // 3. Streak-at-risk evening alerts (next 7 days at 8:00 PM + 9:30 PM in Duolingo mode)
    const todayEightPm = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      20,
      0,
      0,
      0
    );
    const pastEightPm = nowMs >= todayEightPm.getTime();
    const startOffset = options?.completedToday || pastEightPm ? 1 : 0;
    const daysToSchedule = freq === 'chill' ? 3 : 7;

    for (let i = 0; i < daysToSchedule; i += 1) {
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
      const msg = FUNNY_STUDY_MESSAGES[(dayOffset + i * 2) % FUNNY_STUDY_MESSAGES.length];
      await scheduleOne(msg.title, msg.body, fireAt);

      if (freq === 'duolingo') {
        const urgentAt = new Date(
          now.getFullYear(),
          now.getMonth(),
          now.getDate() + dayOffset,
          21,
          30,
          0,
          0
        );
        const urgentMsg =
          FUNNY_STUDY_MESSAGES[(dayOffset + i * 5 + 3) % FUNNY_STUDY_MESSAGES.length];
        await scheduleOne(urgentMsg.title, urgentMsg.body, urgentAt);
      }
    }

    await AsyncStorage.setItem(REMINDER_IDS_KEY, JSON.stringify(scheduledIds));
  } catch {
    // Non-fatal on web or simulators without notification permissions
  }
}

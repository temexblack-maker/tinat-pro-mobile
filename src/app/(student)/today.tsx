import { useRouter } from 'expo-router';
import {
  ArrowUpRight,
  CheckCircle2,
  Circle,
  Flame,
  Layers,
  RefreshCw,
  Sparkles,
  Timer,
  UserCircle2,
} from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { type DashboardStats, getDashboardStats, toggleStudyTask } from '@/lib/student-repo';
import { useApp } from '@/providers/AppProvider';

export default function TodayScreen() {
  const router = useRouter();
  const { session, profile, dataVersion, triggerSync, notifyLocalChange, syncStatus, isOnline } =
    useApp();
  const [stats, setStats] = useState<DashboardStats | null>(null);

  const load = useCallback(async () => {
    if (!session?.user?.id) return;
    const result = await getDashboardStats(session.user.id);
    setStats(result);
  }, [session?.user?.id]);

  useEffect(() => {
    void load();
  }, [load, dataVersion]);

  const goalMinutes = profile?.daily_goal_minutes ?? 60;
  const focusMinutes = stats?.todayFocusMinutes ?? 0;
  const progressPct = Math.min(100, Math.round((focusMinutes / Math.max(1, goalMinutes)) * 100));

  return (
    <ScrollView
      className="flex-1 bg-[#F7F8FC]"
      contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
      <View className="flex-row items-center justify-between">
        <View className="flex-1 pr-3">
          <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Addis Ababa · UTC+3
          </Text>
          <Text className="mt-0.5 text-2xl font-bold text-[#0F1E36]">
            Keep going, {profile?.nickname ?? 'Student'}.
          </Text>
        </View>
        <View className="flex-row items-center gap-2">
          <Pressable
            onPress={() => void triggerSync()}
            disabled={!isOnline || syncStatus === 'syncing'}
            className="h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white">
            <RefreshCw size={18} color={syncStatus === 'syncing' ? '#2563EB' : '#475569'} />
          </Pressable>
          <Pressable
            onPress={() => router.push('/(student)/account')}
            className="h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white">
            <UserCircle2 size={24} color="#0F1E36" />
          </Pressable>
        </View>
      </View>

      {!profile?.grade ? (
        <Pressable
          onPress={() => router.push('/(student)/account')}
          className="mt-4 rounded-2xl bg-[#0F1E36] p-4">
          <Text className="text-xs font-semibold uppercase tracking-wider text-[#D9A441]">
            Set up your learning space
          </Text>
          <Text className="mt-1 text-base font-semibold text-white">
            Choose your Grade (9–12) & Stream
          </Text>
          <Text className="mt-1 text-xs text-slate-300">
            Tap to personalize your subjects, daily goal, and language (English / አማርኛ).
          </Text>
        </Pressable>
      ) : null}

      {/* 4 KPI cards (mobile 2x2 grid) */}
      <View className="mt-4 flex-row gap-3">
        <View className="flex-1 rounded-2xl border border-slate-200 bg-white p-4">
          <Text className="text-xs font-medium text-slate-500">Focus Today</Text>
          <Text className="mt-1 text-xl font-bold text-[#0F1E36]">
            {focusMinutes} / {goalMinutes}m
          </Text>
          <View className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
            <View style={{ width: `${progressPct}%` }} className="h-full rounded-full bg-[#2563EB]" />
          </View>
        </View>
        <View className="flex-1 rounded-2xl border border-slate-200 bg-white p-4">
          <Text className="text-xs font-medium text-slate-500">Today&apos;s Tasks</Text>
          <Text className="mt-1 text-xl font-bold text-[#0F1E36]">
            {stats?.todayCompletedTasks ?? 0} / {stats?.todayTotalTasks ?? 0}
          </Text>
          <Text className="mt-1 text-[11px] text-slate-400">Saved offline</Text>
        </View>
      </View>

      <View className="mt-3 flex-row gap-3">
        <View className="flex-1 rounded-2xl border border-slate-200 bg-white p-4">
          <Text className="text-xs font-medium text-slate-500">Quiz Accuracy</Text>
          <Text className="mt-1 text-xl font-bold text-[#0F1E36]">
            {stats?.accuracyPercent !== null && stats?.accuracyPercent !== undefined
              ? `${stats.accuracyPercent}%`
              : '--%'}
          </Text>
          <Text className="mt-1 text-[11px] text-slate-400">
            {stats?.totalAttempts ?? 0} attempts
          </Text>
        </View>
        <View className="flex-1 rounded-2xl border border-slate-200 bg-white p-4">
          <Text className="text-xs font-medium text-slate-500">Tinat Points</Text>
          <View className="mt-1 flex-row items-center gap-1.5">
            <Flame size={18} color="#D9A441" />
            <Text className="text-xl font-bold text-[#0F1E36]">{profile?.points ?? 0}</Text>
          </View>
          <Text className="mt-1 text-[11px] text-slate-400">
            {stats?.dueFlashcardsCount ?? 0} cards due
          </Text>
        </View>
      </View>

      {/* Today's study tasks checklist */}
      <View className="mt-4 rounded-2xl border border-slate-200 bg-white p-4">
        <View className="flex-row items-center justify-between">
          <Text className="text-base font-bold text-[#0F1E36]">Today&apos;s study tasks</Text>
          <Pressable onPress={() => router.push('/(student)/workspace')}>
            <Text className="text-xs font-semibold text-[#2563EB]">Open planner →</Text>
          </Pressable>
        </View>

        {stats && stats.todayTasks.length > 0 ? (
          <View className="mt-3 gap-2">
            {stats.todayTasks.slice(0, 4).map((task) => (
              <Pressable
                key={task.id}
                onPress={async () => {
                  if (!session?.user?.id) return;
                  await toggleStudyTask(session.user.id, task.id);
                  await notifyLocalChange();
                }}
                className="min-h-[44px] flex-row items-center gap-3 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5">
                {task.completed ? (
                  <CheckCircle2 size={20} color="#16A34A" />
                ) : (
                  <Circle size={20} color="#64748B" />
                )}
                <View className="flex-1">
                  <Text
                    className={`text-sm font-medium ${task.completed ? 'line-through text-slate-400' : 'text-[#0F1E36]'}`}>
                    {task.title}
                  </Text>
                  <Text className="text-[11px] text-slate-500">
                    {task.duration_minutes}m{task.subject ? ` · ${task.subject}` : ''}
                    {task.source === 'wrong_answer' ? ' · Revision' : ''}
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>
        ) : (
          <Text className="mt-2 text-xs text-slate-500">
            No tasks scheduled for today yet. Add one in your planner or generate a weekly plan.
          </Text>
        )}
      </View>

      {/* Quick actions */}
      <View className="mt-4 rounded-2xl border border-slate-200 bg-white p-4">
        <Text className="text-base font-bold text-[#0F1E36]">Your next small step</Text>
        <Text className="mt-1 text-xs text-slate-500">
          25 minutes of focused study builds lasting momentum.
        </Text>
        <View className="mt-3 flex-row gap-3">
          <Pressable
            onPress={() => router.push('/(student)/focus')}
            className="flex-1 min-h-[46px] flex-row items-center justify-center gap-2 rounded-xl bg-[#2563EB]">
            <Timer size={18} color="#FFFFFF" />
            <Text className="text-sm font-semibold text-white">Start Focus</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/(student)/learn')}
            className="flex-1 min-h-[46px] flex-row items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50">
            <Text className="text-sm font-semibold text-[#0F1E36]">Subjects</Text>
            <ArrowUpRight size={16} color="#0F1E36" />
          </Pressable>
        </View>
      </View>

      {/* Flashcards & AI Tutor */}
      <View className="mt-4 flex-row gap-3">
        <Pressable
          onPress={() => router.push('/(student)/workspace')}
          className="flex-1 rounded-2xl border border-slate-200 bg-white p-4">
          <Layers size={18} color="#2563EB" />
          <Text className="mt-2 text-sm font-bold text-[#0F1E36]">Review Flashcards</Text>
          <Text className="mt-0.5 text-xs text-slate-500">
            {stats?.dueFlashcardsCount ?? 0} due now
          </Text>
        </Pressable>
        <Pressable
          onPress={() => router.push('/(student)/tutor')}
          className="flex-1 rounded-2xl border border-blue-100 bg-blue-50 p-4">
          <Sparkles size={18} color="#2563EB" />
          <Text className="mt-2 text-sm font-bold text-[#0F1E36]">AI Study Coach</Text>
          <Text className="mt-0.5 text-xs text-slate-600">En / አማርኛ help</Text>
        </Pressable>
      </View>

      {/* Recent focus history */}
      <View className="mt-4 rounded-2xl border border-slate-200 bg-white p-4">
        <Text className="text-base font-bold text-[#0F1E36]">Recent focus history</Text>
        {stats && stats.recentFocus.length > 0 ? (
          <View className="mt-2 gap-2">
            {stats.recentFocus.map((item) => (
              <View
                key={item.id}
                className="flex-row items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5">
                <View>
                  <Text className="text-xs font-semibold capitalize text-[#0F1E36]">
                    {item.mode.replace('_', ' ')}
                    {item.subject ? ` · ${item.subject}` : ''}
                  </Text>
                  <Text className="text-[11px] text-slate-500">
                    {new Date(item.started_at).toLocaleDateString()}
                  </Text>
                </View>
                <Text className="text-xs font-bold text-[#2563EB]">
                  {Math.max(1, Math.round(item.actual_seconds / 60))} min
                </Text>
              </View>
            ))}
          </View>
        ) : (
          <Text className="mt-1.5 text-xs text-slate-500">
            Your completed focus sessions will appear here, even offline.
          </Text>
        )}
      </View>
    </ScrollView>
  );
}

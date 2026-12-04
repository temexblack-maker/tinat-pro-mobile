import { CalendarPlus, CheckCircle2, Circle, Sparkles, Trash2 } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { addisTodayKey, SUBJECTS } from '@/constants/curriculum';
import {
  createStudyTask,
  deleteStudyTask,
  listStudyTasks,
  suggestWeeklyPlan,
  toggleStudyTask,
} from '@/lib/student-repo';
import { useApp } from '@/providers/AppProvider';
import type { StudyTask } from '@/types/database';

function getWeekDays(): { key: string; label: string; shortDate: string }[] {
  const days: { key: string; label: string; shortDate: string }[] = [];
  const base = new Date();
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(base.getTime() + i * 86400000);
    const key = addisTodayKey(d);
    const label =
      i === 0
        ? 'Today'
        : new Intl.DateTimeFormat('en-US', {
            timeZone: 'Africa/Addis_Ababa',
            weekday: 'short',
          }).format(d);
    days.push({ key, label, shortDate: key.slice(5) });
  }
  return days;
}

export function PlannerTab() {
  const { session, profile, dataVersion, notifyLocalChange } = useApp();
  const userId = session?.user?.id;
  const weekDays = useMemo(() => getWeekDays(), []);

  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [selectedDay, setSelectedDay] = useState<string>('all');
  const [showAdd, setShowAdd] = useState(false);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState<string>('mathematics');
  const [duration, setDuration] = useState(30);
  const [taskDate, setTaskDate] = useState(weekDays[0].key);
  const [planMinutes, setPlanMinutes] = useState(profile?.daily_goal_minutes ?? 60);
  const [planNotice, setPlanNotice] = useState('');

  const load = useCallback(async () => {
    if (!userId) return;
    setTasks(await listStudyTasks(userId));
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load, dataVersion]);

  const visibleTasks =
    selectedDay === 'all' ? tasks : tasks.filter((t) => t.scheduled_date === selectedDay);

  async function handleAddTask() {
    if (!userId || !title.trim()) return;
    await createStudyTask({
      userId,
      title: title.trim(),
      subject,
      scheduledDate: taskDate,
      durationMinutes: duration,
    });
    setTitle('');
    setShowAdd(false);
    await notifyLocalChange();
  }

  async function handleSuggestWeek() {
    if (!userId) return;
    const created = await suggestWeeklyPlan({
      userId,
      subjects: profile?.selected_subjects ?? [],
      stream: profile?.stream,
      minutesPerDay: planMinutes,
    });
    setPlanNotice(
      created > 0
        ? `Added ${created} balanced tasks across your stream subjects.`
        : 'Your 7-day plan already has tasks scheduled across your subjects.'
    );
    await notifyLocalChange();
  }

  return (
    <View className="gap-4">
      {/* Build a realistic week */}
      <View className="rounded-2xl border border-slate-200 bg-white p-4">
        <View className="flex-row items-center justify-between">
          <View className="flex-1 pr-2">
            <Text className="text-base font-bold text-[#0F1E36]">Build a realistic week</Text>
            <Text className="mt-0.5 text-xs text-slate-500">
              Generate 7 days of study tasks offline based on your subjects.
            </Text>
          </View>
          <Sparkles size={18} color="#D9A441" />
        </View>

        <View className="mt-3 flex-row items-center gap-2">
          {[30, 60, 90].map((m) => (
            <Pressable
              key={m}
              onPress={() => setPlanMinutes(m)}
              className={`rounded-xl border px-3 py-2 ${planMinutes === m ? 'border-[#0F1E36] bg-[#0F1E36]' : 'border-slate-200 bg-slate-50'}`}>
              <Text
                className={`text-xs font-semibold ${planMinutes === m ? 'text-white' : 'text-slate-700'}`}>
                {m}m/day
              </Text>
            </Pressable>
          ))}
          <Pressable
            onPress={handleSuggestWeek}
            className="ml-auto rounded-xl bg-[#2563EB] px-3.5 py-2">
            <Text className="text-xs font-semibold text-white">Suggest week</Text>
          </Pressable>
        </View>
        {planNotice ? (
          <Text className="mt-2 text-xs font-medium text-[#2563EB]">{planNotice}</Text>
        ) : null}
      </View>

      {/* Day filter + Add button */}
      <View className="flex-row items-center justify-between">
        <Text className="text-base font-bold text-[#0F1E36]">Study calendar · Addis Ababa</Text>
        <Pressable
          onPress={() => setShowAdd(!showAdd)}
          className="flex-row items-center gap-1.5 rounded-xl bg-[#0F1E36] px-3 py-2">
          <CalendarPlus size={14} color="#FFFFFF" />
          <Text className="text-xs font-semibold text-white">
            {showAdd ? 'Close' : '+ Add task'}
          </Text>
        </Pressable>
      </View>

      {showAdd ? (
        <View className="rounded-2xl border border-slate-200 bg-white p-4 gap-3">
          <TextInput
            className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900"
            placeholder="Task title (e.g., Practice derivatives)"
            placeholderTextColor="#94A3B8"
            value={title}
            onChangeText={setTitle}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View className="flex-row gap-2">
              {SUBJECTS.map((s) => (
                <Pressable
                  key={s.id}
                  onPress={() => setSubject(s.id)}
                  className={`rounded-full px-3 py-1.5 ${subject === s.id ? 'bg-[#2563EB]' : 'bg-slate-100'}`}>
                  <Text
                    className={`text-xs font-medium ${subject === s.id ? 'text-white' : 'text-slate-700'}`}>
                    {s.name}
                  </Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>
          <View className="flex-row items-center gap-2">
            {[20, 30, 45, 60].map((d) => (
              <Pressable
                key={d}
                onPress={() => setDuration(d)}
                className={`rounded-lg px-2.5 py-1.5 ${duration === d ? 'bg-[#0F1E36]' : 'bg-slate-100'}`}>
                <Text className={`text-xs font-semibold ${duration === d ? 'text-white' : 'text-slate-700'}`}>
                  {d}m
                </Text>
              </Pressable>
            ))}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} className="ml-1">
              <View className="flex-row gap-1.5">
                {weekDays.map((day) => (
                  <Pressable
                    key={day.key}
                    onPress={() => setTaskDate(day.key)}
                    className={`rounded-lg px-2.5 py-1.5 ${taskDate === day.key ? 'bg-blue-100 border border-[#2563EB]' : 'bg-slate-100'}`}>
                    <Text className="text-[11px] font-semibold text-[#0F1E36]">{day.label}</Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>
          </View>
          <Pressable
            onPress={handleAddTask}
            className="min-h-[44px] items-center justify-center rounded-xl bg-[#2563EB]">
            <Text className="text-sm font-semibold text-white">Save task offline</Text>
          </Pressable>
        </View>
      ) : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View className="flex-row gap-2">
          <Pressable
            onPress={() => setSelectedDay('all')}
            className={`rounded-full px-3.5 py-2 ${selectedDay === 'all' ? 'bg-[#0F1E36]' : 'border border-slate-200 bg-white'}`}>
            <Text className={`text-xs font-semibold ${selectedDay === 'all' ? 'text-white' : 'text-slate-700'}`}>
              All ({tasks.length})
            </Text>
          </Pressable>
          {weekDays.map((d) => (
            <Pressable
              key={d.key}
              onPress={() => setSelectedDay(d.key)}
              className={`rounded-full px-3.5 py-2 ${selectedDay === d.key ? 'bg-[#0F1E36]' : 'border border-slate-200 bg-white'}`}>
              <Text className={`text-xs font-semibold ${selectedDay === d.key ? 'text-white' : 'text-slate-700'}`}>
                {d.label} · {d.shortDate}
              </Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>

      {visibleTasks.length > 0 ? (
        <View className="gap-2.5">
          {visibleTasks.map((task) => (
            <View
              key={task.id}
              className="flex-row items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5">
              <Pressable
                onPress={async () => {
                  if (!userId) return;
                  await toggleStudyTask(userId, task.id);
                  await notifyLocalChange();
                }}
                className="p-1">
                {task.completed ? (
                  <CheckCircle2 size={22} color="#16A34A" />
                ) : (
                  <Circle size={22} color="#64748B" />
                )}
              </Pressable>
              <View className="flex-1">
                <Text
                  className={`text-sm font-semibold ${task.completed ? 'line-through text-slate-400' : 'text-[#0F1E36]'}`}>
                  {task.title}
                </Text>
                <Text className="mt-0.5 text-xs text-slate-500">
                  {task.scheduled_date} · {task.duration_minutes}m
                  {task.subject ? ` · ${task.subject}` : ''}
                </Text>
              </View>
              <Pressable
                onPress={async () => {
                  if (!userId) return;
                  await deleteStudyTask(userId, task.id);
                  await notifyLocalChange();
                }}
                className="p-2">
                <Trash2 size={16} color="#94A3B8" />
              </Pressable>
            </View>
          ))}
        </View>
      ) : (
        <View className="rounded-2xl border border-slate-200 bg-white p-5">
          <Text className="text-sm text-slate-500">
            No tasks for this filter yet. Tap &quot;+ Add task&quot; or &quot;Suggest week&quot;.
          </Text>
        </View>
      )}
    </View>
  );
}

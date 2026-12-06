import { CalendarPlus, CheckCircle2, Circle, Sparkles, Trash2 } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import Animated, {
  FadeInDown,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
} from 'react-native-reanimated';
import {
  AnimatedSection,
  SpringPressable,
  SurfaceCard,
} from '@/components/ui/AnimatedPrimitives';
import {
  addisTodayKey,
  formatShortDate,
  formatSubjectLabel,
  getSubjectMeta,
  normalizeTaskDedupeKey,
  SUBJECTS,
} from '@/constants/curriculum';
import { CARD_SHADOW } from '@/constants/theme';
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
    days.push({ key, label, shortDate: formatShortDate(key) });
  }
  return days;
}

function AnimatedCheckIcon({ completed }: { completed: boolean }) {
  const scale = useSharedValue(1);

  useEffect(() => {
    scale.value = withSequence(
      withSpring(1.22, { damping: 10, stiffness: 320 }),
      withSpring(1, { damping: 14, stiffness: 260 })
    );
  }, [completed, scale]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Animated.View style={animStyle}>
      {completed ? (
        <CheckCircle2 size={22} color="#16A34A" />
      ) : (
        <Circle size={22} color="#94A3B8" />
      )}
    </Animated.View>
  );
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
    const rawTasks = await listStudyTasks(userId);
    const seen = new Set<string>();
    const deduped = rawTasks.filter((t) => {
      const key = normalizeTaskDedupeKey(t.title, t.scheduled_date);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    setTasks(deduped);
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load, dataVersion]);

  const visibleTasks =
    selectedDay === 'all' ? tasks : tasks.filter((t) => t.scheduled_date === selectedDay);

  async function handleAddTask() {
    if (!userId || !title.trim()) return;
    const cleanTitle = title.trim();
    const key = normalizeTaskDedupeKey(cleanTitle, taskDate);
    if (tasks.some((t) => normalizeTaskDedupeKey(t.title, t.scheduled_date) === key)) {
      setPlanNotice('This task is already scheduled for that day.');
      setShowAdd(false);
      return;
    }

    await createStudyTask({
      userId,
      title: cleanTitle,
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
      <AnimatedSection index={0}>
        <SurfaceCard className="p-4">
          <View className="flex-row items-center justify-between">
            <View className="flex-1 pr-2">
              <Text className="font-jakarta-bold text-base text-[#0F1E36]">
                Build a realistic week
              </Text>
              <Text className="mt-0.5 font-jakarta text-xs text-slate-500">
                Generate 7 days of study tasks offline based on your subjects.
              </Text>
            </View>
            <View className="h-9 w-9 items-center justify-center rounded-xl bg-amber-50">
              <Sparkles size={18} color="#D9A441" />
            </View>
          </View>

          <View className="mt-3 flex-row items-center gap-2">
            {[30, 60, 90].map((m) => (
              <SpringPressable
                key={m}
                onPress={() => setPlanMinutes(m)}
                className={`rounded-xl border px-3 py-2 ${
                  planMinutes === m
                    ? 'border-[#0F1E36] bg-[#0F1E36]'
                    : 'border-slate-200 bg-[#F4F6FB]'
                }`}>
                <Text
                  className={`font-jakarta-semibold text-xs ${
                    planMinutes === m ? 'text-white' : 'text-slate-700'
                  }`}>
                  {m}m/day
                </Text>
              </SpringPressable>
            ))}
            <View className="ml-auto">
              <SpringPressable
                onPress={handleSuggestWeek}
                className="rounded-xl bg-[#2563EB] px-3.5 py-2">
                <Text className="font-jakarta-semibold text-xs text-white">Suggest week</Text>
              </SpringPressable>
            </View>
          </View>
          {planNotice ? (
            <Text className="mt-2 font-jakarta-medium text-xs text-[#2563EB]">{planNotice}</Text>
          ) : null}
        </SurfaceCard>
      </AnimatedSection>

      {/* Day filter + Add button */}
      <View className="flex-row items-center justify-between">
        <Text className="font-jakarta-bold text-base text-[#0F1E36]">
          Study calendar · Addis Ababa
        </Text>
        <SpringPressable
          onPress={() => setShowAdd(!showAdd)}
          className="flex-row items-center gap-1.5 rounded-xl bg-[#0F1E36] px-3 py-2">
          <CalendarPlus size={14} color="#FFFFFF" />
          <Text className="font-jakarta-semibold text-xs text-white">
            {showAdd ? 'Close' : '+ Add task'}
          </Text>
        </SpringPressable>
      </View>

      {showAdd ? (
        <Animated.View entering={FadeInDown.duration(200)}>
          <SurfaceCard className="gap-3 p-4">
            <TextInput
              className="min-h-[44px] rounded-xl border border-slate-200 bg-[#F4F6FB] px-3.5 font-jakarta text-sm text-slate-900"
              placeholder="Task title (e.g., Practice derivatives)"
              placeholderTextColor="#94A3B8"
              value={title}
              onChangeText={setTitle}
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingRight: 16 }}>
              <View className="flex-row gap-2">
                {SUBJECTS.map((s) => (
                  <SpringPressable
                    key={s.id}
                    onPress={() => setSubject(s.id)}
                    className={`rounded-full px-3 py-1.5 ${
                      subject === s.id ? 'bg-[#2563EB]' : 'bg-[#F4F6FB]'
                    }`}>
                    <Text
                      className={`font-jakarta-medium text-xs ${
                        subject === s.id ? 'text-white' : 'text-slate-700'
                      }`}>
                      {s.name}
                    </Text>
                  </SpringPressable>
                ))}
              </View>
            </ScrollView>
            <View className="flex-row items-center gap-2">
              {[20, 30, 45, 60].map((d) => (
                <SpringPressable
                  key={d}
                  onPress={() => setDuration(d)}
                  className={`rounded-lg px-2.5 py-1.5 ${
                    duration === d ? 'bg-[#0F1E36]' : 'bg-[#F4F6FB]'
                  }`}>
                  <Text
                    className={`font-jakarta-semibold text-xs ${
                      duration === d ? 'text-white' : 'text-slate-700'
                    }`}>
                    {d}m
                  </Text>
                </SpringPressable>
              ))}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                className="ml-1"
                contentContainerStyle={{ paddingRight: 12 }}>
                <View className="flex-row gap-1.5">
                  {weekDays.map((day) => (
                    <SpringPressable
                      key={day.key}
                      onPress={() => setTaskDate(day.key)}
                      className={`rounded-lg px-2.5 py-1.5 ${
                        taskDate === day.key
                          ? 'border border-[#2563EB] bg-blue-50'
                          : 'bg-[#F4F6FB]'
                      }`}>
                      <Text className="font-jakarta-semibold text-[11px] text-[#0F1E36]">
                        {day.label}
                      </Text>
                    </SpringPressable>
                  ))}
                </View>
              </ScrollView>
            </View>
            <SpringPressable
              onPress={handleAddTask}
              className="min-h-[44px] items-center justify-center rounded-xl bg-[#2563EB]">
              <Text className="font-jakarta-semibold text-sm text-white">Save task offline</Text>
            </SpringPressable>
          </SurfaceCard>
        </Animated.View>
      ) : null}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingRight: 24 }}>
        <View className="flex-row gap-2">
          <SpringPressable
            onPress={() => setSelectedDay('all')}
            className={`rounded-full px-3.5 py-2 ${
              selectedDay === 'all' ? 'bg-[#0F1E36]' : 'border border-slate-200 bg-white'
            }`}>
            <Text
              className={`font-jakarta-semibold text-xs ${
                selectedDay === 'all' ? 'text-white' : 'text-slate-700'
              }`}>
              All ({tasks.length})
            </Text>
          </SpringPressable>
          {weekDays.map((d) => (
            <SpringPressable
              key={d.key}
              onPress={() => setSelectedDay(d.key)}
              className={`rounded-full px-3.5 py-2 ${
                selectedDay === d.key ? 'bg-[#0F1E36]' : 'border border-slate-200 bg-white'
              }`}>
              <Text
                className={`font-jakarta-semibold text-xs ${
                  selectedDay === d.key ? 'text-white' : 'text-slate-700'
                }`}>
                {d.label} · {d.shortDate}
              </Text>
            </SpringPressable>
          ))}
        </View>
      </ScrollView>

      {visibleTasks.length > 0 ? (
        <Animated.View layout={LinearTransition.springify().damping(18)} className="gap-2.5">
          {visibleTasks.map((task) => {
            const subjMeta = getSubjectMeta(task.subject);
            return (
              <Animated.View
                key={task.id}
                layout={LinearTransition.springify().damping(18)}
                className="flex-row items-center overflow-hidden rounded-[18px] border border-slate-200 bg-white pr-2"
                style={CARD_SHADOW}>
                <View
                  style={{ backgroundColor: subjMeta?.accent ?? '#2563EB' }}
                  className="h-full w-1.5"
                />
                <SpringPressable
                  onPress={async () => {
                    if (!userId) return;
                    await toggleStudyTask(userId, task.id);
                    await notifyLocalChange();
                  }}
                  className="p-3">
                  <AnimatedCheckIcon completed={task.completed} />
                </SpringPressable>

                <View className="flex-1 py-3.5 pr-2">
                  <Text
                    className={`font-jakarta-semibold text-sm ${
                      task.completed ? 'line-through text-slate-400' : 'text-[#0F1E36]'
                    }`}>
                    {task.title}
                  </Text>
                  <Text className="mt-0.5 font-jakarta text-xs text-slate-500">
                    {formatShortDate(task.scheduled_date)} · {task.duration_minutes}m
                    {task.subject ? ` · ${formatSubjectLabel(task.subject)}` : ''}
                  </Text>
                </View>

                <SpringPressable
                  onPress={async () => {
                    if (!userId) return;
                    await deleteStudyTask(userId, task.id);
                    await notifyLocalChange();
                  }}
                  className="p-2.5">
                  <Trash2 size={16} color="#94A3B8" />
                </SpringPressable>
              </Animated.View>
            );
          })}
        </Animated.View>
      ) : (
        <SurfaceCard className="p-5">
          <Text className="font-jakarta text-sm text-slate-500">
            No tasks for this filter yet. Tap &quot;+ Add task&quot; or &quot;Suggest week&quot;.
          </Text>
        </SurfaceCard>
      )}
    </View>
  );
}

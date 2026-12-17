import {
  CalendarPlus,
  CheckCircle2,
  Circle,
  Clock,
  Pencil,
  Trash2,
  X,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import Animated, {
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
  toggleStudyTask,
  updateStudyTask,
} from '@/lib/student-repo';
import { syncDailyStudyReminders } from '@/lib/study-reminders';
import { useApp } from '@/providers/AppProvider';
import { useAppTheme } from '@/providers/ThemeProvider';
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
        : i === 1
          ? 'Tomorrow'
          : new Intl.DateTimeFormat('en-US', {
              timeZone: 'Africa/Addis_Ababa',
              weekday: 'short',
            }).format(d);
    days.push({ key, label, shortDate: formatShortDate(key) });
  }
  return days;
}

const DURATION_PRESETS = [25, 45, 60, 90] as const;
const QUICK_TIMES = ['08:00', '14:00', '16:30', '19:00', '20:30'] as const;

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
  const { session, dataVersion, notifyLocalChange } = useApp();
  const { colors, isDark } = useAppTheme();
  const userId = session?.user?.id;
  const weekDays = useMemo(() => getWeekDays(), []);

  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [selectedDay, setSelectedDay] = useState<string>(weekDays[0].key);

  // Modal sheet state (Add / Edit)
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [noteTitle, setNoteTitle] = useState('');
  const [subject, setSubject] = useState<string>('mathematics');
  const [taskDate, setTaskDate] = useState<string>(weekDays[0].key);
  const [startHour, setStartHour] = useState<number>(16);
  const [startMinute, setStartMinute] = useState<number>(30);
  const [durationText, setDurationText] = useState<string>('45');
  const [formNotice, setFormNotice] = useState('');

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

  function formattedStartTime(): string {
    return `${String(startHour).padStart(2, '0')}:${String(startMinute).padStart(2, '0')}`;
  }

  function openAddSheet() {
    setEditingTaskId(null);
    setNoteTitle('');
    setSubject('mathematics');
    setTaskDate(selectedDay === 'all' ? weekDays[0].key : selectedDay);
    setStartHour(16);
    setStartMinute(30);
    setDurationText('45');
    setFormNotice('');
    setSheetOpen(true);
  }

  function openEditSheet(task: StudyTask) {
    setEditingTaskId(task.id);
    setNoteTitle(task.title);
    setSubject(task.subject ?? 'mathematics');
    setTaskDate(task.scheduled_date);
    if (task.scheduled_time && /^\d{2}:\d{2}$/.test(task.scheduled_time)) {
      const [hh, mm] = task.scheduled_time.split(':').map((n) => Number.parseInt(n, 10));
      setStartHour(Number.isFinite(hh) ? Math.max(0, Math.min(23, hh)) : 16);
      setStartMinute(Number.isFinite(mm) ? Math.max(0, Math.min(59, mm)) : 0);
    } else {
      setStartHour(16);
      setStartMinute(30);
    }
    setDurationText(String(task.duration_minutes || 45));
    setFormNotice('');
    setSheetOpen(true);
  }

  async function handleSaveTask() {
    if (!userId) return;
    const durationNum = Math.max(5, Math.min(360, Number.parseInt(durationText, 10) || 45));
    const finalTitle = noteTitle.trim() || `${formatSubjectLabel(subject)} Study`;
    const timeStr = formattedStartTime();

    if (editingTaskId) {
      await updateStudyTask({
        userId,
        taskId: editingTaskId,
        title: finalTitle,
        subject,
        scheduledDate: taskDate,
        scheduledTime: timeStr,
        durationMinutes: durationNum,
      });
    } else {
      const key = normalizeTaskDedupeKey(finalTitle, taskDate);
      if (tasks.some((t) => normalizeTaskDedupeKey(t.title, t.scheduled_date) === key)) {
        setFormNotice('You already have this task scheduled for that day.');
        return;
      }
      await createStudyTask({
        userId,
        title: finalTitle,
        subject,
        scheduledDate: taskDate,
        scheduledTime: timeStr,
        durationMinutes: durationNum,
      });
    }

    setSheetOpen(false);
    await notifyLocalChange();
    void syncDailyStudyReminders({ userId });
  }

  function adjustHour(delta: number) {
    setStartHour((prev) => (prev + delta + 24) % 24);
  }

  function adjustMinute(delta: number) {
    setStartMinute((prev) => (prev + delta + 60) % 60);
  }

  return (
    <View className="gap-4">
      {/* Header + Add Task button */}
      <AnimatedSection index={0}>
        <View className="flex-row items-center justify-between">
          <View>
            <Text style={{ color: colors.text }} className="font-jakarta-bold text-base">
              Your Schedule
            </Text>
            <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
              Tap + Add Task to plan your study blocks
            </Text>
          </View>
          <SpringPressable
            onPress={openAddSheet}
            style={[CARD_SHADOW, { backgroundColor: colors.accent }]}
            className="flex-row items-center gap-1.5 rounded-xl px-3.5 py-2.5">
            <CalendarPlus size={15} color="#FFFFFF" />
            <Text className="font-jakarta-bold text-xs text-white">+ Add Task</Text>
          </SpringPressable>
        </View>
      </AnimatedSection>

      {/* Notion / Calendar style day selector strip */}
      <AnimatedSection index={1}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingRight: 24 }}>
          <View className="flex-row gap-2">
            {weekDays.map((d) => {
              const active = selectedDay === d.key;
              const dayCount = tasks.filter((t) => t.scheduled_date === d.key).length;
              return (
                <SpringPressable
                  key={d.key}
                  onPress={() => setSelectedDay(d.key)}
                  style={{
                    backgroundColor: active ? colors.accent : colors.card,
                    borderColor: active ? colors.accent : colors.border,
                  }}
                  className="min-w-[78px] items-center rounded-2xl border px-3 py-2">
                  <Text
                    style={{ color: active ? '#FFFFFF' : colors.text }}
                    className="font-jakarta-bold text-xs">
                    {d.label}
                  </Text>
                  <Text
                    style={{ color: active ? '#DBEAFE' : colors.textSecondary }}
                    className="mt-0.5 font-jakarta text-[10px]">
                    {d.shortDate}
                    {dayCount > 0 ? ` · ${dayCount}` : ''}
                  </Text>
                </SpringPressable>
              );
            })}
            <SpringPressable
              onPress={() => setSelectedDay('all')}
              style={{
                backgroundColor: selectedDay === 'all' ? colors.accent : colors.card,
                borderColor: selectedDay === 'all' ? colors.accent : colors.border,
              }}
              className="min-w-[72px] items-center justify-center rounded-2xl border px-3 py-2">
              <Text
                style={{ color: selectedDay === 'all' ? '#FFFFFF' : colors.text }}
                className="font-jakarta-bold text-xs">
                All ({tasks.length})
              </Text>
            </SpringPressable>
          </View>
        </ScrollView>
      </AnimatedSection>

      {/* Task List */}
      {visibleTasks.length > 0 ? (
        <Animated.View layout={LinearTransition.springify().damping(18)} className="gap-2.5">
          {visibleTasks.map((task) => {
            const subjMeta = getSubjectMeta(task.subject);
            return (
              <Animated.View
                key={task.id}
                layout={LinearTransition.springify().damping(18)}
                className="flex-row items-center overflow-hidden rounded-[18px] border pr-2"
                style={[
                  CARD_SHADOW,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    shadowColor: colors.shadowColor,
                  },
                ]}>
                <View
                  style={{ backgroundColor: subjMeta?.accent ?? colors.accent }}
                  className="h-full w-1.5"
                />
                <SpringPressable
                  onPress={async () => {
                    if (!userId) return;
                    await toggleStudyTask(userId, task.id);
                    await notifyLocalChange();
                    void syncDailyStudyReminders({ userId });
                  }}
                  className="p-3">
                  <AnimatedCheckIcon completed={task.completed} />
                </SpringPressable>

                <Pressable
                  onPress={() => openEditSheet(task)}
                  className="flex-1 py-3.5 pr-2">
                  <Text
                    style={{ color: task.completed ? colors.textSecondary : colors.text }}
                    className={`font-jakarta-semibold text-sm ${
                      task.completed ? 'line-through' : ''
                    }`}>
                    {task.title}
                  </Text>
                  <View className="mt-1 flex-row flex-wrap items-center gap-2">
                    <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
                      {formatShortDate(task.scheduled_date)}
                      {task.scheduled_time ? ` · ${task.scheduled_time}` : ''} ·{' '}
                      {task.duration_minutes}m
                    </Text>
                    {task.subject ? (
                      <View
                        style={{ backgroundColor: subjMeta?.badgeBg ?? '#DBEAFE' }}
                        className="rounded-full px-2 py-0.5">
                        <Text
                          style={{ color: subjMeta?.accent ?? '#2563EB' }}
                          className="font-jakarta-bold text-[10px]">
                          {formatSubjectLabel(task.subject)}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </Pressable>

                <SpringPressable onPress={() => openEditSheet(task)} className="p-2">
                  <Pencil size={15} color={colors.textSecondary} />
                </SpringPressable>
                <SpringPressable
                  onPress={async () => {
                    if (!userId) return;
                    await deleteStudyTask(userId, task.id);
                    await notifyLocalChange();
                    void syncDailyStudyReminders({ userId });
                  }}
                  className="p-2">
                  <Trash2 size={16} color={colors.textSecondary} />
                </SpringPressable>
              </Animated.View>
            );
          })}
        </Animated.View>
      ) : (
        <SurfaceCard className="items-center gap-2 p-6">
          <Clock size={24} color={colors.accent} />
          <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
            Nothing scheduled here yet
          </Text>
          <Text style={{ color: colors.textSecondary }} className="text-center font-jakarta text-xs">
            Keep it simple: tap &quot;+ Add Task&quot; to schedule your own study session.
          </Text>
        </SurfaceCard>
      )}

      {/* Notion / Calendar Bottom Sheet Modal */}
      <Modal
        visible={sheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setSheetOpen(false)}>
        <View className="flex-1 justify-end bg-black/50">
          <View
            style={{ backgroundColor: colors.card }}
            className="max-h-[88%] rounded-t-3xl p-5 pb-8">
            <View
              style={{ borderBottomColor: colors.border }}
              className="flex-row items-center justify-between border-b pb-3">
              <Text style={{ color: colors.text }} className="font-jakarta-bold text-lg">
                {editingTaskId ? 'Edit Study Session' : 'New Study Session'}
              </Text>
              <SpringPressable
                onPress={() => setSheetOpen(false)}
                style={{ backgroundColor: colors.inputBg }}
                className="h-9 w-9 items-center justify-center rounded-full">
                <X size={18} color={colors.text} />
              </SpringPressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ gap: 14, paddingTop: 14, paddingBottom: 12 }}>
              {/* Day / Date */}
              <View className="gap-1.5">
                <Text
                  style={{ color: colors.textSecondary }}
                  className="font-jakarta-semibold text-xs uppercase">
                  Day / Date
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View className="flex-row gap-2">
                    {weekDays.map((day) => {
                      const active = taskDate === day.key;
                      return (
                        <SpringPressable
                          key={day.key}
                          onPress={() => setTaskDate(day.key)}
                          style={{
                            backgroundColor: active
                              ? isDark
                                ? '#172554'
                                : '#EFF6FF'
                              : colors.inputBg,
                            borderColor: active ? colors.accent : colors.border,
                          }}
                          className="rounded-xl border px-3 py-2">
                          <Text
                            style={{ color: active ? colors.accent : colors.text }}
                            className="font-jakarta-semibold text-xs">
                            {day.label} ({day.shortDate})
                          </Text>
                        </SpringPressable>
                      );
                    })}
                  </View>
                </ScrollView>
              </View>

              {/* Start Time (Hour & Minute picker + quick chips) */}
              <View className="gap-2">
                <Text
                  style={{ color: colors.textSecondary }}
                  className="font-jakarta-semibold text-xs uppercase">
                  Start Time
                </Text>
                <View className="flex-row items-center gap-3">
                  <View
                    style={{ backgroundColor: colors.inputBg, borderColor: colors.border }}
                    className="flex-row items-center gap-2 rounded-xl border px-3 py-2">
                    <SpringPressable
                      onPress={() => adjustHour(-1)}
                      style={{ backgroundColor: colors.card, borderColor: colors.border }}
                      className="h-8 w-8 items-center justify-center rounded-lg border">
                      <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
                        -
                      </Text>
                    </SpringPressable>
                    <Text style={{ color: colors.text }} className="w-8 text-center font-jakarta-bold text-base">
                      {String(startHour).padStart(2, '0')}
                    </Text>
                    <SpringPressable
                      onPress={() => adjustHour(1)}
                      style={{ backgroundColor: colors.card, borderColor: colors.border }}
                      className="h-8 w-8 items-center justify-center rounded-lg border">
                      <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
                        +
                      </Text>
                    </SpringPressable>
                  </View>

                  <Text style={{ color: colors.textSecondary }} className="font-jakarta-bold text-lg">
                    :
                  </Text>

                  <View
                    style={{ backgroundColor: colors.inputBg, borderColor: colors.border }}
                    className="flex-row items-center gap-2 rounded-xl border px-3 py-2">
                    <SpringPressable
                      onPress={() => adjustMinute(-15)}
                      style={{ backgroundColor: colors.card, borderColor: colors.border }}
                      className="h-8 w-8 items-center justify-center rounded-lg border">
                      <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
                        -
                      </Text>
                    </SpringPressable>
                    <Text style={{ color: colors.text }} className="w-8 text-center font-jakarta-bold text-base">
                      {String(startMinute).padStart(2, '0')}
                    </Text>
                    <SpringPressable
                      onPress={() => adjustMinute(15)}
                      style={{ backgroundColor: colors.card, borderColor: colors.border }}
                      className="h-8 w-8 items-center justify-center rounded-lg border">
                      <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
                        +
                      </Text>
                    </SpringPressable>
                  </View>
                </View>

                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View className="flex-row gap-1.5">
                    {QUICK_TIMES.map((t) => {
                      const active = formattedStartTime() === t;
                      return (
                        <SpringPressable
                          key={t}
                          onPress={() => {
                            const [hh, mm] = t.split(':').map((n) => Number.parseInt(n, 10));
                            setStartHour(hh);
                            setStartMinute(mm);
                          }}
                          style={{ backgroundColor: active ? colors.accent : colors.inputBg }}
                          className="rounded-full px-3 py-1">
                          <Text
                            style={{ color: active ? '#FFFFFF' : colors.textSecondary }}
                            className="font-jakarta-semibold text-[11px]">
                            {t}
                          </Text>
                        </SpringPressable>
                      );
                    })}
                  </View>
                </ScrollView>
              </View>

              {/* Duration */}
              <View className="gap-1.5">
                <Text
                  style={{ color: colors.textSecondary }}
                  className="font-jakarta-semibold text-xs uppercase">
                  Duration (Minutes)
                </Text>
                <View className="flex-row items-center gap-2">
                  {DURATION_PRESETS.map((d) => {
                    const active = durationText === String(d);
                    return (
                      <SpringPressable
                        key={d}
                        onPress={() => setDurationText(String(d))}
                        style={{ backgroundColor: active ? colors.accent : colors.inputBg }}
                        className="rounded-xl px-3.5 py-2">
                        <Text
                          style={{ color: active ? '#FFFFFF' : colors.text }}
                          className="font-jakarta-semibold text-xs">
                          {d}m
                        </Text>
                      </SpringPressable>
                    );
                  })}
                  <TextInput
                    style={{
                      backgroundColor: colors.inputBg,
                      borderColor: colors.border,
                      color: colors.text,
                    }}
                    className="min-h-[38px] w-20 rounded-xl border px-3 text-center font-jakarta-semibold text-xs"
                    placeholder="Custom"
                    placeholderTextColor="#94A3B8"
                    keyboardType="numeric"
                    value={durationText}
                    onChangeText={setDurationText}
                  />
                </View>
              </View>

              {/* Course / Subject */}
              <View className="gap-1.5">
                <Text
                  style={{ color: colors.textSecondary }}
                  className="font-jakarta-semibold text-xs uppercase">
                  Course / Subject
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {SUBJECTS.map((s) => {
                    const active = subject === s.id;
                    return (
                      <SpringPressable
                        key={s.id}
                        onPress={() => setSubject(s.id)}
                        style={{ backgroundColor: active ? colors.accent : colors.inputBg }}
                        className="rounded-full px-3.5 py-1.5">
                        <Text
                          style={{ color: active ? '#FFFFFF' : colors.text }}
                          className="font-jakarta-semibold text-xs">
                          {s.name}
                        </Text>
                      </SpringPressable>
                    );
                  })}
                </View>
              </View>

              {/* Optional short note / topic */}
              <View className="gap-1.5">
                <Text
                  style={{ color: colors.textSecondary }}
                  className="font-jakarta-semibold text-xs uppercase">
                  Short Note / Topic (Optional)
                </Text>
                <TextInput
                  style={{
                    backgroundColor: colors.inputBg,
                    borderColor: colors.border,
                    color: colors.text,
                  }}
                  className="min-h-[46px] rounded-xl border px-3.5 font-jakarta text-sm"
                  placeholder="e.g., Chapter 2 review"
                  placeholderTextColor="#94A3B8"
                  value={noteTitle}
                  onChangeText={setNoteTitle}
                />
              </View>

              {formNotice ? (
                <Text className="font-jakarta-medium text-xs text-red-500">{formNotice}</Text>
              ) : null}

              <SpringPressable
                onPress={() => void handleSaveTask()}
                style={{ backgroundColor: colors.accent }}
                className="min-h-[48px] items-center justify-center rounded-xl">
                <Text className="font-jakarta-bold text-sm text-white">
                  {editingTaskId ? 'Save Changes' : 'Add to Schedule'}
                </Text>
              </SpringPressable>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

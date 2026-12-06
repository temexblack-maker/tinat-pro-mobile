import { useLocalSearchParams } from 'expo-router';
import {
  ArrowLeft,
  BookmarkCheck,
  BookmarkPlus,
  BookOpen,
  ChevronRight,
  Clock,
  HelpCircle,
  Search,
  Video,
} from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { PracticeTab } from '@/components/learn/PracticeTab';
import { VideosTab } from '@/components/learn/VideosTab';
import {
  AnimatedProgressBar,
  AnimatedSection,
  CircularProgressRing,
  SpringPressable,
  SurfaceCard,
} from '@/components/ui/AnimatedPrimitives';
import {
  formatGradeLabel,
  formatSubjectLabel,
  getSubjectMeta,
  normalizeGradeValue,
  SUBJECTS,
} from '@/constants/curriculum';
import { CARD_SHADOW } from '@/constants/theme';
import { saveContinueStudying } from '@/lib/continue-studying';
import {
  getSubjectProgressMap,
  listMaterials,
  type LocalMaterial,
  type SubjectProgress,
  toggleMaterialDownloaded,
} from '@/lib/student-repo';
import { useApp } from '@/providers/AppProvider';

type LearnSegment = 'subjects' | 'videos' | 'practice' | 'offline';

function estimateReadMinutes(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(2, Math.round(words / 120));
}

export default function LearnScreen() {
  const params = useLocalSearchParams<{
    tab?: string;
    subject?: string;
    grade?: string;
    resumeIndex?: string;
    itemId?: string;
  }>();
  const { session, profile, dataVersion } = useApp();
  const userId = session?.user?.id;
  const defaultGrade = normalizeGradeValue(profile?.grade) ?? 'exam_prep';
  const userPickedGradeRef = useRef(false);

  const [segment, setSegment] = useState<LearnSegment>('subjects');
  const [selectedGrade, setSelectedGrade] = useState<string>(defaultGrade);
  const [selectedSubject, setSelectedSubject] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [materials, setMaterials] = useState<LocalMaterial[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [progressMap, setProgressMap] = useState<Record<string, SubjectProgress>>({});

  useEffect(() => {
    if (!params.grade && !userPickedGradeRef.current) {
      setSelectedGrade(normalizeGradeValue(profile?.grade) ?? 'exam_prep');
    }
  }, [params.grade, profile?.grade]);

  useEffect(() => {
    if (
      params.tab === 'subjects' ||
      params.tab === 'videos' ||
      params.tab === 'practice' ||
      params.tab === 'offline'
    ) {
      setSegment(params.tab);
    }
    if (params.subject) setSelectedSubject(params.subject);
    if (params.grade) {
      const normalized = normalizeGradeValue(params.grade);
      if (normalized) {
        userPickedGradeRef.current = true;
        setSelectedGrade(normalized);
      }
    }
    if (params.itemId) setExpandedId(params.itemId);
  }, [params.tab, params.subject, params.grade, params.itemId]);

  const loadMaterialsAndProgress = useCallback(async () => {
    const [rows, pMap] = await Promise.all([
      listMaterials({
        subject: selectedSubject,
        grade: selectedGrade,
        onlyDownloaded: segment === 'offline',
      }),
      userId ? getSubjectProgressMap(userId) : Promise.resolve({}),
    ]);
    setMaterials(rows);
    setProgressMap(pMap);
  }, [selectedSubject, selectedGrade, segment, userId]);

  useEffect(() => {
    void loadMaterialsAndProgress();
  }, [loadMaterialsAndProgress, dataVersion]);

  const filteredSubjects = SUBJECTS.filter(
    (s) =>
      s.name.toLowerCase().includes(query.trim().toLowerCase()) ||
      s.amharic.includes(query.trim())
  );

  async function handleToggleOffline(item: LocalMaterial) {
    await toggleMaterialDownloaded(item.id, !item.is_downloaded);
    await loadMaterialsAndProgress();
  }

  async function handleOpenLesson(item: LocalMaterial) {
    const nextOpen = expandedId === item.id ? null : item.id;
    setExpandedId(nextOpen);
    if (nextOpen && userId) {
      await saveContinueStudying(userId, {
        kind: 'lesson',
        subject: item.subject,
        grade: item.grade,
        title: item.title,
        itemId: item.id,
        currentIndex: 0,
        totalItems: 1,
        progressPercent: 100,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  const parsedResumeIndex = params.resumeIndex ? Number.parseInt(params.resumeIndex, 10) : undefined;

  return (
    <ScrollView
      className="flex-1 bg-[#F4F6FB]"
      contentContainerStyle={{ padding: 16, paddingBottom: 36 }}>
      <AnimatedSection index={0}>
        <Text className="font-jakarta-bold text-2xl text-[#0F1E36]">Subjects &amp; Practice</Text>
        <Text className="mt-1 font-jakarta text-sm text-slate-500">
          Grades 9–12 &amp; EUEE lessons, video tutorials, quizzes &amp; Pocket Library.
        </Text>
      </AnimatedSection>

      <AnimatedSection index={1} className="mt-4 gap-3">
        {/* 2x2 Category Grid */}
        <View className="gap-2.5">
          <View className="flex-row gap-2.5">
            {(
              [
                ['subjects', 'Subjects', BookOpen, '#2563EB'],
                ['videos', 'Videos', Video, '#4F46E5'],
              ] as const
            ).map(([key, label, Icon, accent]) => {
              const active = segment === key;
              return (
                <SpringPressable
                  key={key}
                  containerClassName="flex-1"
                  onPress={() => setSegment(key)}
                  style={[{ minHeight: 54 }, active ? CARD_SHADOW : undefined]}
                  className={`flex-row items-center justify-center gap-2 rounded-2xl border px-3 py-3 ${
                    active
                      ? 'border-[#0F1E36] bg-[#0F1E36]'
                      : 'border-slate-200 bg-white'
                  }`}>
                  <Icon size={18} color={active ? '#FFFFFF' : accent} />
                  <Text
                    className={`font-jakarta-bold text-sm ${
                      active ? 'text-white' : 'text-[#0F1E36]'
                    }`}>
                    {label}
                  </Text>
                </SpringPressable>
              );
            })}
          </View>

          <View className="flex-row gap-2.5">
            {(
              [
                ['practice', 'Quizzes', HelpCircle, '#059669'],
                ['offline', 'Library', BookmarkCheck, '#D97706'],
              ] as const
            ).map(([key, label, Icon, accent]) => {
              const active = segment === key;
              return (
                <SpringPressable
                  key={key}
                  containerClassName="flex-1"
                  onPress={() => setSegment(key)}
                  style={[{ minHeight: 54 }, active ? CARD_SHADOW : undefined]}
                  className={`flex-row items-center justify-center gap-2 rounded-2xl border px-3 py-3 ${
                    active
                      ? 'border-[#0F1E36] bg-[#0F1E36]'
                      : 'border-slate-200 bg-white'
                  }`}>
                  <Icon size={18} color={active ? '#FFFFFF' : accent} />
                  <Text
                    className={`font-jakarta-bold text-sm ${
                      active ? 'text-white' : 'text-[#0F1E36]'
                    }`}>
                    {label}
                  </Text>
                </SpringPressable>
              );
            })}
          </View>
        </View>

        {/* 2-Row Grade Grid */}
        <View className="gap-2">
          <View className="flex-row gap-2">
            {(
              [
                { id: '9', label: 'Grade 9' },
                { id: '10', label: 'Grade 10' },
                { id: '11', label: 'Grade 11' },
              ] as const
            ).map((g) => {
              const active = selectedGrade === g.id;
              return (
                <SpringPressable
                  key={g.id}
                  containerClassName="flex-1"
                  onPress={() => {
                    userPickedGradeRef.current = true;
                    setSelectedGrade(g.id);
                  }}
                  className={`items-center justify-center rounded-xl py-2.5 ${
                    active ? 'bg-[#2563EB]' : 'border border-slate-200 bg-white'
                  }`}>
                  <Text
                    className={`font-jakarta-semibold text-xs ${
                      active ? 'text-white' : 'text-slate-700'
                    }`}>
                    {g.label}
                  </Text>
                </SpringPressable>
              );
            })}
          </View>

          <View className="flex-row gap-2">
            {(
              [
                { id: '12', label: 'Grade 12' },
                { id: 'exam_prep', label: 'EUEE' },
              ] as const
            ).map((g) => {
              const active = selectedGrade === g.id;
              return (
                <SpringPressable
                  key={g.id}
                  containerClassName="flex-1"
                  onPress={() => {
                    userPickedGradeRef.current = true;
                    setSelectedGrade(g.id);
                  }}
                  className={`items-center justify-center rounded-xl py-2.5 ${
                    active ? 'bg-[#2563EB]' : 'border border-slate-200 bg-white'
                  }`}>
                  <Text
                    className={`font-jakarta-semibold text-xs ${
                      active ? 'text-white' : 'text-slate-700'
                    }`}>
                    {g.label}
                  </Text>
                </SpringPressable>
              );
            })}
          </View>
        </View>
      </AnimatedSection>

      {segment === 'videos' || segment === 'practice' ? (
        <View className="mt-4 gap-3">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingRight: 24 }}>
            <View className="flex-row gap-2">
              <SpringPressable
                onPress={() => setSelectedSubject('all')}
                className={`rounded-full px-3.5 py-1.5 ${
                  selectedSubject === 'all' ? 'bg-[#2563EB]' : 'border border-slate-200 bg-white'
                }`}>
                <Text
                  className={`font-jakarta-semibold text-xs ${
                    selectedSubject === 'all' ? 'text-white' : 'text-slate-700'
                  }`}>
                  All Subjects
                </Text>
              </SpringPressable>
              {SUBJECTS.map((s) => (
                <SpringPressable
                  key={s.id}
                  onPress={() => setSelectedSubject(s.id)}
                  className={`rounded-full px-3.5 py-1.5 ${
                    selectedSubject === s.id ? 'bg-[#2563EB]' : 'border border-slate-200 bg-white'
                  }`}>
                  <Text
                    className={`font-jakarta-semibold text-xs ${
                      selectedSubject === s.id ? 'text-white' : 'text-slate-700'
                    }`}>
                    {s.name}
                  </Text>
                </SpringPressable>
              ))}
            </View>
          </ScrollView>

          {segment === 'videos' ? (
            <VideosTab subject={selectedSubject} grade={selectedGrade} />
          ) : (
            <PracticeTab
              subject={selectedSubject}
              grade={selectedGrade}
              resumeIndex={Number.isFinite(parsedResumeIndex) ? parsedResumeIndex : undefined}
            />
          )}
        </View>
      ) : segment === 'offline' ? (
        <View className="mt-4 gap-3">
          {materials.length > 0 ? (
            materials.map((item, idx) => {
              const subjMeta = getSubjectMeta(item.subject);
              const isOpen = expandedId === item.id;
              const readMin = estimateReadMinutes(item.body);
              return (
                <AnimatedSection key={item.id} index={idx}>
                  <SurfaceCard className="p-4">
                    <View className="flex-row items-start justify-between gap-2">
                      <View className="flex-1">
                        <View className="flex-row flex-wrap items-center gap-2">
                          <View
                            style={{ backgroundColor: subjMeta?.badgeBg ?? '#DBEAFE' }}
                            className="rounded-full px-2.5 py-0.5">
                            <Text
                              style={{ color: subjMeta?.accent ?? '#2563EB' }}
                              className="font-jakarta-bold text-[10px] uppercase">
                              {formatSubjectLabel(item.subject)} · {formatGradeLabel(item.grade)}
                            </Text>
                          </View>
                          <View className="flex-row items-center gap-1">
                            <Clock size={11} color="#64748B" />
                            <Text className="font-jakarta-medium text-[11px] text-slate-500">
                              {readMin} min read
                            </Text>
                          </View>
                        </View>
                        <Text className="mt-2 font-jakarta-bold text-base text-[#0F1E36]">
                          {item.title}
                        </Text>
                      </View>
                      <SpringPressable
                        onPress={() => void handleToggleOffline(item)}
                        className="rounded-xl bg-emerald-50 p-2">
                        <BookmarkCheck size={18} color="#16A34A" />
                      </SpringPressable>
                    </View>
                    <Text
                      numberOfLines={isOpen ? undefined : 3}
                      className="mt-2 font-jakarta text-xs leading-5 text-slate-600">
                      {item.body}
                    </Text>
                    <SpringPressable
                      onPress={() => void handleOpenLesson(item)}
                      className="mt-3 flex-row items-center gap-1 self-start rounded-lg bg-[#F4F6FB] px-3 py-1.5">
                      <Text className="font-jakarta-semibold text-xs text-[#2563EB]">
                        {isOpen ? 'Collapse Summary' : 'Read Summary ›'}
                      </Text>
                    </SpringPressable>
                  </SurfaceCard>
                </AnimatedSection>
              );
            })
          ) : (
            <SurfaceCard className="p-5">
              <Text className="font-jakarta-bold text-sm text-[#0F1E36]">
                Your pocket library is empty
              </Text>
              <Text className="mt-1 font-jakarta text-xs text-slate-500">
                Open any subject lesson and tap &quot;Save offline&quot; to keep it ready without internet.
              </Text>
            </SurfaceCard>
          )}
        </View>
      ) : selectedSubject !== 'all' ? (
        <View className="mt-4 gap-3">
          <SpringPressable
            onPress={() => setSelectedSubject('all')}
            className="flex-row items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-3.5 py-2"
            style={CARD_SHADOW}>
            <ArrowLeft size={16} color="#0F1E36" />
            <Text className="font-jakarta-semibold text-xs text-[#0F1E36]">All 9 Subjects</Text>
          </SpringPressable>

          {materials.length > 0 ? (
            materials.map((item, idx) => {
              const isOpen = expandedId === item.id;
              const subjMeta = getSubjectMeta(item.subject);
              const readMin = estimateReadMinutes(item.body);
              return (
                <AnimatedSection key={item.id} index={idx}>
                  <SurfaceCard className="p-4">
                    <SpringPressable onPress={() => void handleOpenLesson(item)}>
                      <View className="flex-row flex-wrap items-center gap-2">
                        <View
                          style={{ backgroundColor: subjMeta?.badgeBg ?? '#DBEAFE' }}
                          className="rounded-full px-2.5 py-0.5">
                          <Text
                            style={{ color: subjMeta?.accent ?? '#2563EB' }}
                            className="font-jakarta-bold text-[10px] uppercase">
                            {formatGradeLabel(item.grade)} · {item.topic}
                          </Text>
                        </View>
                        <View className="flex-row items-center gap-1">
                          <Clock size={11} color="#64748B" />
                          <Text className="font-jakarta-medium text-[11px] text-slate-500">
                            {readMin} min read
                          </Text>
                        </View>
                      </View>
                      <Text className="mt-2 font-jakarta-bold text-base text-[#0F1E36]">
                        {item.title}
                      </Text>
                      <Text
                        numberOfLines={isOpen ? undefined : 3}
                        className="mt-2 font-jakarta text-xs leading-5 text-slate-600">
                        {item.body}
                      </Text>
                      <Text className="mt-2 font-jakarta-semibold text-xs text-[#2563EB]">
                        {isOpen ? 'Hide Summary' : 'Read Summary ›'}
                      </Text>
                    </SpringPressable>

                    <View className="mt-3 flex-row items-center justify-between border-t border-slate-100 pt-3">
                      <SpringPressable
                        onPress={() => void handleToggleOffline(item)}
                        className="flex-row items-center gap-1.5 rounded-xl bg-[#F4F6FB] px-3 py-1.5">
                        {item.is_downloaded ? (
                          <>
                            <BookmarkCheck size={15} color="#16A34A" />
                            <Text className="font-jakarta-semibold text-xs text-green-700">
                              Saved offline
                            </Text>
                          </>
                        ) : (
                          <>
                            <BookmarkPlus size={15} color="#0F1E36" />
                            <Text className="font-jakarta-semibold text-xs text-[#0F1E36]">
                              Save offline
                            </Text>
                          </>
                        )}
                      </SpringPressable>

                      <View className="flex-row gap-2">
                        <SpringPressable
                          onPress={() => setSegment('videos')}
                          className="rounded-xl bg-[#F4F6FB] px-3 py-1.5">
                          <Text className="font-jakarta-semibold text-xs text-[#0F1E36]">
                            Videos
                          </Text>
                        </SpringPressable>
                        <SpringPressable
                          onPress={() => setSegment('practice')}
                          className="rounded-xl bg-blue-50 px-3 py-1.5">
                          <Text className="font-jakarta-semibold text-xs text-[#2563EB]">
                            Quiz →
                          </Text>
                        </SpringPressable>
                      </View>
                    </View>
                  </SurfaceCard>
                </AnimatedSection>
              );
            })
          ) : (
            <SurfaceCard className="p-5">
              <Text className="font-jakarta text-sm text-slate-500">
                No lessons cached for this subject/grade filter yet.
              </Text>
            </SurfaceCard>
          )}
        </View>
      ) : (
        <View className="mt-4 gap-3">
          <SurfaceCard className="flex-row items-center px-3.5">
            <Search size={18} color="#64748B" />
            <TextInput
              className="ml-2 min-h-[46px] flex-1 font-jakarta text-sm text-slate-900"
              placeholder="Search subject..."
              placeholderTextColor="#94A3B8"
              value={query}
              onChangeText={setQuery}
            />
          </SurfaceCard>

          {filteredSubjects.map((subject, idx) => {
            const prog = progressMap[subject.id] ?? { attempted: 0, total: 0, percent: 0 };
            const isEmptySubject = prog.total === 0;
            return (
              <AnimatedSection key={subject.id} index={Math.min(idx, 6)}>
                <SpringPressable
                  onPress={() => setSelectedSubject(subject.id)}
                  className="rounded-[18px] border border-slate-200 bg-white p-4"
                  style={CARD_SHADOW}>
                  <View className="flex-row items-center justify-between gap-3">
                    <View className="flex-1 flex-row items-center gap-3">
                      <View
                        style={{ backgroundColor: subject.badgeBg }}
                        className="h-11 w-11 items-center justify-center rounded-xl">
                        <Text
                          style={{ color: subject.accent }}
                          className="font-jakarta-bold text-base">
                          {subject.name.slice(0, 2).toUpperCase()}
                        </Text>
                      </View>
                      <View className="flex-1">
                        <Text className="font-jakarta-bold text-base text-[#0F1E36]">
                          {subject.name}
                        </Text>
                        <Text className="font-jakarta text-xs text-slate-500">
                          {subject.amharic}
                        </Text>
                      </View>
                    </View>

                    <View className="flex-row items-center gap-2">
                      {isEmptySubject ? (
                        <View className="rounded-full bg-slate-100 px-2.5 py-1">
                          <Text className="font-jakarta-semibold text-[11px] text-slate-500">
                            Coming Soon
                          </Text>
                        </View>
                      ) : (
                        <CircularProgressRing
                          size={44}
                          strokeWidth={4.5}
                          progress={prog.percent / 100}
                          color={subject.accent}
                          trackColor="#E2E8F0">
                          <Text
                            style={{ color: subject.accent }}
                            className="font-jakarta-bold text-[10px]">
                            {prog.percent}%
                          </Text>
                        </CircularProgressRing>
                      )}
                      <ChevronRight size={18} color="#94A3B8" />
                    </View>
                  </View>

                  <Text className="mt-2.5 font-jakarta text-xs text-slate-600">
                    {subject.description}
                  </Text>

                  {!isEmptySubject ? (
                    <View className="mt-2.5 flex-row items-center gap-2">
                      <View className="flex-1">
                        <AnimatedProgressBar
                          percent={prog.percent}
                          color={subject.accent}
                          height={5}
                        />
                      </View>
                      <Text className="font-jakarta-medium text-[11px] text-slate-400">
                        {prog.attempted}/{prog.total}
                      </Text>
                    </View>
                  ) : null}
                </SpringPressable>
              </AnimatedSection>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
}

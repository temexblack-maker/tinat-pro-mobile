import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import {
  ArrowLeft,
  BookmarkCheck,
  BookmarkPlus,
  BookOpen,
  ChevronRight,
  Clock,
  Crown,
  Download,
  ExternalLink,
  FileText,
  HelpCircle,
  Lock,
  Search,
  Video,
} from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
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
import { isProTier } from '@/lib/app-settings';
import { saveContinueStudying } from '@/lib/continue-studying';
import {
  getSubjectProgressMap,
  listMaterials,
  type LocalMaterial,
  type SubjectProgress,
  toggleMaterialDownloaded,
} from '@/lib/student-repo';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';
import type { StudyMaterial } from '@/types/database';

type LearnSegment = 'subjects' | 'videos' | 'practice' | 'offline';

const OFFLINE_MATERIALS_KEY = '@tinat_offline_materials';

interface OfflineMaterialEntry {
  material: StudyMaterial;
  localUri: string;
  downloadedAt: string;
}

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
  const router = useRouter();
  const { session, profile, appSettings, isOnline, dataVersion } = useApp();
  const userId = session?.user?.id;
  const proActive = isProTier(profile?.tier);
  const defaultGrade = normalizeGradeValue(profile?.grade) ?? 'exam_prep';
  const userPickedGradeRef = useRef(false);

  const [segment, setSegment] = useState<LearnSegment>('subjects');
  const [selectedGrade, setSelectedGrade] = useState<string>(defaultGrade);
  const [selectedSubject, setSelectedSubject] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [materials, setMaterials] = useState<LocalMaterial[]>([]);
  const [studyFiles, setStudyFiles] = useState<StudyMaterial[]>([]);
  const [offlineFilesMap, setOfflineFilesMap] = useState<Record<string, OfflineMaterialEntry>>({});
  const [filesLoading, setFilesLoading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [fileError, setFileError] = useState('');
  const [lockedFilePrompt, setLockedFilePrompt] = useState(false);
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

  const loadOfflineFilesRegistry = useCallback(async (): Promise<
    Record<string, OfflineMaterialEntry>
  > => {
    try {
      const raw = await AsyncStorage.getItem(OFFLINE_MATERIALS_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as Record<string, OfflineMaterialEntry>;
      const valid: Record<string, OfflineMaterialEntry> = {};
      let pruned = false;
      for (const [id, entry] of Object.entries(parsed)) {
        try {
          if (entry?.localUri && new File(entry.localUri).exists) {
            valid[id] = entry;
          } else {
            pruned = true;
          }
        } catch {
          pruned = true;
        }
      }
      if (pruned) {
        await AsyncStorage.setItem(OFFLINE_MATERIALS_KEY, JSON.stringify(valid));
      }
      return valid;
    } catch {
      return {};
    }
  }, []);

  const loadStudyFiles = useCallback(async () => {
    const offlineMap = await loadOfflineFilesRegistry();
    setOfflineFilesMap(offlineMap);

    const offlineMatching = Object.values(offlineMap)
      .map((entry) => entry.material)
      .filter(
        (m) =>
          m.grade === selectedGrade &&
          (selectedSubject === 'all' || m.subject === selectedSubject)
      );

    if (!isOnline || !isSupabaseConfigured) {
      setStudyFiles(offlineMatching);
      return;
    }

    setFilesLoading(true);
    try {
      let q = supabase
        .from('study_materials')
        .select('*')
        .eq('grade', selectedGrade)
        .is('deleted_at', null)
        .order('created_at', { ascending: false });

      if (selectedSubject !== 'all') {
        q = q.eq('subject', selectedSubject);
      }

      let { data, error } = await q.limit(60);
      if (error && error.message.toLowerCase().includes('deleted_at')) {
        let fallbackQ = supabase
          .from('study_materials')
          .select('*')
          .eq('grade', selectedGrade)
          .order('created_at', { ascending: false });
        if (selectedSubject !== 'all') {
          fallbackQ = fallbackQ.eq('subject', selectedSubject);
        }
        const retry = await fallbackQ.limit(60);
        data = retry.data;
        error = retry.error;
      }

      const remoteList = (!error && data ? (data as StudyMaterial[]) : []);
      const seen = new Set(remoteList.map((r) => r.id));
      const merged = [...remoteList];
      for (const off of offlineMatching) {
        if (!seen.has(off.id)) {
          merged.push(off);
        }
      }
      setStudyFiles(merged);
    } finally {
      setFilesLoading(false);
    }
  }, [isOnline, loadOfflineFilesRegistry, selectedGrade, selectedSubject]);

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
    void loadStudyFiles();
  }, [loadMaterialsAndProgress, loadStudyFiles, dataVersion]);

  async function openLocalStudyFile(localUri: string, item: StudyMaterial) {
    const canShare = await Sharing.isAvailableAsync();
    if (!canShare) {
      setFileError('File sharing/viewing is not available on this device.');
      return;
    }
    const isTxt = localUri.toLowerCase().endsWith('.txt');
    await Sharing.shareAsync(localUri, {
      mimeType: isTxt ? 'text/plain' : 'application/pdf',
      dialogTitle: item.title,
    });
  }

  async function handleDownloadOrOpenMaterial(item: StudyMaterial) {
    setFileError('');
    if (item.is_pro && !proActive) {
      setLockedFilePrompt(true);
      return;
    }
    setLockedFilePrompt(false);

    const existing = offlineFilesMap[item.id];
    if (existing?.localUri) {
      try {
        if (new File(existing.localUri).exists) {
          await openLocalStudyFile(existing.localUri, item);
          return;
        }
      } catch {
        // Re-download if local check failed
      }
    }

    if (!isOnline || !isSupabaseConfigured) {
      setFileError('Connect to the internet once to download this file for offline use.');
      return;
    }

    setDownloadingId(item.id);
    try {
      let downloadUrl = '';
      const { data: signedData } = await supabase.storage
        .from('study-materials')
        .createSignedUrl(item.storage_path, 3600);

      if (signedData?.signedUrl) {
        downloadUrl = signedData.signedUrl;
      } else {
        const { data: pubData } = supabase.storage
          .from('study-materials')
          .getPublicUrl(item.storage_path);
        downloadUrl = pubData.publicUrl;
      }

      if (!downloadUrl) {
        throw new Error('Unable to resolve download URL for this file.');
      }

      const dir = new Directory(Paths.document, 'study_materials');
      dir.create({ intermediates: true, idempotent: true });

      const rawName = item.storage_path.split('/').pop() || `${item.id}.pdf`;
      const safeFileName = `${item.id}_${rawName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const destination = new File(dir, safeFileName);
      const downloaded = await File.downloadFileAsync(downloadUrl, destination, {
        idempotent: true,
      });

      const entry: OfflineMaterialEntry = {
        material: item,
        localUri: downloaded.uri,
        downloadedAt: new Date().toISOString(),
      };
      const nextMap = { ...offlineFilesMap, [item.id]: entry };
      setOfflineFilesMap(nextMap);
      await AsyncStorage.setItem(OFFLINE_MATERIALS_KEY, JSON.stringify(nextMap));

      await openLocalStudyFile(downloaded.uri, item);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Unable to download study file.');
    } finally {
      setDownloadingId(null);
    }
  }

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

          {lockedFilePrompt ? (
            <View
              className="rounded-[18px] border border-amber-300 bg-[#0F1E36] p-4"
              style={CARD_SHADOW}>
              <View className="flex-row items-center gap-2">
                <Crown size={18} color="#D9A441" />
                <Text className="flex-1 font-jakarta-bold text-sm text-[#D9A441]">
                  Upgrade to Pro for {appSettings.proPriceEtb} ETB to download Pro files
                </Text>
              </View>
              <Text className="mt-1 font-jakarta text-xs text-slate-200">
                Unlock Pro past exams, formula sheets, and offline PDF downloads.
              </Text>
              <SpringPressable
                onPress={() => router.push('/(student)/billing')}
                className="mt-3 min-h-[42px] items-center justify-center rounded-xl bg-[#D9A441]">
                <Text className="font-jakarta-bold text-xs text-[#0F1E36]">Upgrade to Pro</Text>
              </SpringPressable>
            </View>
          ) : null}

          {fileError ? (
            <View className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3">
              <Text className="font-jakarta-medium text-xs text-red-700">{fileError}</Text>
            </View>
          ) : null}

          {filesLoading ? (
            <SurfaceCard className="items-center p-5">
              <ActivityIndicator color="#2563EB" />
            </SurfaceCard>
          ) : null}

          {studyFiles.length > 0 ? (
            studyFiles.map((fileItem, idx) => {
              const subjMeta = getSubjectMeta(fileItem.subject);
              const isSavedLocally = Boolean(offlineFilesMap[fileItem.id]?.localUri);
              const isBusy = downloadingId === fileItem.id;
              const isLocked = fileItem.is_pro && !proActive;
              return (
                <AnimatedSection key={fileItem.id} index={Math.min(idx, 6)}>
                  <SurfaceCard className="p-4">
                    <View className="flex-row items-start justify-between gap-3">
                      <View className="flex-1">
                        <View className="flex-row flex-wrap items-center gap-1.5">
                          <View
                            style={{ backgroundColor: subjMeta?.badgeBg ?? '#DBEAFE' }}
                            className="rounded-full px-2.5 py-0.5">
                            <Text
                              style={{ color: subjMeta?.accent ?? '#2563EB' }}
                              className="font-jakarta-bold text-[10px] uppercase">
                              {formatSubjectLabel(fileItem.subject)} ·{' '}
                              {formatGradeLabel(fileItem.grade)}
                            </Text>
                          </View>
                          <View className="rounded-full bg-slate-100 px-2.5 py-0.5">
                            <Text className="font-jakarta-semibold text-[10px] text-slate-600">
                              {fileItem.category}
                              {fileItem.exam_year ? ` · ${fileItem.exam_year}` : ''}
                            </Text>
                          </View>
                          {fileItem.is_pro ? (
                            <View className="rounded-full bg-amber-100 px-2 py-0.5">
                              <Text className="font-jakarta-bold text-[10px] text-amber-800">
                                PRO
                              </Text>
                            </View>
                          ) : null}
                        </View>

                        <View className="mt-2 flex-row items-center gap-2">
                          <FileText size={16} color={subjMeta?.accent ?? '#2563EB'} />
                          <Text className="flex-1 font-jakarta-bold text-sm text-[#0F1E36]">
                            {fileItem.title}
                          </Text>
                        </View>
                      </View>
                    </View>

                    <SpringPressable
                      onPress={() => void handleDownloadOrOpenMaterial(fileItem)}
                      disabled={isBusy}
                      className={`mt-3 min-h-[42px] flex-row items-center justify-center gap-2 rounded-xl ${
                        isLocked
                          ? 'bg-amber-100'
                          : isSavedLocally
                            ? 'bg-emerald-600'
                            : 'bg-[#2563EB]'
                      }`}>
                      {isBusy ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : isLocked ? (
                        <>
                          <Lock size={15} color="#92400E" />
                          <Text className="font-jakarta-bold text-xs text-amber-900">
                            Unlock with Pro
                          </Text>
                        </>
                      ) : isSavedLocally ? (
                        <>
                          <ExternalLink size={15} color="#FFFFFF" />
                          <Text className="font-jakarta-bold text-xs text-white">
                            Open Offline
                          </Text>
                        </>
                      ) : (
                        <>
                          <Download size={15} color="#FFFFFF" />
                          <Text className="font-jakarta-bold text-xs text-white">
                            Download / Open
                          </Text>
                        </>
                      )}
                    </SpringPressable>
                  </SurfaceCard>
                </AnimatedSection>
              );
            })
          ) : null}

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
          ) : studyFiles.length === 0 && !filesLoading ? (
            <SurfaceCard className="p-5">
              <Text className="font-jakarta-bold text-sm text-[#0F1E36]">
                Your pocket library is empty
              </Text>
              <Text className="mt-1 font-jakarta text-xs text-slate-500">
                Download study PDFs above or open any subject lesson and tap &quot;Save offline&quot;.
              </Text>
            </SurfaceCard>
          ) : null}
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

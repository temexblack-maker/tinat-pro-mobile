import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import {
  ArrowLeft,
  BookmarkCheck,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileText,
  FunctionSquare,
  GraduationCap,
  HelpCircle,
  Lock,
  Video,
  X,
} from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, Text, View } from 'react-native';
import { PracticeTab } from '@/components/learn/PracticeTab';
import { VideosTab } from '@/components/learn/VideosTab';
import {
  AnimatedSection,
  SpringPressable,
  SurfaceCard,
} from '@/components/ui/AnimatedPrimitives';
import { ProUnlockModal } from '@/components/ui/ProUnlockModal';
import {
  formatGradeLabel,
  formatSubjectLabel,
  getSubjectMeta,
  GRADES,
  normalizeGradeValue,
  SUBJECTS,
} from '@/constants/curriculum';
import { OFFLINE_FORMULAS, type FormulaSubjectId } from '@/constants/formulas';
import { CARD_SHADOW } from '@/constants/theme';
import { isProfilePro } from '@/lib/app-settings';
import { triggerReferralQualification } from '@/lib/referrals';
import {
  listMaterials,
  type LocalMaterial,
  toggleMaterialDownloaded,
} from '@/lib/student-repo';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';
import { useAppTheme } from '@/providers/ThemeProvider';
import type { StudyMaterial } from '@/types/database';

type LearnView = 'home' | 'library' | 'videos' | 'quizzes' | 'euee';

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
  const router = useRouter();
  const { colors, isDark } = useAppTheme();
  const params = useLocalSearchParams<{
    tab?: string;
    subtab?: string;
    subject?: string;
    grade?: string;
    resumeIndex?: string;
  }>();
  const { session, profile, isOnline, dataVersion } = useApp();
  const proActive = isProfilePro(profile);
  const defaultGrade = normalizeGradeValue(profile?.grade) ?? '12';
  const userPickedGradeRef = useRef(false);

  const [activeView, setActiveView] = useState<LearnView>('home');
  const [libraryGrade, setLibraryGrade] = useState<string>(defaultGrade);
  const [videoGrade, setVideoGrade] = useState<string>(defaultGrade);
  const [gradeMenuOpen, setGradeMenuOpen] = useState(false);
  const [formulaModalOpen, setFormulaModalOpen] = useState(false);
  const [formulaSubject, setFormulaSubject] = useState<FormulaSubjectId>('mathematics');
  const [unlockReason, setUnlockReason] = useState<string | null>(null);

  // Videos sub-view: subject list -> subject videos
  const [selectedVideoSubject, setSelectedVideoSubject] = useState<string | null>(null);

  // Library offline downloads & cached summaries
  const [savedLessons, setSavedLessons] = useState<LocalMaterial[]>([]);
  const [studyFiles, setStudyFiles] = useState<StudyMaterial[]>([]);
  const [offlineFilesMap, setOfflineFilesMap] = useState<Record<string, OfflineMaterialEntry>>({});
  const [filesLoading, setFilesLoading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [fileError, setFileError] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    if (!params.grade && !userPickedGradeRef.current) {
      const next = normalizeGradeValue(profile?.grade) ?? '12';
      setLibraryGrade(next);
      setVideoGrade(next);
    }
  }, [params.grade, profile?.grade]);

  useEffect(() => {
    if (params.tab === 'offline' || params.tab === 'library') {
      setActiveView('library');
    } else if (params.tab === 'videos') {
      setActiveView('videos');
      if (params.subject && params.subject !== 'all') {
        setSelectedVideoSubject(params.subject);
      }
    } else if (params.tab === 'practice' || params.tab === 'quizzes') {
      setActiveView('quizzes');
    } else if (params.tab === 'euee') {
      setActiveView('euee');
    }
    if (params.grade) {
      const normalized = normalizeGradeValue(params.grade);
      if (normalized) {
        userPickedGradeRef.current = true;
        setLibraryGrade(normalized);
      }
    }
  }, [params.tab, params.subject, params.grade]);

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

  const loadLibraryData = useCallback(async () => {
    // Filter cached items synchronously first so previous grade's books never linger
    setStudyFiles((prev) => prev.filter((m) => m.grade === libraryGrade));
    setSavedLessons((prev) => prev.filter((m) => m.grade === libraryGrade));

    const [offlineMap, localSummaries] = await Promise.all([
      loadOfflineFilesRegistry(),
      listMaterials({ grade: libraryGrade, onlyDownloaded: true }),
    ]);
    setOfflineFilesMap(offlineMap);
    setSavedLessons(localSummaries);

    const offlineMatching = Object.values(offlineMap)
      .map((entry) => entry.material)
      .filter((m) => m.grade === libraryGrade);

    setStudyFiles(offlineMatching);
    if (!isOnline || !isSupabaseConfigured) {
      return;
    }

    setFilesLoading(true);
    try {
      let { data, error } = await supabase
        .from('study_materials')
        .select('*')
        .eq('grade', libraryGrade)
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(60);

      if (error && error.message.toLowerCase().includes('deleted_at')) {
        const retry = await supabase
          .from('study_materials')
          .select('*')
          .eq('grade', libraryGrade)
          .order('created_at', { ascending: false })
          .limit(60);
        data = retry.data;
        error = retry.error;
      }

      const remoteList = !error && data ? (data as StudyMaterial[]) : [];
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
  }, [isOnline, libraryGrade, loadOfflineFilesRegistry]);

  useEffect(() => {
    if (activeView === 'library') {
      void loadLibraryData();
    }
  }, [activeView, loadLibraryData, dataVersion]);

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
      setUnlockReason(`"${item.title}" is a Tinat Pro resource. Free users have access to Unit 1 & sample study materials.`);
      return;
    }

    const existing = offlineFilesMap[item.id];
    if (existing?.localUri) {
      try {
        if (new File(existing.localUri).exists) {
          void triggerReferralQualification(session?.user?.id);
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

      void triggerReferralQualification(session?.user?.id);
      await openLocalStudyFile(downloaded.uri, item);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Unable to download study file.');
    } finally {
      setDownloadingId(null);
    }
  }

  async function handleToggleOfflineSummary(item: LocalMaterial) {
    await toggleMaterialDownloaded(item.id, !item.is_downloaded);
    await loadLibraryData();
  }

  const parsedResumeIndex = params.resumeIndex ? Number.parseInt(params.resumeIndex, 10) : undefined;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: 16, paddingBottom: 36 }}
      keyboardShouldPersistTaps="handled">
      {/* Header */}
      <AnimatedSection index={0}>
        {activeView === 'home' ? (
          <>
            <Text style={{ color: colors.text }} className="font-jakarta-bold text-2xl">
              Learn
            </Text>
            <Text style={{ color: colors.textSecondary }} className="mt-1 font-jakarta text-sm">
              Textbooks, subject videos, AI quizzes &amp; timed EUEE exam prep.
            </Text>
          </>
        ) : (
          <View className="flex-row items-center justify-between gap-2">
            <SpringPressable
              onPress={() => {
                if (activeView === 'videos' && selectedVideoSubject) {
                  setSelectedVideoSubject(null);
                } else {
                  setActiveView('home');
                }
              }}
              className="flex-row items-center gap-1.5 rounded-xl border px-3 py-2"
              style={[
                CARD_SHADOW,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  shadowColor: colors.shadowColor,
                },
              ]}>
              <ArrowLeft size={16} color={colors.text} />
              <Text style={{ color: colors.text }} className="font-jakarta-semibold text-xs">
                {activeView === 'videos' && selectedVideoSubject ? 'All Subjects' : 'Learn'}
              </Text>
            </SpringPressable>

            <Text style={{ color: colors.text }} className="font-jakarta-bold text-lg">
              {activeView === 'library'
                ? 'Library'
                : activeView === 'videos'
                  ? videoGrade === 'top_scorers'
                    ? 'Top Scorers Talks'
                    : selectedVideoSubject
                      ? formatSubjectLabel(selectedVideoSubject)
                      : 'Videos'
                  : activeView === 'quizzes'
                    ? 'Quizzes'
                    : 'EUEE Prep'}
            </Text>

            {activeView === 'library' ? (
              <SpringPressable
                onPress={() => setGradeMenuOpen(true)}
                style={{
                  backgroundColor: colors.accentSoft,
                  borderColor: isDark ? '#1E3A8A' : '#BFDBFE',
                }}
                className="flex-row items-center gap-1 rounded-xl border px-3 py-2">
                <Text style={{ color: colors.accent }} className="font-jakarta-bold text-xs">
                  {formatGradeLabel(libraryGrade)}
                </Text>
                <ChevronDown size={14} color={colors.accent} />
              </SpringPressable>
            ) : (
              <View className="w-16" />
            )}
          </View>
        )}
      </AnimatedSection>

      {/* Landing: 4 Clean, Bold Cards */}
      {activeView === 'home' ? (
        <View className="mt-5 gap-3.5">
          <AnimatedSection index={1}>
            <SpringPressable
              onPress={() => setActiveView('library')}
              className="flex-row items-center gap-4 rounded-[20px] border p-5"
              style={[
                CARD_SHADOW,
                {
                  backgroundColor: isDark ? '#261B0D' : '#FFFBEB',
                  borderColor: isDark ? '#78350F' : '#FDE68A',
                  shadowColor: colors.shadowColor,
                },
              ]}>
              <View
                style={{ backgroundColor: isDark ? '#451A03' : '#FEF3C7' }}
                className="h-14 w-14 items-center justify-center rounded-2xl">
                <BookOpen size={26} color={isDark ? '#FBBF24' : '#D97706'} />
              </View>
              <View className="flex-1">
                <Text style={{ color: colors.text }} className="font-jakarta-bold text-lg">
                  Library
                </Text>
                <Text
                  style={{ color: isDark ? '#FCD34D' : '#78350F' }}
                  className="mt-0.5 font-jakarta text-xs">
                  Textbooks, study notes &amp; offline PDFs · Grades 9–12 &amp; EUEE
                </Text>
              </View>
              <ChevronRight size={20} color={isDark ? '#FBBF24' : '#D97706'} />
            </SpringPressable>
          </AnimatedSection>

          <AnimatedSection index={2}>
            <SpringPressable
              onPress={() => {
                setSelectedVideoSubject(null);
                setActiveView('videos');
              }}
              className="flex-row items-center gap-4 rounded-[20px] border p-5"
              style={[
                CARD_SHADOW,
                {
                  backgroundColor: isDark ? '#1A1E3D' : '#EEF2FF',
                  borderColor: isDark ? '#3730A3' : '#C7D2FE',
                  shadowColor: colors.shadowColor,
                },
              ]}>
              <View
                style={{ backgroundColor: isDark ? '#312E81' : '#E0E7FF' }}
                className="h-14 w-14 items-center justify-center rounded-2xl">
                <Video size={26} color={isDark ? '#A5B4FC' : '#4F46E5'} />
              </View>
              <View className="flex-1">
                <Text style={{ color: colors.text }} className="font-jakarta-bold text-lg">
                  Videos &amp; Talks
                </Text>
                <Text
                  style={{ color: isDark ? '#C7D2FE' : '#312E81' }}
                  className="mt-0.5 font-jakarta text-xs">
                  Subject tutorials &amp; Top Scorers video/audio talks
                </Text>
              </View>
              <ChevronRight size={20} color={isDark ? '#A5B4FC' : '#4F46E5'} />
            </SpringPressable>
          </AnimatedSection>

          <AnimatedSection index={3}>
            <SpringPressable
              onPress={() => setActiveView('quizzes')}
              className="flex-row items-center gap-4 rounded-[20px] border p-5"
              style={[
                CARD_SHADOW,
                {
                  backgroundColor: isDark ? '#0E2421' : '#ECFDF5',
                  borderColor: isDark ? '#145347' : '#A7F3D0',
                  shadowColor: colors.shadowColor,
                },
              ]}>
              <View
                style={{ backgroundColor: isDark ? '#134E4A' : '#D1FAE5' }}
                className="h-14 w-14 items-center justify-center rounded-2xl">
                <HelpCircle size={26} color={isDark ? '#34D399' : '#059669'} />
              </View>
              <View className="flex-1">
                <Text style={{ color: colors.text }} className="font-jakarta-bold text-lg">
                  Quizzes
                </Text>
                <Text
                  style={{ color: isDark ? '#6EE7B7' : '#064E3B' }}
                  className="mt-0.5 font-jakarta text-xs">
                  Interactive AI Quiz generator &amp; Weekly Championship
                </Text>
              </View>
              <ChevronRight size={20} color={isDark ? '#34D399' : '#059669'} />
            </SpringPressable>
          </AnimatedSection>

          <AnimatedSection index={4}>
            <SpringPressable
              onPress={() => setActiveView('euee')}
              className="flex-row items-center gap-4 rounded-[20px] border p-5"
              style={[
                CARD_SHADOW,
                {
                  backgroundColor: isDark ? '#101F3B' : '#EFF6FF',
                  borderColor: isDark ? '#1E3A8A' : '#BFDBFE',
                  shadowColor: colors.shadowColor,
                },
              ]}>
              <View
                style={{ backgroundColor: isDark ? '#1E3A8A' : '#DBEAFE' }}
                className="h-14 w-14 items-center justify-center rounded-2xl">
                <GraduationCap size={26} color={isDark ? '#60A5FA' : '#2563EB'} />
              </View>
              <View className="flex-1">
                <Text style={{ color: colors.text }} className="font-jakarta-bold text-lg">
                  EUEE
                </Text>
                <Text
                  style={{ color: isDark ? '#93C5FD' : '#1E3A8A' }}
                  className="mt-0.5 font-jakarta text-xs">
                  Timed Grade 12 national exams by Subject &amp; Year
                </Text>
              </View>
              <ChevronRight size={20} color={isDark ? '#60A5FA' : '#2563EB'} />
            </SpringPressable>
          </AnimatedSection>

          <View>
            <SpringPressable
              onPress={() => setFormulaModalOpen(true)}
              className="flex-row items-center gap-4 rounded-[20px] border p-5"
              style={[
                CARD_SHADOW,
                {
                  backgroundColor: isDark ? '#1E1635' : '#F5F3FF',
                  borderColor: isDark ? '#4C1D95' : '#DDD6FE',
                  shadowColor: colors.shadowColor,
                },
              ]}>
              <View
                style={{ backgroundColor: isDark ? '#3B0764' : '#EDE9FE' }}
                className="h-14 w-14 items-center justify-center rounded-2xl">
                <FunctionSquare size={26} color={isDark ? '#A78BFA' : '#7C3AED'} />
              </View>
              <View className="flex-1">
                <View className="flex-row items-center gap-2">
                  <Text style={{ color: colors.text }} className="font-jakarta-bold text-lg">
                    Formula Hub (fx)
                  </Text>
                  <View className="rounded-full bg-emerald-500/15 px-2 py-0.5">
                    <Text className="font-jakarta-bold text-[10px] text-emerald-600">
                      100% OFFLINE
                    </Text>
                  </View>
                </View>
                <Text
                  style={{ color: isDark ? '#C4B5FD' : '#5B21B6' }}
                  className="mt-0.5 font-jakarta text-xs">
                  Math, Physics &amp; Chemistry cheat sheets in clean notation
                </Text>
              </View>
              <ChevronRight size={20} color={isDark ? '#A78BFA' : '#7C3AED'} />
            </SpringPressable>
          </View>
        </View>
      ) : activeView === 'library' ? (
        /* 1. Library Sub-View */
        <View className="mt-4 gap-3">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, paddingRight: 16 }}>
            {GRADES.map((g) => {
              const active = libraryGrade === g.id;
              return (
                <SpringPressable
                  key={g.id}
                  onPress={() => {
                    userPickedGradeRef.current = true;
                    setStudyFiles((prev) => prev.filter((m) => m.grade === g.id));
                    setSavedLessons((prev) => prev.filter((m) => m.grade === g.id));
                    setLibraryGrade(g.id);
                  }}
                  style={{
                    backgroundColor: active ? colors.accent : colors.card,
                    borderColor: active ? colors.accent : colors.border,
                  }}
                  className="rounded-full border px-3.5 py-2">
                  <Text
                    style={{ color: active ? '#FFFFFF' : colors.text }}
                    className="font-jakarta-semibold text-xs">
                    {g.id === 'exam_prep' ? 'EUEE' : g.label}
                  </Text>
                </SpringPressable>
              );
            })}
          </ScrollView>

          {fileError ? (
            <View className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3">
              <Text className="font-jakarta-medium text-xs text-red-700">{fileError}</Text>
            </View>
          ) : null}

          {filesLoading ? (
            <SurfaceCard className="items-center p-5">
              <ActivityIndicator color={colors.accent} />
            </SurfaceCard>
          ) : null}

          {studyFiles.map((fileItem, idx) => {
            const subjMeta = getSubjectMeta(fileItem.subject);
            const isSavedLocally = Boolean(offlineFilesMap[fileItem.id]?.localUri);
            const isBusy = downloadingId === fileItem.id;
            const isLocked = Boolean(fileItem.is_pro && !proActive);
            return (
              <AnimatedSection key={fileItem.id} index={Math.min(idx, 6)}>
                <SurfaceCard className="p-4">
                  <View className="flex-row flex-wrap items-center gap-1.5">
                    <View
                      style={{ backgroundColor: subjMeta?.badgeBg ?? '#DBEAFE' }}
                      className="rounded-full px-2.5 py-0.5">
                      <Text
                        style={{ color: subjMeta?.accent ?? '#2563EB' }}
                        className="font-jakarta-bold text-[10px] uppercase">
                        {formatSubjectLabel(fileItem.subject)} · {formatGradeLabel(fileItem.grade)}
                      </Text>
                    </View>
                    <View
                      style={{ backgroundColor: colors.inputBg }}
                      className="rounded-full px-2.5 py-0.5">
                      <Text
                        style={{ color: colors.textSecondary }}
                        className="font-jakarta-semibold text-[10px]">
                        {fileItem.category}
                        {fileItem.exam_year ? ` · ${fileItem.exam_year}` : ''}
                      </Text>
                    </View>
                    {fileItem.is_pro ? (
                      <View className="flex-row items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5">
                        <Lock size={10} color="#92400E" />
                        <Text className="font-jakarta-bold text-[10px] text-amber-900">PRO</Text>
                      </View>
                    ) : (
                      <View className="rounded-full bg-emerald-50 px-2 py-0.5">
                        <Text className="font-jakarta-bold text-[10px] text-emerald-700">FREE</Text>
                      </View>
                    )}
                  </View>

                  <View className="mt-2 flex-row items-center gap-2">
                    <FileText size={16} color={subjMeta?.accent ?? colors.accent} />
                    <Text style={{ color: colors.text }} className="flex-1 font-jakarta-bold text-sm">
                      {fileItem.title}
                    </Text>
                  </View>

                  <SpringPressable
                    onPress={() => void handleDownloadOrOpenMaterial(fileItem)}
                    disabled={isBusy}
                    className={`mt-3 min-h-[42px] flex-row items-center justify-center gap-2 rounded-xl ${
                      isLocked
                        ? 'bg-[#0F1E36]'
                        : isSavedLocally
                          ? 'bg-emerald-600'
                          : 'bg-[#2563EB]'
                    }`}>
                    {isBusy ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : isLocked ? (
                      <>
                        <Lock size={14} color="#D9A441" />
                        <Text className="font-jakarta-bold text-xs text-[#D9A441]">
                          Unlock with Tinat Pro
                        </Text>
                      </>
                    ) : isSavedLocally ? (
                      <>
                        <ExternalLink size={15} color="#FFFFFF" />
                        <Text className="font-jakarta-bold text-xs text-white">Open Offline</Text>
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
          })}

          {savedLessons.map((item, idx) => {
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
                          <Clock size={11} color={colors.textSecondary} />
                          <Text
                            style={{ color: colors.textSecondary }}
                            className="font-jakarta-medium text-[11px]">
                            {readMin} min read
                          </Text>
                        </View>
                      </View>
                      <Text style={{ color: colors.text }} className="mt-2 font-jakarta-bold text-base">
                        {item.title}
                      </Text>
                    </View>
                    <SpringPressable
                      onPress={() => void handleToggleOfflineSummary(item)}
                      className="rounded-xl bg-emerald-50 p-2">
                      <BookmarkCheck size={18} color="#16A34A" />
                    </SpringPressable>
                  </View>
                  <Text
                    numberOfLines={isOpen ? undefined : 3}
                    style={{ color: colors.textSecondary }}
                    className="mt-2 font-jakarta text-xs leading-5">
                    {item.body}
                  </Text>
                  <SpringPressable
                    onPress={() => setExpandedId(isOpen ? null : item.id)}
                    style={{ backgroundColor: colors.inputBg }}
                    className="mt-3 flex-row items-center gap-1 self-start rounded-lg px-3 py-1.5">
                    <Text style={{ color: colors.accent }} className="font-jakarta-semibold text-xs">
                      {isOpen ? 'Collapse Summary' : 'Read Summary ›'}
                    </Text>
                  </SpringPressable>
                </SurfaceCard>
              </AnimatedSection>
            );
          })}

          {studyFiles.length === 0 && savedLessons.length === 0 && !filesLoading ? (
            <SurfaceCard className="p-5">
              <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
                No textbooks for {formatGradeLabel(libraryGrade)} yet
              </Text>
              <Text style={{ color: colors.textSecondary }} className="mt-1 font-jakarta text-xs">
                Use the Grade dropdown above to browse other grades, or check back soon.
              </Text>
            </SurfaceCard>
          ) : null}
        </View>
      ) : activeView === 'videos' ? (
        /* 2. Videos Sub-View (2-Segment Toggle + Top Scorers First Pill + Subjects -> Videos/Podcasts) */
        <View className="mt-4 gap-3">
          {/* Clear 2-Segment Toggle */}
          <View
            style={{ backgroundColor: isDark ? '#1E293B' : 'rgba(226, 232, 240, 0.8)' }}
            className="flex-row gap-1.5 rounded-2xl p-1">
            <SpringPressable
              containerClassName="flex-1"
              onPress={() => {
                if (videoGrade === 'top_scorers') {
                  setVideoGrade(defaultGrade);
                }
              }}
              style={{
                backgroundColor: videoGrade !== 'top_scorers' ? colors.card : 'transparent',
              }}
              className="items-center justify-center rounded-xl py-2.5 px-2">
              <Text
                numberOfLines={1}
                style={{
                  color: videoGrade !== 'top_scorers' ? colors.text : colors.textSecondary,
                }}
                className="font-jakarta-bold text-xs">
                Subject Tutorials
              </Text>
            </SpringPressable>
            <SpringPressable
              containerClassName="flex-1"
              onPress={() => {
                setSelectedVideoSubject(null);
                setVideoGrade('top_scorers');
              }}
              style={{
                backgroundColor: videoGrade === 'top_scorers' ? '#D97706' : 'transparent',
              }}
              className="items-center justify-center rounded-xl py-2.5 px-2">
              <Text
                numberOfLines={1}
                style={{
                  color: videoGrade === 'top_scorers' ? '#FFFFFF' : colors.textSecondary,
                }}
                className="font-jakarta-bold text-xs">
                Top Scorers Talks (550+)
              </Text>
            </SpringPressable>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, paddingRight: 16 }}>
            {[{ id: 'top_scorers', label: 'Top Scorers' }, ...GRADES].map((g) => {
              const active = videoGrade === g.id;
              return (
                <SpringPressable
                  key={g.id}
                  onPress={() => {
                    setVideoGrade(g.id);
                    if (g.id === 'top_scorers') {
                      setSelectedVideoSubject(null);
                    }
                  }}
                  style={{
                    backgroundColor: active
                      ? g.id === 'top_scorers'
                        ? '#D97706'
                        : '#4F46E5'
                      : colors.card,
                    borderColor: active
                      ? g.id === 'top_scorers'
                        ? '#D97706'
                        : '#4F46E5'
                      : colors.border,
                  }}
                  className="rounded-full border px-3.5 py-2">
                  <Text
                    style={{ color: active ? '#FFFFFF' : colors.text }}
                    className="font-jakarta-semibold text-xs">
                    {g.id === 'exam_prep' ? 'EUEE' : g.label}
                  </Text>
                </SpringPressable>
              );
            })}
          </ScrollView>

          {videoGrade === 'top_scorers' ? (
            <VideosTab subject="all" grade="top_scorers" />
          ) : !selectedVideoSubject ? (
            SUBJECTS.map((subj, idx) => (
              <AnimatedSection key={subj.id} index={Math.min(idx, 6)}>
                <SpringPressable
                  onPress={() => setSelectedVideoSubject(subj.id)}
                  className="flex-row items-center gap-3 rounded-[18px] border p-4"
                  style={[
                    CARD_SHADOW,
                    {
                      backgroundColor: colors.card,
                      borderColor: colors.border,
                      shadowColor: colors.shadowColor,
                    },
                  ]}>
                  <View
                    style={{ backgroundColor: subj.badgeBg }}
                    className="h-11 w-11 items-center justify-center rounded-xl">
                    <Text
                      style={{ color: subj.accent }}
                      className="font-jakarta-bold text-base">
                      {subj.name.slice(0, 2).toUpperCase()}
                    </Text>
                  </View>
                  <View className="flex-1">
                    <Text style={{ color: colors.text }} className="font-jakarta-bold text-base">
                      {subj.name}
                    </Text>
                    <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
                      {subj.description}
                    </Text>
                  </View>
                  <ChevronRight size={18} color={colors.textSecondary} />
                </SpringPressable>
              </AnimatedSection>
            ))
          ) : (
            <VideosTab subject={selectedVideoSubject} grade={videoGrade} />
          )}
        </View>
      ) : activeView === 'quizzes' ? (
        /* 3. Quizzes Sub-View */
        <View className="mt-4">
          <PracticeTab
            mode="quiz"
            subject={params.subject ?? 'mathematics'}
            grade={libraryGrade}
            resumeIndex={Number.isFinite(parsedResumeIndex) ? parsedResumeIndex : undefined}
            initialSubTab={params.subtab === 'championship' ? 'championship' : undefined}
          />
        </View>
      ) : (
        /* 4. EUEE Sub-View */
        <View className="mt-4">
          <PracticeTab
            mode="euee"
            subject={params.subject ?? 'mathematics'}
            grade="exam_prep"
            resumeIndex={Number.isFinite(parsedResumeIndex) ? parsedResumeIndex : undefined}
          />
        </View>
      )}

      {/* Offline Formula Hub Modal */}
      <Modal
        visible={formulaModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setFormulaModalOpen(false)}>
        <View className="flex-1 justify-end bg-black/55">
          <View
            style={{ backgroundColor: colors.card }}
            className="max-h-[86%] rounded-t-3xl p-5">
            <View
              style={{ borderBottomColor: colors.border }}
              className="flex-row items-center justify-between border-b pb-3">
              <View>
                <Text style={{ color: colors.text }} className="font-jakarta-bold text-lg">
                  Offline Formula Hub (fx)
                </Text>
                <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
                  Works 100% offline · Grades 9–12 &amp; EUEE essentials
                </Text>
              </View>
              <SpringPressable
                onPress={() => setFormulaModalOpen(false)}
                style={{ backgroundColor: colors.inputBg }}
                className="h-9 w-9 items-center justify-center rounded-full">
                <X size={16} color={colors.text} />
              </SpringPressable>
            </View>

            <View className="mt-3 flex-row gap-2">
              {(
                [
                  ['mathematics', 'Mathematics'],
                  ['physics', 'Physics'],
                  ['chemistry', 'Chemistry'],
                ] as [FormulaSubjectId, string][]
              ).map(([key, label]) => {
                const active = formulaSubject === key;
                return (
                  <SpringPressable
                    key={key}
                    containerClassName="flex-1"
                    onPress={() => setFormulaSubject(key)}
                    style={{
                      backgroundColor: active ? colors.accent : colors.inputBg,
                      borderColor: active ? colors.accent : colors.border,
                    }}
                    className="items-center rounded-xl border py-2.5">
                    <Text
                      style={{ color: active ? '#FFFFFF' : colors.text }}
                      className="font-jakarta-bold text-xs">
                      {label}
                    </Text>
                  </SpringPressable>
                );
              })}
            </View>

            <ScrollView
              className="mt-3"
              contentContainerStyle={{ gap: 10, paddingBottom: 24 }}>
              {OFFLINE_FORMULAS[formulaSubject].map((item) => (
                <View
                  key={item.title}
                  style={{ backgroundColor: colors.inputBg, borderColor: colors.border }}
                  className="rounded-2xl border p-3.5">
                  <View className="flex-row items-center justify-between gap-2">
                    <Text style={{ color: colors.text }} className="flex-1 font-jakarta-bold text-sm">
                      {item.title}
                    </Text>
                    <View
                      style={{ backgroundColor: colors.accentSoft }}
                      className="rounded-full px-2 py-0.5">
                      <Text style={{ color: colors.accent }} className="font-jakarta-bold text-[10px]">
                        {item.grade}
                      </Text>
                    </View>
                  </View>
                  <Text
                    style={{ color: colors.accent }}
                    className="mt-2 font-jakarta-bold text-sm leading-5">
                    {item.formula}
                  </Text>
                  <Text
                    style={{ color: colors.textSecondary }}
                    className="mt-1 font-jakarta text-xs leading-4">
                    {item.note}
                  </Text>
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <ProUnlockModal
        visible={Boolean(unlockReason)}
        onClose={() => setUnlockReason(null)}
        reason={unlockReason ?? undefined}
      />

      {/* Compact Grade ▾ Dropdown Modal for Library */}
      <Modal
        visible={gradeMenuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setGradeMenuOpen(false)}>
        <View className="flex-1 items-center justify-center bg-black/50 px-6">
          <SurfaceCard className="w-full max-w-xs gap-2 p-4">
            <View
              style={{ borderBottomColor: colors.border }}
              className="flex-row items-center justify-between border-b pb-2">
              <Text style={{ color: colors.text }} className="font-jakarta-bold text-base">
                Select Grade
              </Text>
              <SpringPressable
                onPress={() => setGradeMenuOpen(false)}
                style={{ backgroundColor: colors.inputBg }}
                className="h-8 w-8 items-center justify-center rounded-full">
                <X size={16} color={colors.text} />
              </SpringPressable>
            </View>
            {GRADES.map((g) => {
              const active = libraryGrade === g.id;
              return (
                <SpringPressable
                  key={g.id}
                  onPress={() => {
                    userPickedGradeRef.current = true;
                    setLibraryGrade(g.id);
                    setGradeMenuOpen(false);
                  }}
                  style={{ backgroundColor: active ? colors.accent : colors.inputBg }}
                  className="flex-row items-center justify-between rounded-xl px-3.5 py-3">
                  <Text
                    style={{ color: active ? '#FFFFFF' : colors.text }}
                    className="font-jakarta-semibold text-sm">
                    {g.label}
                  </Text>
                </SpringPressable>
              );
            })}
          </SurfaceCard>
        </View>
      </Modal>
    </ScrollView>
  );
}

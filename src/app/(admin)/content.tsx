import * as DocumentPicker from 'expo-document-picker';
import { FileUp, Plus, Trash2, Video } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  formatGradeLabel,
  formatSubjectLabel,
  GRADES,
  SUBJECTS,
} from '@/constants/curriculum';
import { extractYouTubeVideoId } from '@/lib/app-settings';
import { uriToArrayBuffer } from '@/lib/edge-functions';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';
import type {
  GradeLevel,
  LearningContent,
  PracticeQuestion,
  StudyMaterial,
  StudyMaterialCategory,
  VideoTutorial,
} from '@/types/database';

type ContentTab = 'lessons' | 'quizzes' | 'videos' | 'files' | 'announcements';

const MATERIAL_CATEGORIES: StudyMaterialCategory[] = [
  'Past Exam',
  'Study Notes',
  'Formula Sheet',
  'Practice Worksheet',
];

export default function AdminContentScreen() {
  const { session } = useApp();
  const [tab, setTab] = useState<ContentTab>('lessons');
  const [statusMsg, setStatusMsg] = useState('');

  // Shared subject / grade selectors for authoring
  const [subject, setSubject] = useState('mathematics');
  const [grade, setGrade] = useState<GradeLevel>('12');
  const [topic, setTopic] = useState('');

  // Lessons state
  const [lessons, setLessons] = useState<LearningContent[]>([]);
  const [lessonTitle, setLessonTitle] = useState('');
  const [lessonBody, setLessonBody] = useState('');

  // Quizzes state
  const [questions, setQuestions] = useState<PracticeQuestion[]>([]);
  const [questionText, setQuestionText] = useState('');
  const [opt0, setOpt0] = useState('');
  const [opt1, setOpt1] = useState('');
  const [opt2, setOpt2] = useState('');
  const [opt3, setOpt3] = useState('');
  const [correctIdx, setCorrectIdx] = useState(0);
  const [explanation, setExplanation] = useState('');
  const [isExam, setIsExam] = useState(false);

  // Videos state
  const [videos, setVideos] = useState<VideoTutorial[]>([]);
  const [videoTitle, setVideoTitle] = useState('');
  const [youtubeInput, setYoutubeInput] = useState('');
  const [videoIsPro, setVideoIsPro] = useState(true);

  // Files / Exams state
  const [materials, setMaterials] = useState<StudyMaterial[]>([]);
  const [fileCategory, setFileCategory] = useState<StudyMaterialCategory>('Past Exam');
  const [fileTitle, setFileTitle] = useState('');
  const [examYear, setExamYear] = useState('');
  const [fileIsPro, setFileIsPro] = useState(false);
  const [pickedFile, setPickedFile] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [fileBusy, setFileBusy] = useState(false);

  // Announcements state
  const [announcements, setAnnouncements] = useState<
    { id: string; title: string; body: string; created_at: string }[]
  >([]);
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');

  const loadAll = useCallback(async () => {
    const [lRes, qRes, vRes, mRes, aRes] = await Promise.all([
      supabase
        .from('learning_content')
        .select('*')
        .is('deleted_at', null)
        .order('updated_at', { ascending: false })
        .limit(30),
      supabase
        .from('practice_questions')
        .select('*')
        .is('deleted_at', null)
        .order('updated_at', { ascending: false })
        .limit(30),
      supabase
        .from('video_tutorials')
        .select('*')
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(40),
      supabase
        .from('study_materials')
        .select('*')
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(40),
      supabase
        .from('announcements')
        .select('id, title, body, created_at')
        .order('created_at', { ascending: false })
        .limit(20),
    ]);

    if (lRes.data) setLessons(lRes.data as LearningContent[]);
    if (qRes.data) setQuestions(qRes.data as PracticeQuestion[]);
    if (vRes.data) setVideos(vRes.data as VideoTutorial[]);
    if (mRes.data) {
      setMaterials(mRes.data as StudyMaterial[]);
    } else if (mRes.error) {
      const fallback = await supabase
        .from('study_materials')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(40);
      if (fallback.data) setMaterials(fallback.data as StudyMaterial[]);
    }
    if (aRes.data) setAnnouncements(aRes.data);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handlePublishLesson() {
    if (!lessonTitle.trim() || !topic.trim() || !lessonBody.trim()) {
      setStatusMsg('Topic, lesson title, and content body are required.');
      return;
    }
    const { error } = await supabase.from('learning_content').insert({
      subject,
      grade,
      topic: topic.trim(),
      kind: 'material',
      title: lessonTitle.trim(),
      body: lessonBody.trim(),
      source: 'Tinat Admin',
      review_status: 'reviewed',
      created_by: session?.user?.id ?? null,
    });
    if (error) {
      setStatusMsg(error.message);
      return;
    }
    setLessonTitle('');
    setLessonBody('');
    setTopic('');
    setStatusMsg('Lesson published (available to students on next sync).');
    await loadAll();
  }

  async function handleToggleLessonStatus(item: LearningContent) {
    const nextStatus = item.review_status === 'reviewed' ? 'draft' : 'reviewed';
    await supabase
      .from('learning_content')
      .update({ review_status: nextStatus })
      .eq('id', item.id);
    await loadAll();
  }

  async function handleCreateQuestion() {
    const options = [opt0.trim(), opt1.trim(), opt2.trim(), opt3.trim()].filter(Boolean);
    if (!questionText.trim() || !topic.trim() || options.length < 2) {
      setStatusMsg('Topic, question, and at least 2 options are required.');
      return;
    }
    const safeIdx = Math.min(correctIdx, options.length - 1);
    const { error } = await supabase.from('practice_questions').insert({
      subject,
      grade,
      topic: topic.trim(),
      question: questionText.trim(),
      options,
      correct_index: safeIdx,
      explanation: explanation.trim(),
      is_exam_question: isExam,
      review_status: 'reviewed',
    });
    if (error) {
      setStatusMsg(error.message);
      return;
    }
    setQuestionText('');
    setOpt0('');
    setOpt1('');
    setOpt2('');
    setOpt3('');
    setExplanation('');
    setStatusMsg('Practice question added.');
    await loadAll();
  }

  async function handleSaveVideo() {
    const extractedId = extractYouTubeVideoId(youtubeInput);
    if (!videoTitle.trim()) {
      setStatusMsg('Video title is required.');
      return;
    }
    if (!extractedId) {
      setStatusMsg('Enter a valid YouTube URL or 11-character YouTube Video ID.');
      return;
    }

    const fullUrl = youtubeInput.trim().startsWith('http')
      ? youtubeInput.trim()
      : `https://www.youtube.com/watch?v=${extractedId}`;

    const { error } = await supabase.from('video_tutorials').insert({
      subject,
      grade,
      title: videoTitle.trim(),
      youtube_url: fullUrl,
      youtube_video_id: extractedId,
      is_pro: videoIsPro,
      created_by: session?.user?.id ?? null,
    });

    if (error) {
      setStatusMsg(error.message);
      return;
    }
    setVideoTitle('');
    setYoutubeInput('');
    setStatusMsg(`Video tutorial saved (ID: ${extractedId}).`);
    await loadAll();
  }

  async function handleDeleteVideo(videoId: string) {
    const { error } = await supabase
      .from('video_tutorials')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', videoId);
    if (error) {
      setStatusMsg(error.message);
      return;
    }
    setStatusMsg('Video tutorial deleted.');
    await loadAll();
  }

  async function handlePickStudyFile() {
    const picked = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'text/plain'],
      copyToCacheDirectory: true,
    });
    if (!picked.canceled && picked.assets[0]) {
      setPickedFile(picked.assets[0]);
      setStatusMsg('');
    }
  }

  async function executeFileUpload() {
    if (!pickedFile || !fileTitle.trim()) return;
    setFileBusy(true);
    setStatusMsg('');
    try {
      const mimeType =
        pickedFile.mimeType ??
        (pickedFile.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'text/plain');
      const safeName = pickedFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const categorySlug = fileCategory.toLowerCase().replace(/\s+/g, '-');
      const storagePath = `${grade}/${subject}/${categorySlug}/${Date.now()}_${safeName}`;
      const buffer = await uriToArrayBuffer(pickedFile.uri);

      const { error: uploadErr } = await supabase.storage
        .from('study-materials')
        .upload(storagePath, buffer, { contentType: mimeType, upsert: false });

      if (uploadErr) throw new Error(uploadErr.message);

      const trimmedYear = examYear.trim();
      const parsedYear = trimmedYear ? Number.parseInt(trimmedYear, 10) : null;
      const validYear =
        parsedYear !== null && Number.isFinite(parsedYear) ? parsedYear : null;

      const { error: insertErr } = await supabase.from('study_materials').insert({
        grade,
        subject,
        category: fileCategory,
        title: fileTitle.trim(),
        exam_year: validYear,
        storage_path: storagePath,
        is_pro: fileIsPro,
        created_by: session?.user?.id ?? null,
      });

      if (insertErr) throw new Error(insertErr.message);

      setFileTitle('');
      setExamYear('');
      setPickedFile(null);
      setStatusMsg(`Uploaded "${fileTitle.trim()}" to ${storagePath}.`);
      await loadAll();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setFileBusy(false);
    }
  }

  function handleConfirmFileUpload() {
    if (!grade || !subject || !fileCategory) {
      setStatusMsg('Grade, Subject, and Category are required.');
      return;
    }
    if (!fileTitle.trim()) {
      setStatusMsg('Material title is required.');
      return;
    }
    if (!pickedFile) {
      setStatusMsg('Pick a PDF or TXT file first.');
      return;
    }

    const gradeLabel = formatGradeLabel(grade);
    const subjectLabel = formatSubjectLabel(subject);
    const yearLine = examYear.trim() ? `\nExam Year: ${examYear.trim()}` : '';
    const tierLine = `\nAccess: ${fileIsPro ? 'PRO' : 'FREE'}`;

    Alert.alert(
      'Confirm Material Upload',
      `Please verify before uploading:\n\nGrade: ${gradeLabel}\nSubject: ${subjectLabel}\nCategory: ${fileCategory}\nTitle: ${fileTitle.trim()}${yearLine}${tierLine}`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Upload',
          onPress: () => {
            void executeFileUpload();
          },
        },
      ]
    );
  }

  async function handleDeleteMaterial(item: StudyMaterial) {
    const { error } = await supabase
      .from('study_materials')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', item.id);

    if (error) {
      const { error: hardErr } = await supabase
        .from('study_materials')
        .delete()
        .eq('id', item.id);
      if (hardErr) {
        setStatusMsg(hardErr.message);
        return;
      }
    }

    await supabase.storage.from('study-materials').remove([item.storage_path]).catch(() => {});
    setStatusMsg('Study material deleted.');
    await loadAll();
  }

  async function handlePublishAnnouncement() {
    if (!annTitle.trim() || !annBody.trim()) {
      setStatusMsg('Title and body are required for an announcement.');
      return;
    }
    const { error } = await supabase.from('announcements').insert({
      title: annTitle.trim(),
      body: annBody.trim(),
      created_by: session?.user?.id ?? null,
    });
    if (error) {
      setStatusMsg(error.message);
      return;
    }
    setAnnTitle('');
    setAnnBody('');
    setStatusMsg('Announcement sent to all students.');
    await loadAll();
  }

  const previewVideoId = extractYouTubeVideoId(youtubeInput);

  return (
    <ScrollView
      className="flex-1 bg-[#F7F8FC]"
      contentContainerStyle={{ padding: 16, paddingBottom: 36 }}
      keyboardShouldPersistTaps="handled">
      <Text className="text-2xl font-bold text-[#0F1E36]">Content &amp; Announcements</Text>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="mt-4"
        contentContainerStyle={{ paddingRight: 16 }}>
        <View className="flex-row rounded-xl bg-slate-200 p-1 gap-1">
          {(
            [
              ['lessons', 'Lessons'],
              ['quizzes', 'Quizzes'],
              ['videos', 'Videos'],
              ['files', 'Files / Exams'],
              ['announcements', 'Notices'],
            ] as [ContentTab, string][]
          ).map(([key, label]) => (
            <Pressable
              key={key}
              onPress={() => setTab(key)}
              className={`items-center rounded-lg px-3.5 py-2.5 ${tab === key ? 'bg-white' : ''}`}>
              <Text className="text-xs font-semibold text-[#0F1E36]">{label}</Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>

      {statusMsg ? (
        <View className="mt-3 rounded-xl bg-blue-50 px-3.5 py-2.5">
          <Text className="text-xs text-blue-900">{statusMsg}</Text>
        </View>
      ) : null}

      {tab === 'announcements' ? (
        <View className="mt-4 gap-3">
          <View className="rounded-2xl border border-slate-200 bg-white p-4 gap-3">
            <Text className="text-base font-bold text-[#0F1E36]">New Announcement</Text>
            <TextInput
              className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
              placeholder="Announcement title"
              placeholderTextColor="#94A3B8"
              value={annTitle}
              onChangeText={setAnnTitle}
            />
            <TextInput
              className="min-h-[90px] rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-900"
              placeholder="Message for students..."
              placeholderTextColor="#94A3B8"
              multiline
              textAlignVertical="top"
              value={annBody}
              onChangeText={setAnnBody}
            />
            <Pressable
              onPress={handlePublishAnnouncement}
              className="min-h-[46px] flex-row items-center justify-center gap-1.5 rounded-xl bg-[#2563EB]">
              <Plus size={16} color="#FFFFFF" />
              <Text className="text-xs font-bold text-white">Publish Announcement</Text>
            </Pressable>
          </View>

          {announcements.map((a) => (
            <View key={a.id} className="rounded-2xl border border-slate-200 bg-white p-4">
              <Text className="text-sm font-bold text-[#0F1E36]">{a.title}</Text>
              <Text className="mt-1 text-xs text-slate-600">{a.body}</Text>
            </View>
          ))}
        </View>
      ) : (
        <View className="mt-4 gap-3">
          {/* Shared subject & grade selectors */}
          <View className="rounded-2xl border border-slate-200 bg-white p-4 gap-2.5">
            <Text className="text-[11px] font-bold uppercase text-slate-500">Subject</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View className="flex-row gap-2">
                {SUBJECTS.map((s) => (
                  <Pressable
                    key={s.id}
                    onPress={() => setSubject(s.id)}
                    className={`rounded-full px-3 py-1.5 ${subject === s.id ? 'bg-[#2563EB]' : 'bg-slate-100'}`}>
                    <Text className={`text-xs font-semibold ${subject === s.id ? 'text-white' : 'text-slate-700'}`}>
                      {s.name}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>

            <Text className="mt-1 text-[11px] font-bold uppercase text-slate-500">Grade</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View className="flex-row gap-2">
                {GRADES.map((g) => (
                  <Pressable
                    key={g.id}
                    onPress={() => setGrade(g.id)}
                    className={`rounded-full px-3 py-1.5 ${grade === g.id ? 'bg-[#0F1E36]' : 'bg-slate-100'}`}>
                    <Text className={`text-xs font-semibold ${grade === g.id ? 'text-white' : 'text-slate-700'}`}>
                      {g.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>

            {tab === 'files' ? (
              <>
                <Text className="mt-1 text-[11px] font-bold uppercase text-slate-500">
                  Category
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {MATERIAL_CATEGORIES.map((cat) => (
                    <Pressable
                      key={cat}
                      onPress={() => setFileCategory(cat)}
                      className={`rounded-full px-3 py-1.5 ${
                        fileCategory === cat ? 'bg-[#4F46E5]' : 'bg-slate-100'
                      }`}>
                      <Text
                        className={`text-xs font-semibold ${
                          fileCategory === cat ? 'text-white' : 'text-slate-700'
                        }`}>
                        {cat}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <TextInput
                  className="mt-1 min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                  placeholder="Material title (e.g., 2015 E.C. Mathematics EUEE)"
                  placeholderTextColor="#94A3B8"
                  value={fileTitle}
                  onChangeText={setFileTitle}
                />

                <TextInput
                  className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                  placeholder="Exam Year (optional, e.g. 2016)"
                  placeholderTextColor="#94A3B8"
                  keyboardType="numeric"
                  value={examYear}
                  onChangeText={setExamYear}
                />

                <View className="flex-row items-center justify-between py-1">
                  <View>
                    <Text className="text-xs font-semibold text-[#0F1E36]">
                      Access Tier: {fileIsPro ? 'PRO ONLY' : 'FREE (ALL STUDENTS)'}
                    </Text>
                    <Text className="text-[11px] text-slate-500">
                      Toggle on to restrict download to Pro students
                    </Text>
                  </View>
                  <Switch value={fileIsPro} onValueChange={setFileIsPro} />
                </View>

                <Pressable
                  onPress={() => void handlePickStudyFile()}
                  className="min-h-[44px] flex-row items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3">
                  <FileUp size={16} color="#0F1E36" />
                  <Text numberOfLines={1} className="text-xs font-semibold text-[#0F1E36]">
                    {pickedFile ? pickedFile.name : 'Pick PDF or TXT File'}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={handleConfirmFileUpload}
                  disabled={fileBusy}
                  className="min-h-[46px] flex-row items-center justify-center gap-1.5 rounded-xl bg-[#2563EB] disabled:opacity-60">
                  {fileBusy ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <>
                      <FileUp size={16} color="#FFFFFF" />
                      <Text className="text-xs font-bold text-white">Upload File / Exam</Text>
                    </>
                  )}
                </Pressable>
              </>
            ) : tab === 'videos' ? (
              <>
                <TextInput
                  className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                  placeholder="Video title (e.g., Grade 12 Limits Explained)"
                  placeholderTextColor="#94A3B8"
                  value={videoTitle}
                  onChangeText={setVideoTitle}
                />
                <TextInput
                  className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                  placeholder="YouTube URL or 11-char Video ID"
                  placeholderTextColor="#94A3B8"
                  autoCapitalize="none"
                  value={youtubeInput}
                  onChangeText={setYoutubeInput}
                />
                {youtubeInput.trim() ? (
                  <Text
                    className={`text-[11px] font-semibold ${previewVideoId ? 'text-green-700' : 'text-red-600'}`}>
                    {previewVideoId
                      ? `Extracted Video ID: ${previewVideoId}`
                      : 'Could not extract an 11-character YouTube Video ID'}
                  </Text>
                ) : null}
                <View className="flex-row items-center justify-between">
                  <Text className="text-xs font-semibold text-[#0F1E36]">Pro-only tutorial</Text>
                  <Switch value={videoIsPro} onValueChange={setVideoIsPro} />
                </View>
                <Pressable
                  onPress={handleSaveVideo}
                  className="min-h-[46px] flex-row items-center justify-center gap-1.5 rounded-xl bg-[#2563EB]">
                  <Video size={16} color="#FFFFFF" />
                  <Text className="text-xs font-bold text-white">Save Video Tutorial</Text>
                </Pressable>
              </>
            ) : (
              <>
                <TextInput
                  className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                  placeholder="Topic (e.g., Derivatives, Kinematics)"
                  placeholderTextColor="#94A3B8"
                  value={topic}
                  onChangeText={setTopic}
                />

                {tab === 'lessons' ? (
                  <>
                    <TextInput
                      className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                      placeholder="Lesson title"
                      placeholderTextColor="#94A3B8"
                      value={lessonTitle}
                      onChangeText={setLessonTitle}
                    />
                    <TextInput
                      className="min-h-[100px] rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-900"
                      placeholder="Lesson content & key formulas..."
                      placeholderTextColor="#94A3B8"
                      multiline
                      textAlignVertical="top"
                      value={lessonBody}
                      onChangeText={setLessonBody}
                    />
                    <Pressable
                      onPress={handlePublishLesson}
                      className="min-h-[46px] items-center justify-center rounded-xl bg-[#2563EB]">
                      <Text className="text-xs font-bold text-white">Publish Lesson</Text>
                    </Pressable>
                  </>
                ) : (
                  <>
                    <TextInput
                      className="min-h-[60px] rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-900"
                      placeholder="Question prompt"
                      placeholderTextColor="#94A3B8"
                      multiline
                      value={questionText}
                      onChangeText={setQuestionText}
                    />
                    {[
                      ['Option A', opt0, setOpt0, 0],
                      ['Option B', opt1, setOpt1, 1],
                      ['Option C', opt2, setOpt2, 2],
                      ['Option D', opt3, setOpt3, 3],
                    ].map(([label, val, setter, idx]) => (
                      <View key={String(label)} className="flex-row items-center gap-2">
                        <Pressable
                          onPress={() => setCorrectIdx(idx as number)}
                          className={`h-8 w-8 items-center justify-center rounded-lg ${correctIdx === idx ? 'bg-[#16A34A]' : 'bg-slate-200'}`}>
                          <Text className={`text-xs font-bold ${correctIdx === idx ? 'text-white' : 'text-slate-700'}`}>
                            {String.fromCharCode(65 + (idx as number))}
                          </Text>
                        </Pressable>
                        <TextInput
                          className="min-h-[42px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900"
                          placeholder={String(label)}
                          placeholderTextColor="#94A3B8"
                          value={String(val)}
                          onChangeText={setter as (v: string) => void}
                        />
                      </View>
                    ))}
                    <TextInput
                      className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900"
                      placeholder="Explanation shown after answering"
                      placeholderTextColor="#94A3B8"
                      value={explanation}
                      onChangeText={setExplanation}
                    />
                    <View className="flex-row items-center justify-between">
                      <Text className="text-xs font-semibold text-[#0F1E36]">
                        National Exam Question
                      </Text>
                      <Switch value={isExam} onValueChange={setIsExam} />
                    </View>
                    <Pressable
                      onPress={handleCreateQuestion}
                      className="min-h-[46px] items-center justify-center rounded-xl bg-[#2563EB]">
                      <Text className="text-xs font-bold text-white">Add Practice Question</Text>
                    </Pressable>
                  </>
                )}
              </>
            )}
          </View>

          {tab === 'files'
            ? materials.map((m) => (
                <View
                  key={m.id}
                  className="flex-row items-center justify-between rounded-2xl border border-slate-200 bg-white p-4">
                  <View className="flex-1 pr-3">
                    <Text className="text-[11px] font-bold uppercase text-[#2563EB]">
                      {formatSubjectLabel(m.subject)} · {formatGradeLabel(m.grade)} · {m.category} ·{' '}
                      {m.is_pro ? 'PRO' : 'FREE'}
                    </Text>
                    <Text className="mt-0.5 text-sm font-bold text-[#0F1E36]">{m.title}</Text>
                    <Text className="mt-0.5 text-[11px] text-slate-500">
                      {m.exam_year ? `Year: ${m.exam_year} · ` : ''}
                      {m.storage_path}
                    </Text>
                  </View>
                  <Pressable onPress={() => void handleDeleteMaterial(m)} className="p-2">
                    <Trash2 size={18} color="#DC2626" />
                  </Pressable>
                </View>
              ))
            : tab === 'videos'
              ? videos.map((v) => (
                  <View
                    key={v.id}
                    className="flex-row items-center justify-between rounded-2xl border border-slate-200 bg-white p-4">
                    <View className="flex-1 pr-3">
                      <Text className="text-[11px] font-bold uppercase text-[#2563EB]">
                        {v.subject} · {formatGradeLabel(v.grade)} · {v.is_pro ? 'PRO' : 'FREE'}
                      </Text>
                      <Text className="mt-0.5 text-sm font-bold text-[#0F1E36]">{v.title}</Text>
                      <Text className="mt-0.5 text-[11px] text-slate-500">
                        ID: {v.youtube_video_id}
                      </Text>
                    </View>
                    <Pressable onPress={() => void handleDeleteVideo(v.id)} className="p-2">
                      <Trash2 size={18} color="#DC2626" />
                    </Pressable>
                  </View>
                ))
              : tab === 'lessons'
                ? lessons.map((item) => (
                    <View key={item.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                      <View className="flex-row items-center justify-between">
                        <Text className="text-[11px] font-bold uppercase text-[#2563EB]">
                          {item.subject} · {formatGradeLabel(item.grade)}
                        </Text>
                        <Pressable
                          onPress={() => void handleToggleLessonStatus(item)}
                          className="rounded-full bg-slate-100 px-3 py-1">
                          <Text className="text-[11px] font-bold uppercase text-[#0F1E36]">
                            {item.review_status}
                          </Text>
                        </Pressable>
                      </View>
                      <Text className="mt-1 text-sm font-bold text-[#0F1E36]">{item.title}</Text>
                    </View>
                  ))
                : questions.map((q) => (
                    <View key={q.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                      <Text className="text-[11px] font-bold uppercase text-[#2563EB]">
                        {q.subject} · {formatGradeLabel(q.grade)} · {q.topic}
                      </Text>
                      <Text className="mt-1 text-sm font-semibold text-[#0F1E36]">
                        {q.question}
                      </Text>
                    </View>
                  ))}
        </View>
      )}
    </ScrollView>
  );
}

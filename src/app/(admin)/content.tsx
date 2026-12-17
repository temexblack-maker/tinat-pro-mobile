import * as DocumentPicker from 'expo-document-picker';
import { FileUp, GraduationCap, Plus, Sparkles, Trash2, Trophy, Video } from 'lucide-react-native';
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
import { invokeEdgeFunction, uriToArrayBuffer } from '@/lib/edge-functions';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';
import type {
  ChampionshipQuestion,
  GradeLevel,
  PracticeQuestion,
  StudyMaterial,
  StudyMaterialCategory,
  VideoTutorial,
  WeeklyChampionship,
} from '@/types/database';
import { formatMathText } from '@/utils/formatMathText';

type ContentTab = 'files' | 'videos' | 'euee' | 'championship' | 'announcements';

const MATERIAL_CATEGORIES: StudyMaterialCategory[] = [
  'Past Exam',
  'Study Notes',
  'Formula Sheet',
  'Practice Worksheet',
];

function splitTextIntoBatches(raw: string, maxChars = 2200): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChars) return [trimmed];

  const lines = trimmed.split(/\r?\n/);
  const batches: string[] = [];
  let current = '';

  for (const line of lines) {
    if (current.length + line.length + 1 > maxChars && current.trim().length > 0) {
      batches.push(current.trim());
      current = line;
    } else {
      current = current ? `${current}\n${line}` : line;
    }
  }
  if (current.trim().length > 0) {
    batches.push(current.trim());
  }
  return batches;
}

function normalizeParsedQuestions(
  rawList: Partial<ChampionshipQuestion>[] | undefined,
  subjectId: string
): ChampionshipQuestion[] {
  return (rawList ?? [])
    .filter(
      (q) =>
        typeof q.question === 'string' &&
        Array.isArray(q.options) &&
        q.options.length >= 2 &&
        typeof q.correct_index === 'number'
    )
    .map((q) => ({
      question: formatMathText(q.question!.trim()),
      options: q.options!.slice(0, 4).map((o) => formatMathText(String(o).trim())),
      correct_index: Math.max(0, Math.min(3, q.correct_index!)),
      explanation: formatMathText((q.explanation ?? '').trim()),
      subject: subjectId,
    }));
}

export default function AdminContentScreen() {
  const { session } = useApp();
  const [tab, setTab] = useState<ContentTab>('files');
  const [statusMsg, setStatusMsg] = useState('');

  // Shared subject / grade selectors
  const [subject, setSubject] = useState('mathematics');
  const [grade, setGrade] = useState<GradeLevel | 'top_scorers'>('12');

  // Videos & Top Scorers Talks state
  const [videos, setVideos] = useState<VideoTutorial[]>([]);
  const [videoTitle, setVideoTitle] = useState('');
  const [videoMediaType, setVideoMediaType] = useState<'video' | 'audio'>('video');
  const [youtubeInput, setYoutubeInput] = useState('');
  const [audioUrlInput, setAudioUrlInput] = useState('');
  const [audioUploadBusy, setAudioUploadBusy] = useState(false);
  const [videoIsPro, setVideoIsPro] = useState(true);

  // Files / Books state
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

  // Weekly Championship builder state
  const [championships, setChampionships] = useState<WeeklyChampionship[]>([]);
  const [champWinners, setChampWinners] = useState<
    Record<string, { userId: string; name: string; score: number }>
  >({});
  const [awardingChampId, setAwardingChampId] = useState<string | null>(null);
  const [champTitle, setChampTitle] = useState('National EUEE Mock Exam');
  const [champStartsAtInput, setChampStartsAtInput] = useState('');
  const [champDurationMin, setChampDurationMin] = useState('20');
  const [champQuestions, setChampQuestions] = useState<ChampionshipQuestion[]>([]);
  const [champAiBusy, setChampAiBusy] = useState(false);
  const [champSaveBusy, setChampSaveBusy] = useState(false);

  // Admin EUEE Exam Uploader state
  const [eueeQuestionsList, setEueeQuestionsList] = useState<PracticeQuestion[]>([]);
  const [eueeYearInput, setEueeYearInput] = useState<number>(2017);
  const [eueeChapterInput, setEueeChapterInput] = useState<string>('Chapter 1');
  const [rawPasteText, setRawPasteText] = useState('');
  const [parsedBulkList, setParsedBulkList] = useState<ChampionshipQuestion[]>([]);
  const [bulkParseBusy, setBulkParseBusy] = useState(false);
  const [bulkPublishBusy, setBulkPublishBusy] = useState(false);
  const [eueeQText, setEueeQText] = useState('');
  const [eueeOpt0, setEueeOpt0] = useState('');
  const [eueeOpt1, setEueeOpt1] = useState('');
  const [eueeOpt2, setEueeOpt2] = useState('');
  const [eueeOpt3, setEueeOpt3] = useState('');
  const [eueeCorrectIdx, setEueeCorrectIdx] = useState(0);
  const [eueeExp, setEueeExp] = useState('');
  const [eueeSaveBusy, setEueeSaveBusy] = useState(false);

  const loadAll = useCallback(async () => {
    const [vRes, mRes, cRes, eRes, aRes] = await Promise.all([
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
        .from('weekly_championships')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(15),
      supabase
        .from('euee_questions')
        .select('*')
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(30),
      supabase
        .from('announcements')
        .select('id, title, body, created_at')
        .order('created_at', { ascending: false })
        .limit(20),
    ]);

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

    if (cRes.data) {
      const champList = cRes.data as WeeklyChampionship[];
      setChampionships(champList);
      const winnersMap: Record<string, { userId: string; name: string; score: number }> = {};
      await Promise.all(
        champList.map(async (c) => {
          const { data: topRow } = await supabase
            .from('championship_attempts')
            .select('user_id, score')
            .eq('championship_id', c.id)
            .order('score', { ascending: false })
            .order('time_taken_seconds', { ascending: true })
            .limit(1)
            .maybeSingle();
          if (topRow?.user_id) {
            const { data: prof } = await supabase
              .from('profiles')
              .select('full_name, nickname')
              .eq('id', topRow.user_id)
              .maybeSingle();
            winnersMap[c.id] = {
              userId: topRow.user_id,
              name: prof?.full_name || prof?.nickname || 'Top Student',
              score: topRow.score,
            };
          }
        })
      );
      setChampWinners(winnersMap);
    }

    if (eRes.data) setEueeQuestionsList(eRes.data as PracticeQuestion[]);
    if (aRes.data) setAnnouncements(aRes.data);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handlePickAndUploadPodcastAudio() {
    const picked = await DocumentPicker.getDocumentAsync({
      type: ['audio/*'],
      copyToCacheDirectory: true,
    });
    if (picked.canceled || !picked.assets[0]) return;

    const asset = picked.assets[0];
    setAudioUploadBusy(true);
    setStatusMsg('');
    try {
      const mimeType = asset.mimeType ?? 'audio/mpeg';
      const safeName = asset.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const storagePath = `top_scorers/podcasts/${Date.now()}_${safeName}`;
      const buffer = await uriToArrayBuffer(asset.uri);

      const { error: uploadErr } = await supabase.storage
        .from('study-materials')
        .upload(storagePath, buffer, { contentType: mimeType, upsert: false });

      if (uploadErr) throw new Error(uploadErr.message);

      const { data: pubData } = supabase.storage
        .from('study-materials')
        .getPublicUrl(storagePath);
      if (!pubData?.publicUrl) {
        throw new Error('Uploaded audio, but failed to generate public URL.');
      }

      setAudioUrlInput(pubData.publicUrl);
      setStatusMsg(`Audio uploaded! URL populated (${asset.name}).`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Audio upload failed.');
    } finally {
      setAudioUploadBusy(false);
    }
  }

  async function handleSaveVideo() {
    if (!videoTitle.trim()) {
      setStatusMsg('Title is required.');
      return;
    }

    const effectiveSubject = grade === 'top_scorers' ? 'aptitude' : subject;

    if (videoMediaType === 'audio') {
      const cleanAudioUrl = audioUrlInput.trim();
      if (!cleanAudioUrl || !/^https?:\/\//i.test(cleanAudioUrl)) {
        setStatusMsg('Enter a valid Audio URL (https://...) or upload an audio file.');
        return;
      }

      let { error } = await supabase.from('video_tutorials').insert({
        subject: effectiveSubject,
        grade,
        title: videoTitle.trim(),
        media_type: 'audio',
        audio_url: cleanAudioUrl,
        youtube_url: cleanAudioUrl,
        youtube_video_id: 'audio',
        is_pro: videoIsPro,
        created_by: session?.user?.id ?? null,
      });

      if (error && error.message.toLowerCase().includes('column')) {
        const retry = await supabase.from('video_tutorials').insert({
          subject: effectiveSubject,
          grade,
          title: videoTitle.trim(),
          youtube_url: cleanAudioUrl,
          youtube_video_id: 'audio',
          is_pro: videoIsPro,
          created_by: session?.user?.id ?? null,
        });
        error = retry.error;
      }

      if (error) {
        setStatusMsg(error.message);
        return;
      }
      setVideoTitle('');
      setAudioUrlInput('');
      setStatusMsg('Audio Podcast saved!');
      await loadAll();
      return;
    }

    const extractedId = extractYouTubeVideoId(youtubeInput);
    if (!extractedId) {
      setStatusMsg('Enter a valid YouTube URL or 11-character YouTube Video ID.');
      return;
    }

    const fullUrl = youtubeInput.trim().startsWith('http')
      ? youtubeInput.trim()
      : `https://www.youtube.com/watch?v=${extractedId}`;

    let { error } = await supabase.from('video_tutorials').insert({
      subject: effectiveSubject,
      grade,
      title: videoTitle.trim(),
      media_type: 'video',
      youtube_url: fullUrl,
      youtube_video_id: extractedId,
      is_pro: videoIsPro,
      created_by: session?.user?.id ?? null,
    });

    if (error && error.message.toLowerCase().includes('column')) {
      const retry = await supabase.from('video_tutorials').insert({
        subject: effectiveSubject,
        grade,
        title: videoTitle.trim(),
        youtube_url: fullUrl,
        youtube_video_id: extractedId,
        is_pro: videoIsPro,
        created_by: session?.user?.id ?? null,
      });
      error = retry.error;
    }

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
      const validYear = parsedYear !== null && Number.isFinite(parsedYear) ? parsedYear : null;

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
        { text: 'Upload', onPress: () => void executeFileUpload() },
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

  async function handleAutoGenerateChampionship() {
    setChampAiBusy(true);
    setStatusMsg('');
    try {
      const subjectName = formatSubjectLabel(subject);
      const boundedPrompt =
        `Generate 15 challenging Ethiopian Grade 12 EUEE exam multiple-choice questions for ${subjectName} as strict JSON {"questions":[{"question":"...","options":["...","...","...","..."],"correct_index":0,"explanation":"..."}]}. NEVER output LaTeX syntax or dollar signs ($, \\frac, \\lim, \\cdot); use clean readable Unicode text.`
          .trim()
          .slice(0, 3500);

      const res = await invokeEdgeFunction<{
        questions?: ChampionshipQuestion[];
        reply?: string;
      }>(
        'ai-tutor',
        {
          mode: 'generate_quiz',
          prompt: boundedPrompt,
          grade: '12',
          subject,
          chapter: 'EUEE National Exam',
          topic: 'EUEE Mixed Topics',
          difficulty: 'hard',
          count: 15,
          language: 'en',
        },
        { timeoutMs: 25_000 }
      );

      let list = res.questions;
      if ((!list || list.length === 0) && res.reply) {
        const match = res.reply.match(/\{[\s\S]*\}/);
        if (match) {
          const parsed = JSON.parse(match[0]) as { questions?: ChampionshipQuestion[] };
          list = parsed.questions;
        }
      }

      const clean = normalizeParsedQuestions(list, subject).slice(0, 15);
      if (clean.length === 0) {
        throw new Error('AI did not return valid championship questions. Try again.');
      }

      setChampQuestions(clean);
      setStatusMsg(`Generated ${clean.length} EUEE Championship questions ready to publish!`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to generate questions.');
    } finally {
      setChampAiBusy(false);
    }
  }

  function formatLocalDateTimeInput(date: Date): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
      date.getHours()
    )}:${pad(date.getMinutes())}`;
  }

  function parseLocalDateTimeInput(raw: string): Date | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const isoCandidate = trimmed.includes(' ') ? trimmed.replace(' ', 'T') : trimmed;
    const parsed = new Date(isoCandidate);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
  }

  async function handlePublishChampionship() {
    if (!champTitle.trim()) {
      setStatusMsg('Enter a championship title.');
      return;
    }
    if (champQuestions.length === 0) {
      setStatusMsg('Tap "Auto-Generate 15 EUEE Questions with AI" first.');
      return;
    }

    setChampSaveBusy(true);
    setStatusMsg('');
    try {
      await supabase
        .from('weekly_championships')
        .update({ is_active: false })
        .eq('is_active', true);

      const durationMin = Math.max(5, Number.parseInt(champDurationMin, 10) || 20);
      const timeLimitSec = durationMin * 60;
      const startDate = parseLocalDateTimeInput(champStartsAtInput) ?? new Date();
      const endDate = new Date(startDate.getTime() + timeLimitSec * 1000);

      const { error } = await supabase.from('weekly_championships').insert({
        title: champTitle.trim(),
        subject,
        grade: '12',
        duration_seconds: timeLimitSec,
        time_limit_seconds: timeLimitSec,
        starts_at: startDate.toISOString(),
        ends_at: endDate.toISOString(),
        questions: champQuestions,
        is_active: true,
      });

      if (error) throw new Error(error.message);

      setChampQuestions([]);
      setStatusMsg(
        `Published "${champTitle.trim()}" (${formatLocalDateTimeInput(startDate)}, ${durationMin}m)!`
      );
      await loadAll();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to publish championship.');
    } finally {
      setChampSaveBusy(false);
    }
  }

  async function handleAwardChampionWinner(champ: WeeklyChampionship) {
    const winner = champWinners[champ.id];
    if (!winner) {
      setStatusMsg('No attempts recorded for this championship yet.');
      return;
    }
    setAwardingChampId(champ.id);
    setStatusMsg('');
    try {
      let rpcRes = await supabase.rpc('award_weekly_champion_pro', {
        p_user_id: winner.userId,
        p_days: 7,
      });
      if (rpcRes.error) {
        rpcRes = await supabase.rpc('award_weekly_champion_pro', {
          user_id: winner.userId,
          days: 7,
        });
      }
      if (rpcRes.error) throw new Error(rpcRes.error.message);
      setStatusMsg(`Awarded 7-Day Pro to #1 Champion ${winner.name} (${winner.score} pts)!`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to award champion prize.');
    } finally {
      setAwardingChampId(null);
    }
  }

  async function handleToggleChampionshipActive(item: WeeklyChampionship) {
    if (!item.is_active) {
      await supabase
        .from('weekly_championships')
        .update({ is_active: false })
        .eq('is_active', true);
    }
    await supabase
      .from('weekly_championships')
      .update({ is_active: !item.is_active })
      .eq('id', item.id);
    await loadAll();
  }

  async function handleDeleteChampionship(id: string) {
    await supabase.from('weekly_championships').delete().eq('id', id);
    await loadAll();
  }

  async function handleSaveSingleEueeQuestion() {
    if (!eueeQText.trim() || !eueeOpt0.trim() || !eueeOpt1.trim()) {
      setStatusMsg('Question text and at least Options A & B are required.');
      return;
    }
    setEueeSaveBusy(true);
    setStatusMsg('');
    try {
      const options = [eueeOpt0.trim(), eueeOpt1.trim(), eueeOpt2.trim(), eueeOpt3.trim()]
        .filter(Boolean)
        .map((o) => formatMathText(o));
      const { error } = await supabase.from('euee_questions').insert({
        subject,
        grade: 'exam_prep',
        topic: eueeChapterInput,
        chapter: eueeChapterInput,
        exam_year: eueeYearInput,
        question: formatMathText(eueeQText.trim()),
        options,
        correct_index: Math.min(eueeCorrectIdx, Math.max(0, options.length - 1)),
        explanation: formatMathText(eueeExp.trim()),
        is_exam_question: true,
        review_status: 'reviewed',
      });
      if (error) throw new Error(error.message);
      setEueeQText('');
      setEueeOpt0('');
      setEueeOpt1('');
      setEueeOpt2('');
      setEueeOpt3('');
      setEueeExp('');
      setStatusMsg(`Saved EUEE ${eueeYearInput} E.C. question to euee_questions!`);
      await loadAll();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to save EUEE question.');
    } finally {
      setEueeSaveBusy(false);
    }
  }

  async function handleParseBulkEuee() {
    const raw = rawPasteText.trim();
    if (!raw) {
      setStatusMsg('Paste 50+ exam questions (JSON or raw text) before parsing.');
      return;
    }

    // Fast path: if raw JSON is pasted, parse directly with zero AI latency
    if (raw.startsWith('[') || raw.startsWith('{')) {
      try {
        const parsedJson = JSON.parse(raw) as
          | Partial<ChampionshipQuestion>[]
          | { questions?: Partial<ChampionshipQuestion>[] };
        const list = Array.isArray(parsedJson) ? parsedJson : parsedJson.questions;
        const cleanJson = normalizeParsedQuestions(list, subject);
        if (cleanJson.length > 0) {
          setParsedBulkList(cleanJson);
          setStatusMsg(
            `Parsed ${cleanJson.length} questions directly from JSON! Review preview and tap Publish All.`
          );
          return;
        }
      } catch {
        // Not strict JSON — continue to AI batch parsing
      }
    }

    const batches = splitTextIntoBatches(raw, 2200);
    setBulkParseBusy(true);
    setStatusMsg(`Parsing ${batches.length} batch${batches.length > 1 ? 'es' : ''} with AI...`);

    try {
      const aggregated: ChampionshipQuestion[] = [];
      for (let i = 0; i < batches.length; i += 1) {
        setStatusMsg(`Parsing batch ${i + 1} of ${batches.length} with AI...`);
        const prompt =
          `Extract EVERY multiple-choice question from this Ethiopian EUEE exam text into strict JSON {"questions":[{"question":"string","options":["A","B","C","D"],"correct_index":0,"explanation":"string"}]}. NEVER output LaTeX syntax or dollar signs ($, \\frac, \\lim, \\cdot); write clean readable Unicode math.\n\nTEXT:\n${batches[i]}`.slice(
            0,
            3500
          );

        const res = await invokeEdgeFunction<{
          questions?: ChampionshipQuestion[];
          reply?: string;
        }>(
          'ai-tutor',
          {
            mode: 'chat',
            subject,
            grade: '12',
            language: 'en',
            prompt,
          },
          { timeoutMs: 25_000 }
        );

        let list = res.questions;
        if ((!list || list.length === 0) && res.reply) {
          const match = res.reply.match(/\{[\s\S]*\}/);
          if (match) {
            const parsed = JSON.parse(match[0]) as { questions?: ChampionshipQuestion[] };
            list = parsed.questions;
          }
        }
        aggregated.push(...normalizeParsedQuestions(list, subject));
      }

      if (aggregated.length === 0) {
        throw new Error('Could not parse structured A/B/C/D questions from that text.');
      }

      setParsedBulkList(aggregated);
      setStatusMsg(
        `Parsed ${aggregated.length} EUEE questions across ${batches.length} batch${batches.length > 1 ? 'es' : ''}! Tap Publish All.`
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Bulk AI parsing failed.');
    } finally {
      setBulkParseBusy(false);
    }
  }

  async function handlePublishBulkEuee() {
    if (parsedBulkList.length === 0) return;
    setBulkPublishBusy(true);
    setStatusMsg('');
    try {
      const payload = parsedBulkList.map((q) => ({
        subject,
        grade: 'exam_prep',
        topic: eueeChapterInput,
        chapter: eueeChapterInput,
        exam_year: eueeYearInput,
        question: q.question,
        options: q.options,
        correct_index: q.correct_index,
        explanation: q.explanation || '',
        is_exam_question: true,
        review_status: 'reviewed',
      }));

      const { error } = await supabase.from('euee_questions').insert(payload);
      if (error) throw new Error(error.message);

      setParsedBulkList([]);
      setRawPasteText('');
      setStatusMsg(`Published ${payload.length} questions into euee_questions!`);
      await loadAll();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Publish failed.');
    } finally {
      setBulkPublishBusy(false);
    }
  }

  async function handleDeleteEueeQuestion(id: string) {
    await supabase
      .from('euee_questions')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', id);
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
        <View className="flex-row gap-1 rounded-xl bg-slate-200 p-1">
          {(
            [
              ['files', 'Files / Books'],
              ['videos', 'Videos'],
              ['euee', 'EUEE Exams'],
              ['championship', 'Championship'],
              ['announcements', 'Notices'],
            ] as [ContentTab, string][]
          ).map(([key, label]) => (
            <Pressable
              key={key}
              onPress={() => {
                setTab(key);
                if (key !== 'videos' && grade === 'top_scorers') {
                  setGrade('12');
                }
              }}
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

      {tab === 'euee' ? (
        <View className="mt-4 gap-4">
          {/* Shared Subject / Year / Chapter Selector */}
          <View className="gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <View className="flex-row items-center gap-2">
              <GraduationCap size={18} color="#2563EB" />
              <Text className="text-base font-bold text-[#0F1E36]">EUEE Exam Uploader</Text>
            </View>

            <Text className="text-xs font-semibold text-slate-600">Subject</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View className="flex-row gap-1.5">
                {SUBJECTS.map((s) => (
                  <Pressable
                    key={s.id}
                    onPress={() => setSubject(s.id)}
                    className={`rounded-full px-3 py-1.5 ${
                      subject === s.id ? 'bg-[#0F1E36]' : 'bg-slate-100'
                    }`}>
                    <Text
                      className={`text-xs font-semibold ${
                        subject === s.id ? 'text-white' : 'text-slate-700'
                      }`}>
                      {s.name}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>

            <Text className="text-xs font-semibold text-slate-600">Exam Year</Text>
            <View className="flex-row flex-wrap gap-1.5">
              {[2014, 2015, 2016, 2017, 2018].map((yr) => (
                <Pressable
                  key={yr}
                  onPress={() => setEueeYearInput(yr)}
                  className={`rounded-xl px-3 py-1.5 ${
                    eueeYearInput === yr ? 'bg-[#2563EB]' : 'bg-slate-100'
                  }`}>
                  <Text
                    className={`text-xs font-semibold ${
                      eueeYearInput === yr ? 'text-white' : 'text-slate-700'
                    }`}>
                    {yr} E.C.
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text className="text-xs font-semibold text-slate-600">Chapter</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View className="flex-row gap-1.5">
                {Array.from({ length: 10 }, (_, idx) => `Chapter ${idx + 1}`).map((ch) => (
                  <Pressable
                    key={ch}
                    onPress={() => setEueeChapterInput(ch)}
                    className={`rounded-full px-3 py-1.5 ${
                      eueeChapterInput === ch ? 'bg-[#0F1E36]' : 'bg-slate-100'
                    }`}>
                    <Text
                      className={`text-xs font-semibold ${
                        eueeChapterInput === ch ? 'text-white' : 'text-slate-700'
                      }`}>
                      {ch}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>
          </View>

          {/* PRIMARY METHOD: Bulk Importer (50+ Questions / JSON / Text -> Batch AI Parse) */}
          <View className="gap-3 rounded-2xl border-2 border-indigo-200 bg-white p-4">
            <View className="flex-row items-center gap-2">
              <Sparkles size={17} color="#4F46E5" />
              <Text className="text-sm font-bold text-[#0F1E36]">
                Bulk Importer (50+ Questions / JSON / Text)
              </Text>
            </View>
            <Text className="text-xs text-slate-500">
              Paste raw exam questions or JSON below. Large pastes are split automatically into
              10–15 question AI batches so an entire exam parses smoothly.
            </Text>
            <TextInput
              className="min-h-[140px] rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-900"
              placeholder="Paste raw past exam text (50+ questions) or JSON array here..."
              placeholderTextColor="#94A3B8"
              multiline
              textAlignVertical="top"
              value={rawPasteText}
              onChangeText={setRawPasteText}
            />
            <Pressable
              onPress={() => void handleParseBulkEuee()}
              disabled={bulkParseBusy}
              className="min-h-[46px] flex-row items-center justify-center gap-2 rounded-xl bg-[#0F1E36]">
              {bulkParseBusy ? (
                <ActivityIndicator color="#D9A441" />
              ) : (
                <>
                  <Sparkles size={15} color="#D9A441" />
                  <Text className="text-xs font-bold text-white">Parse with AI in Batches</Text>
                </>
              )}
            </Pressable>

            {parsedBulkList.length > 0 ? (
              <View className="gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                <Text className="text-xs font-bold text-emerald-900">
                  Preview: {parsedBulkList.length} parsed questions
                </Text>
                {parsedBulkList.slice(0, 6).map((q, idx) => (
                  <Text key={idx} className="text-[11px] text-emerald-900" numberOfLines={2}>
                    {idx + 1}. {q.question} (Ans: {['A', 'B', 'C', 'D'][q.correct_index]})
                  </Text>
                ))}
                {parsedBulkList.length > 6 ? (
                  <Text className="text-[10px] font-semibold text-emerald-700">
                    +{parsedBulkList.length - 6} more ready to publish
                  </Text>
                ) : null}
                <Pressable
                  onPress={() => void handlePublishBulkEuee()}
                  disabled={bulkPublishBusy}
                  className="mt-1 min-h-[44px] items-center justify-center rounded-xl bg-[#059669]">
                  {bulkPublishBusy ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text className="text-xs font-bold text-white">
                      Publish All ({parsedBulkList.length})
                    </Text>
                  )}
                </Pressable>
              </View>
            ) : null}
          </View>

          {/* Secondary Method: Single Question Form */}
          <View className="gap-2.5 rounded-2xl border border-slate-200 bg-white p-4">
            <Text className="text-sm font-bold text-[#0F1E36]">Single EUEE Question</Text>
            <TextInput
              className="min-h-[70px] rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-900"
              placeholder="Enter EUEE question prompt..."
              placeholderTextColor="#94A3B8"
              multiline
              textAlignVertical="top"
              value={eueeQText}
              onChangeText={setEueeQText}
            />
            {[
              { label: 'Option A', val: eueeOpt0, set: setEueeOpt0, idx: 0 },
              { label: 'Option B', val: eueeOpt1, set: setEueeOpt1, idx: 1 },
              { label: 'Option C', val: eueeOpt2, set: setEueeOpt2, idx: 2 },
              { label: 'Option D', val: eueeOpt3, set: setEueeOpt3, idx: 3 },
            ].map((row) => (
              <View key={row.label} className="flex-row items-center gap-2">
                <Pressable
                  onPress={() => setEueeCorrectIdx(row.idx)}
                  className={`h-9 w-9 items-center justify-center rounded-full border ${
                    eueeCorrectIdx === row.idx
                      ? 'border-emerald-600 bg-emerald-600'
                      : 'border-slate-300 bg-white'
                  }`}>
                  <Text
                    className={`text-xs font-bold ${
                      eueeCorrectIdx === row.idx ? 'text-white' : 'text-slate-600'
                    }`}>
                    {['A', 'B', 'C', 'D'][row.idx]}
                  </Text>
                </Pressable>
                <TextInput
                  className="min-h-[42px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                  placeholder={row.label}
                  placeholderTextColor="#94A3B8"
                  value={row.val}
                  onChangeText={row.set}
                />
              </View>
            ))}
            <TextInput
              className="min-h-[56px] rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-900"
              placeholder="Explanation (optional)"
              placeholderTextColor="#94A3B8"
              multiline
              value={eueeExp}
              onChangeText={setEueeExp}
            />
            <Pressable
              onPress={() => void handleSaveSingleEueeQuestion()}
              disabled={eueeSaveBusy}
              className="min-h-[46px] items-center justify-center rounded-xl bg-[#2563EB]">
              {eueeSaveBusy ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text className="text-sm font-bold text-white">Save EUEE Question</Text>
              )}
            </Pressable>
          </View>

          {eueeQuestionsList.map((eq) => (
            <View
              key={eq.id}
              className="flex-row items-center justify-between rounded-2xl border border-slate-200 bg-white p-4">
              <View className="flex-1 pr-3">
                <Text className="text-[11px] font-bold uppercase text-[#2563EB]">
                  {formatSubjectLabel(eq.subject)} · {eq.exam_year ?? 'EUEE'} E.C. ·{' '}
                  {eq.chapter || eq.topic}
                </Text>
                <Text className="mt-0.5 text-sm font-semibold text-[#0F1E36]">
                  {formatMathText(eq.question)}
                </Text>
              </View>
              <Pressable onPress={() => void handleDeleteEueeQuestion(eq.id)} className="p-2">
                <Trash2 size={16} color="#DC2626" />
              </Pressable>
            </View>
          ))}
        </View>
      ) : tab === 'championship' ? (
        <View className="mt-4 gap-3">
          <View className="gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <View className="flex-row items-center gap-2">
              <Trophy size={18} color="#D9A441" />
              <Text className="text-base font-bold text-[#0F1E36]">
                Create Weekly Championship
              </Text>
            </View>

            <Text className="text-xs font-semibold text-slate-600">Subject Focus</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View className="flex-row gap-1.5">
                {SUBJECTS.map((s) => (
                  <Pressable
                    key={s.id}
                    onPress={() => setSubject(s.id)}
                    className={`rounded-full px-3 py-1.5 ${
                      subject === s.id ? 'bg-[#0F1E36]' : 'bg-slate-100'
                    }`}>
                    <Text
                      className={`text-xs font-semibold ${
                        subject === s.id ? 'text-white' : 'text-slate-700'
                      }`}>
                      {s.name}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>

            <View>
              <Text className="mb-1 text-xs font-semibold text-slate-600">Contest Title</Text>
              <TextInput
                className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                placeholder="e.g. Week 4 EUEE Physics Showdown"
                placeholderTextColor="#94A3B8"
                value={champTitle}
                onChangeText={setChampTitle}
              />
            </View>

            <View>
              <Text className="mb-1 text-xs font-semibold text-slate-600">
                Start Date &amp; Time (YYYY-MM-DD HH:mm)
              </Text>
              <TextInput
                className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                placeholder="Leave blank for immediate, or e.g. 2026-12-20 14:00"
                placeholderTextColor="#94A3B8"
                value={champStartsAtInput}
                onChangeText={setChampStartsAtInput}
              />
              <View className="mt-2 flex-row flex-wrap gap-1.5">
                {[
                  { label: 'Live Now', getDate: () => new Date() },
                  { label: 'In 15m', getDate: () => new Date(Date.now() + 15 * 60_000) },
                  { label: 'In 1h', getDate: () => new Date(Date.now() + 60 * 60_000) },
                  {
                    label: 'Tomorrow 9AM',
                    getDate: () => {
                      const d = new Date(Date.now() + 86400_000);
                      d.setHours(9, 0, 0, 0);
                      return d;
                    },
                  },
                ].map((preset) => (
                  <Pressable
                    key={preset.label}
                    onPress={() => setChampStartsAtInput(formatLocalDateTimeInput(preset.getDate()))}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1">
                    <Text className="text-[11px] font-semibold text-[#0F1E36]">
                      {preset.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <View>
              <Text className="mb-1 text-xs font-semibold text-slate-600">
                Time Limit (Minutes)
              </Text>
              <TextInput
                className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                keyboardType="numeric"
                value={champDurationMin}
                onChangeText={setChampDurationMin}
              />
            </View>

            <Pressable
              onPress={() => void handleAutoGenerateChampionship()}
              disabled={champAiBusy}
              className="min-h-[46px] flex-row items-center justify-center gap-2 rounded-xl bg-[#0F1E36]">
              {champAiBusy ? (
                <ActivityIndicator color="#D9A441" />
              ) : (
                <>
                  <Sparkles size={16} color="#D9A441" />
                  <Text className="text-xs font-bold text-white">
                    Auto-Generate 15 EUEE Questions with AI
                  </Text>
                </>
              )}
            </Pressable>

            {champQuestions.length > 0 ? (
              <View className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                <Text className="text-xs font-bold text-emerald-900">
                  {champQuestions.length} EUEE questions ready!
                </Text>
                <Text className="mt-1 text-[11px] text-emerald-800" numberOfLines={2}>
                  Sample Q1: {champQuestions[0]?.question}
                </Text>
              </View>
            ) : null}

            <Pressable
              onPress={() => void handlePublishChampionship()}
              disabled={champSaveBusy || champQuestions.length === 0}
              className="min-h-[48px] items-center justify-center rounded-xl bg-[#2563EB] disabled:opacity-50">
              {champSaveBusy ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text className="text-sm font-bold text-white">
                  Publish Active Weekly Championship
                </Text>
              )}
            </Pressable>
          </View>

          {championships.map((c) => {
            const winner = champWinners[c.id];
            const isFinished =
              !c.is_active ||
              (c.ends_at ? new Date(c.ends_at).getTime() <= Date.now() : false);
            return (
              <View
                key={c.id}
                className="gap-2.5 rounded-2xl border border-slate-200 bg-white p-4">
                <View className="flex-row items-center justify-between">
                  <View className="flex-1 pr-3">
                    <Text className="text-[11px] font-bold uppercase text-[#2563EB]">
                      {c.subject ? formatSubjectLabel(c.subject) : 'General'} ·{' '}
                      {Array.isArray(c.questions) ? c.questions.length : 0} Qs ·{' '}
                      {Math.round(((c.time_limit_seconds ?? c.duration_seconds) || 1200) / 60)}m
                    </Text>
                    <Text className="mt-0.5 text-sm font-bold text-[#0F1E36]">{c.title}</Text>
                    {c.starts_at ? (
                      <Text className="mt-0.5 text-[11px] text-slate-500">
                        Starts: {new Date(c.starts_at).toLocaleString()}
                      </Text>
                    ) : null}
                  </View>
                  <View className="flex-row items-center gap-2">
                    <Pressable
                      onPress={() => void handleToggleChampionshipActive(c)}
                      className={`rounded-full px-3 py-1 ${
                        c.is_active ? 'bg-emerald-100' : 'bg-slate-100'
                      }`}>
                      <Text
                        className={`text-[11px] font-bold uppercase ${
                          c.is_active ? 'text-emerald-800' : 'text-slate-600'
                        }`}>
                        {c.is_active ? 'ACTIVE' : 'ENDED'}
                      </Text>
                    </Pressable>
                    <Pressable onPress={() => void handleDeleteChampionship(c.id)} className="p-2">
                      <Trash2 size={16} color="#DC2626" />
                    </Pressable>
                  </View>
                </View>

                {winner && isFinished ? (
                  <Pressable
                    onPress={() => void handleAwardChampionWinner(c)}
                    disabled={awardingChampId === c.id}
                    className="min-h-[40px] flex-row items-center justify-center gap-1.5 rounded-xl bg-[#0F1E36] px-3">
                    {awardingChampId === c.id ? (
                      <ActivityIndicator size="small" color="#D9A441" />
                    ) : (
                      <>
                        <Trophy size={14} color="#D9A441" />
                        <Text className="text-xs font-bold text-[#D9A441]">
                          Award 7-Day Pro to #1 ({winner.name} · {winner.score} pts)
                        </Text>
                      </>
                    )}
                  </Pressable>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : tab === 'announcements' ? (
        <View className="mt-4 gap-3">
          <View className="gap-3 rounded-2xl border border-slate-200 bg-white p-4">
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
          {/* Shared subject & grade selectors for Files / Books and Videos */}
          <View className="gap-2.5 rounded-2xl border border-slate-200 bg-white p-4">
            <Text className="text-[11px] font-bold uppercase text-slate-500">Subject</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View className="flex-row gap-2">
                {SUBJECTS.map((s) => (
                  <Pressable
                    key={s.id}
                    onPress={() => setSubject(s.id)}
                    className={`rounded-full px-3 py-1.5 ${
                      subject === s.id ? 'bg-[#2563EB]' : 'bg-slate-100'
                    }`}>
                    <Text
                      className={`text-xs font-semibold ${
                        subject === s.id ? 'text-white' : 'text-slate-700'
                      }`}>
                      {s.name}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>

            <Text className="mt-1 text-[11px] font-bold uppercase text-slate-500">
              {tab === 'videos' ? 'Grade / Category' : 'Grade'}
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View className="flex-row gap-2">
                {(tab === 'videos'
                  ? [...GRADES, { id: 'top_scorers' as const, label: 'Top Scorers' }]
                  : GRADES
                ).map((g) => (
                  <Pressable
                    key={g.id}
                    onPress={() => setGrade(g.id)}
                    className={`rounded-full px-3 py-1.5 ${
                      grade === g.id ? 'bg-[#0F1E36]' : 'bg-slate-100'
                    }`}>
                    <Text
                      className={`text-xs font-semibold ${
                        grade === g.id ? 'text-white' : 'text-slate-700'
                      }`}>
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
                  placeholder="Material title (e.g., Grade 12 Chemistry Textbook)"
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
                      Textbooks are kept FREE to maximize installs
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
                      <Text className="text-xs font-bold text-white">Upload File / Book</Text>
                    </>
                  )}
                </Pressable>
              </>
            ) : (
              <>
                <Text className="mt-1 text-[11px] font-bold uppercase text-slate-500">
                  Media Type
                </Text>
                <View className="flex-row gap-2">
                  {(
                    [
                      ['video', 'YouTube Video'],
                      ['audio', 'Audio Podcast'],
                    ] as const
                  ).map(([typeKey, label]) => (
                    <Pressable
                      key={typeKey}
                      onPress={() => setVideoMediaType(typeKey)}
                      className={`flex-1 items-center rounded-xl py-2 ${
                        videoMediaType === typeKey ? 'bg-[#0F1E36]' : 'bg-slate-100'
                      }`}>
                      <Text
                        className={`text-xs font-semibold ${
                          videoMediaType === typeKey ? 'text-white' : 'text-slate-700'
                        }`}>
                        {label}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <TextInput
                  className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                  placeholder={
                    grade === 'top_scorers'
                      ? 'Talk title (e.g., How I Scored 618 on EUEE — Abebe)'
                      : 'Video title (e.g., Grade 12 Limits Explained)'
                  }
                  placeholderTextColor="#94A3B8"
                  value={videoTitle}
                  onChangeText={setVideoTitle}
                />

                {videoMediaType === 'video' ? (
                  <>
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
                  </>
                ) : (
                  <>
                    <TextInput
                      className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                      placeholder="Audio URL (.mp3, .m4a, .ogg)"
                      placeholderTextColor="#94A3B8"
                      autoCapitalize="none"
                      value={audioUrlInput}
                      onChangeText={setAudioUrlInput}
                    />
                    <Pressable
                      onPress={() => void handlePickAndUploadPodcastAudio()}
                      disabled={audioUploadBusy}
                      className="min-h-[42px] flex-row items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3">
                      {audioUploadBusy ? (
                        <ActivityIndicator size="small" color="#2563EB" />
                      ) : (
                        <>
                          <FileUp size={15} color="#0F1E36" />
                          <Text className="text-xs font-semibold text-[#0F1E36]">
                            Or Upload Audio File (MP3 / M4A)
                          </Text>
                        </>
                      )}
                    </Pressable>
                  </>
                )}

                <View className="flex-row items-center justify-between">
                  <Text className="text-xs font-semibold text-[#0F1E36]">Pro-only talk / video</Text>
                  <Switch value={videoIsPro} onValueChange={setVideoIsPro} />
                </View>
                <Pressable
                  onPress={handleSaveVideo}
                  className="min-h-[46px] flex-row items-center justify-center gap-1.5 rounded-xl bg-[#2563EB]">
                  <Video size={16} color="#FFFFFF" />
                  <Text className="text-xs font-bold text-white">
                    {videoMediaType === 'audio' ? 'Save Audio Podcast' : 'Save Video Tutorial'}
                  </Text>
                </Pressable>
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
            : videos.map((v) => (
                <View
                  key={v.id}
                  className="flex-row items-center justify-between rounded-2xl border border-slate-200 bg-white p-4">
                  <View className="flex-1 pr-3">
                    <Text className="text-[11px] font-bold uppercase text-[#2563EB]">
                      {v.grade === 'top_scorers' ? 'TOP SCORERS' : v.subject} ·{' '}
                      {formatGradeLabel(v.grade)} · {v.media_type === 'audio' ? 'AUDIO' : 'VIDEO'} ·{' '}
                      {v.is_pro ? 'PRO' : 'FREE'}
                    </Text>
                    <Text className="mt-0.5 text-sm font-bold text-[#0F1E36]">{v.title}</Text>
                    <Text numberOfLines={1} className="mt-0.5 text-[11px] text-slate-500">
                      {v.media_type === 'audio'
                        ? v.audio_url || v.youtube_url
                        : `ID: ${v.youtube_video_id}`}
                    </Text>
                  </View>
                  <Pressable onPress={() => void handleDeleteVideo(v.id)} className="p-2">
                    <Trash2 size={18} color="#DC2626" />
                  </Pressable>
                </View>
              ))}
        </View>
      )}
    </ScrollView>
  );
}

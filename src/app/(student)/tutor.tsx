import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  BookmarkPlus,
  CalendarClock,
  Camera,
  ChevronRight,
  Flag,
  HeartHandshake,
  HelpCircle,
  Languages,
  Paperclip,
  Send,
  Sparkles,
  X,
} from 'lucide-react-native';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SpringPressable } from '@/components/ui/AnimatedPrimitives';
import { ProUnlockModal } from '@/components/ui/ProUnlockModal';
import { formatGradeLabel, normalizeGradeValue, SUBJECTS } from '@/constants/curriculum';
import { CARD_SHADOW } from '@/constants/theme';
import { isProfilePro } from '@/lib/app-settings';
import { invokeEdgeFunction, uriToArrayBuffer } from '@/lib/edge-functions';
import { generateUuid } from '@/lib/offline-db';
import { createFlashcard, saveStudyNote } from '@/lib/student-repo';
import { supabase } from '@/lib/supabase';
import {
  canUseDailyFeature,
  getDailyUsageCounts,
  recordDailyFeatureUse,
} from '@/lib/usage-limits';
import { useApp } from '@/providers/AppProvider';
import { useAppTheme } from '@/providers/ThemeProvider';
import { formatMathText } from '@/utils/formatMathText';

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_resolve, reject) => {
      setTimeout(() => reject(new Error(message)), ms);
    }),
  ]);
}

interface ChatTurn {
  id: string;
  role: 'user' | 'model';
  text: string;
  saved?: boolean;
  reported?: boolean;
}

interface AiNotesJobResponse {
  id: string;
  result?: {
    summary: string[];
    formulas: string[];
    cards: { front: string; back: string; page?: number | null }[];
    limitations: string;
  };
}

const STARTER_PROMPTS = [
  {
    text: 'Quiz me on 5 EUEE questions',
    subtitle: 'Instant exam-style practice with hints',
    bg: '#ECFDF5',
    border: '#A7F3D0',
    color: '#059669',
    icon: 'quiz' as const,
  },
  {
    text: 'Explain a topic step-by-step in Amharic',
    subtitle: 'Clear bilingual walkthroughs',
    bg: '#EFF6FF',
    border: '#BFDBFE',
    color: '#2563EB',
    icon: 'lang' as const,
  },
  {
    text: 'Help me build a 30-min study plan',
    subtitle: 'Quick focused routine for today',
    bg: '#FFFBEB',
    border: '#FDE68A',
    color: '#D97706',
    icon: 'plan' as const,
  },
];

function renderInlineMarkdown(text: string, isUser: boolean) {
  const tokens = text.split(/(\*\*[^*]+?\*\*|`[^`]+?`|\*[^*\n]+?\*)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      return (
        <Text key={idx} style={{ fontWeight: '700' }} className="font-jakarta-bold">
          {token.slice(2, -2)}
        </Text>
      );
    }
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return (
        <Text
          key={idx}
          className={`font-jakarta-semibold ${isUser ? 'text-blue-100' : 'text-[#2563EB]'}`}>
          {token.slice(1, -1)}
        </Text>
      );
    }
    if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
      return (
        <Text key={idx} style={{ fontStyle: 'italic' }}>
          {token.slice(1, -1)}
        </Text>
      );
    }
    return token;
  });
}

function FormattedMarkdownMessage({
  text,
  isUser,
  isDark,
}: {
  text: string;
  isUser: boolean;
  isDark: boolean;
}) {
  const cleanedText = isUser ? text : formatMathText(text);
  const lines = cleanedText.split(/\r?\n/);
  const baseColor = isUser ? '#FFFFFF' : isDark ? '#F8FAFC' : '#1E293B';
  const headingColor = isUser ? '#FFFFFF' : isDark ? '#F8FAFC' : '#0F1E36';

  return (
    <View className="gap-1.5">
      {lines.map((rawLine, i) => {
        const trimmed = rawLine.trim();
        if (!trimmed) {
          return <View key={i} className="h-1" />;
        }

        if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
          return (
            <View
              key={i}
              style={{
                backgroundColor: isUser
                  ? 'rgba(255,255,255,0.25)'
                  : isDark
                    ? '#283548'
                    : '#E2E8F0',
              }}
              className="my-1 h-[1px]"
            />
          );
        }

        const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
        if (headingMatch) {
          const level = headingMatch[1].length;
          return (
            <Text
              key={i}
              style={{ fontWeight: '700', color: headingColor }}
              className={`mt-1 font-jakarta-bold ${level <= 2 ? 'text-base' : 'text-sm'}`}>
              {renderInlineMarkdown(headingMatch[2], isUser)}
            </Text>
          );
        }

        const bulletMatch = trimmed.match(/^([-*•])\s+(.+)$/);
        if (bulletMatch) {
          return (
            <View key={i} className="flex-row items-start gap-2 pl-1">
              <Text style={{ color: baseColor }} className="font-jakarta-bold text-sm leading-5">
                •
              </Text>
              <Text style={{ color: baseColor }} className="flex-1 font-jakarta text-sm leading-5">
                {renderInlineMarkdown(bulletMatch[2], isUser)}
              </Text>
            </View>
          );
        }

        const numberedMatch = trimmed.match(/^(\d+\.)\s+(.+)$/);
        if (numberedMatch) {
          return (
            <View key={i} className="flex-row items-start gap-2 pl-1">
              <Text style={{ color: baseColor }} className="font-jakarta-bold text-sm leading-5">
                {numberedMatch[1]}
              </Text>
              <Text style={{ color: baseColor }} className="flex-1 font-jakarta text-sm leading-5">
                {renderInlineMarkdown(numberedMatch[2], isUser)}
              </Text>
            </View>
          );
        }

        return (
          <Text key={i} style={{ color: baseColor }} className="font-jakarta text-sm leading-5">
            {renderInlineMarkdown(rawLine, isUser)}
          </Text>
        );
      })}
    </View>
  );
}

export default function TutorScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isDark, colors } = useAppTheme();
  const params = useLocalSearchParams<{
    preset?: string;
    presetPrompt?: string;
    autoSend?: string;
    subject?: string;
  }>();
  const {
    session,
    profile,
    appSettings,
    aiLanguage,
    setAiLanguage,
    isOnline,
    notifyLocalChange,
  } = useApp();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const baseHeightRef = useRef<number>(0);
  const handledAutoPromptRef = useRef<string>('');
  const proActive = isProfilePro(profile);
  const normalizedGrade = normalizeGradeValue(profile?.grade) ?? '12';
  const freeDailyLimit = Math.max(5, appSettings.freeAiTutorDailyLimit || 5);

  const [prompt, setPrompt] = useState('');
  const [subject, setSubject] = useState<string>('all');
  const [busy, setBusy] = useState(false);
  const [analyzingPhoto, setAnalyzingPhoto] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [limitReached, setLimitReached] = useState(false);
  const [unlockModalReason, setUnlockModalReason] = useState<string | null>(null);
  const [dailyUsed, setDailyUsed] = useState(0);
  const [lastPrompt, setLastPrompt] = useState<string | null>(null);
  const [lastPhoto, setLastPhoto] = useState<{
    uri: string;
    base64: string;
    mimeType: string;
  } | null>(null);
  const [attachedPhoto, setAttachedPhoto] = useState<{
    uri: string;
    base64: string;
    mimeType: string;
  } | null>(null);
  const [androidExtraPadding, setAndroidExtraPadding] = useState(0);
  const [messages, setMessages] = useState<ChatTurn[]>([
    {
      id: 'welcome',
      role: 'model',
      text: 'Selam! Ask any Grade 9–12 or EUEE question. Switch **AI Language** above anytime for English or Amharic explanations.',
    },
  ]);

  const badgeGlow = useSharedValue(0.6);

  useEffect(() => {
    void getDailyUsageCounts(session?.user?.id).then((counts) => setDailyUsed(counts.ai_tutor));
  }, [session?.user?.id]);

  useEffect(() => {
    badgeGlow.value = withRepeat(
      withSequence(withTiming(1, { duration: 1400 }), withTiming(0.6, { duration: 1400 })),
      -1,
      true
    );
  }, [badgeGlow]);

  const glowStyle = useAnimatedStyle(() => ({
    opacity: badgeGlow.value,
  }));

  useEffect(() => {
    if (params.subject && SUBJECTS.some((s) => s.id === params.subject)) {
      setSubject(params.subject);
    }
    if (params.preset === 'reset') {
      setPrompt(
        'I am feeling overwhelmed with studying right now. Help me calm down and pick one tiny 5-minute step.'
      );
    } else if (params.presetPrompt) {
      if (params.autoSend === '1') {
        const signature = `${params.subject ?? ''}:${params.presetPrompt}`;
        if (handledAutoPromptRef.current !== signature) {
          handledAutoPromptRef.current = signature;
          void sendMessage(params.presetPrompt, false, null, params.subject);
        }
      } else {
        setPrompt(params.presetPrompt);
      }
    }
  }, [params.autoSend, params.preset, params.presetPrompt, params.subject]);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (e) => {
      if (Platform.OS === 'android') {
        const kbH = e.endCoordinates?.height ?? 0;
        // Fallback padding only if Android didn't resize the window natively
        setTimeout(() => {
          setAndroidExtraPadding((prev) => (prev === 0 && kbH > 0 ? kbH : prev));
          scrollRef.current?.scrollToEnd({ animated: true });
        }, 60);
      } else {
        setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
      }
    });

    const hideSub = Keyboard.addListener(hideEvent, () => {
      if (Platform.OS === 'android') {
        setAndroidExtraPadding(0);
      }
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  async function handleSnapPhoto() {
    if (busy) return;
    if (!proActive) {
      const reason = `Snap & Solve Camera is a Tinat Pro feature (120 ETB/month or 690 ETB/year). Upgrade via Telebirr/CBE or invite friends to unlock free!`;
      setLimitReached(true);
      setErrorMsg(reason);
      setUnlockModalReason(reason);
      return;
    }
    Alert.alert('Snap & Solve', 'Choose a textbook or exam question photo source', [
      {
        text: 'Take Photo',
        onPress: async () => {
          const perm = await ImagePicker.requestCameraPermissionsAsync();
          if (!perm.granted) {
            setErrorMsg('Camera permission is required for Snap & Solve.');
            return;
          }
          const res = await ImagePicker.launchCameraAsync({
            mediaTypes: ['images'],
            allowsEditing: true,
            exif: false,
            quality: 0.2,
            base64: true,
          });
          if (!res.canceled && res.assets[0]?.base64) {
            setAttachedPhoto({
              uri: res.assets[0].uri,
              base64: res.assets[0].base64,
              mimeType: res.assets[0].mimeType ?? 'image/jpeg',
            });
            setErrorMsg('');
          }
        },
      },
      {
        text: 'Choose from Gallery',
        onPress: async () => {
          const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
          if (!perm.granted) {
            setErrorMsg('Gallery permission is required to select a question photo.');
            return;
          }
          const res = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            allowsEditing: true,
            exif: false,
            quality: 0.2,
            base64: true,
          });
          if (!res.canceled && res.assets[0]?.base64) {
            setAttachedPhoto({
              uri: res.assets[0].uri,
              base64: res.assets[0].base64,
              mimeType: res.assets[0].mimeType ?? 'image/jpeg',
            });
            setErrorMsg('');
          }
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  async function sendMessage(
    textOverride?: string,
    isRetry = false,
    photoOverride?: { uri: string; base64: string; mimeType: string } | null,
    subjectOverride?: string,
    languageOverride?: 'en' | 'am'
  ) {
    const rawText = (textOverride ?? prompt).trim().slice(0, 3500);
    const activePhoto = photoOverride ?? (textOverride ? null : attachedPhoto);
    const trimmed =
      rawText || (activePhoto ? 'Solve and explain this textbook or exam question step by step.' : '');
    if (!trimmed || busy) return;
    if (!isOnline) {
      setLimitReached(false);
      setLastPrompt(trimmed);
      setLastPhoto(activePhoto);
      setErrorMsg(
        'AI Tutor requires an internet connection. Your saved notes & flashcards work offline.'
      );
      return;
    }

    const quota = await canUseDailyFeature(
      session?.user?.id,
      'ai_tutor',
      freeDailyLimit,
      proActive
    );
    if (!quota.allowed) {
      const reason = `You used all ${freeDailyLimit} free AI Tutor messages today. Unlock Tinat Pro (120 ETB/month or 690 ETB/year) or invite friends for Free Pro!`;
      setLimitReached(true);
      setLastPrompt(null);
      setLastPhoto(null);
      setErrorMsg(reason);
      setUnlockModalReason(reason);
      return;
    }

    const bubbleText = activePhoto ? `📷 [Question Photo]\n${trimmed}` : trimmed;
    const userTurn: ChatTurn = { id: `u_${Date.now()}`, role: 'user', text: bubbleText };
    const nextHistory = isRetry ? messages : [...messages, userTurn];
    if (!isRetry) {
      setMessages(nextHistory);
      if (!textOverride) {
        setPrompt('');
        setAttachedPhoto(null);
      }
    }
    setErrorMsg('');
    setLimitReached(false);
    setLastPrompt(null);
    setLastPhoto(null);
    setBusy(true);
    setAnalyzingPhoto(Boolean(activePhoto));
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60);

    const requestTimeoutMs = activePhoto ? 20_000 : 15_000;
    try {
      const { reply } = await withTimeout(
        invokeEdgeFunction<{ reply: string }>(
          'ai-tutor',
          {
            mode: 'chat',
            prompt: trimmed,
            subject: subjectOverride ?? subject,
            grade: normalizedGrade,
            language: languageOverride ?? aiLanguage,
            imageBase64: activePhoto?.base64,
            imageMimeType: activePhoto?.mimeType,
            history: nextHistory
              .filter((m) => m.id !== 'welcome')
              .slice(-6)
              .map((m) => ({ role: m.role, text: m.text.slice(0, 1200) })),
          },
          { timeoutMs: requestTimeoutMs }
        ),
        requestTimeoutMs,
        'Connection too slow — Tap to Retry'
      );

      if (!proActive) {
        const updatedCounts = await recordDailyFeatureUse(session?.user?.id, 'ai_tutor');
        setDailyUsed(updatedCounts.ai_tutor);
      }

      setLastPrompt(null);
      setLastPhoto(null);
      setMessages((prev) => [
        ...prev,
        {
          id: `m_${Date.now()}`,
          role: 'model',
          text: reply || 'No response received. Please rephrase your question.',
        },
      ]);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    } catch (err) {
      setLastPrompt(trimmed);
      setLastPhoto(activePhoto);
      const raw = err instanceof Error ? err.message : 'Unable to reach AI Tutor.';
      setErrorMsg(
        raw.toLowerCase().includes('timed out') || raw.toLowerCase().includes('too slow')
          ? 'Connection too slow — Tap to Retry'
          : raw
      );
    } finally {
      setAnalyzingPhoto(false);
      setBusy(false);
    }
  }

  async function handleAttachPdfOrTxt() {
    if (busy || !session?.user?.id) return;
    if (!proActive) {
      setErrorMsg(
        `Upgrade to Pro for ${appSettings.proPriceEtb} ETB to summarize PDF/TXT notes & generate flashcards.`
      );
      return;
    }
    if (!isOnline) {
      setErrorMsg('Connect to the internet to upload and summarize PDF/TXT files.');
      return;
    }

    const picked = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'text/plain'],
      copyToCacheDirectory: true,
    });
    if (picked.canceled || !picked.assets[0]) return;

    const asset = picked.assets[0];
    setErrorMsg('');
    setBusy(true);
    setMessages((prev) => [
      ...prev,
      { id: `u_file_${Date.now()}`, role: 'user', text: `📎 Uploaded: ${asset.name}` },
    ]);

    try {
      const mimeType =
        asset.mimeType ?? (asset.name.endsWith('.pdf') ? 'application/pdf' : 'text/plain');
      const safeName = asset.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const storagePath = `${session.user.id}/${Date.now()}_${safeName}`;
      const buffer = await uriToArrayBuffer(asset.uri);

      const { error: uploadErr } = await supabase.storage
        .from('private-uploads')
        .upload(storagePath, buffer, { contentType: mimeType, upsert: false });
      if (uploadErr) throw new Error(uploadErr.message);

      const { data: uploadRow, error: rowErr } = await supabase
        .from('uploads')
        .insert({
          user_id: session.user.id,
          kind: 'document',
          storage_path: storagePath,
          mime_type: mimeType,
          size_bytes: asset.size ?? buffer.byteLength,
        })
        .select('id')
        .single();
      if (rowErr || !uploadRow) throw new Error(rowErr?.message ?? 'Upload record failed.');

      const job = await invokeEdgeFunction<AiNotesJobResponse>(
        'ai-generate-notes',
        {
          uploadId: uploadRow.id,
          requestId: generateUuid(),
          subject: subject === 'all' ? undefined : subject,
        },
        { timeoutMs: 45_000 }
      );

      const res = job.result;
      if (res) {
        const bodyLines = [
          'SUMMARY:',
          ...res.summary.map((s) => `• ${s}`),
          ...(res.formulas.length > 0 ? ['', 'FORMULAS:', ...res.formulas.map((f) => `• ${f}`)] : []),
        ];
        const summaryText = bodyLines.join('\n');

        await saveStudyNote({
          userId: session.user.id,
          title: `AI Summary · ${asset.name}`,
          content: summaryText,
          subject: subject === 'all' ? null : subject,
          grade: normalizedGrade,
        });

        for (const card of res.cards ?? []) {
          await createFlashcard({
            userId: session.user.id,
            front: card.front,
            back: card.back,
            subject: subject === 'all' ? null : subject,
          });
        }

        await notifyLocalChange();
        setMessages((prev) => [
          ...prev,
          {
            id: `m_file_${Date.now()}`,
            role: 'model',
            text: `${summaryText}\n\nSaved note + ${res.cards?.length ?? 0} flashcards offline!`,
            saved: true,
          },
        ]);
        setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to summarize file.');
    } finally {
      setAnalyzingPhoto(false);
      setBusy(false);
    }
  }

  async function handleSaveAsNote(turn: ChatTurn) {
    if (!session?.user?.id || turn.saved) return;
    await saveStudyNote({
      userId: session.user.id,
      title: `AI Tutor · ${subject === 'all' ? 'Study Note' : subject}`,
      content: turn.text,
      subject: subject === 'all' ? null : subject,
      grade: normalizedGrade,
    });
    setMessages((prev) => prev.map((m) => (m.id === turn.id ? { ...m, saved: true } : m)));
    await notifyLocalChange();
  }

  async function handleReportAnswer(turn: ChatTurn) {
    if (!session?.user?.id || turn.reported || !isOnline) return;
    await supabase.from('reports').insert({
      reporter_id: session.user.id,
      target_type: 'ai_answer',
      target_id: turn.id,
      reason: `Flagged AI response: ${turn.text.slice(0, 140)}`,
    });
    setMessages((prev) => prev.map((m) => (m.id === turn.id ? { ...m, reported: true } : m)));
  }

  const isEmptyChat = messages.length <= 1;

  return (
    <View
      style={{ flex: 1, backgroundColor: colors.background }}
      onLayout={(e) => {
        const h = e.nativeEvent.layout.height;
        if (baseHeightRef.current === 0) {
          baseHeightRef.current = h;
        } else if (baseHeightRef.current - h > 100) {
          // Android natively resized window — clear fallback padding to avoid double gap
          setAndroidExtraPadding(0);
        }
      }}>
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top : 0}>
        {/* Glowing AI Companion Header */}
        <View
          className="border-b px-4 py-3"
          style={[
            CARD_SHADOW,
            {
              backgroundColor: colors.card,
              borderBottomColor: colors.border,
              shadowColor: colors.shadowColor,
            },
          ]}>
          <View className="flex-row items-center justify-between gap-2">
            <View className="flex-1 flex-row items-center gap-2.5">
              <View className="relative h-10 w-10 items-center justify-center">
                <Animated.View
                  style={glowStyle}
                  className="absolute inset-0 rounded-2xl bg-violet-400/30"
                />
                <View className="h-9 w-9 items-center justify-center rounded-xl bg-[#4F46E5]">
                  <Sparkles size={18} color="#FFFFFF" />
                </View>
              </View>
              <View className="flex-1">
                <Text style={{ color: colors.text }} className="font-jakarta-bold text-base">
                  Tinat AI Companion
                </Text>
                <Text style={{ color: colors.textSecondary }} className="font-jakarta text-[11px]">
                  {formatGradeLabel(normalizedGrade)} ·{' '}
                  {proActive
                    ? 'Unlimited Pro'
                    : `${Math.max(0, freeDailyLimit - dailyUsed)}/${freeDailyLimit} free AI left today`}
                </Text>
              </View>
            </View>

            {/* Compact EN / አማርኛ AI Language Toggle */}
            <View
              style={{
                backgroundColor: colors.accentSoft,
                borderColor: isDark ? '#1E3A8A' : '#BFDBFE',
              }}
              className="flex-row items-center rounded-full border p-0.5">
              <SpringPressable
                onPress={() => void setAiLanguage('en')}
                style={{
                  backgroundColor: aiLanguage === 'en' ? colors.accent : 'transparent',
                }}
                className="rounded-full px-2.5 py-1">
                <Text
                  style={{ color: aiLanguage === 'en' ? '#FFFFFF' : colors.accent }}
                  className="font-jakarta-bold text-[11px]">
                  EN
                </Text>
              </SpringPressable>
              <SpringPressable
                onPress={() => void setAiLanguage('am')}
                style={{
                  backgroundColor: aiLanguage === 'am' ? colors.accent : 'transparent',
                }}
                className="rounded-full px-2.5 py-1">
                <Text
                  style={{ color: aiLanguage === 'am' ? '#FFFFFF' : colors.accent }}
                  className="font-jakarta-bold text-[11px]">
                  አማርኛ
                </Text>
              </SpringPressable>
            </View>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="mt-2.5"
            contentContainerStyle={{ paddingRight: 20 }}>
            <View className="flex-row gap-1.5">
              <SpringPressable
                onPress={() => setSubject('all')}
                style={{
                  backgroundColor: subject === 'all' ? colors.accent : colors.inputBg,
                }}
                className="rounded-full px-3 py-1">
                <Text
                  style={{ color: subject === 'all' ? '#FFFFFF' : colors.text }}
                  className="font-jakarta-semibold text-[11px]">
                  General
                </Text>
              </SpringPressable>
              {SUBJECTS.map((s) => (
                <SpringPressable
                  key={s.id}
                  onPress={() => setSubject(s.id)}
                  style={{
                    backgroundColor: subject === s.id ? colors.accent : colors.inputBg,
                  }}
                  className="rounded-full px-3 py-1">
                  <Text
                    style={{ color: subject === s.id ? '#FFFFFF' : colors.text }}
                    className="font-jakarta-semibold text-[11px]">
                    {s.name}
                  </Text>
                </SpringPressable>
              ))}
            </View>
          </ScrollView>
        </View>

        <ScrollView
          ref={scrollRef}
          className="flex-1 px-4 py-3"
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
          contentContainerStyle={{ gap: 12, paddingBottom: 16 }}>
          {messages.map((m) => (
            <View
              key={m.id}
              className={`max-w-[88%] rounded-[18px] p-3.5 ${
                m.role === 'user' ? 'self-end bg-[#2563EB]' : 'self-start border'
              }`}
              style={
                m.role === 'model'
                  ? [
                      CARD_SHADOW,
                      {
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                        shadowColor: colors.shadowColor,
                      },
                    ]
                  : undefined
              }>
              <FormattedMarkdownMessage text={m.text} isUser={m.role === 'user'} isDark={isDark} />

              {m.role === 'model' && m.id !== 'welcome' ? (
                <View
                  style={{ borderTopColor: colors.border }}
                  className="mt-2.5 flex-row gap-3 border-t pt-2">
                  <SpringPressable
                    onPress={() => void handleSaveAsNote(m)}
                    className="flex-row items-center gap-1">
                    <BookmarkPlus size={13} color={m.saved ? '#16A34A' : colors.accent} />
                    <Text
                      style={{ color: colors.textSecondary }}
                      className="font-jakarta-semibold text-[11px]">
                      {m.saved ? 'Saved to Notes' : 'Save note'}
                    </Text>
                  </SpringPressable>
                  <SpringPressable
                    onPress={() => void handleReportAnswer(m)}
                    className="flex-row items-center gap-1">
                    <Flag size={13} color={m.reported ? '#DC2626' : colors.textSecondary} />
                    <Text
                      style={{ color: colors.textSecondary }}
                      className="font-jakarta-semibold text-[11px]">
                      {m.reported ? 'Reported' : 'Report'}
                    </Text>
                  </SpringPressable>
                </View>
              ) : null}
            </View>
          ))}

          {isEmptyChat ? (
            <View className="gap-2.5 pt-1">
              <Text
                style={{ color: colors.textSecondary }}
                className="font-jakarta-semibold text-xs">
                Try a starter prompt:
              </Text>
              {STARTER_PROMPTS.map((starter) => (
                <SpringPressable
                  key={starter.text}
                  onPress={() => void sendMessage(starter.text)}
                  className="flex-row items-center gap-3 rounded-[18px] border p-3.5"
                  style={[
                    CARD_SHADOW,
                    {
                      backgroundColor: colors.card,
                      borderColor: colors.border,
                      shadowColor: colors.shadowColor,
                    },
                  ]}>
                  <View
                    style={{
                      backgroundColor: isDark ? colors.inputBg : starter.bg,
                      borderColor: isDark ? colors.border : starter.border,
                    }}
                    className="h-10 w-10 items-center justify-center rounded-xl border">
                    {starter.icon === 'quiz' ? (
                      <HelpCircle size={18} color={starter.color} />
                    ) : starter.icon === 'lang' ? (
                      <Languages size={18} color={starter.color} />
                    ) : (
                      <CalendarClock size={18} color={starter.color} />
                    )}
                  </View>
                  <View className="flex-1">
                    <Text style={{ color: colors.text }} className="font-jakarta-bold text-xs">
                      {starter.text}
                    </Text>
                    <Text
                      style={{ color: colors.textSecondary }}
                      className="mt-0.5 font-jakarta text-[11px]">
                      {starter.subtitle}
                    </Text>
                  </View>
                  <ChevronRight size={16} color={colors.textSecondary} />
                </SpringPressable>
              ))}
            </View>
          ) : null}

          {busy ? (
            <View
              className="self-start flex-row items-center gap-2 rounded-[18px] border px-4 py-3"
              style={[
                CARD_SHADOW,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  shadowColor: colors.shadowColor,
                },
              ]}>
              <ActivityIndicator size="small" color={colors.accent} />
              <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
                {analyzingPhoto ? 'Analyzing photo...' : 'Thinking...'}
              </Text>
            </View>
          ) : null}

          {errorMsg ? (
            <View className="gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5">
              <Text className="font-jakarta text-xs text-amber-900">{errorMsg}</Text>
              <View className="flex-row flex-wrap gap-2">
                {lastPrompt ? (
                  <SpringPressable
                    onPress={() => void sendMessage(lastPrompt, true, lastPhoto)}
                    className="self-start rounded-lg bg-[#2563EB] px-3 py-1.5">
                    <Text className="font-jakarta-bold text-[11px] text-white">
                      Connection too slow — Tap to Retry
                    </Text>
                  </SpringPressable>
                ) : null}
                {limitReached || (!proActive && errorMsg.includes('Upgrade to Pro')) ? (
                  <>
                    {appSettings.referralsEnabled ? (
                      <SpringPressable
                        onPress={() => router.push('/invite')}
                        className="self-start rounded-lg bg-[#059669] px-3 py-1.5">
                        <Text className="font-jakarta-bold text-[11px] text-white">
                          Invite Friends (Free Pro)
                        </Text>
                      </SpringPressable>
                    ) : null}
                    <SpringPressable
                      onPress={() => router.push('/billing')}
                      className="self-start rounded-lg bg-[#0F1E36] px-3 py-1.5">
                      <Text className="font-jakarta-bold text-[11px] text-[#D9A441]">
                        Upgrade to Pro
                      </Text>
                    </SpringPressable>
                  </>
                ) : null}
              </View>
            </View>
          ) : null}
        </ScrollView>

        <View
          style={{
            paddingBottom: Math.max(12, androidExtraPadding),
            backgroundColor: colors.card,
            borderTopColor: colors.border,
          }}
          className="gap-2 border-t px-4 pt-2.5">
          {/* 4 Bilingual Quick-Action Chips */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6, paddingRight: 16 }}>
            <SpringPressable
              onPress={() => {
                void setAiLanguage('am');
                const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.text;
                const amPrompt = lastUser
                  ? `እባክህ ይህንን በቀላል አማርኛ ደረጃ በደረጃ አስረዳኝ፦ ${lastUser.slice(0, 350)}`
                  : 'እባክህ ይህንን ርዕስ በቀላል አማርኛ ደረጃ በደረጃ አስረዳኝ።';
                void sendMessage(amPrompt, false, null, undefined, 'am');
              }}
              disabled={busy}
              style={{
                backgroundColor: colors.accentSoft,
                borderColor: isDark ? '#1E3A8A' : '#BFDBFE',
              }}
              className="rounded-full border px-3 py-1.5">
              <Text style={{ color: colors.accent }} className="font-jakarta-bold text-xs">
                በአማርኛ አስረዳኝ
              </Text>
            </SpringPressable>

            {(
              [
                ['Give a Hint', 'Give me a short hint without revealing the final answer yet.'],
                ['Formula Steps', 'Show only the key formula and step-by-step calculation needed.'],
                ['Similar Question', 'Give me one similar practice question with 4 options (A-D) to test myself.'],
              ] as const
            ).map(([label, chipPrompt]) => (
              <SpringPressable
                key={label}
                onPress={() => void sendMessage(chipPrompt)}
                disabled={busy}
                style={{
                  backgroundColor: colors.inputBg,
                  borderColor: colors.border,
                }}
                className="rounded-full border px-3 py-1.5">
                <Text style={{ color: colors.text }} className="font-jakarta-semibold text-xs">
                  {label}
                </Text>
              </SpringPressable>
            ))}

            <SpringPressable
              onPress={() =>
                void sendMessage(
                  'I am feeling overwhelmed with studying right now. Please help me calm down, reset, and pick one tiny 5-minute step.'
                )
              }
              disabled={busy}
              style={{
                backgroundColor: isDark ? '#134E4A' : '#F0FDFA',
                borderColor: isDark ? '#115E59' : '#99F6E4',
              }}
              className="flex-row items-center gap-1 rounded-full border px-3 py-1.5">
              <HeartHandshake size={12} color={isDark ? '#5EEAD4' : '#0F766E'} />
              <Text
                style={{ color: isDark ? '#CCFBF1' : '#134E4A' }}
                className="font-jakarta-semibold text-xs">
                Reset
              </Text>
            </SpringPressable>
          </ScrollView>

          {attachedPhoto ? (
            <View
              style={{
                backgroundColor: colors.accentSoft,
                borderColor: isDark ? '#1E3A8A' : '#BFDBFE',
              }}
              className="flex-row items-center gap-2.5 rounded-xl border px-2.5 py-2">
              <Image
                source={{ uri: attachedPhoto.uri }}
                className="h-10 w-10 rounded-lg bg-slate-800"
                resizeMode="cover"
              />
              <Text style={{ color: colors.text }} className="flex-1 font-jakarta-semibold text-xs">
                Photo ready for Snap &amp; Solve
              </Text>
              <SpringPressable
                onPress={() => setAttachedPhoto(null)}
                style={{ backgroundColor: colors.card }}
                className="rounded-full p-1">
                <X size={14} color={colors.textSecondary} />
              </SpringPressable>
            </View>
          ) : null}

          <View className="flex-row items-center gap-1.5">
            <SpringPressable
              accessibilityLabel="Snap & Solve Camera"
              onPress={() => void handleSnapPhoto()}
              disabled={busy}
              style={{
                backgroundColor: colors.accentSoft,
                borderColor: isDark ? '#1E3A8A' : '#BFDBFE',
              }}
              className="h-11 w-11 items-center justify-center rounded-xl border">
              <Camera size={18} color={colors.accent} />
            </SpringPressable>
            <SpringPressable
              accessibilityLabel="Upload PDF or TXT"
              onPress={() => void handleAttachPdfOrTxt()}
              disabled={busy}
              style={{
                backgroundColor: colors.inputBg,
                borderColor: colors.border,
              }}
              className="h-11 flex-row items-center justify-center gap-1 rounded-xl border px-2">
              <Paperclip size={15} color={colors.text} />
              <Text style={{ color: colors.text }} className="font-jakarta-semibold text-[10px]">
                PDF
              </Text>
            </SpringPressable>
            <TextInput
              style={{
                backgroundColor: colors.inputBg,
                borderColor: colors.border,
                color: colors.text,
              }}
              className="min-h-[44px] flex-1 rounded-xl border px-3.5 font-jakarta text-sm"
              placeholder={attachedPhoto ? 'Add note (optional)...' : 'Ask a question...'}
              placeholderTextColor="#94A3B8"
              value={prompt}
              onFocus={() => setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 120)}
              onChangeText={setPrompt}
              onSubmitEditing={() => void sendMessage()}
            />
            <SpringPressable
              onPress={() => void sendMessage()}
              disabled={busy || (!prompt.trim() && !attachedPhoto)}
              style={{ backgroundColor: colors.accent }}
              className="h-11 w-11 items-center justify-center rounded-xl disabled:opacity-50">
              <Send size={18} color="#FFFFFF" />
            </SpringPressable>
          </View>
        </View>
      </KeyboardAvoidingView>
      <ProUnlockModal
        visible={Boolean(unlockModalReason)}
        onClose={() => setUnlockModalReason(null)}
        reason={unlockModalReason ?? undefined}
      />
    </View>
  );
}

import * as DocumentPicker from 'expo-document-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  BookmarkPlus,
  Flag,
  HeartHandshake,
  Paperclip,
  Send,
  Sparkles,
} from 'lucide-react-native';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SpringPressable } from '@/components/ui/AnimatedPrimitives';
import { SUBJECTS } from '@/constants/curriculum';
import { isProTier } from '@/lib/app-settings';
import { invokeEdgeFunction, uriToArrayBuffer } from '@/lib/edge-functions';
import { generateUuid } from '@/lib/offline-db';
import { createFlashcard, saveStudyNote } from '@/lib/student-repo';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';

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
  'Quiz me on 5 EUEE questions',
  'Explain a topic step-by-step in Amharic',
  'Help me build a 30-min study plan',
];

export default function TutorScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ preset?: string }>();
  const { session, profile, appSettings, isOnline, notifyLocalChange } = useApp();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const proActive = isProTier(profile?.tier);

  const [prompt, setPrompt] = useState('');
  const [lang, setLang] = useState<'en' | 'am'>(profile?.language ?? 'en');
  const [subject, setSubject] = useState<string>('all');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [messages, setMessages] = useState<ChatTurn[]>([
    {
      id: 'welcome',
      role: 'model',
      text: 'Selam! Ask any Grade 9–12 or National Exam question. I can explain step by step in English or Amharic.',
    },
  ]);

  useEffect(() => {
    if (params.preset === 'reset') {
      setPrompt(
        'I am feeling overwhelmed with studying right now. Help me calm down and pick one tiny 5-minute step.'
      );
    }
  }, [params.preset]);

  async function sendMessage(textOverride?: string) {
    const trimmed = (textOverride ?? prompt).trim();
    if (!trimmed || busy) return;
    if (!isOnline) {
      setErrorMsg(
        'AI Tutor requires an internet connection. Your saved notes & flashcards work offline.'
      );
      return;
    }

    const userTurn: ChatTurn = { id: `u_${Date.now()}`, role: 'user', text: trimmed };
    const nextHistory = [...messages, userTurn];
    setMessages(nextHistory);
    if (!textOverride) setPrompt('');
    setErrorMsg('');
    setBusy(true);

    try {
      const { reply } = await invokeEdgeFunction<{ reply: string }>('ai-tutor', {
        prompt: trimmed,
        subject,
        grade: profile?.grade ?? '12',
        language: lang,
        history: nextHistory
          .filter((m) => m.id !== 'welcome')
          .slice(-8)
          .map((m) => ({ role: m.role, text: m.text })),
      });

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
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach AI Tutor.');
    } finally {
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

      const job = await invokeEdgeFunction<AiNotesJobResponse>('ai-generate-notes', {
        uploadId: uploadRow.id,
        requestId: generateUuid(),
        subject: subject === 'all' ? undefined : subject,
      });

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
          grade: profile?.grade ?? null,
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
      grade: profile?.grade ?? null,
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
    <KeyboardAvoidingView
      className="flex-1 bg-[#F7F8FC]"
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View className="border-b border-slate-200 bg-white px-4 py-3">
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center gap-2">
            <Sparkles size={18} color="#2563EB" />
            <Text className="text-base font-bold text-[#0F1E36]">Your study companion</Text>
          </View>
          <Pressable
            onPress={() => setLang(lang === 'en' ? 'am' : 'en')}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5">
            <Text className="font-sans text-xs font-semibold text-[#0F1E36]">
              EN / አማርኛ ({lang === 'en' ? 'EN' : 'አማ'})
            </Text>
          </Pressable>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className="mt-2.5"
          contentContainerStyle={{ paddingRight: 16 }}>
          <View className="flex-row gap-1.5">
            <Pressable
              onPress={() => setSubject('all')}
              className={`rounded-full px-3 py-1 ${subject === 'all' ? 'bg-[#0F1E36]' : 'bg-slate-100'}`}>
              <Text
                className={`font-sans text-[11px] font-semibold ${subject === 'all' ? 'text-white' : 'text-slate-700'}`}>
                General
              </Text>
            </Pressable>
            {SUBJECTS.map((s) => (
              <Pressable
                key={s.id}
                onPress={() => setSubject(s.id)}
                className={`rounded-full px-3 py-1 ${subject === s.id ? 'bg-[#2563EB]' : 'bg-slate-100'}`}>
                <Text
                  className={`font-sans text-[11px] font-semibold ${subject === s.id ? 'text-white' : 'text-slate-700'}`}>
                  {s.name}
                </Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      </View>

      <ScrollView
        ref={scrollRef}
        className="flex-1 px-4 py-3"
        contentContainerStyle={{ gap: 12, paddingBottom: 16 }}>
        {messages.map((m) => (
          <View
            key={m.id}
            className={`max-w-[88%] rounded-2xl p-3.5 ${
              m.role === 'user'
                ? 'self-end bg-[#2563EB]'
                : 'self-start border border-slate-200 bg-white'
            }`}>
            <Text
              className={`font-sans text-sm leading-5 ${m.role === 'user' ? 'text-white' : 'text-slate-800'}`}>
              {m.text}
            </Text>

            {m.role === 'model' && m.id !== 'welcome' ? (
              <View className="mt-2.5 flex-row gap-3 border-t border-slate-100 pt-2">
                <Pressable
                  onPress={() => void handleSaveAsNote(m)}
                  className="flex-row items-center gap-1">
                  <BookmarkPlus size={13} color={m.saved ? '#16A34A' : '#2563EB'} />
                  <Text className="font-sans text-[11px] font-semibold text-slate-600">
                    {m.saved ? 'Saved to Notes' : 'Save note'}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => void handleReportAnswer(m)}
                  className="flex-row items-center gap-1">
                  <Flag size={13} color={m.reported ? '#DC2626' : '#64748B'} />
                  <Text className="font-sans text-[11px] font-semibold text-slate-500">
                    {m.reported ? 'Reported' : 'Report'}
                  </Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        ))}

        {isEmptyChat ? (
          <View className="gap-2 pt-1">
            <Text className="font-sans text-xs font-semibold text-slate-500">
              Try a starter prompt:
            </Text>
            {STARTER_PROMPTS.map((starter) => (
              <SpringPressable
                key={starter}
                onPress={() => void sendMessage(starter)}
                className="self-start rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5">
                <Text className="font-sans text-xs font-semibold text-[#0F1E36]">{starter}</Text>
              </SpringPressable>
            ))}
          </View>
        ) : null}

        {busy ? (
          <View className="self-start flex-row items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3">
            <ActivityIndicator size="small" color="#2563EB" />
            <Text className="font-sans text-xs text-slate-500">Thinking...</Text>
          </View>
        ) : null}

        {errorMsg ? (
          <View className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 gap-2">
            <Text className="font-sans text-xs text-amber-900">{errorMsg}</Text>
            {!proActive && errorMsg.includes('Upgrade to Pro') ? (
              <Pressable
                onPress={() => router.push('/(student)/billing')}
                className="self-start rounded-lg bg-[#0F1E36] px-3 py-1.5">
                <Text className="font-sans text-[11px] font-bold text-[#D9A441]">
                  Upgrade to Pro
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </ScrollView>

      <View className="border-t border-slate-200 bg-white px-4 pt-2.5 pb-3 gap-2">
        <Pressable
          onPress={() =>
            void sendMessage(
              'I am feeling overwhelmed with studying right now. Please help me calm down, reset, and pick one tiny 5-minute step.'
            )
          }
          disabled={busy}
          className="self-start flex-row items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-3 py-1.5">
          <HeartHandshake size={13} color="#0F766E" />
          <Text className="font-sans text-xs font-semibold text-teal-900">
            Feeling overwhelmed — help me reset
          </Text>
        </Pressable>

        <View className="flex-row items-center gap-2">
          <Pressable
            accessibilityLabel="Upload PDF or TXT"
            onPress={() => void handleAttachPdfOrTxt()}
            disabled={busy}
            className="h-11 flex-row items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5">
            <Paperclip size={16} color="#0F1E36" />
            <Text className="font-sans text-[11px] font-semibold text-[#0F1E36]">PDF/TXT</Text>
          </Pressable>
          <TextInput
            className="min-h-[44px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 font-sans text-sm text-slate-900"
            placeholder="Ask a question..."
            placeholderTextColor="#94A3B8"
            value={prompt}
            onChangeText={setPrompt}
            onSubmitEditing={() => void sendMessage()}
          />
          <SpringPressable
            onPress={() => void sendMessage()}
            disabled={busy || !prompt.trim()}
            className="h-11 w-11 items-center justify-center rounded-xl bg-[#2563EB] disabled:opacity-50">
            <Send size={18} color="#FFFFFF" />
          </SpringPressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

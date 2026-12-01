import { BookmarkPlus, Flag, Send, Sparkles } from 'lucide-react-native';
import { useRef, useState, type ComponentRef } from 'react';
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
import { SUBJECTS } from '@/constants/curriculum';
import { invokeEdgeFunction } from '@/lib/edge-functions';
import { saveStudyNote } from '@/lib/student-repo';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';

interface ChatTurn {
  id: string;
  role: 'user' | 'model';
  text: string;
  saved?: boolean;
  reported?: boolean;
}

export default function TutorScreen() {
  const { session, profile, isOnline, notifyLocalChange } = useApp();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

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

  async function handleSend() {
    const trimmed = prompt.trim();
    if (!trimmed || busy) return;
    if (!isOnline) {
      setErrorMsg('AI Tutor requires an internet connection. Your saved notes & flashcards work offline.');
      return;
    }

    const userTurn: ChatTurn = { id: `u_${Date.now()}`, role: 'user', text: trimmed };
    const nextHistory = [...messages, userTurn];
    setMessages(nextHistory);
    setPrompt('');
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
            className="rounded-lg border border-slate-200 px-3 py-1.5">
            <Text className="text-xs font-semibold text-[#0F1E36]">
              {lang === 'en' ? 'English' : 'አማርኛ'}
            </Text>
          </Pressable>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-2.5">
          <View className="flex-row gap-1.5">
            <Pressable
              onPress={() => setSubject('all')}
              className={`rounded-full px-3 py-1 ${subject === 'all' ? 'bg-[#0F1E36]' : 'bg-slate-100'}`}>
              <Text className={`text-[11px] font-semibold ${subject === 'all' ? 'text-white' : 'text-slate-700'}`}>
                General
              </Text>
            </Pressable>
            {SUBJECTS.map((s) => (
              <Pressable
                key={s.id}
                onPress={() => setSubject(s.id)}
                className={`rounded-full px-3 py-1 ${subject === s.id ? 'bg-[#2563EB]' : 'bg-slate-100'}`}>
                <Text className={`text-[11px] font-semibold ${subject === s.id ? 'text-white' : 'text-slate-700'}`}>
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
              className={`text-sm leading-5 ${m.role === 'user' ? 'text-white' : 'text-slate-800'}`}>
              {m.text}
            </Text>

            {m.role === 'model' && m.id !== 'welcome' ? (
              <View className="mt-2.5 flex-row gap-3 border-t border-slate-100 pt-2">
                <Pressable
                  onPress={() => void handleSaveAsNote(m)}
                  className="flex-row items-center gap-1">
                  <BookmarkPlus size={13} color={m.saved ? '#16A34A' : '#2563EB'} />
                  <Text className="text-[11px] font-semibold text-slate-600">
                    {m.saved ? 'Saved to Notes' : 'Save note'}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => void handleReportAnswer(m)}
                  className="flex-row items-center gap-1">
                  <Flag size={13} color={m.reported ? '#DC2626' : '#64748B'} />
                  <Text className="text-[11px] font-semibold text-slate-500">
                    {m.reported ? 'Reported' : 'Report'}
                  </Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        ))}

        {busy ? (
          <View className="self-start flex-row items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3">
            <ActivityIndicator size="small" color="#2563EB" />
            <Text className="text-xs text-slate-500">Thinking...</Text>
          </View>
        ) : null}

        {errorMsg ? (
          <View className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5">
            <Text className="text-xs text-amber-900">{errorMsg}</Text>
          </View>
        ) : null}
      </ScrollView>

      <View className="flex-row items-center gap-2 border-t border-slate-200 bg-white px-4 py-3">
        <TextInput
          className="min-h-[44px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900"
          placeholder="Ask a question..."
          placeholderTextColor="#94A3B8"
          value={prompt}
          onChangeText={setPrompt}
          onSubmitEditing={() => void handleSend()}
        />
        <Pressable
          onPress={() => void handleSend()}
          disabled={busy || !prompt.trim()}
          className="h-11 w-11 items-center justify-center rounded-xl bg-[#2563EB] disabled:opacity-50">
          <Send size={18} color="#FFFFFF" />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

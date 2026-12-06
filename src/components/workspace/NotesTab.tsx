import * as DocumentPicker from 'expo-document-picker';
import { useRouter } from 'expo-router';
import {
  ChevronRight,
  Crown,
  FilePlus2,
  FileUp,
  Lock,
  Sparkles,
  Trash2,
} from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import {
  AnimatedSection,
  SpringPressable,
  SurfaceCard,
} from '@/components/ui/AnimatedPrimitives';
import { formatSubjectLabel, getSubjectMeta, SUBJECTS } from '@/constants/curriculum';
import { CARD_SHADOW } from '@/constants/theme';
import { isProTier } from '@/lib/app-settings';
import { invokeEdgeFunction, uriToArrayBuffer } from '@/lib/edge-functions';
import { generateUuid } from '@/lib/offline-db';
import {
  createFlashcard,
  deleteStudyNote,
  listStudyNotes,
  saveStudyNote,
} from '@/lib/student-repo';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';
import type { StudyNote } from '@/types/database';

interface AiNotesJobResponse {
  id: string;
  result?: {
    summary: string[];
    formulas: string[];
    cards: { front: string; back: string; page?: number | null }[];
    limitations: string;
  };
}

export function NotesTab() {
  const router = useRouter();
  const { session, profile, appSettings, isOnline, dataVersion, notifyLocalChange } = useApp();
  const userId = session?.user?.id;
  const proActive = isProTier(profile?.tier);

  const [notes, setNotes] = useState<StudyNote[]>([]);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [composerOpen, setComposerOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [subject, setSubject] = useState<string>('general');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMessage, setAiMessage] = useState('');

  const load = useCallback(async () => {
    if (!userId) return;
    setNotes(await listStudyNotes(userId));
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load, dataVersion]);

  function openNew() {
    setEditingId(undefined);
    setTitle('');
    setContent('');
    setComposerOpen(true);
  }

  function openEdit(note: StudyNote) {
    setEditingId(note.id);
    setTitle(note.title);
    setContent(note.content);
    setSubject(note.subject ?? 'general');
    setComposerOpen(true);
  }

  async function handleSave() {
    if (!userId || (!title.trim() && !content.trim())) return;
    await saveStudyNote({
      id: editingId,
      userId,
      title: title.trim() || 'Untitled note',
      content,
      subject: subject === 'general' ? null : subject,
    });
    setComposerOpen(false);
    setEditingId(undefined);
    setTitle('');
    setContent('');
    await notifyLocalChange();
  }

  async function handleGenerateFromDocument() {
    if (!userId) return;
    if (!proActive) {
      setAiMessage(
        `Upgrade to Pro for ${appSettings.proPriceEtb} ETB to unlock PDF-to-AI Notes & Flashcards.`
      );
      return;
    }
    if (!isOnline) {
      setAiMessage('Connect to the internet to process PDF/TXT documents with AI.');
      return;
    }

    const picked = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'text/plain'],
      copyToCacheDirectory: true,
    });
    if (picked.canceled || !picked.assets[0]) return;

    const asset = picked.assets[0];
    setAiBusy(true);
    setAiMessage('Uploading document and generating study notes...');

    try {
      const mimeType =
        asset.mimeType ?? (asset.name.endsWith('.pdf') ? 'application/pdf' : 'text/plain');
      const safeName = asset.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const storagePath = `${userId}/${Date.now()}_${safeName}`;
      const buffer = await uriToArrayBuffer(asset.uri);

      const { error: uploadErr } = await supabase.storage
        .from('private-uploads')
        .upload(storagePath, buffer, { contentType: mimeType, upsert: false });
      if (uploadErr) throw new Error(uploadErr.message);

      const { data: uploadRow, error: rowErr } = await supabase
        .from('uploads')
        .insert({
          user_id: userId,
          kind: 'document',
          storage_path: storagePath,
          mime_type: mimeType,
          size_bytes: asset.size ?? buffer.byteLength,
        })
        .select('id')
        .single();
      if (rowErr || !uploadRow) throw new Error(rowErr?.message ?? 'Upload record failed.');

      const chosenSubject = subject === 'general' ? undefined : subject;
      const job = await invokeEdgeFunction<AiNotesJobResponse>('ai-generate-notes', {
        uploadId: uploadRow.id,
        requestId: generateUuid(),
        subject: chosenSubject,
      });

      const res = job.result;
      if (res) {
        const bodyParts = [
          'SUMMARY:',
          ...res.summary.map((s) => `• ${s}`),
          '',
          ...(res.formulas.length > 0 ? ['FORMULAS:', ...res.formulas.map((f) => `• ${f}`), ''] : []),
          ...(res.limitations ? [`Limitations: ${res.limitations}`] : []),
        ];

        await saveStudyNote({
          userId,
          title: `AI Summary · ${asset.name}`,
          content: bodyParts.join('\n'),
          subject: chosenSubject ?? null,
        });

        for (const card of res.cards ?? []) {
          await createFlashcard({
            userId,
            front: card.front,
            back: card.back,
            subject: chosenSubject ?? null,
          });
        }

        await notifyLocalChange();
        setAiMessage(
          `Generated 1 ${formatSubjectLabel(chosenSubject)} study note and ${res.cards?.length ?? 0} offline flashcards!`
        );
      }
    } catch (err) {
      setAiMessage(err instanceof Error ? err.message : 'AI note generation failed.');
    } finally {
      setAiBusy(false);
    }
  }

  return (
    <View className="gap-4">
      {proActive ? (
        <AnimatedSection index={0}>
          <SurfaceCard className="border-blue-100 bg-blue-50/60 p-4">
            <View className="flex-row items-center gap-2">
              <View className="h-8 w-8 items-center justify-center rounded-lg bg-blue-100">
                <Sparkles size={17} color="#2563EB" />
              </View>
              <Text className="flex-1 font-jakarta-bold text-sm text-[#0F1E36]">
                Turn notes &amp; PDFs into understanding
              </Text>
            </View>
            <Text className="mt-1.5 font-jakarta text-xs leading-4 text-slate-600">
              Pick a subject below, then upload a private PDF or TXT file to extract summaries, formulas, and flashcards.
            </Text>

            <Text className="mt-3 font-jakarta-semibold text-[11px] uppercase tracking-wider text-slate-500">
              1. Pick Note Subject
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              className="mt-1.5"
              contentContainerStyle={{ paddingRight: 16 }}>
              <View className="flex-row gap-1.5">
                <SpringPressable
                  onPress={() => setSubject('general')}
                  className={`rounded-full px-3 py-1.5 ${
                    subject === 'general'
                      ? 'bg-[#0F1E36]'
                      : 'border border-slate-200 bg-white'
                  }`}>
                  <Text
                    className={`font-jakarta-semibold text-xs ${
                      subject === 'general' ? 'text-white' : 'text-slate-700'
                    }`}>
                    General
                  </Text>
                </SpringPressable>
                {SUBJECTS.map((s) => (
                  <SpringPressable
                    key={s.id}
                    onPress={() => setSubject(s.id)}
                    className={`rounded-full px-3 py-1.5 ${
                      subject === s.id ? 'bg-[#2563EB]' : 'border border-slate-200 bg-white'
                    }`}>
                    <Text
                      className={`font-jakarta-semibold text-xs ${
                        subject === s.id ? 'text-white' : 'text-slate-700'
                      }`}>
                      {s.name}
                    </Text>
                  </SpringPressable>
                ))}
              </View>
            </ScrollView>

            <SpringPressable
              onPress={() => void handleGenerateFromDocument()}
              disabled={aiBusy}
              className="mt-3 min-h-[44px] flex-row items-center justify-center gap-2 rounded-xl bg-[#2563EB] disabled:opacity-60">
              {aiBusy ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <FileUp size={16} color="#FFFFFF" />
                  <Text className="font-jakarta-bold text-xs text-white">
                    Upload PDF / TXT ({formatSubjectLabel(subject)}) → Generate Notes
                  </Text>
                </>
              )}
            </SpringPressable>
            {aiMessage ? (
              <Text className="mt-2 font-jakarta-medium text-xs text-[#0F1E36]">{aiMessage}</Text>
            ) : null}
          </SurfaceCard>
        </AnimatedSection>
      ) : (
        <AnimatedSection index={0}>
          <View
            className="rounded-[18px] border border-amber-300 bg-[#0F1E36] p-4"
            style={CARD_SHADOW}>
            <View className="flex-row items-center gap-2">
              <Lock size={16} color="#D9A441" />
              <Text className="flex-1 font-jakarta-bold text-sm text-[#D9A441]">
                PDF to AI Notes &amp; Flashcards (Pro)
              </Text>
            </View>
            <Text className="mt-1 font-jakarta text-xs leading-4 text-slate-200">
              Upgrade to Pro for {appSettings.proPriceEtb} ETB to unlock this feature.
            </Text>
            <SpringPressable
              onPress={() => router.push('/(student)/billing')}
              className="mt-3 min-h-[42px] flex-row items-center justify-center gap-1.5 rounded-xl bg-[#D9A441]">
              <Crown size={15} color="#0F1E36" />
              <Text className="font-jakarta-bold text-xs text-[#0F1E36]">Upgrade to Pro</Text>
            </SpringPressable>
          </View>
        </AnimatedSection>
      )}

      <View className="flex-row items-center justify-between">
        <Text className="font-jakarta-bold text-base text-[#0F1E36]">
          Your notes ({notes.length})
        </Text>
        <SpringPressable
          onPress={() => (composerOpen ? setComposerOpen(false) : openNew())}
          className="flex-row items-center gap-1.5 rounded-xl bg-[#0F1E36] px-3 py-2">
          <FilePlus2 size={14} color="#FFFFFF" />
          <Text className="font-jakarta-semibold text-xs text-white">
            {composerOpen ? 'Cancel' : '+ New note'}
          </Text>
        </SpringPressable>
      </View>

      {composerOpen ? (
        <SurfaceCard className="gap-3 p-4">
          <TextInput
            className="min-h-[44px] rounded-xl border border-slate-200 bg-[#F4F6FB] px-3.5 font-jakarta-semibold text-sm text-slate-900"
            placeholder="Note title"
            placeholderTextColor="#94A3B8"
            value={title}
            onChangeText={setTitle}
          />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingRight: 16 }}>
            <View className="flex-row gap-2">
              <SpringPressable
                onPress={() => setSubject('general')}
                className={`rounded-full px-3 py-1.5 ${
                  subject === 'general' ? 'bg-[#0F1E36]' : 'bg-[#F4F6FB]'
                }`}>
                <Text
                  className={`font-jakarta-medium text-xs ${
                    subject === 'general' ? 'text-white' : 'text-slate-700'
                  }`}>
                  General
                </Text>
              </SpringPressable>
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
          <TextInput
            className="min-h-[130px] rounded-xl border border-slate-200 bg-[#F4F6FB] p-3.5 font-jakarta text-sm text-slate-900"
            placeholder="Write formulas, key definitions, or summary points..."
            placeholderTextColor="#94A3B8"
            multiline
            textAlignVertical="top"
            value={content}
            onChangeText={setContent}
          />
          <SpringPressable
            onPress={handleSave}
            className="min-h-[46px] items-center justify-center rounded-xl bg-[#2563EB]">
            <Text className="font-jakarta-semibold text-sm text-white">Save note</Text>
          </SpringPressable>
        </SurfaceCard>
      ) : null}

      {notes.length > 0 ? (
        <View className="gap-2.5">
          {notes.map((note, idx) => {
            const subjMeta = getSubjectMeta(note.subject);
            return (
              <AnimatedSection key={note.id} index={Math.min(idx, 6)}>
                <SpringPressable
                  onPress={() => openEdit(note)}
                  className="rounded-[18px] border border-slate-200 bg-white p-4"
                  style={CARD_SHADOW}>
                  <View className="flex-row items-start justify-between">
                    <View className="flex-1 pr-3">
                      <View
                        style={{ backgroundColor: subjMeta?.badgeBg ?? '#E2E8F0' }}
                        className="self-start rounded-full px-2.5 py-0.5">
                        <Text
                          style={{ color: subjMeta?.accent ?? '#475569' }}
                          className="font-jakarta-bold text-[10px] uppercase">
                          {formatSubjectLabel(note.subject)}
                        </Text>
                      </View>
                      <Text className="mt-1.5 font-jakarta-bold text-sm text-[#0F1E36]">
                        {note.title}
                      </Text>
                    </View>
                    <SpringPressable
                      onPress={async () => {
                        if (!userId) return;
                        await deleteStudyNote(userId, note.id);
                        await notifyLocalChange();
                      }}
                      className="p-1.5">
                      <Trash2 size={16} color="#94A3B8" />
                    </SpringPressable>
                  </View>
                  {note.content ? (
                    <Text
                      numberOfLines={3}
                      className="mt-2 font-jakarta text-xs leading-4 text-slate-600">
                      {note.content}
                    </Text>
                  ) : null}
                  <View className="mt-3 flex-row items-center gap-1">
                    <Text className="font-jakarta-semibold text-xs text-[#2563EB]">
                      Open Note ›
                    </Text>
                  </View>
                </SpringPressable>
              </AnimatedSection>
            );
          })}
        </View>
      ) : (
        <SurfaceCard className="p-5">
          <Text className="font-jakarta text-sm text-slate-500">
            No private notes yet. Write one manually or upload a PDF/TXT above.
          </Text>
        </SurfaceCard>
      )}
    </View>
  );
}

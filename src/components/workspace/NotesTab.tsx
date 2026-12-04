import * as DocumentPicker from 'expo-document-picker';
import { useRouter } from 'expo-router';
import { Crown, FilePlus2, FileUp, Lock, Sparkles, Trash2 } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SUBJECTS } from '@/constants/curriculum';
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
  const [subject, setSubject] = useState<string>('mathematics');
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
    setSubject(note.subject ?? 'mathematics');
    setComposerOpen(true);
  }

  async function handleSave() {
    if (!userId || (!title.trim() && !content.trim())) return;
    await saveStudyNote({
      id: editingId,
      userId,
      title: title.trim() || 'Untitled note',
      content,
      subject,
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
      setAiMessage('Connect to the internet to process PDF/TXT documents with Gemini AI.');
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

      const job = await invokeEdgeFunction<AiNotesJobResponse>('ai-generate-notes', {
        uploadId: uploadRow.id,
        requestId: generateUuid(),
        subject,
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
          subject,
        });

        for (const card of res.cards ?? []) {
          await createFlashcard({
            userId,
            front: card.front,
            back: card.back,
            subject,
          });
        }

        await notifyLocalChange();
        setAiMessage(
          `Generated 1 study note and ${res.cards?.length ?? 0} offline flashcards!`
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
        <View className="rounded-2xl border border-blue-100 bg-blue-50 p-4">
          <View className="flex-row items-center gap-2">
            <Sparkles size={18} color="#2563EB" />
            <Text className="text-sm font-bold text-[#0F1E36]">
              Turn notes &amp; PDFs into understanding
            </Text>
          </View>
          <Text className="mt-1 text-xs leading-4 text-slate-600">
            Upload a private PDF or TXT file to extract summaries, formulas, and flashcards for offline review.
          </Text>
          <Pressable
            onPress={() => void handleGenerateFromDocument()}
            disabled={aiBusy}
            className="mt-3 min-h-[44px] flex-row items-center justify-center gap-2 rounded-xl bg-[#2563EB] disabled:opacity-60">
            {aiBusy ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <FileUp size={16} color="#FFFFFF" />
                <Text className="text-xs font-bold text-white">
                  Upload PDF / TXT → Generate Notes
                </Text>
              </>
            )}
          </Pressable>
          {aiMessage ? (
            <Text className="mt-2 text-xs font-medium text-[#0F1E36]">{aiMessage}</Text>
          ) : null}
        </View>
      ) : (
        <View className="rounded-2xl border border-amber-300 bg-[#0F1E36] p-4">
          <View className="flex-row items-center gap-2">
            <Lock size={16} color="#D9A441" />
            <Text className="flex-1 text-sm font-bold text-[#D9A441]">
              PDF to AI Notes &amp; Flashcards (Pro)
            </Text>
          </View>
          <Text className="mt-1 text-xs leading-4 text-slate-200">
            Upgrade to Pro for {appSettings.proPriceEtb} ETB to unlock this feature.
          </Text>
          <Pressable
            onPress={() => router.push('/(student)/billing')}
            className="mt-3 min-h-[42px] flex-row items-center justify-center gap-1.5 rounded-xl bg-[#D9A441]">
            <Crown size={15} color="#0F1E36" />
            <Text className="text-xs font-bold text-[#0F1E36]">Upgrade to Pro</Text>
          </Pressable>
        </View>
      )}

      <View className="flex-row items-center justify-between">
        <Text className="text-base font-bold text-[#0F1E36]">Your notes ({notes.length})</Text>
        <Pressable
          onPress={() => (composerOpen ? setComposerOpen(false) : openNew())}
          className="flex-row items-center gap-1.5 rounded-xl bg-[#0F1E36] px-3 py-2">
          <FilePlus2 size={14} color="#FFFFFF" />
          <Text className="text-xs font-semibold text-white">
            {composerOpen ? 'Cancel' : '+ New note'}
          </Text>
        </Pressable>
      </View>

      {composerOpen ? (
        <View className="rounded-2xl border border-slate-200 bg-white p-4 gap-3">
          <TextInput
            className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-semibold text-slate-900"
            placeholder="Note title"
            placeholderTextColor="#94A3B8"
            value={title}
            onChangeText={setTitle}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View className="flex-row gap-2">
              {SUBJECTS.map((s) => (
                <Pressable
                  key={s.id}
                  onPress={() => setSubject(s.id)}
                  className={`rounded-full px-3 py-1.5 ${subject === s.id ? 'bg-[#2563EB]' : 'bg-slate-100'}`}>
                  <Text
                    className={`text-xs font-medium ${subject === s.id ? 'text-white' : 'text-slate-700'}`}>
                    {s.name}
                  </Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>
          <TextInput
            className="min-h-[130px] rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm text-slate-900"
            placeholder="Write formulas, key definitions, or summary points..."
            placeholderTextColor="#94A3B8"
            multiline
            textAlignVertical="top"
            value={content}
            onChangeText={setContent}
          />
          <Pressable
            onPress={handleSave}
            className="min-h-[46px] items-center justify-center rounded-xl bg-[#2563EB]">
            <Text className="text-sm font-semibold text-white">Save note</Text>
          </Pressable>
        </View>
      ) : null}

      {notes.length > 0 ? (
        <View className="gap-2.5">
          {notes.map((note) => (
            <Pressable
              key={note.id}
              onPress={() => openEdit(note)}
              className="rounded-2xl border border-slate-200 bg-white p-4">
              <View className="flex-row items-start justify-between">
                <View className="flex-1 pr-3">
                  <Text className="text-sm font-bold text-[#0F1E36]">{note.title}</Text>
                  <Text className="mt-0.5 text-[11px] uppercase text-[#2563EB]">
                    {note.subject ?? 'General'}
                  </Text>
                </View>
                <Pressable
                  onPress={async () => {
                    if (!userId) return;
                    await deleteStudyNote(userId, note.id);
                    await notifyLocalChange();
                  }}
                  className="p-1.5">
                  <Trash2 size={16} color="#94A3B8" />
                </Pressable>
              </View>
              {note.content ? (
                <Text numberOfLines={4} className="mt-2 text-xs leading-4 text-slate-600">
                  {note.content}
                </Text>
              ) : null}
            </Pressable>
          ))}
        </View>
      ) : (
        <View className="rounded-2xl border border-slate-200 bg-white p-5">
          <Text className="text-sm text-slate-500">
            No private notes yet. Write one manually or upload a PDF/TXT above.
          </Text>
        </View>
      )}
    </View>
  );
}

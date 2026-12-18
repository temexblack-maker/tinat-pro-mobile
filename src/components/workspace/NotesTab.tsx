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
  SpringPressable,
  SurfaceCard,
} from '@/components/ui/AnimatedPrimitives';
import { formatSubjectLabel, getSubjectMeta, SUBJECTS } from '@/constants/curriculum';
import { CARD_SHADOW } from '@/constants/theme';
import { isProfilePro } from '@/lib/app-settings';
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
import { useAppTheme } from '@/providers/ThemeProvider';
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
  const { colors, isDark } = useAppTheme();
  const { session, profile, appSettings, isOnline, dataVersion, notifyLocalChange } = useApp();
  const userId = session?.user?.id;
  const proActive = isProfilePro(profile);

  const [notes, setNotes] = useState<StudyNote[]>([]);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [composerOpen, setComposerOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [subject, setSubject] = useState<string>('general');
  const [pickerOpening, setPickerOpening] = useState(false);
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

    setPickerOpening(true);
    setAiMessage('');
    let picked: DocumentPicker.DocumentPickerResult;
    try {
      picked = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'text/plain'],
        copyToCacheDirectory: true,
      });
    } catch {
      setAiMessage('Unable to open the file picker on this device.');
      return;
    } finally {
      setPickerOpening(false);
    }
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
      const job = await invokeEdgeFunction<AiNotesJobResponse>(
        'ai-generate-notes',
        {
          uploadId: uploadRow.id,
          requestId: generateUuid(),
          subject: chosenSubject,
        },
        { timeoutMs: 45_000 }
      );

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
      <SurfaceCard
        style={{
          backgroundColor: isDark ? '#101F3B' : 'rgba(239, 246, 255, 0.85)',
          borderColor: isDark ? '#1E3A8A' : '#DBEAFE',
        }}
        className="p-4">
        <View className="flex-row items-center gap-2">
          <View
            style={{ backgroundColor: isDark ? '#1E3A8A' : '#DBEAFE' }}
            className="h-8 w-8 items-center justify-center rounded-lg">
            <Sparkles size={17} color={colors.accent} />
          </View>
          <Text style={{ color: colors.text }} className="flex-1 font-jakarta-bold text-sm">
            Turn notes &amp; PDFs into understanding
          </Text>
          {!proActive ? (
            <View className="flex-row items-center gap-1 rounded-full bg-[#0F1E36] px-2.5 py-1">
              <Crown size={11} color="#D9A441" />
              <Text className="font-jakarta-bold text-[10px] text-[#D9A441]">PRO</Text>
            </View>
          ) : null}
        </View>
        <Text style={{ color: colors.textSecondary }} className="mt-1.5 font-jakarta text-xs leading-4">
          Pick a subject below, then upload a private PDF or TXT file to extract summaries, formulas, and flashcards.
        </Text>

        <Text
          style={{ color: colors.textSecondary }}
          className="mt-3 font-jakarta-semibold text-[11px] uppercase tracking-wider">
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
              style={{
                backgroundColor: subject === 'general' ? colors.accent : colors.card,
                borderColor: subject === 'general' ? colors.accent : colors.border,
              }}
              className="rounded-full border px-3 py-1.5">
              <Text
                style={{ color: subject === 'general' ? '#FFFFFF' : colors.text }}
                className="font-jakarta-semibold text-xs">
                General
              </Text>
            </SpringPressable>
            {SUBJECTS.map((s) => (
              <SpringPressable
                key={s.id}
                onPress={() => setSubject(s.id)}
                style={{
                  backgroundColor: subject === s.id ? colors.accent : colors.card,
                  borderColor: subject === s.id ? colors.accent : colors.border,
                }}
                className="rounded-full border px-3 py-1.5">
                <Text
                  style={{ color: subject === s.id ? '#FFFFFF' : colors.text }}
                  className="font-jakarta-semibold text-xs">
                  {s.name}
                </Text>
              </SpringPressable>
            ))}
          </View>
        </ScrollView>

        <SpringPressable
          onPress={() => {
            if (!proActive) {
              setAiMessage(
                `Upgrade to Pro for ${appSettings.proPriceEtb} ETB to unlock PDF-to-AI Notes & Flashcards.`
              );
              return;
            }
            void handleGenerateFromDocument();
          }}
          disabled={aiBusy || pickerOpening}
          style={{ backgroundColor: proActive ? colors.accent : '#0F1E36' }}
          className="mt-3 min-h-[44px] flex-row items-center justify-center gap-2 rounded-xl px-3 disabled:opacity-70">
          {pickerOpening || aiBusy ? (
            <>
              <ActivityIndicator size="small" color="#FFFFFF" />
              <Text className="font-jakarta-bold text-xs text-white">
                {pickerOpening ? 'Opening file picker...' : 'Processing document...'}
              </Text>
            </>
          ) : (
            <>
              {proActive ? (
                <FileUp size={16} color="#FFFFFF" />
              ) : (
                <Lock size={15} color="#D9A441" />
              )}
              <Text
                style={{ color: proActive ? '#FFFFFF' : '#D9A441' }}
                className="font-jakarta-bold text-xs">
                Upload PDF / TXT ({formatSubjectLabel(subject)}) → Generate Notes
              </Text>
            </>
          )}
        </SpringPressable>

        {!proActive ? (
          <SpringPressable
            onPress={() => router.push('/billing')}
            className="mt-2.5 min-h-[40px] flex-row items-center justify-center gap-1.5 rounded-xl bg-[#D9A441]">
            <Crown size={14} color="#0F1E36" />
            <Text className="font-jakarta-bold text-xs text-[#0F1E36]">
              Upgrade to Pro ({appSettings.proMonthlyPriceEtb} ETB)
            </Text>
          </SpringPressable>
        ) : null}

        {aiMessage ? (
          <Text style={{ color: colors.text }} className="mt-2 font-jakarta-medium text-xs">
            {aiMessage}
          </Text>
        ) : null}
      </SurfaceCard>

      <View className="flex-row items-center justify-between">
        <Text style={{ color: colors.text }} className="font-jakarta-bold text-base">
          Your notes ({notes.length})
        </Text>
        <SpringPressable
          onPress={() => (composerOpen ? setComposerOpen(false) : openNew())}
          style={{ backgroundColor: colors.accent }}
          className="flex-row items-center gap-1.5 rounded-xl px-3 py-2">
          <FilePlus2 size={14} color="#FFFFFF" />
          <Text className="font-jakarta-semibold text-xs text-white">
            {composerOpen ? 'Cancel' : '+ New note'}
          </Text>
        </SpringPressable>
      </View>

      {composerOpen ? (
        <SurfaceCard className="gap-3 p-4">
          <TextInput
            style={{
              backgroundColor: colors.inputBg,
              borderColor: colors.border,
              color: colors.text,
            }}
            className="min-h-[44px] rounded-xl border px-3.5 font-jakarta-semibold text-sm"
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
                style={{
                  backgroundColor: subject === 'general' ? colors.accent : colors.inputBg,
                }}
                className="rounded-full px-3 py-1.5">
                <Text
                  style={{ color: subject === 'general' ? '#FFFFFF' : colors.text }}
                  className="font-jakarta-medium text-xs">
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
                  className="rounded-full px-3 py-1.5">
                  <Text
                    style={{ color: subject === s.id ? '#FFFFFF' : colors.text }}
                    className="font-jakarta-medium text-xs">
                    {s.name}
                  </Text>
                </SpringPressable>
              ))}
            </View>
          </ScrollView>
          <TextInput
            style={{
              backgroundColor: colors.inputBg,
              borderColor: colors.border,
              color: colors.text,
            }}
            className="min-h-[130px] rounded-xl border p-3.5 font-jakarta text-sm"
            placeholder="Write formulas, key definitions, or summary points..."
            placeholderTextColor="#94A3B8"
            multiline
            textAlignVertical="top"
            value={content}
            onChangeText={setContent}
          />
          <SpringPressable
            onPress={handleSave}
            style={{ backgroundColor: colors.accent }}
            className="min-h-[46px] items-center justify-center rounded-xl">
            <Text className="font-jakarta-semibold text-sm text-white">Save note</Text>
          </SpringPressable>
        </SurfaceCard>
      ) : null}

      {notes.length > 0 ? (
        <View className="gap-2.5">
          {notes.map((note, idx) => {
            const subjMeta = getSubjectMeta(note.subject);
            return (
              <View key={note.id}>
                <SpringPressable
                  onPress={() => openEdit(note)}
                  className="rounded-[18px] border p-4"
                  style={[
                    CARD_SHADOW,
                    {
                      backgroundColor: colors.card,
                      borderColor: colors.border,
                      shadowColor: colors.shadowColor,
                    },
                  ]}>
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
                      <Text style={{ color: colors.text }} className="mt-1.5 font-jakarta-bold text-sm">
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
                      <Trash2 size={16} color={colors.textSecondary} />
                    </SpringPressable>
                  </View>
                  {note.content ? (
                    <Text
                      numberOfLines={3}
                      style={{ color: colors.textSecondary }}
                      className="mt-2 font-jakarta text-xs leading-4">
                      {note.content}
                    </Text>
                  ) : null}
                  <View className="mt-3 flex-row items-center gap-1">
                    <Text style={{ color: colors.accent }} className="font-jakarta-semibold text-xs">
                      Open Note ›
                    </Text>
                  </View>
                </SpringPressable>
              </View>
            );
          })}
        </View>
      ) : (
        <SurfaceCard className="p-5">
          <Text style={{ color: colors.textSecondary }} className="font-jakarta text-sm">
            No private notes yet. Write one manually or upload a PDF/TXT above.
          </Text>
        </SurfaceCard>
      )}
    </View>
  );
}

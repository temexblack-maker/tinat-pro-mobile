import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  Camera,
  Crown,
  FileText,
  Paperclip,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SpringPressable, SurfaceCard } from '@/components/ui/AnimatedPrimitives';
import { CARD_SHADOW } from '@/constants/theme';
import { isProfilePro } from '@/lib/app-settings';
import { invokeEdgeFunction, uriToArrayBuffer } from '@/lib/edge-functions';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';
import { useAppTheme } from '@/providers/ThemeProvider';
import type { StudyMessage } from '@/types/database';
import { formatMathText } from '@/utils/formatMathText';

const SEND_TIMEOUT_MS = 10_000;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_resolve, reject) => {
      setTimeout(() => reject(new Error(label)), ms);
    }),
  ]);
}

const STUDY_CHANNELS = [
  { id: 'general', label: '#General' },
  { id: 'euee', label: '#EUEE' },
  { id: 'mathematics', label: '#Mathematics' },
  { id: 'physics', label: '#Physics' },
  { id: 'chemistry', label: '#Chemistry' },
  { id: 'biology', label: '#Biology' },
  { id: 'english', label: '#English' },
] as const;

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB
const COOLDOWN_SECONDS = 5;

interface PendingAttachment {
  uri: string;
  name: string;
  mimeType: string;
  kind: 'image' | 'pdf';
  sizeBytes: number;
}

export function StudyChatTab() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [isFocused, setIsFocused] = useState(true);
  const { colors, isDark } = useAppTheme();
  const { session, profile, appSettings, aiLanguage, isOnline } = useApp();

  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      return () => setIsFocused(false);
    }, [])
  );
  const userId = session?.user?.id;
  const proActive = isProfilePro(profile);
  const isAdmin = profile?.role === 'admin';

  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const baseHeightRef = useRef<number>(0);
  const latestHeightRef = useRef<number>(0);
  const lastSentAtRef = useRef<number>(0);
  const [androidExtraPadding, setAndroidExtraPadding] = useState(0);

  const [channel, setChannel] = useState<string>('general');
  const [messages, setMessages] = useState<StudyMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [input, setInput] = useState('');
  const [attachment, setAttachment] = useState<PendingAttachment | null>(null);
  const [sending, setSending] = useState(false);
  const [aiThinking, setAiThinking] = useState(false);
  const [cooldownLeft, setCooldownLeft] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [showProGate, setShowProGate] = useState(false);

  const loadMessages = useCallback(async () => {
    if (!isSupabaseConfigured || !isOnline) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('study_messages')
        .select('*')
        .eq('channel', channel)
        .order('created_at', { ascending: false })
        .limit(40);

      if (error) {
        setErrorMsg(error.message);
        return;
      }
      const list = ((data ?? []) as StudyMessage[]).reverse();
      setMessages(list);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: false }), 80);
    } finally {
      setLoading(false);
    }
  }, [channel, isOnline]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  // Subscribe to Realtime ONLY while Study Chat is mounted and screen is focused
  useEffect(() => {
    if (!isFocused || !isOnline || !isSupabaseConfigured) return;

    const rtChannel = supabase
      .channel(`study_chat:${channel}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'study_messages',
          filter: `channel=eq.${channel}`,
        },
        (payload) => {
          const inserted = payload.new as StudyMessage;
          setMessages((prev) => {
            if (prev.some((m) => m.id === inserted.id)) return prev;
            return [...prev, inserted].slice(-40);
          });
          setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'study_messages',
          filter: `channel=eq.${channel}`,
        },
        (payload) => {
          const deletedId = (payload.old as { id?: string })?.id;
          if (!deletedId) return;
          setMessages((prev) => prev.filter((m) => m.id !== deletedId));
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(rtChannel);
    };
  }, [channel, isFocused, isOnline]);

  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const timer = setInterval(() => {
      setCooldownLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownLeft]);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    let adjustTimer: ReturnType<typeof setTimeout> | null = null;

    const showSub = Keyboard.addListener(showEvent, (e) => {
      if (Platform.OS === 'android') {
        const kbH = e.endCoordinates?.height ?? 0;
        if (adjustTimer) clearTimeout(adjustTimer);
        adjustTimer = setTimeout(() => {
          const resizedByWindow = baseHeightRef.current - latestHeightRef.current;
          if (resizedByWindow > 120) {
            setAndroidExtraPadding(0);
          } else {
            const tabBarFreed = Math.max(0, latestHeightRef.current - baseHeightRef.current);
            setAndroidExtraPadding(Math.max(0, kbH - tabBarFreed));
          }
          scrollRef.current?.scrollToEnd({ animated: true });
        }, 100);
      } else {
        setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
      }
    });

    const hideSub = Keyboard.addListener(hideEvent, () => {
      if (adjustTimer) clearTimeout(adjustTimer);
      if (Platform.OS === 'android') {
        setAndroidExtraPadding(0);
      }
    });

    return () => {
      if (adjustTimer) clearTimeout(adjustTimer);
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  async function pickPhotoAttachment() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setErrorMsg('Gallery permission is required to attach a study photo.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.75,
    });
    if (res.canceled || !res.assets[0]) return;
    const asset = res.assets[0];
    const size = asset.fileSize ?? 0;
    if (size > MAX_ATTACHMENT_BYTES) {
      setErrorMsg('Attachment too large — maximum file size is 5 MB.');
      return;
    }
    setErrorMsg('');
    setAttachment({
      uri: asset.uri,
      name: asset.fileName || `note_${Date.now()}.jpg`,
      mimeType: asset.mimeType ?? 'image/jpeg',
      kind: 'image',
      sizeBytes: size,
    });
  }

  async function pickPdfAttachment() {
    const picked = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/*'],
      copyToCacheDirectory: true,
    });
    if (picked.canceled || !picked.assets[0]) return;
    const asset = picked.assets[0];
    const size = asset.size ?? 0;
    if (size > MAX_ATTACHMENT_BYTES) {
      setErrorMsg('Attachment too large — maximum file size is 5 MB.');
      return;
    }
    const isPdf =
      (asset.mimeType ?? '').includes('pdf') || asset.name.toLowerCase().endsWith('.pdf');
    setErrorMsg('');
    setAttachment({
      uri: asset.uri,
      name: asset.name,
      mimeType: asset.mimeType ?? (isPdf ? 'application/pdf' : 'image/jpeg'),
      kind: isPdf ? 'pdf' : 'image',
      sizeBytes: size,
    });
  }

  async function handleSend() {
    if (!userId || sending) return;
    const trimmed = input.trim();
    if (!trimmed && !attachment) return;

    if (!isOnline || !isSupabaseConfigured) {
      setErrorMsg('Study Chat requires an internet connection.');
      return;
    }

    const elapsedSinceLast = Math.floor((Date.now() - lastSentAtRef.current) / 1000);
    if (elapsedSinceLast < COOLDOWN_SECONDS) {
      const wait = COOLDOWN_SECONDS - elapsedSinceLast;
      setCooldownLeft(wait);
      setErrorMsg(`Easy there! Please wait ${wait}s before sending another message.`);
      return;
    }

    const isAiTag = /^@ai\b/i.test(trimmed);
    if (isAiTag && !proActive) {
      setShowProGate(true);
      setErrorMsg(
        `@ai Helper in Study Chat is a Pro feature (${appSettings.proMonthlyPriceEtb} ETB/mo). Upgrade or invite friends!`
      );
      return;
    }

    setShowProGate(false);
    setErrorMsg('');
    setSending(true);

    try {
      let attachmentUrl: string | null = null;
      let attachmentName: string | null = null;
      let attachmentType: string | null = null;

      if (attachment) {
        const safeName = attachment.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const path = `${userId}/${Date.now()}_${safeName}`;
        const buffer = await uriToArrayBuffer(attachment.uri);
        if (buffer.byteLength > MAX_ATTACHMENT_BYTES) {
          throw new Error('Attachment exceeds the 5 MB limit.');
        }

        const { error: uploadErr } = await withTimeout(
          supabase.storage.from('study-attachments').upload(path, buffer, {
            contentType: attachment.mimeType,
            upsert: false,
          }),
          SEND_TIMEOUT_MS,
          'Attachment upload timed out after 10s. Check your connection and retry.'
        );
        if (uploadErr) throw new Error(uploadErr.message);

        const { data: pub } = supabase.storage.from('study-attachments').getPublicUrl(path);
        attachmentUrl = pub.publicUrl;
        attachmentName = attachment.name;
        attachmentType = attachment.kind;
      }

      const senderName = (profile?.full_name || profile?.nickname || 'Student').trim();
      const schoolName = (profile?.school_name ?? '').trim() || null;

      const { data: insertedMsg, error: insertErr } = await withTimeout(
        Promise.resolve(
          supabase
            .from('study_messages')
            .insert({
              channel,
              user_id: userId,
              sender_name: senderName,
              sender_school: schoolName,
              school_name: schoolName,
              is_pro: proActive,
              content: trimmed || (attachmentName ? `Shared ${attachmentName}` : ''),
              attachment_url: attachmentUrl,
              attachment_name: attachmentName,
              attachment_type: attachmentType,
              is_ai_reply: false,
            })
            .select('*')
            .single()
        ),
        SEND_TIMEOUT_MS,
        'Sending message timed out after 10s. Tap Retry to send again.'
      );

      if (insertErr) throw new Error(insertErr.message);

      lastSentAtRef.current = Date.now();
      setCooldownLeft(COOLDOWN_SECONDS);
      setInput('');
      setAttachment(null);

      if (insertedMsg) {
        setMessages((prev) =>
          prev.some((m) => m.id === insertedMsg.id)
            ? prev
            : [...prev, insertedMsg as StudyMessage].slice(-40)
        );
      }

      if (isAiTag) {
        const aiQuestion = trimmed.replace(/^@ai\b\s*/i, '').trim() || 'Explain this study topic.';
        setAiThinking(true);
        try {
          const subjectParam = channel === 'general' || channel === 'euee' ? 'all' : channel;
          const { reply } = await invokeEdgeFunction<{ reply: string }>('ai-tutor', {
            mode: 'chat',
            prompt: aiQuestion.slice(0, 3500),
            subject: subjectParam,
            grade: profile?.grade ?? '12',
            language: aiLanguage,
          });
          if (reply?.trim()) {
            const { data: aiRow } = await supabase
              .from('study_messages')
              .insert({
                channel,
                user_id: userId,
                sender_name: 'Tinat AI Helper',
                sender_school: null,
                school_name: null,
                is_pro: true,
                content: reply.trim(),
                is_ai_reply: true,
              })
              .select('*')
              .single();
            if (aiRow) {
              setMessages((prev) =>
                prev.some((m) => m.id === aiRow.id)
                  ? prev
                  : [...prev, aiRow as StudyMessage].slice(-40)
              );
            }
          }
        } catch (aiErr) {
          setErrorMsg(aiErr instanceof Error ? aiErr.message : '@ai Helper could not respond.');
        } finally {
          setAiThinking(false);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  }

  async function handleDeleteMessage(msg: StudyMessage) {
    if (msg.user_id !== userId && !isAdmin) return;
    Alert.alert('Delete Message', 'Remove this message from the study channel?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setMessages((prev) => prev.filter((m) => m.id !== msg.id));
          await supabase.from('study_messages').delete().eq('id', msg.id);
        },
      },
    ]);
  }

  return (
    <View
      className="flex-1"
      onLayout={(e) => {
        const h = e.nativeEvent.layout.height;
        latestHeightRef.current = h;
        if (h > baseHeightRef.current) {
          baseHeightRef.current = h;
        }
        if (baseHeightRef.current - h > 120) {
          setAndroidExtraPadding(0);
        }
      }}>
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top + 96 : 0}>
      {/* Horizontal Subject Channel Pills */}
      <View className="px-4 pb-2">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, paddingRight: 16 }}>
          {STUDY_CHANNELS.map((c) => {
            const active = channel === c.id;
            return (
              <SpringPressable
                key={c.id}
                onPress={() => setChannel(c.id)}
                style={{
                  backgroundColor: active ? colors.accent : colors.card,
                  borderColor: active ? colors.accent : colors.border,
                }}
                className="rounded-full border px-3.5 py-1.5">
                <Text
                  style={{ color: active ? '#FFFFFF' : colors.text }}
                  className="font-jakarta-bold text-xs">
                  {c.label}
                </Text>
              </SpringPressable>
            );
          })}
        </ScrollView>
      </View>

      {/* Messages Feed */}
      <ScrollView
        ref={scrollRef}
        className="flex-1 px-4"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: 10, paddingBottom: 16, paddingTop: 4 }}>
        {loading && messages.length === 0 ? (
          <SurfaceCard className="items-center gap-2 p-6">
            <ActivityIndicator color={colors.accent} />
            <Text style={{ color: colors.textSecondary }} className="font-jakarta text-xs">
              Loading {STUDY_CHANNELS.find((c) => c.id === channel)?.label ?? '#General'}...
            </Text>
          </SurfaceCard>
        ) : messages.length === 0 ? (
          <SurfaceCard className="items-center gap-2 p-6">
            <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
              Start the study conversation!
            </Text>
            <Text style={{ color: colors.textSecondary }} className="text-center font-jakarta text-xs">
              Share study ideas, upload PDF/image notes (up to 5 MB), or type @ai (Pro) to ask
              together.
            </Text>
          </SurfaceCard>
        ) : (
          messages.map((msg) => {
            const canDelete = msg.user_id === userId || isAdmin;
            const isMine = msg.user_id === userId && !msg.is_ai_reply;
            const msgBg = msg.is_ai_reply
              ? isDark
                ? '#1E1635'
                : '#F5F3FF'
              : isMine
                ? isDark
                  ? '#10203D'
                  : '#EFF6FF'
                : colors.card;
            const msgBorder = msg.is_ai_reply
              ? isDark
                ? '#5B21B6'
                : '#DDD6FE'
              : isMine
                ? isDark
                  ? '#1E3A8A'
                  : '#BFDBFE'
                : colors.border;
            return (
              <Pressable
                key={msg.id}
                onLongPress={() => {
                  if (canDelete) void handleDeleteMessage(msg);
                }}
                className="rounded-[18px] border p-3.5"
                style={[
                  CARD_SHADOW,
                  {
                    backgroundColor: msgBg,
                    borderColor: msgBorder,
                    shadowColor: colors.shadowColor,
                  },
                ]}>
                <View className="flex-row items-center justify-between gap-2">
                  <View className="flex-1 flex-row flex-wrap items-center gap-1.5">
                    {msg.is_ai_reply ? <Sparkles size={13} color="#7C3AED" /> : null}
                    <Text
                      style={{ textTransform: 'capitalize', color: colors.text }}
                      className="font-jakarta-bold text-xs">
                      {msg.sender_name || 'Student'}
                    </Text>
                    {msg.is_ai_reply ? (
                      <View className="rounded-full bg-violet-600 px-2 py-0.5">
                        <Text className="font-jakarta-bold text-[9px] uppercase text-white">
                          AI Helper
                        </Text>
                      </View>
                    ) : msg.is_pro ? (
                      <View className="rounded-full bg-amber-100 px-2 py-0.5">
                        <Text className="font-jakarta-bold text-[9px] uppercase text-amber-800">
                          PRO
                        </Text>
                      </View>
                    ) : null}
                    {msg.sender_school || msg.school_name ? (
                      <Text style={{ color: colors.textSecondary }} className="font-jakarta text-[10px]">
                        · {msg.sender_school || msg.school_name}
                      </Text>
                    ) : null}
                  </View>

                  <View className="flex-row items-center gap-2">
                    <Text style={{ color: colors.textSecondary }} className="font-jakarta text-[10px]">
                      {new Date(msg.created_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </Text>
                    {canDelete ? (
                      <Pressable onPress={() => void handleDeleteMessage(msg)} hitSlop={6}>
                        <Trash2 size={13} color="#DC2626" />
                      </Pressable>
                    ) : null}
                  </View>
                </View>

                <Text style={{ color: colors.text }} className="mt-1.5 font-jakarta text-xs leading-5">
                  {formatMathText(msg.content)}
                </Text>

                {msg.attachment_url ? (
                  msg.attachment_type === 'image' ? (
                    <Pressable
                      onPress={() => void Linking.openURL(msg.attachment_url!).catch(() => {})}
                      className="mt-2">
                      <Image
                        source={{ uri: msg.attachment_url }}
                        className="h-40 w-full rounded-xl bg-slate-800"
                        resizeMode="cover"
                      />
                    </Pressable>
                  ) : (
                    <Pressable
                      onPress={() => void Linking.openURL(msg.attachment_url!).catch(() => {})}
                      style={{ backgroundColor: colors.card, borderColor: colors.border }}
                      className="mt-2 flex-row items-center gap-2 rounded-xl border px-3 py-2">
                      <FileText size={15} color={colors.accent} />
                      <Text
                        numberOfLines={1}
                        style={{ color: colors.accent }}
                        className="flex-1 font-jakarta-semibold text-xs">
                        {msg.attachment_name || 'Open Study PDF'}
                      </Text>
                    </Pressable>
                  )
                ) : null}
              </Pressable>
            );
          })
        )}

        {aiThinking ? (
          <View
            style={{
              backgroundColor: isDark ? '#1E1635' : '#F5F3FF',
              borderColor: isDark ? '#5B21B6' : '#DDD6FE',
            }}
            className="flex-row items-center gap-2 rounded-2xl border px-3.5 py-2.5">
            <ActivityIndicator size="small" color="#7C3AED" />
            <Text
              style={{ color: isDark ? '#DDD6FE' : '#4C1D95' }}
              className="font-jakarta-semibold text-xs">
              Tinat AI Helper is replying to the channel...
            </Text>
          </View>
        ) : null}
      </ScrollView>

      {/* Bottom Composer */}
      <View
        style={{
          backgroundColor: colors.card,
          borderTopColor: colors.border,
          paddingBottom: Math.max(10, androidExtraPadding),
        }}
        className="gap-2 border-t px-4 pt-2.5">
        {errorMsg ? (
          <View className="gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2">
            <View className="flex-row items-start justify-between gap-2">
              <Text className="flex-1 font-jakarta text-xs text-amber-900">{errorMsg}</Text>
              <Pressable onPress={() => setErrorMsg('')} hitSlop={6}>
                <X size={14} color="#78350F" />
              </Pressable>
            </View>
            {showProGate ? (
              <View className="flex-row gap-2">
                <SpringPressable
                  onPress={() => router.push('/billing')}
                  className="flex-row items-center gap-1 rounded-lg bg-[#0F1E36] px-2.5 py-1">
                  <Crown size={12} color="#D9A441" />
                  <Text className="font-jakarta-bold text-[10px] text-[#D9A441]">
                    Upgrade to Pro
                  </Text>
                </SpringPressable>
                {appSettings.referralsEnabled ? (
                  <SpringPressable
                    onPress={() => router.push('/invite')}
                    className="rounded-lg bg-[#059669] px-2.5 py-1">
                    <Text className="font-jakarta-bold text-[10px] text-white">Invite Free</Text>
                  </SpringPressable>
                ) : null}
              </View>
            ) : input.trim() || attachment ? (
              <SpringPressable
                onPress={() => void handleSend()}
                className="self-start rounded-lg bg-[#2563EB] px-3 py-1">
                <Text className="font-jakarta-bold text-[10px] text-white">Retry Send</Text>
              </SpringPressable>
            ) : null}
          </View>
        ) : null}

        {attachment ? (
          <View
            style={{
              backgroundColor: colors.accentSoft,
              borderColor: isDark ? '#1E3A8A' : '#BFDBFE',
            }}
            className="flex-row items-center gap-2 rounded-xl border px-3 py-1.5">
            <FileText size={14} color={colors.accent} />
            <Text numberOfLines={1} style={{ color: colors.text }} className="flex-1 font-jakarta-semibold text-xs">
              {attachment.name}
            </Text>
            <Pressable onPress={() => setAttachment(null)}>
              <X size={14} color={colors.textSecondary} />
            </Pressable>
          </View>
        ) : null}

        <View className="flex-row items-center gap-1.5">
          <SpringPressable
            accessibilityLabel="Attach Photo"
            onPress={() => void pickPhotoAttachment()}
            disabled={sending}
            style={{ backgroundColor: colors.inputBg, borderColor: colors.border }}
            className="h-11 w-10 items-center justify-center rounded-xl border">
            <Camera size={17} color={colors.text} />
          </SpringPressable>
          <SpringPressable
            accessibilityLabel="Attach PDF"
            onPress={() => void pickPdfAttachment()}
            disabled={sending}
            style={{ backgroundColor: colors.inputBg, borderColor: colors.border }}
            className="h-11 w-10 items-center justify-center rounded-xl border">
            <Paperclip size={17} color={colors.text} />
          </SpringPressable>
          <TextInput
            style={{
              backgroundColor: colors.inputBg,
              borderColor: colors.border,
              color: colors.text,
            }}
            className="min-h-[44px] flex-1 rounded-xl border px-3.5 font-jakarta text-sm"
            placeholder={
              proActive
                ? 'Share idea or start with @ai...'
                : 'Share study ideas or questions...'
            }
            placeholderTextColor="#94A3B8"
            value={input}
            onFocus={() => setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 120)}
            onChangeText={setInput}
            onSubmitEditing={() => void handleSend()}
          />
          <SpringPressable
            onPress={() => void handleSend()}
            disabled={sending || cooldownLeft > 0 || (!input.trim() && !attachment)}
            style={{ backgroundColor: colors.accent }}
            className="h-11 min-w-[44px] items-center justify-center rounded-xl px-2.5 disabled:opacity-50">
            {sending ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : cooldownLeft > 0 ? (
              <Text className="font-jakarta-bold text-xs text-white">{cooldownLeft}s</Text>
            ) : (
              <Send size={17} color="#FFFFFF" />
            )}
          </SpringPressable>
        </View>
      </View>
      </KeyboardAvoidingView>
    </View>
  );
}

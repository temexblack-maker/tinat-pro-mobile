import { useRouter } from 'expo-router';
import {
  Award,
  ChevronRight,
  Crown,
  Headphones,
  Lock,
  Pause,
  Play,
  RotateCcw,
  Video,
  X,
} from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import {
  AnimatedProgressBar,
  AnimatedSection,
  SpringPressable,
  SurfaceCard,
} from '@/components/ui/AnimatedPrimitives';
import { formatGradeLabel, formatSubjectLabel } from '@/constants/curriculum';
import { CARD_SHADOW } from '@/constants/theme';
import { isProfilePro } from '@/lib/app-settings';
import { getExpoAudioSafe } from '@/lib/focus-audio';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';
import { useAppTheme } from '@/providers/ThemeProvider';
import type { VideoTutorial } from '@/types/database';

function isAudioPodcast(item: VideoTutorial): boolean {
  if (item.media_type === 'audio') return true;
  if (item.audio_url && item.audio_url.trim().length > 0 && item.youtube_video_id === 'audio') {
    return true;
  }
  const url = (item.audio_url || item.youtube_url || '').toLowerCase();
  return /\.(mp3|m4a|ogg|aac|wav)(\?|$)/i.test(url);
}

function formatPodcastClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function VideosTab({
  subject,
  grade = 'all',
}: {
  subject: string;
  grade?: string;
}) {
  const router = useRouter();
  const { colors, isDark } = useAppTheme();
  const { profile, appSettings, isOnline } = useApp();
  const proActive = isProfilePro(profile);
  const isTopScorers = grade === 'top_scorers';

  const [videos, setVideos] = useState<VideoTutorial[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeVideo, setActiveVideo] = useState<VideoTutorial | null>(null);
  const [activeAudio, setActiveAudio] = useState<VideoTutorial | null>(null);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [audioPosSec, setAudioPosSec] = useState(0);
  const [audioDurSec, setAudioDurSec] = useState(0);
  const [audioError, setAudioError] = useState('');
  const [lockedPrompt, setLockedPrompt] = useState(false);

  const audioPlayerRef = useRef<import('expo-audio').AudioPlayer | null>(null);

  const stopAudioPlayer = useCallback(() => {
    try {
      audioPlayerRef.current?.pause();
      audioPlayerRef.current?.remove();
    } catch {
      // Ignore cleanup error
    }
    audioPlayerRef.current = null;
    setAudioPlaying(false);
    setAudioPosSec(0);
    setAudioDurSec(0);
  }, []);

  useEffect(() => {
    return () => {
      stopAudioPlayer();
    };
  }, [stopAudioPlayer]);

  // Poll playback progress while an audio podcast is active
  useEffect(() => {
    if (!activeAudio) return;
    const id = setInterval(() => {
      const player = audioPlayerRef.current;
      if (!player) return;
      try {
        setAudioPlaying(Boolean(player.playing));
        setAudioPosSec(Number.isFinite(player.currentTime) ? player.currentTime : 0);
        setAudioDurSec(Number.isFinite(player.duration) ? player.duration : 0);
      } catch {
        // Ignore transient status read error
      }
    }, 400);
    return () => clearInterval(id);
  }, [activeAudio]);

  const loadVideos = useCallback(async () => {
    if (!isOnline || !isSupabaseConfigured) return;
    setLoading(true);
    try {
      let q = supabase
        .from('video_tutorials')
        .select('*')
        .is('deleted_at', null)
        .order('created_at', { ascending: false });

      if (subject !== 'all' && !isTopScorers) q = q.eq('subject', subject);
      if (grade && grade !== 'all') q = q.eq('grade', grade);

      const { data } = await q.limit(60);
      if (data) setVideos(data as VideoTutorial[]);
    } finally {
      setLoading(false);
    }
  }, [grade, isOnline, isTopScorers, subject]);

  useEffect(() => {
    void loadVideos();
  }, [loadVideos]);

  async function startAudioPodcast(item: VideoTutorial) {
    const audioUri = (item.audio_url || item.youtube_url || '').trim();
    if (!audioUri) {
      setAudioError('Audio file URL is missing for this talk.');
      return;
    }
    const audioMod = getExpoAudioSafe();
    if (!audioMod) {
      setAudioError('Audio podcast playback requires the installed Tinat Pro APK.');
      return;
    }

    setAudioError('');
    setActiveVideo(null);
    stopAudioPlayer();
    setActiveAudio(item);

    try {
      await audioMod.setAudioModeAsync({
        playsInSilentMode: true,
        shouldPlayInBackground: false,
      });
    } catch {
      // Non-fatal
    }

    try {
      const player = audioMod.createAudioPlayer(audioUri);
      audioPlayerRef.current = player;
      player.play();
      setAudioPlaying(true);
    } catch {
      setAudioError('Unable to stream this audio podcast right now.');
      setAudioPlaying(false);
    }
  }

  function togglePodcastPlayPause() {
    const player = audioPlayerRef.current;
    if (!player) return;
    try {
      if (player.playing) {
        player.pause();
        setAudioPlaying(false);
      } else {
        player.play();
        setAudioPlaying(true);
      }
    } catch {
      // Ignore
    }
  }

  function handleSelectVideo(item: VideoTutorial) {
    if (item.is_pro && !proActive) {
      setActiveVideo(null);
      setActiveAudio(null);
      stopAudioPlayer();
      setLockedPrompt(true);
      return;
    }
    setLockedPrompt(false);
    if (isAudioPodcast(item)) {
      void startAudioPodcast(item);
    } else {
      stopAudioPlayer();
      setActiveAudio(null);
      setActiveVideo(item);
    }
  }

  const audioProgressPct =
    audioDurSec > 0 ? Math.min(100, Math.round((audioPosSec / audioDurSec) * 100)) : 0;

  return (
    <View className="gap-3">
      {isTopScorers ? (
        <SurfaceCard
          style={{
            backgroundColor: isDark ? '#172554' : '#EFF6FF',
            borderColor: isDark ? '#1E3A8A' : '#BFDBFE',
          }}
          className="flex-row items-center gap-3 p-4">
          <View
            style={{ backgroundColor: isDark ? '#1E3A8A' : '#DBEAFE' }}
            className="h-11 w-11 items-center justify-center rounded-2xl">
            <Award size={22} color={isDark ? '#FBBF24' : '#2563EB'} />
          </View>
          <View className="flex-1">
            <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
              Top Scorers Talks
            </Text>
            <Text style={{ color: colors.textSecondary }} className="mt-0.5 font-jakarta text-xs">
              Video interviews &amp; low-data audio podcasts with Ethiopia&apos;s top EUEE achievers.
            </Text>
          </View>
        </SurfaceCard>
      ) : null}

      {lockedPrompt ? (
        <View
          className="rounded-[18px] border border-amber-300 bg-[#0F1E36] p-4"
          style={CARD_SHADOW}>
          <View className="flex-row items-center gap-2">
            <Crown size={18} color="#D9A441" />
            <Text className="flex-1 font-jakarta-bold text-sm text-[#D9A441]">
              Upgrade to Pro for {appSettings.proPriceEtb} ETB to unlock this feature
            </Text>
          </View>
          <Text className="mt-1 font-jakarta text-xs text-slate-200">
            Unlock full video tutorials, Top Scorers Talks &amp; PDF-to-AI Notes.
          </Text>
          <SpringPressable
            onPress={() => router.push('/billing')}
            className="mt-3 min-h-[42px] items-center justify-center rounded-xl bg-[#D9A441]">
            <Text className="font-jakarta-bold text-xs text-[#0F1E36]">Upgrade to Pro</Text>
          </SpringPressable>
        </View>
      ) : null}

      {/* Inline Audio Podcast Player */}
      {activeAudio ? (
        <SurfaceCard className="gap-3 p-4">
          <View className="flex-row items-center justify-between gap-2">
            <View className="flex-1 flex-row items-center gap-2.5">
              <View
                style={{ backgroundColor: isDark ? '#312E81' : '#EEF2FF' }}
                className="h-10 w-10 items-center justify-center rounded-xl">
                <Headphones size={18} color={isDark ? '#A5B4FC' : '#4F46E5'} />
              </View>
              <View className="flex-1">
                <Text numberOfLines={1} style={{ color: colors.text }} className="font-jakarta-bold text-sm">
                  {activeAudio.title}
                </Text>
                <Text
                  style={{ color: colors.accent }}
                  className="font-jakarta-semibold text-[10px] uppercase">
                  Audio Podcast · {formatGradeLabel(activeAudio.grade)}
                </Text>
              </View>
            </View>
            <SpringPressable
              onPress={() => {
                stopAudioPlayer();
                setActiveAudio(null);
              }}
              style={{ backgroundColor: colors.inputBg }}
              className="h-8 w-8 items-center justify-center rounded-lg">
              <X size={16} color={colors.text} />
            </SpringPressable>
          </View>

          <View className="gap-1.5">
            <AnimatedProgressBar percent={audioProgressPct} color="#4F46E5" height={6} />
            <View className="flex-row items-center justify-between">
              <Text style={{ color: colors.textSecondary }} className="font-jakarta text-[11px]">
                {formatPodcastClock(audioPosSec)}
              </Text>
              <Text style={{ color: colors.textSecondary }} className="font-jakarta text-[11px]">
                {audioDurSec > 0 ? formatPodcastClock(audioDurSec) : '--:--'}
              </Text>
            </View>
          </View>

          {audioError ? (
            <Text className="font-jakarta text-xs text-red-500">{audioError}</Text>
          ) : null}

          <View className="flex-row items-center gap-2">
            <SpringPressable
              containerClassName="flex-1"
              onPress={togglePodcastPlayPause}
              style={{ backgroundColor: colors.accent }}
              className="min-h-[42px] flex-row items-center justify-center gap-2 rounded-xl">
              {audioPlaying ? (
                <Pause size={16} color="#FFFFFF" />
              ) : (
                <Play size={16} color="#FFFFFF" />
              )}
              <Text className="font-jakarta-bold text-xs text-white">
                {audioPlaying ? 'Pause Podcast' : 'Play Podcast'}
              </Text>
            </SpringPressable>
            <SpringPressable
              onPress={() => {
                try {
                  void audioPlayerRef.current?.seekTo(0);
                } catch {
                  // Ignore
                }
              }}
              style={{ backgroundColor: colors.inputBg, borderColor: colors.border }}
              className="min-h-[42px] items-center justify-center rounded-xl border px-3.5">
              <RotateCcw size={16} color={colors.text} />
            </SpringPressable>
          </View>
        </SurfaceCard>
      ) : null}

      {/* Inline YouTube Video Player */}
      {activeVideo ? (
        <SurfaceCard className="overflow-hidden">
          <View className="flex-row items-center justify-between bg-[#0F1E36] px-4 py-2.5">
            <View className="flex-1 pr-2">
              <Text numberOfLines={1} className="font-jakarta-bold text-xs text-white">
                {activeVideo.title}
              </Text>
              <Text className="font-jakarta-semibold text-[10px] uppercase text-[#D9A441]">
                {isTopScorers
                  ? 'Top Scorers Talk'
                  : `${formatSubjectLabel(activeVideo.subject)} · ${formatGradeLabel(activeVideo.grade)}`}
              </Text>
            </View>
            <SpringPressable
              onPress={() => setActiveVideo(null)}
              className="h-8 w-8 items-center justify-center rounded-lg bg-[#1B3154]">
              <X size={16} color="#FFFFFF" />
            </SpringPressable>
          </View>
          <View className="h-56 w-full bg-black">
            <WebView
              originWhitelist={['*']}
              source={{
                baseUrl: 'https://tinatpro.app',
                html: `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"><style>html,body{margin:0;padding:0;width:100%;height:100%;background:#000;overflow:hidden}iframe{width:100%;height:100%;border:0}</style></head><body><iframe src="https://www.youtube.com/embed/${encodeURIComponent(activeVideo.youtube_video_id)}?rel=0&playsinline=1&origin=https://tinatpro.app" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></body></html>`,
              }}
              allowsFullscreenVideo
              javaScriptEnabled
              domStorageEnabled
              mediaPlaybackRequiresUserAction={false}
            />
          </View>
        </SurfaceCard>
      ) : null}

      {!isOnline ? (
        <SurfaceCard className="p-5">
          <Text style={{ color: colors.text }} className="font-jakarta-bold text-sm">
            {isTopScorers ? 'Top Scorers Talks' : 'YouTube Video Tutorials'}
          </Text>
          <Text style={{ color: colors.textSecondary }} className="mt-1 font-jakarta text-xs">
            Connect to the internet to stream talks and video lessons. Your saved Pocket Library lessons and quizzes work offline.
          </Text>
        </SurfaceCard>
      ) : loading ? (
        <SurfaceCard className="items-center p-6">
          <ActivityIndicator color={colors.accent} />
        </SurfaceCard>
      ) : videos.length > 0 ? (
        videos.map((video, idx) => {
          const isLocked = video.is_pro && !proActive;
          const isPodcast = isAudioPodcast(video);
          return (
            <AnimatedSection key={video.id} index={Math.min(idx, 6)}>
              <SpringPressable
                onPress={() => handleSelectVideo(video)}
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
                  style={{
                    backgroundColor: isLocked
                      ? isDark
                        ? '#451A03'
                        : '#FEF3C7'
                      : isPodcast
                        ? isDark
                          ? '#312E81'
                          : '#EEF2FF'
                        : colors.accentSoft,
                  }}
                  className="h-11 w-11 items-center justify-center rounded-xl">
                  {isLocked ? (
                    <Lock size={18} color={isDark ? '#FBBF24' : '#B45309'} />
                  ) : isPodcast ? (
                    <Headphones size={18} color={isDark ? '#A5B4FC' : '#4F46E5'} />
                  ) : (
                    <Play size={18} color={colors.accent} />
                  )}
                </View>
                <View className="flex-1">
                  <View className="flex-row flex-wrap items-center gap-1.5">
                    <Text
                      style={{ color: colors.accent }}
                      className="font-jakarta-bold text-[11px] uppercase">
                      {isTopScorers
                        ? 'Top Scorers'
                        : `${formatSubjectLabel(video.subject)} · ${formatGradeLabel(video.grade)}`}
                    </Text>
                    {isPodcast ? (
                      <View
                        style={{ backgroundColor: isDark ? '#312E81' : '#EEF2FF' }}
                        className="rounded px-1.5 py-0.5">
                        <Text
                          style={{ color: isDark ? '#A5B4FC' : '#4F46E5' }}
                          className="font-jakarta-bold text-[9px] uppercase">
                          Audio Podcast
                        </Text>
                      </View>
                    ) : null}
                    {video.is_pro ? (
                      <View className="rounded bg-amber-100 px-1.5 py-0.5">
                        <Text className="font-jakarta-bold text-[9px] uppercase text-amber-800">
                          Pro
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={{ color: colors.text }} className="mt-0.5 font-jakarta-bold text-sm">
                    {video.title}
                  </Text>
                </View>
                <View className="flex-row items-center gap-1">
                  <Text style={{ color: colors.accent }} className="font-jakarta-semibold text-xs">
                    {isLocked ? 'Unlock' : isPodcast ? 'Listen' : 'Watch'}
                  </Text>
                  <ChevronRight size={15} color={colors.accent} />
                </View>
              </SpringPressable>
            </AnimatedSection>
          );
        })
      ) : (
        <SurfaceCard className="items-center p-6">
          <View
            style={{ backgroundColor: colors.accentSoft }}
            className="h-12 w-12 items-center justify-center rounded-2xl">
            {isTopScorers ? (
              <Award size={22} color={colors.accent} />
            ) : (
              <Video size={22} color={colors.accent} />
            )}
          </View>
          <Text style={{ color: colors.text }} className="mt-3 font-jakarta-bold text-sm">
            {isTopScorers ? 'Top Scorers Talks coming soon' : 'No video tutorials yet'}
          </Text>
          <Text style={{ color: colors.textSecondary }} className="mt-1 text-center font-jakarta text-xs">
            {isTopScorers
              ? 'Interviews & study podcasts from top-scoring university students will appear here soon.'
              : 'Video tutorials are coming soon.'}
          </Text>
        </SurfaceCard>
      )}
    </View>
  );
}

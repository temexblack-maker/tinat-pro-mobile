import { useRouter } from 'expo-router';
import { ChevronRight, Crown, Lock, Play, Video, X } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import {
  AnimatedSection,
  SpringPressable,
  SurfaceCard,
} from '@/components/ui/AnimatedPrimitives';
import { formatGradeLabel, formatSubjectLabel } from '@/constants/curriculum';
import { CARD_SHADOW } from '@/constants/theme';
import { isProTier } from '@/lib/app-settings';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';
import type { VideoTutorial } from '@/types/database';

export function VideosTab({
  subject,
  grade,
}: {
  subject: string;
  grade: string;
}) {
  const router = useRouter();
  const { profile, appSettings, isOnline } = useApp();
  const proActive = isProTier(profile?.tier);

  const [videos, setVideos] = useState<VideoTutorial[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeVideo, setActiveVideo] = useState<VideoTutorial | null>(null);
  const [lockedPrompt, setLockedPrompt] = useState(false);

  const loadVideos = useCallback(async () => {
    if (!isOnline || !isSupabaseConfigured) return;
    setLoading(true);
    try {
      let q = supabase
        .from('video_tutorials')
        .select('*')
        .is('deleted_at', null)
        .order('created_at', { ascending: false });

      if (subject !== 'all') q = q.eq('subject', subject);
      if (grade !== 'all') q = q.eq('grade', grade);

      const { data } = await q.limit(60);
      if (data) setVideos(data as VideoTutorial[]);
    } finally {
      setLoading(false);
    }
  }, [grade, isOnline, subject]);

  useEffect(() => {
    void loadVideos();
  }, [loadVideos]);

  function handleSelectVideo(video: VideoTutorial) {
    if (video.is_pro && !proActive) {
      setActiveVideo(null);
      setLockedPrompt(true);
      return;
    }
    setLockedPrompt(false);
    setActiveVideo(video);
  }

  return (
    <View className="gap-3">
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
            Unlock full YouTube video tutorials across Grades 9–12 plus PDF-to-AI Notes &amp; Flashcards.
          </Text>
          <SpringPressable
            onPress={() => router.push('/(student)/billing')}
            className="mt-3 min-h-[42px] items-center justify-center rounded-xl bg-[#D9A441]">
            <Text className="font-jakarta-bold text-xs text-[#0F1E36]">Upgrade to Pro</Text>
          </SpringPressable>
        </View>
      ) : null}

      {activeVideo ? (
        <SurfaceCard className="overflow-hidden">
          <View className="flex-row items-center justify-between bg-[#0F1E36] px-4 py-2.5">
            <View className="flex-1 pr-2">
              <Text numberOfLines={1} className="font-jakarta-bold text-xs text-white">
                {activeVideo.title}
              </Text>
              <Text className="font-jakarta-semibold text-[10px] uppercase text-[#D9A441]">
                {formatSubjectLabel(activeVideo.subject)} · {formatGradeLabel(activeVideo.grade)}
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
          <Text className="font-jakarta-bold text-sm text-[#0F1E36]">YouTube Video Tutorials</Text>
          <Text className="mt-1 font-jakarta text-xs text-slate-500">
            Connect to the internet to stream video lessons. Your saved Pocket Library lessons and quizzes work offline.
          </Text>
        </SurfaceCard>
      ) : loading ? (
        <SurfaceCard className="items-center p-6">
          <ActivityIndicator color="#2563EB" />
        </SurfaceCard>
      ) : videos.length > 0 ? (
        videos.map((video, idx) => {
          const isLocked = video.is_pro && !proActive;
          return (
            <AnimatedSection key={video.id} index={Math.min(idx, 6)}>
              <SpringPressable
                onPress={() => handleSelectVideo(video)}
                className="flex-row items-center gap-3 rounded-[18px] border border-slate-200 bg-white p-4"
                style={CARD_SHADOW}>
                <View
                  className={`h-11 w-11 items-center justify-center rounded-xl ${
                    isLocked ? 'bg-amber-100' : 'bg-blue-50'
                  }`}>
                  {isLocked ? (
                    <Lock size={18} color="#B45309" />
                  ) : (
                    <Play size={18} color="#2563EB" />
                  )}
                </View>
                <View className="flex-1">
                  <View className="flex-row items-center gap-2">
                    <Text className="font-jakarta-bold text-[11px] uppercase text-[#2563EB]">
                      {formatSubjectLabel(video.subject)} · {formatGradeLabel(video.grade)}
                    </Text>
                    {video.is_pro ? (
                      <View className="rounded bg-amber-100 px-1.5 py-0.5">
                        <Text className="font-jakarta-bold text-[9px] uppercase text-amber-800">
                          Pro
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <Text className="mt-0.5 font-jakarta-bold text-sm text-[#0F1E36]">
                    {video.title}
                  </Text>
                </View>
                <View className="flex-row items-center gap-1">
                  <Text className="font-jakarta-semibold text-xs text-[#2563EB]">
                    {isLocked ? 'Unlock' : 'Watch'}
                  </Text>
                  <ChevronRight size={15} color="#2563EB" />
                </View>
              </SpringPressable>
            </AnimatedSection>
          );
        })
      ) : (
        <SurfaceCard className="items-center p-6">
          <View className="h-12 w-12 items-center justify-center rounded-2xl bg-blue-50">
            <Video size={22} color="#2563EB" />
          </View>
          <Text className="mt-3 font-jakarta-bold text-sm text-[#0F1E36]">
            No video tutorials yet
          </Text>
          <Text className="mt-1 text-center font-jakarta text-xs text-slate-500">
            Video tutorials are coming soon.
          </Text>
        </SurfaceCard>
      )}
    </View>
  );
}

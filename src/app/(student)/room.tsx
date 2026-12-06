import {
  AudioSession,
  isTrackReference,
  LiveKitRoom,
  useLocalParticipant,
  useParticipants,
  useTracks,
  VideoTrack,
} from '@livekit/react-native';
import { Track } from 'livekit-client';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Flag, Mic, MicOff, PhoneOff, Video, VideoOff } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import { SpringPressable } from '@/components/ui/AnimatedPrimitives';
import { TINAT_LIVEKIT_ROOM_OPTIONS } from '@/lib/livekit';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';

function StudyRoomStage({
  roomCode,
  title,
  onLeave,
}: {
  roomCode: string;
  title: string;
  onLeave: () => void;
}) {
  const { session } = useApp();
  const participants = useParticipants();
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();
  const cameraTracks = useTracks([Track.Source.Camera], { onlySubscribed: false });

  const [togglingAudio, setTogglingAudio] = useState(false);
  const [togglingVideo, setTogglingVideo] = useState(false);

  async function toggleMic() {
    if (togglingAudio) return;
    setTogglingAudio(true);
    try {
      await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
    } finally {
      setTogglingAudio(false);
    }
  }

  async function toggleCamera() {
    if (togglingVideo) return;
    setTogglingVideo(true);
    try {
      await localParticipant.setCameraEnabled(!isCameraEnabled);
    } catch {
      Alert.alert('Camera unavailable', 'Grant camera permission to share video.');
    } finally {
      setTogglingVideo(false);
    }
  }

  async function handleReportRoom() {
    if (!session?.user?.id) return;
    await supabase.from('reports').insert({
      reporter_id: session.user.id,
      target_type: 'study_room',
      target_id: roomCode,
      reason: `Reported live study room ${roomCode}`,
    });
    Alert.alert('Report submitted', 'Our safety team will review this study room.');
  }

  return (
    <View className="flex-1 bg-[#0F1E36]">
      <View className="flex-row items-center justify-between border-b border-[#1B3154] px-4 py-3">
        <View className="flex-1 pr-3">
          <Text className="font-jakarta-bold text-xs uppercase tracking-wider text-[#D9A441]">
            Room {roomCode}
          </Text>
          <Text numberOfLines={1} className="font-jakarta-bold text-base text-white">
            {title || 'Focused Study Room'}
          </Text>
        </View>
        <View className="flex-row items-center gap-2">
          <View className="rounded-full bg-[#1B3154] px-3 py-1">
            <Text className="font-jakarta-semibold text-xs text-slate-200">
              {participants.length} online
            </Text>
          </View>
          <SpringPressable
            onPress={() => void handleReportRoom()}
            className="h-9 w-9 items-center justify-center rounded-full bg-[#1B3154]">
            <Flag size={15} color="#CBD5E1" />
          </SpringPressable>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }}>
        <View className="flex-row flex-wrap gap-3">
          {participants.map((participant) => {
            const camTrack = cameraTracks.find(
              (t) =>
                isTrackReference(t) &&
                t.participant.identity === participant.identity &&
                !t.publication.isMuted
            );

            return (
              <View
                key={participant.identity}
                className={`w-[48%] aspect-[3/4] overflow-hidden rounded-[18px] border ${
                  participant.isSpeaking ? 'border-[#D9A441]' : 'border-[#1B3154]'
                } bg-[#1B3154]`}>
                {camTrack && isTrackReference(camTrack) ? (
                  <VideoTrack
                    trackRef={camTrack}
                    style={{ flex: 1, width: '100%', height: '100%' }}
                    objectFit="cover"
                    mirror={participant.isLocal}
                  />
                ) : (
                  <View className="flex-1 items-center justify-center p-3">
                    <View className="h-16 w-16 items-center justify-center rounded-full bg-[#2563EB]">
                      <Text className="font-jakarta-bold text-xl text-white">
                        {(participant.name || 'S').slice(0, 1).toUpperCase()}
                      </Text>
                    </View>
                    <Text className="mt-2 font-jakarta text-xs text-slate-300">Audio-only</Text>
                  </View>
                )}

                <View className="flex-row items-center justify-between bg-black/45 px-3 py-2">
                  <Text
                    numberOfLines={1}
                    className="flex-1 font-jakarta-semibold text-xs text-white">
                    {participant.name || 'Student'}
                    {participant.isLocal ? ' (You)' : ''}
                  </Text>
                  {participant.isMicrophoneEnabled ? (
                    <Mic size={14} color="#4ADE80" />
                  ) : (
                    <MicOff size={14} color="#F87171" />
                  )}
                </View>
              </View>
            );
          })}
        </View>
      </ScrollView>

      <View className="flex-row items-center justify-around border-t border-[#1B3154] bg-[#0B1628] px-4 py-4">
        <SpringPressable
          onPress={() => void toggleMic()}
          className={`h-14 w-14 items-center justify-center rounded-full ${
            isMicrophoneEnabled ? 'bg-[#1B3154]' : 'bg-red-600'
          }`}>
          {isMicrophoneEnabled ? (
            <Mic size={22} color="#FFFFFF" />
          ) : (
            <MicOff size={22} color="#FFFFFF" />
          )}
        </SpringPressable>

        <SpringPressable
          onPress={() => void toggleCamera()}
          className={`h-14 w-14 items-center justify-center rounded-full ${
            isCameraEnabled ? 'bg-[#2563EB]' : 'bg-[#1B3154]'
          }`}>
          {isCameraEnabled ? (
            <Video size={22} color="#FFFFFF" />
          ) : (
            <VideoOff size={22} color="#CBD5E1" />
          )}
        </SpringPressable>

        <SpringPressable
          onPress={onLeave}
          className="h-14 flex-row items-center gap-2 rounded-full bg-red-600 px-6">
          <PhoneOff size={20} color="#FFFFFF" />
          <Text className="font-jakarta-bold text-sm text-white">Leave</Text>
        </SpringPressable>
      </View>
    </View>
  );
}

export default function LiveStudyRoomScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    token?: string;
    wsUrl?: string;
    roomCode?: string;
    title?: string;
  }>();

  useEffect(() => {
    AudioSession.startAudioSession().catch(() => {});
    return () => {
      AudioSession.stopAudioSession().catch(() => {});
    };
  }, []);

  if (!params.token || !params.wsUrl) {
    return (
      <View className="flex-1 items-center justify-center bg-[#0F1E36] px-6">
        <Text className="font-jakarta-bold text-base text-white">Room session missing</Text>
        <SpringPressable
          onPress={() => router.replace('/(student)/focus')}
          className="mt-4 rounded-xl bg-[#2563EB] px-5 py-3">
          <Text className="font-jakarta-semibold text-sm text-white">Back to Focus</Text>
        </SpringPressable>
      </View>
    );
  }

  return (
    <LiveKitRoom
      serverUrl={params.wsUrl}
      token={params.token}
      connect={true}
      audio={true}
      video={false}
      options={TINAT_LIVEKIT_ROOM_OPTIONS}
      onError={(err) => {
        Alert.alert('Connection issue', err.message);
      }}
      onDisconnected={() => {
        router.replace('/(student)/focus');
      }}>
      <StudyRoomStage
        roomCode={params.roomCode ?? 'ROOM'}
        title={params.title ?? 'Live Study Room'}
        onLeave={() => router.replace('/(student)/focus')}
      />
    </LiveKitRoom>
  );
}

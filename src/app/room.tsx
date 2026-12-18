import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { Flag, Mic, MicOff, PhoneOff, SwitchCamera, Video, VideoOff } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { BootFallbackView } from '@/components/BootFallbackView';
import { SpringPressable, SurfaceCard } from '@/components/ui/AnimatedPrimitives';
import {
  ensureLiveKitGlobals,
  getLiveKitModule,
  getLiveKitRoomOptions,
  type LiveKitModule,
} from '@/lib/livekit';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/providers/AppProvider';

function StudyRoomStage({
  livekit,
  roomCode,
  title,
  onLeave,
}: {
  livekit: LiveKitModule;
  roomCode: string;
  title: string;
  onLeave: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { session, profile } = useApp();
  const localDisplayName = profile?.full_name?.trim() || profile?.nickname?.trim() || 'Student';
  const {
    isTrackReference,
    useLocalParticipant,
    useParticipants,
    useTracks,
    VideoTrack,
  } = livekit;

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Track } = require('livekit-client') as typeof import('livekit-client');

  const participants = useParticipants();
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();
  const cameraTracks = useTracks([Track.Source.Camera], { onlySubscribed: false });

  const isMountedRef = useRef(true);
  const togglingVideoRef = useRef(false);
  const flippingCameraRef = useRef(false);
  const cameraAlertOpenRef = useRef(false);
  const [togglingAudio, setTogglingAudio] = useState(false);
  const [togglingVideo, setTogglingVideo] = useState(false);
  const [flippingCamera, setFlippingCamera] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      try {
        void localParticipant?.setCameraEnabled(false);
        void localParticipant?.setMicrophoneEnabled(false);
      } catch {
        // Ignore teardown errors when leaving room
      }
    };
  }, [localParticipant]);

  async function toggleMic() {
    if (togglingAudio || !isMountedRef.current) return;
    setTogglingAudio(true);
    try {
      await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
    } finally {
      if (isMountedRef.current) {
        setTogglingAudio(false);
      }
    }
  }

  async function toggleCamera() {
    if (togglingVideoRef.current || !isMountedRef.current) return;
    togglingVideoRef.current = true;
    setTogglingVideo(true);
    try {
      await localParticipant.setCameraEnabled(!isCameraEnabled);
    } catch {
      if (isMountedRef.current && !cameraAlertOpenRef.current) {
        cameraAlertOpenRef.current = true;
        Alert.alert(
          'Camera unavailable',
          'Grant camera permission to share video.',
          [
            {
              text: 'OK',
              onPress: () => {
                cameraAlertOpenRef.current = false;
              },
            },
          ],
          {
            cancelable: true,
            onDismiss: () => {
              cameraAlertOpenRef.current = false;
            },
          }
        );
      }
    } finally {
      togglingVideoRef.current = false;
      if (isMountedRef.current) {
        setTogglingVideo(false);
      }
    }
  }

  async function flipCamera() {
    if (flippingCameraRef.current || !isMountedRef.current) return;
    const nextFacing: 'user' | 'environment' =
      cameraFacing === 'user' ? 'environment' : 'user';
    flippingCameraRef.current = true;
    setFlippingCamera(true);
    try {
      if (!isCameraEnabled) {
        await localParticipant.setCameraEnabled(true, { facingMode: nextFacing });
        if (isMountedRef.current) setCameraFacing(nextFacing);
        return;
      }
      const camPub = localParticipant.getTrackPublication(Track.Source.Camera);
      const localVideoTrack = camPub?.videoTrack;
      if (localVideoTrack && typeof localVideoTrack.restartTrack === 'function') {
        await localVideoTrack.restartTrack({ facingMode: nextFacing });
      } else {
        const mediaTrack = localVideoTrack?.mediaStreamTrack as
          | { _switchCamera?: () => void }
          | undefined;
        if (typeof mediaTrack?._switchCamera === 'function') {
          mediaTrack._switchCamera();
        } else {
          await localParticipant.setCameraEnabled(true, { facingMode: nextFacing });
        }
      }
      if (isMountedRef.current) {
        setCameraFacing(nextFacing);
      }
    } catch {
      if (isMountedRef.current && !cameraAlertOpenRef.current) {
        cameraAlertOpenRef.current = true;
        Alert.alert(
          'Camera unavailable',
          'Grant camera permission to switch between front and back cameras.',
          [
            {
              text: 'OK',
              onPress: () => {
                cameraAlertOpenRef.current = false;
              },
            },
          ],
          {
            cancelable: true,
            onDismiss: () => {
              cameraAlertOpenRef.current = false;
            },
          }
        );
      }
    } finally {
      flippingCameraRef.current = false;
      if (isMountedRef.current) {
        setFlippingCamera(false);
      }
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

            const resolvedName = participant.isLocal
              ? localDisplayName
              : participant.name?.trim() || 'Student';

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
                    mirror={participant.isLocal && cameraFacing === 'user'}
                  />
                ) : (
                  <View className="flex-1 items-center justify-center p-3">
                    <View className="h-16 w-16 items-center justify-center rounded-full bg-[#2563EB]">
                      <Text className="font-jakarta-bold text-xl text-white">
                        {resolvedName.slice(0, 1).toUpperCase()}
                      </Text>
                    </View>
                    <Text className="mt-2 font-jakarta text-xs text-slate-300">Audio-only</Text>
                  </View>
                )}

                <View className="flex-row items-center justify-between bg-black/45 px-3 py-2">
                  <Text
                    numberOfLines={1}
                    className="flex-1 font-jakarta-semibold text-xs text-white">
                    {resolvedName}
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

      <View
        style={{ paddingBottom: Math.max(insets.bottom, 16), paddingTop: 14 }}
        className="flex-row items-center justify-around border-t border-[#1B3154] bg-[#0B1628] px-4">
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
          accessibilityLabel="Toggle Camera"
          onPress={() => void toggleCamera()}
          disabled={togglingVideo}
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
          accessibilityLabel={
            cameraFacing === 'user' ? 'Switch to Back Camera' : 'Switch to Front Camera'
          }
          onPress={() => void flipCamera()}
          disabled={flippingCamera}
          className={`h-14 w-14 items-center justify-center rounded-full ${
            cameraFacing === 'environment' ? 'bg-[#D9A441]' : 'bg-[#1B3154]'
          }`}>
          <SwitchCamera size={22} color={cameraFacing === 'environment' ? '#0F1E36' : '#FFFFFF'} />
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
  const { loading: authLoading, session, forceUnblockLoading, signOut } = useApp();
  const params = useLocalSearchParams<{
    token?: string;
    wsUrl?: string;
    roomCode?: string;
    title?: string;
  }>();

  const [connectionError, setConnectionError] = useState('');
  const hasConnectedRef = useRef(false);
  const leavingExplicitlyRef = useRef(false);

  const livekit = useMemo(() => {
    const ok = ensureLiveKitGlobals();
    return ok ? getLiveKitModule() : null;
  }, []);

  const roomOptions = useMemo(() => (livekit ? getLiveKitRoomOptions() : undefined), [livekit]);

  useEffect(() => {
    if (!livekit) return;
    livekit.AudioSession.startAudioSession().catch(() => {});
    return () => {
      livekit.AudioSession.stopAudioSession().catch(() => {});
    };
  }, [livekit]);

  if (authLoading) {
    return (
      <BootFallbackView
        statusText="Checking session..."
        onContinueAnyway={forceUnblockLoading}
        onSignOut={() => void signOut()}
      />
    );
  }

  if (!session) {
    return <Redirect href="/(auth)/sign-in" />;
  }

  if (!livekit) {
    return (
      <SafeAreaView className="flex-1 bg-[#F4F6FB]" edges={['top', 'bottom']}>
        <View className="flex-1 items-center justify-center px-6">
          <SurfaceCard className="w-full max-w-sm items-center p-6">
            <View className="h-12 w-12 items-center justify-center rounded-2xl bg-blue-50">
              <VideoOff size={24} color="#2563EB" />
            </View>
            <Text className="mt-4 text-center font-jakarta-bold text-base text-[#0F1E36]">
              Live video rooms require the installed Tinat Pro APK
            </Text>
            <Text className="mt-2 text-center font-jakarta text-xs leading-5 text-slate-500">
              Expo Go does not include native WebRTC support. Open the installed Tinat Pro app to join live video study rooms.
            </Text>
            <SpringPressable
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/(student)/focus'))}
              className="mt-5 min-h-[44px] w-full items-center justify-center rounded-xl bg-[#2563EB]">
              <Text className="font-jakarta-semibold text-sm text-white">Back to Focus</Text>
            </SpringPressable>
          </SurfaceCard>
        </View>
      </SafeAreaView>
    );
  }

  if (!params.token || !params.wsUrl) {
    return (
      <SafeAreaView className="flex-1 bg-[#0F1E36]" edges={['top', 'bottom']}>
        <View className="flex-1 items-center justify-center px-6">
          <Text className="font-jakarta-bold text-base text-white">Room session missing</Text>
          <SpringPressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/(student)/focus'))}
            className="mt-4 rounded-xl bg-[#2563EB] px-5 py-3">
            <Text className="font-jakarta-semibold text-sm text-white">Back to Focus</Text>
          </SpringPressable>
        </View>
      </SafeAreaView>
    );
  }

  if (connectionError) {
    return (
      <SafeAreaView className="flex-1 bg-[#0F1E36]" edges={['top', 'bottom']}>
        <View className="flex-1 items-center justify-center px-6">
          <SurfaceCard className="w-full max-w-sm items-center p-6">
            <Text className="text-center font-jakarta-bold text-base text-[#0F1E36]">
              Unable to connect to Study Room
            </Text>
            <Text className="mt-2 text-center font-jakarta text-xs leading-5 text-slate-600">
              {connectionError}
            </Text>
            <SpringPressable
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/(student)/focus'))}
              className="mt-5 min-h-[44px] w-full items-center justify-center rounded-xl bg-[#2563EB]">
              <Text className="font-jakarta-semibold text-sm text-white">Back to Focus</Text>
            </SpringPressable>
          </SurfaceCard>
        </View>
      </SafeAreaView>
    );
  }

  const { LiveKitRoom } = livekit;

  return (
    <SafeAreaView className="flex-1 bg-[#0F1E36]" edges={['top']}>
      <LiveKitRoom
        serverUrl={params.wsUrl}
        token={params.token}
        connect={true}
        audio={true}
        video={false}
        options={roomOptions}
        onConnected={() => {
          hasConnectedRef.current = true;
          setConnectionError('');
        }}
        onError={(err) => {
          setConnectionError(err.message || 'Check your internet connection and try again.');
        }}
        onDisconnected={() => {
          if (leavingExplicitlyRef.current || hasConnectedRef.current) {
            if (router.canGoBack()) {
              router.back();
            } else {
              router.replace('/(student)/focus');
            }
          } else {
            setConnectionError(
              'Disconnected before joining the room. Check your mobile data and try again.'
            );
          }
        }}>
        <StudyRoomStage
          livekit={livekit}
          roomCode={params.roomCode ?? 'ROOM'}
          title={params.title ?? 'Live Study Room'}
          onLeave={() => {
            leavingExplicitlyRef.current = true;
            if (router.canGoBack()) {
              router.back();
            } else {
              router.replace('/(student)/focus');
            }
          }}
        />
      </LiveKitRoom>
    </SafeAreaView>
  );
}

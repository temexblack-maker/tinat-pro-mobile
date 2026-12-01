import { registerGlobals } from '@livekit/react-native';
import { VideoPresets, type RoomOptions } from 'livekit-client';

let globalsRegistered = false;

export function ensureLiveKitGlobals(): void {
  if (!globalsRegistered) {
    registerGlobals();
    globalsRegistered = true;
  }
}

/**
 * Live Study Room policy:
 * - Adaptive stream & dynacast enabled so weak connections downgrade smoothly.
 * - Simulcast enabled for participants who toggle video ON.
 * - Audio starts ON, Camera starts OFF by default in room join UI.
 */
export const TINAT_LIVEKIT_ROOM_OPTIONS: RoomOptions = {
  adaptiveStream: true,
  dynacast: true,
  publishDefaults: {
    simulcast: true,
    videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
    videoEncoding: VideoPresets.h540.encoding,
  },
  videoCaptureDefaults: {
    resolution: VideoPresets.h540.resolution,
  },
};

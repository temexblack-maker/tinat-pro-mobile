import Constants from 'expo-constants';
import type { RoomOptions } from 'livekit-client';

export type LiveKitModule = typeof import('@livekit/react-native');

let globalsRegistered = false;
let cachedLiveKitModule: LiveKitModule | null | undefined;

export function isExpoGoEnvironment(): boolean {
  return Constants.executionEnvironment === 'storeClient';
}

/**
 * Lazily loads `@livekit/react-native` only when not running in Expo Go
 * and when native WebRTC modules are linked into the binary.
 */
export function getLiveKitModule(): LiveKitModule | null {
  if (cachedLiveKitModule !== undefined) {
    return cachedLiveKitModule;
  }

  if (isExpoGoEnvironment()) {
    cachedLiveKitModule = null;
    return null;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@livekit/react-native') as LiveKitModule;
    if (!mod || typeof mod.registerGlobals !== 'function') {
      cachedLiveKitModule = null;
      return null;
    }
    cachedLiveKitModule = mod;
    return mod;
  } catch {
    cachedLiveKitModule = null;
    return null;
  }
}

export function ensureLiveKitGlobals(): boolean {
  if (globalsRegistered) return true;
  if (isExpoGoEnvironment()) return false;

  try {
    const mod = getLiveKitModule();
    if (!mod) return false;
    mod.registerGlobals();
    globalsRegistered = true;
    return true;
  } catch {
    return false;
  }
}

/**
 * Live Study Room policy:
 * - Adaptive stream & dynacast enabled so weak connections downgrade smoothly.
 * - Simulcast enabled for participants who toggle video ON.
 * - Audio starts ON, Camera starts OFF (audio-first) by default in room join UI.
 */
export function getLiveKitRoomOptions(): RoomOptions | undefined {
  if (isExpoGoEnvironment()) return undefined;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { VideoPresets } = require('livekit-client') as typeof import('livekit-client');
    return {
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
  } catch {
    return undefined;
  }
}

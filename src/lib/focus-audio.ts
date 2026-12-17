import { Directory, File, Paths } from 'expo-file-system';

export type FocusSoundId = 'off' | 'classical_piano' | 'soft_rain' | 'lofi_study';

export interface FocusSoundTrack {
  id: FocusSoundId;
  label: string;
  url?: string;
  filename?: string;
}

export const FOCUS_SOUND_TRACKS: FocusSoundTrack[] = [
  { id: 'off', label: 'Off' },
  {
    id: 'classical_piano',
    label: 'Classical Piano',
    url: 'https://upload.wikimedia.org/wikipedia/commons/b/be/Clair_de_lune_%28Claude_Debussy%29_Suite_bergamasque.ogg',
    filename: 'classical_piano.ogg',
  },
  {
    id: 'soft_rain',
    label: 'Soft Rain',
    url: 'https://actions.google.com/sounds/v1/weather/light_rain.ogg',
    filename: 'soft_rain.ogg',
  },
  {
    id: 'lofi_study',
    label: 'Lo-Fi Study',
    url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-8.mp3',
    filename: 'lofi_study.mp3',
  },
];

export type ResolveAudioResult =
  | { ok: true; uri: string; fromCache: boolean }
  | { ok: false; reason: 'offline_uncached' | 'error'; message: string };

export function getExpoAudioSafe(): typeof import('expo-audio') | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-audio') as typeof import('expo-audio');
  } catch {
    return null;
  }
}

export function getCachedFocusAudioUri(trackId: FocusSoundId): string | null {
  if (trackId === 'off') return null;
  const track = FOCUS_SOUND_TRACKS.find((t) => t.id === trackId);
  if (!track?.filename) return null;

  try {
    const dir = new Directory(Paths.document, 'focus_audio');
    const file = new File(dir, track.filename);
    if (file.exists && (file.size ?? 0) > 1024) {
      return file.uri;
    }
  } catch {
    // Ignore cache inspection error
  }
  return null;
}

export async function resolveFocusAudioSource(
  trackId: FocusSoundId,
  isOnline: boolean
): Promise<ResolveAudioResult> {
  if (trackId === 'off') {
    return { ok: false, reason: 'error', message: '' };
  }

  const cachedUri = getCachedFocusAudioUri(trackId);
  if (cachedUri) {
    return { ok: true, uri: cachedUri, fromCache: true };
  }

  if (!isOnline) {
    return {
      ok: false,
      reason: 'offline_uncached',
      message: 'Connect once to cache this focus sound for offline use.',
    };
  }

  const track = FOCUS_SOUND_TRACKS.find((t) => t.id === trackId);
  if (!track?.url || !track.filename) {
    return { ok: false, reason: 'error', message: 'Focus sound track unavailable.' };
  }

  try {
    const dir = new Directory(Paths.document, 'focus_audio');
    dir.create({ intermediates: true, idempotent: true });
    const destination = new File(dir, track.filename);

    const downloaded = await File.downloadFileAsync(track.url, destination, {
      idempotent: true,
    });
    return { ok: true, uri: downloaded.uri, fromCache: false };
  } catch {
    // Fallback to direct stream while online if disk caching fails
    return { ok: true, uri: track.url, fromCache: false };
  }
}

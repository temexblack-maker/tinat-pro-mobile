import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import type { Session, User } from '@supabase/supabase-js';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import {
  DEFAULT_APP_SETTINGS,
  fetchGlobalAppSettings,
  getCachedAppSettings,
  type NormalizedAppSettings,
} from '@/lib/app-settings';
import { normalizeGradeValue, normalizeStreamValue } from '@/constants/curriculum';
import { getOfflineDb, getPendingOutboxCount } from '@/lib/offline-db';
import { ensureUserReferralCode } from '@/lib/referrals';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { syncDailyStudyReminders } from '@/lib/study-reminders';
import { syncAll } from '@/lib/sync-engine';
import type { AppLanguage, Profile } from '@/types/database';

const PROFILE_CACHE_KEY = 'tinat:cached_profile_v1';
const SESSION_CACHE_KEY = 'tinat:cached_session_v1';
const ADMIN_PREVIEW_KEY = 'tinat:admin_preview_student_v1';
const AI_LANGUAGE_KEY = 'tinat:ai_language_v1';
const BOOT_TIMEOUT_MS = 2000;
const PROFILE_FETCH_TIMEOUT_MS = 3000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    promise,
    new Promise<null>((resolve) => {
      setTimeout(() => resolve(null), ms);
    }),
  ]);
}

interface AppContextValue {
  session: Session | null;
  profile: Profile | null;
  appSettings: NormalizedAppSettings;
  aiLanguage: AppLanguage;
  setAiLanguage: (lang: AppLanguage) => Promise<void>;
  loading: boolean;
  profileLoading: boolean;
  isOnline: boolean;
  syncStatus: 'idle' | 'syncing' | 'error';
  pendingSyncCount: number;
  lastSyncedAt: string | null;
  dataVersion: number;
  previewAsStudent: boolean;
  setPreviewAsStudent: (value: boolean) => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshSettings: () => Promise<void>;
  triggerSync: () => Promise<void>;
  notifyLocalChange: () => Promise<void>;
  forceUnblockLoading: () => void;
  signOut: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

function normalizeProfileFields(raw: Profile): Profile {
  const normalizedGrade = normalizeGradeValue(raw.grade);
  const normalizedStream = normalizedGrade
    ? normalizeStreamValue(raw.stream, normalizedGrade)
    : raw.stream
      ? normalizeStreamValue(raw.stream, null)
      : null;
  return {
    ...raw,
    grade: normalizedGrade,
    stream: normalizedStream,
  };
}

function buildFallbackProfile(user: User): Profile {
  const metaFullName =
    typeof user.user_metadata?.full_name === 'string'
      ? user.user_metadata.full_name.trim()
      : '';
  const now = new Date().toISOString();
  return {
    id: user.id,
    email: user.email ?? '',
    nickname: metaFullName || 'Student',
    full_name: metaFullName || 'Student',
    role: 'student',
    tier: 'free',
    tier_expires_at: null,
    is_pro: false,
    pro_expires_at: null,
    grade: '12',
    stream: 'natural',
    onboarding_completed: true,
    study_track: null,
    selected_subjects: [],
    language: 'en',
    daily_goal_minutes: 60,
    championship_opt_in: false,
    points: 0,
    deletion_requested_at: null,
    created_at: now,
    updated_at: now,
  };
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [appSettings, setAppSettings] = useState<NormalizedAppSettings>(DEFAULT_APP_SETTINGS);
  const [aiLanguage, setAiLanguageState] = useState<AppLanguage>('en');
  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'error'>('idle');
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const [previewAsStudent, setPreviewState] = useState(false);

  const wasOnlineRef = useRef(true);
  const profileIdRef = useRef<string | null>(null);
  const inFlightProfileRef = useRef<{ userId: string; promise: Promise<void> } | null>(null);
  const bgRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    profileIdRef.current = profile?.id ?? null;
  }, [profile?.id]);

  const refreshSettings = useCallback(async () => {
    const next = await fetchGlobalAppSettings();
    setAppSettings(next);
  }, []);

  const loadProfileForUser = useCallback(async (user: User, silentBackground = false) => {
    if (!isSupabaseConfigured) {
      if (!silentBackground) {
        setProfile((prev) => (prev?.id === user.id ? prev : buildFallbackProfile(user)));
        setProfileLoading(false);
      }
      return;
    }

    if (inFlightProfileRef.current?.userId === user.id) {
      return inFlightProfileRef.current.promise;
    }

    const scheduleBackgroundRetry = () => {
      if (silentBackground || bgRetryTimerRef.current) return;
      bgRetryTimerRef.current = setTimeout(() => {
        bgRetryTimerRef.current = null;
        void loadProfileForUser(user, true);
      }, 5000);
    };

    const task = (async () => {
      if (!silentBackground) {
        setProfileLoading(true);
      }
      try {
        const res = await withTimeout(
          Promise.resolve(
            supabase.from('profiles').select('*').eq('id', user.id).maybeSingle()
          ),
          PROFILE_FETCH_TIMEOUT_MS
        );

        const data = res?.data ?? null;
        const error = res?.error ?? null;

        if (!error && data) {
          let typed = normalizeProfileFields(data as Profile);
          if (!typed.referral_code || !typed.referral_code.trim()) {
            const generatedCode = await withTimeout(
              ensureUserReferralCode(user.id, typed.referral_code),
              2000
            );
            if (generatedCode) {
              typed = { ...typed, referral_code: generatedCode };
            }
          }
          setProfile(typed);
          await AsyncStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify(typed));
          const storedLang = await AsyncStorage.getItem(AI_LANGUAGE_KEY);
          if (!storedLang && (typed.language === 'en' || typed.language === 'am')) {
            setAiLanguageState(typed.language);
            await AsyncStorage.setItem(AI_LANGUAGE_KEY, typed.language);
          }
          return;
        }

        if (res && !error && !data) {
          const metaFullName =
            typeof user.user_metadata?.full_name === 'string'
              ? user.user_metadata.full_name.trim()
              : '';
          const generatedCode =
            (await withTimeout(ensureUserReferralCode(user.id, null), 2000)) ?? undefined;

          const upsertedRes = await withTimeout(
            Promise.resolve(
              supabase
                .from('profiles')
                .upsert(
                  {
                    id: user.id,
                    email: user.email ?? '',
                    full_name: metaFullName || 'Student',
                    nickname: metaFullName || 'Student',
                    role: 'student',
                    ...(generatedCode ? { referral_code: generatedCode } : {}),
                  },
                  { onConflict: 'id' }
                )
                .select('*')
                .single()
            ),
            PROFILE_FETCH_TIMEOUT_MS
          );

          if (upsertedRes && !upsertedRes.error && upsertedRes.data) {
            const typed = normalizeProfileFields(upsertedRes.data as Profile);
            setProfile(typed);
            await AsyncStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify(typed));
            return;
          }
        }

        // Timed out, returned null, or failed: use safe fallback immediately and retry silently in background
        const fallback = buildFallbackProfile(user);
        setProfile((prev) => (prev?.id === user.id ? prev : fallback));
        scheduleBackgroundRetry();
      } catch {
        const fallback = buildFallbackProfile(user);
        setProfile((prev) => (prev?.id === user.id ? prev : fallback));
        scheduleBackgroundRetry();
      } finally {
        if (!silentBackground) {
          setProfileLoading(false);
        }
        if (inFlightProfileRef.current?.userId === user.id) {
          inFlightProfileRef.current = null;
        }
      }
    })();

    inFlightProfileRef.current = { userId: user.id, promise: task };
    return task;
  }, []);

  const setAiLanguage = useCallback(
    async (nextLang: AppLanguage) => {
      setAiLanguageState(nextLang);
      await AsyncStorage.setItem(AI_LANGUAGE_KEY, nextLang).catch(() => {});
      setProfile((prev) => {
        if (!prev) return prev;
        const updated = { ...prev, language: nextLang };
        void AsyncStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify(updated)).catch(() => {});
        return updated;
      });
      if (isOnline && isSupabaseConfigured && session?.user?.id) {
        await supabase
          .from('profiles')
          .update({ language: nextLang })
          .eq('id', session.user.id);
      }
    },
    [isOnline, session?.user?.id]
  );

  const triggerSync = useCallback(async () => {
    const userId = session?.user?.id;
    if (!userId) return;

    setPendingSyncCount(await getPendingOutboxCount());
    if (!isOnline || !isSupabaseConfigured) return;

    setSyncStatus('syncing');
    try {
      const [res] = await Promise.all([syncAll(userId), refreshSettings()]);
      setPendingSyncCount(res.pendingCount);
      setLastSyncedAt(new Date().toISOString());
      setSyncStatus('idle');
      if (res.pulled > 0 || res.pushed > 0) {
        setDataVersion((v) => v + 1);
      }
    } catch {
      setSyncStatus('error');
    }
  }, [isOnline, refreshSettings, session?.user?.id]);

  const notifyLocalChange = useCallback(async () => {
    setDataVersion((v) => v + 1);
    setPendingSyncCount(await getPendingOutboxCount());
    if (isOnline && session?.user?.id) {
      void triggerSync();
    }
  }, [isOnline, session?.user?.id, triggerSync]);

  useEffect(() => {
    const unsubscribeNet = NetInfo.addEventListener((state) => {
      const nextOnline = Boolean(state.isConnected && state.isInternetReachable !== false);
      setIsOnline(nextOnline);
      if (nextOnline && !wasOnlineRef.current) {
        void triggerSync();
      }
      wasOnlineRef.current = nextOnline;
    });
    return () => unsubscribeNet();
  }, [triggerSync]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && isOnline && session?.user?.id) {
        void triggerSync();
        void syncDailyStudyReminders({ userId: session.user.id });
      }
    });
    return () => sub.remove();
  }, [isOnline, session?.user?.id, triggerSync]);

  useEffect(() => {
    let mounted = true;
    const hardBootCapTimer = setTimeout(() => {
      if (mounted) {
        setLoading(false);
        setProfileLoading(false);
      }
    }, BOOT_TIMEOUT_MS);

    (async () => {
      try {
        // Hydrate cached session, profile, settings, and preferences immediately (<500ms launch)
        const [
          cachedSessionRaw,
          cachedProfileRaw,
          cachedSettings,
          previewRaw,
          savedLang,
          pending,
        ] = await Promise.all([
          AsyncStorage.getItem(SESSION_CACHE_KEY),
          AsyncStorage.getItem(PROFILE_CACHE_KEY),
          getCachedAppSettings(),
          AsyncStorage.getItem(ADMIN_PREVIEW_KEY),
          AsyncStorage.getItem(AI_LANGUAGE_KEY),
          getPendingOutboxCount().catch(() => 0),
        ]);

        let hydratedSession: Session | null = null;
        if (cachedSessionRaw) {
          try {
            hydratedSession = JSON.parse(cachedSessionRaw) as Session;
          } catch {
            hydratedSession = null;
          }
        }

        let hydratedProfile: Profile | null = null;
        if (mounted) {
          setAppSettings(cachedSettings);
          setPendingSyncCount(pending);
          if (savedLang === 'en' || savedLang === 'am') {
            setAiLanguageState(savedLang);
          }
          if (cachedProfileRaw) {
            try {
              const parsed = normalizeProfileFields(JSON.parse(cachedProfileRaw) as Profile);
              hydratedProfile = parsed;
              profileIdRef.current = parsed.id;
              setProfile(parsed);
              if (!savedLang && (parsed.language === 'en' || parsed.language === 'am')) {
                setAiLanguageState(parsed.language);
              }
            } catch {
              // ignore corrupt cache
            }
          }
          if (previewRaw === 'true') setPreviewState(true);

          // If we already have cached session & profile, unlock app UI right away (<300ms)!
          if (hydratedSession?.user && hydratedProfile?.id === hydratedSession.user.id) {
            setSession(hydratedSession);
            setLoading(false);
          }
        }

        if (isSupabaseConfigured) {
          const sessionRes = await withTimeout(
            supabase.auth.getSession(),
            BOOT_TIMEOUT_MS - 200
          );
          const liveSession = sessionRes?.data?.session ?? null;

          if (mounted) {
            if (liveSession?.user) {
              setSession(liveSession);
              void AsyncStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(liveSession)).catch(
                () => {}
              );
              setLoading(false);
              // Refresh profile & settings silently in background without blocking boot
              if (hydratedProfile?.id === liveSession.user.id) {
                void loadProfileForUser(liveSession.user);
                void refreshSettings();
              } else {
                setProfileLoading(true);
                void Promise.all([
                  loadProfileForUser(liveSession.user).catch(() => {}),
                  refreshSettings().catch(() => {}),
                ]);
              }
            } else if (sessionRes && !liveSession) {
              // Explicitly no live session (signed out)
              setSession(null);
              void AsyncStorage.removeItem(SESSION_CACHE_KEY).catch(() => {});
            } else if (hydratedSession?.user) {
              // Offline or slow token refresh: keep cached session so student works offline!
              setSession(hydratedSession);
              void refreshSettings();
            }
          }
        }

        // Warm SQLite in background without blocking initial screen paint
        void getOfflineDb();
      } finally {
        clearTimeout(hardBootCapTimer);
        if (mounted) setLoading(false);
      }
    })();

    const { data: authSub } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      if (nextSession?.user) {
        setSession(nextSession);
        void AsyncStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(nextSession)).catch(() => {});
        if (profileIdRef.current === nextSession.user.id) {
          void loadProfileForUser(nextSession.user);
          void refreshSettings();
        } else {
          setProfileLoading(true);
          void refreshSettings();
          await withTimeout(
            loadProfileForUser(nextSession.user).catch(() => {}),
            PROFILE_FETCH_TIMEOUT_MS
          );
          setProfileLoading(false);
        }
      } else {
        setSession(null);
        setProfileLoading(false);
        profileIdRef.current = null;
        setProfile(null);
        setPreviewState(false);
        await AsyncStorage.multiRemove([
          SESSION_CACHE_KEY,
          PROFILE_CACHE_KEY,
          ADMIN_PREVIEW_KEY,
        ]);
      }
    });

    return () => {
      mounted = false;
      clearTimeout(hardBootCapTimer);
      if (bgRetryTimerRef.current) {
        clearTimeout(bgRetryTimerRef.current);
        bgRetryTimerRef.current = null;
      }
      authSub.subscription.unsubscribe();
    };
  }, [loadProfileForUser, refreshSettings]);

  useEffect(() => {
    if (session?.user?.id) {
      void syncDailyStudyReminders({ userId: session.user.id });
      if (isOnline) {
        void triggerSync();
      }
    }
  }, [session?.user?.id, isOnline, triggerSync]);

  const setPreviewAsStudent = useCallback(async (value: boolean) => {
    setPreviewState(value);
    await AsyncStorage.setItem(ADMIN_PREVIEW_KEY, value ? 'true' : 'false');
  }, []);

  const refreshProfile = useCallback(async () => {
    if (session?.user) {
      await loadProfileForUser(session.user);
    }
  }, [loadProfileForUser, session]);

  const forceUnblockLoading = useCallback(() => {
    setLoading(false);
    setProfileLoading(false);
    if (session?.user && !profile) {
      setProfile(buildFallbackProfile(session.user));
    }
  }, [profile, session?.user]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut().catch(() => {});
    setSession(null);
    setProfileLoading(false);
    profileIdRef.current = null;
    setProfile(null);
    setPreviewState(false);
    await AsyncStorage.multiRemove([
      SESSION_CACHE_KEY,
      PROFILE_CACHE_KEY,
      ADMIN_PREVIEW_KEY,
    ]);
  }, []);

  return (
    <AppContext.Provider
      value={{
        session,
        profile,
        appSettings,
        aiLanguage,
        setAiLanguage,
        loading,
        profileLoading,
        isOnline,
        syncStatus,
        pendingSyncCount,
        lastSyncedAt,
        dataVersion,
        previewAsStudent,
        setPreviewAsStudent,
        refreshProfile,
        refreshSettings,
        triggerSync,
        notifyLocalChange,
        forceUnblockLoading,
        signOut,
      }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

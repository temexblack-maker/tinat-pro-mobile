import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import type { Session } from '@supabase/supabase-js';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { getOfflineDb, getPendingOutboxCount } from '@/lib/offline-db';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { syncAll } from '@/lib/sync-engine';
import type { Profile } from '@/types/database';

const PROFILE_CACHE_KEY = 'tinat:cached_profile_v1';
const ADMIN_PREVIEW_KEY = 'tinat:admin_preview_student_v1';

interface AppContextValue {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  isOnline: boolean;
  syncStatus: 'idle' | 'syncing' | 'error';
  pendingSyncCount: number;
  lastSyncedAt: string | null;
  dataVersion: number;
  previewAsStudent: boolean;
  setPreviewAsStudent: (value: boolean) => Promise<void>;
  refreshProfile: () => Promise<void>;
  triggerSync: () => Promise<void>;
  notifyLocalChange: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [isOnline, setIsOnline] = useState(true);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'error'>('idle');
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const [previewAsStudent, setPreviewState] = useState(false);

  const wasOnlineRef = useRef(true);

  const loadProfileForUser = useCallback(async (userId: string) => {
    if (!isSupabaseConfigured) return;
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();

    if (!error && data) {
      const typed = data as Profile;
      setProfile(typed);
      await AsyncStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify(typed));
    }
  }, []);

  const triggerSync = useCallback(async () => {
    const userId = session?.user?.id;
    if (!userId) return;

    setPendingSyncCount(await getPendingOutboxCount());
    if (!isOnline || !isSupabaseConfigured) return;

    setSyncStatus('syncing');
    try {
      const res = await syncAll(userId);
      setPendingSyncCount(res.pendingCount);
      setLastSyncedAt(new Date().toISOString());
      setSyncStatus('idle');
      if (res.pulled > 0 || res.pushed > 0) {
        setDataVersion((v) => v + 1);
      }
    } catch {
      setSyncStatus('error');
    }
  }, [isOnline, session?.user?.id]);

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
      }
    });
    return () => sub.remove();
  }, [isOnline, session?.user?.id, triggerSync]);

  useEffect(() => {
    let mounted = true;

    (async () => {
      try {
        await getOfflineDb();
        const [cachedProfileRaw, previewRaw, pending] = await Promise.all([
          AsyncStorage.getItem(PROFILE_CACHE_KEY),
          AsyncStorage.getItem(ADMIN_PREVIEW_KEY),
          getPendingOutboxCount(),
        ]);

        if (mounted) {
          setPendingSyncCount(pending);
          if (cachedProfileRaw) setProfile(JSON.parse(cachedProfileRaw) as Profile);
          if (previewRaw === 'true') setPreviewState(true);
        }

        if (isSupabaseConfigured) {
          const { data } = await supabase.auth.getSession();
          if (mounted) {
            setSession(data.session);
            if (data.session?.user) {
              await loadProfileForUser(data.session.user.id).catch(() => {});
            }
          }
        }
      } finally {
        if (mounted) setLoading(false);
      }
    })();

    const { data: authSub } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      setSession(nextSession);
      if (nextSession?.user) {
        await loadProfileForUser(nextSession.user.id).catch(() => {});
      } else {
        setProfile(null);
        setPreviewState(false);
        await AsyncStorage.multiRemove([PROFILE_CACHE_KEY, ADMIN_PREVIEW_KEY]);
      }
    });

    return () => {
      mounted = false;
      authSub.subscription.unsubscribe();
    };
  }, [loadProfileForUser]);

  useEffect(() => {
    if (session?.user?.id && isOnline) {
      void triggerSync();
    }
  }, [session?.user?.id, isOnline, triggerSync]);

  const setPreviewAsStudent = useCallback(async (value: boolean) => {
    setPreviewState(value);
    await AsyncStorage.setItem(ADMIN_PREVIEW_KEY, value ? 'true' : 'false');
  }, []);

  const refreshProfile = useCallback(async () => {
    if (session?.user) {
      await loadProfileForUser(session.user.id);
    }
  }, [loadProfileForUser, session]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut().catch(() => {});
    setSession(null);
    setProfile(null);
    setPreviewState(false);
    await AsyncStorage.multiRemove([PROFILE_CACHE_KEY, ADMIN_PREVIEW_KEY]);
  }, []);

  return (
    <AppContext.Provider
      value={{
        session,
        profile,
        loading,
        isOnline,
        syncStatus,
        pendingSyncCount,
        lastSyncedAt,
        dataVersion,
        previewAsStudent,
        setPreviewAsStudent,
        refreshProfile,
        triggerSync,
        notifyLocalChange,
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

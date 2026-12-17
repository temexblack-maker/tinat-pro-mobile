import { Redirect } from 'expo-router';
import { BootFallbackView } from '@/components/BootFallbackView';
import { useApp } from '@/providers/AppProvider';

export default function EntryGate() {
  const {
    loading,
    profileLoading,
    session,
    profile,
    previewAsStudent,
    forceUnblockLoading,
    signOut,
  } = useApp();

  if (loading) {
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

  if (session && profileLoading && !profile) {
    return (
      <BootFallbackView
        statusText="Loading profile..."
        onContinueAnyway={forceUnblockLoading}
        onSignOut={() => void signOut()}
      />
    );
  }

  if (profile?.role === 'admin' && !previewAsStudent) {
    return <Redirect href="/(admin)/overview" />;
  }

  const needsOnboarding =
    profile &&
    (profile?.role ?? 'student') === 'student' &&
    (!profile?.grade || !profile?.stream) &&
    !profile?.onboarding_completed;

  if (needsOnboarding) {
    return <Redirect href="/(student)/onboarding" />;
  }

  return <Redirect href="/(student)/today" />;
}

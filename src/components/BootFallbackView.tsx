import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

export function BootFallbackView({
  statusText = 'Checking session...',
  onContinueAnyway,
  onSignOut,
  safetyDelayMs = 4000,
}: {
  statusText?: string;
  onContinueAnyway?: () => void;
  onSignOut?: () => void;
  safetyDelayMs?: number;
}) {
  const [safetyTriggered, setSafetyTriggered] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSafetyTriggered(true);
      onContinueAnyway?.();
    }, safetyDelayMs);
    return () => clearTimeout(timer);
  }, [onContinueAnyway, safetyDelayMs]);

  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#0F1E36',
        paddingHorizontal: 24,
      }}>
      <Text style={{ fontSize: 28, fontWeight: '700', color: '#FFFFFF' }}>Tinat · ጥናት</Text>
      <Text style={{ marginTop: 8, fontSize: 14, color: '#CBD5E1', textAlign: 'center' }}>
        {statusText}
      </Text>
      <ActivityIndicator style={{ marginTop: 22 }} size="large" color="#D9A441" />

      {safetyTriggered && (onContinueAnyway || onSignOut) ? (
        <View style={{ marginTop: 28, width: '100%', maxWidth: 260, gap: 10 }}>
          {onContinueAnyway ? (
            <Pressable
              onPress={onContinueAnyway}
              style={{
                minHeight: 44,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 12,
                backgroundColor: '#2563EB',
                paddingHorizontal: 16,
              }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#FFFFFF' }}>
                Continue Anyway
              </Text>
            </Pressable>
          ) : null}

          {onSignOut ? (
            <Pressable
              onPress={onSignOut}
              style={{
                minHeight: 44,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 12,
                borderWidth: 1,
                borderColor: '#334155',
                backgroundColor: '#1B3154',
                paddingHorizontal: 16,
              }}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: '#F8FAFC' }}>
                Sign Out
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

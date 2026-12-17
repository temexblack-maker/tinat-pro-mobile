import AsyncStorage from '@react-native-async-storage/async-storage';
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { supabase } from '@/lib/supabase';

interface AppErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  AppErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('AppErrorBoundary caught error:', error);
  }

  private handleResetAndSignOut = async () => {
    try {
      await supabase.auth.signOut().catch(() => {});
      await AsyncStorage.multiRemove([
        'tinat:cached_session_v1',
        'tinat:cached_profile_v1',
        'tinat:admin_preview_student_v1',
      ]).catch(() => {});
    } finally {
      this.setState({ hasError: false, message: '' });
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <View
          style={{
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: '#0F1E36',
            paddingHorizontal: 24,
          }}>
          <Text
            style={{
              fontSize: 26,
              fontWeight: '700',
              color: '#FFFFFF',
            }}>
            Tinat · ጥናት
          </Text>
          <Text
            style={{
              marginTop: 12,
              textAlign: 'center',
              fontSize: 16,
              fontWeight: '700',
              color: '#D9A441',
            }}>
            Something went wrong
          </Text>
          <Text
            style={{
              marginTop: 8,
              textAlign: 'center',
              fontSize: 12,
              lineHeight: 18,
              color: '#CBD5E1',
            }}>
            {this.state.message}
          </Text>

          <View style={{ marginTop: 24, width: '100%', maxWidth: 280, gap: 10 }}>
            <Pressable
              onPress={() => this.setState({ hasError: false, message: '' })}
              style={{
                minHeight: 46,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 12,
                backgroundColor: '#2563EB',
                paddingHorizontal: 20,
              }}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: '#FFFFFF' }}>Retry</Text>
            </Pressable>

            <Pressable
              onPress={() => void this.handleResetAndSignOut()}
              style={{
                minHeight: 46,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 12,
                borderWidth: 1,
                borderColor: '#334155',
                backgroundColor: '#1B3154',
                paddingHorizontal: 20,
              }}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: '#F8FAFC' }}>
                Reset &amp; Sign Out
              </Text>
            </Pressable>
          </View>
        </View>
      );
    }

    return this.props.children;
  }
}

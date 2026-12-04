import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, type PressableProps, type ViewStyle } from 'react-native';

interface SpringPressableProps extends PressableProps {
  children: React.ReactNode;
  className?: string;
  scaleTo?: number;
}

export function SpringPressable({
  children,
  scaleTo = 0.97,
  onPressIn,
  onPressOut,
  className,
  style,
  ...rest
}: SpringPressableProps) {
  const scale = useRef(new Animated.Value(1)).current;

  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Pressable
        {...rest}
        className={className}
        style={style}
        onPressIn={(e) => {
          Animated.spring(scale, {
            toValue: scaleTo,
            useNativeDriver: true,
            speed: 45,
            bounciness: 4,
          }).start();
          onPressIn?.(e);
        }}
        onPressOut={(e) => {
          Animated.spring(scale, {
            toValue: 1,
            useNativeDriver: true,
            speed: 35,
            bounciness: 6,
          }).start();
          onPressOut?.(e);
        }}>
        {children}
      </Pressable>
    </Animated.View>
  );
}

export function AnimatedProgressBar({
  percent,
  color = '#2563EB',
  trackColor = '#E2E8F0',
  height = 6,
  style,
}: {
  percent: number;
  color?: string;
  trackColor?: string;
  height?: number;
  style?: ViewStyle;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  const anim = useRef(new Animated.Value(clamped)).current;

  useEffect(() => {
    Animated.timing(anim, {
      toValue: clamped,
      duration: 320,
      useNativeDriver: false,
    }).start();
  }, [anim, clamped]);

  const widthInterpolated = anim.interpolate({
    inputRange: [0, 100],
    outputRange: ['0%', '100%'],
  });

  return (
    <Animated.View
      style={[
        {
          height,
          backgroundColor: trackColor,
          borderRadius: 999,
          overflow: 'hidden',
          width: '100%',
        },
        style,
      ]}>
      <Animated.View
        style={{
          height: '100%',
          width: widthInterpolated,
          backgroundColor: color,
          borderRadius: 999,
        }}
      />
    </Animated.View>
  );
}

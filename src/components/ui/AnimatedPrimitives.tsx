import React, { useEffect } from 'react';
import { Pressable, type PressableProps, type StyleProp, View, type ViewProps, type ViewStyle } from 'react-native';
import Animated, {
  FadeInDown,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import { CARD_SHADOW } from '@/constants/theme';
import { useAppTheme } from '@/providers/ThemeProvider';

const AnimatedSvgCircle = Animated.createAnimatedComponent(Circle);

interface SpringPressableProps extends PressableProps {
  children: React.ReactNode;
  className?: string;
  containerClassName?: string;
  containerStyle?: StyleProp<ViewStyle>;
  scaleTo?: number;
}

/** Tactile spring-animated pressable powered by Reanimated. */
export function SpringPressable({
  children,
  scaleTo = 0.96,
  onPressIn,
  onPressOut,
  className,
  containerClassName,
  containerStyle,
  style,
  disabled,
  ...rest
}: SpringPressableProps) {
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Animated.View className={containerClassName} style={[animatedStyle, containerStyle]}>
      <Pressable
        {...rest}
        disabled={disabled}
        className={className}
        style={style}
        onPressIn={(e) => {
          if (!disabled) {
            scale.value = withSpring(scaleTo, { damping: 16, stiffness: 320 });
          }
          onPressIn?.(e);
        }}
        onPressOut={(e) => {
          scale.value = withSpring(1, { damping: 14, stiffness: 260 });
          onPressOut?.(e);
        }}>
        {children}
      </Pressable>
    </Animated.View>
  );
}

/** Staggered FadeInDown entrance container for screen sections. */
export function AnimatedSection({
  index = 0,
  children,
  className,
  style,
  ...rest
}: ViewProps & { index?: number; className?: string }) {
  return (
    <Animated.View
      entering={FadeInDown.delay(index * 60).springify().damping(18)}
      className={className}
      style={style}
      {...rest}>
      {children}
    </Animated.View>
  );
}

/** Standard elevated surface card matching Tinat Pro's light & dark surface hierarchy. */
export function SurfaceCard({
  children,
  className = '',
  style,
  ...rest
}: ViewProps & { className?: string }) {
  const { colors } = useAppTheme();
  return (
    <View
      className={`rounded-[18px] border ${className}`}
      style={[
        CARD_SHADOW,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          shadowColor: colors.shadowColor,
        },
        style,
      ]}
      {...rest}>
      {children}
    </View>
  );
}

/** Smooth Reanimated horizontal progress bar. */
export function AnimatedProgressBar({
  percent,
  color = '#2563EB',
  trackColor,
  height = 6,
  style,
}: {
  percent: number;
  color?: string;
  trackColor?: string;
  height?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { isDark } = useAppTheme();
  const resolvedTrack = trackColor ?? (isDark ? '#283548' : '#E2E8F0');
  const clamped = Math.max(0, Math.min(100, percent));
  const progress = useSharedValue(clamped);

  useEffect(() => {
    progress.value = withTiming(clamped, { duration: 420 });
  }, [clamped, progress]);

  const fillStyle = useAnimatedStyle(() => ({
    width: `${progress.value}%`,
  }));

  return (
    <View
      style={[
        {
          height,
          backgroundColor: resolvedTrack,
          borderRadius: 999,
          overflow: 'hidden',
          width: '100%',
        },
        style,
      ]}>
      <Animated.View
        style={[
          {
            height: '100%',
            backgroundColor: color,
            borderRadius: 999,
          },
          fillStyle,
        ]}
      />
    </View>
  );
}

/** SVG + Reanimated circular progress ring supporting gradients and center overlays. */
export function CircularProgressRing({
  size = 64,
  strokeWidth = 6,
  progress,
  color = '#2563EB',
  gradientToColor,
  trackColor = '#E2E8F0',
  duration = 450,
  children,
}: {
  size?: number;
  strokeWidth?: number;
  progress: number;
  color?: string;
  gradientToColor?: string;
  trackColor?: string;
  duration?: number;
  children?: React.ReactNode;
}) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(1, progress));
  const animatedProgress = useSharedValue(clamped);
  const gradientId = React.useId();

  useEffect(() => {
    animatedProgress.value = withTiming(clamped, { duration });
  }, [animatedProgress, clamped, duration]);

  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: circumference * (1 - animatedProgress.value),
  }));

  const center = size / 2;

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ transform: [{ rotate: '-90deg' }] }}>
        {gradientToColor ? (
          <Defs>
            <LinearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
              <Stop offset="0%" stopColor={color} />
              <Stop offset="100%" stopColor={gradientToColor} />
            </LinearGradient>
          </Defs>
        ) : null}
        <Circle
          cx={center}
          cy={center}
          r={radius}
          stroke={trackColor}
          strokeWidth={strokeWidth}
          fill="none"
        />
        <AnimatedSvgCircle
          cx={center}
          cy={center}
          r={radius}
          stroke={gradientToColor ? `url(#${gradientId})` : color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={`${circumference} ${circumference}`}
          animatedProps={animatedProps}
          fill="none"
        />
      </Svg>
      {children ? (
        <View style={{ position: 'absolute', alignItems: 'center', justifyContent: 'center' }}>
          {children}
        </View>
      ) : null}
    </View>
  );
}

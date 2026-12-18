import { Easing } from 'react-native';

/**
 * Material 3 Expressive motion tokens: two families.
 *
 * Spatial moves things (position, size, rotation, shape) and may bounce a little.
 * Effects changes how things look (opacity, colour, scrims) and never overshoots.
 *
 * Each token carries a physics spring (Material's own stiffness and damping
 * ratio, mass 1), used everywhere a value can be interrupted mid-flight, and
 * the matching cubic-bezier and duration, used only where a spring cannot run
 * (a fixed-length timing, a web/CSS fallback).
 */
export type MotionToken = {
  /** Spring stiffness (k). */
  stiffness: number;
  /** Damping ratio: 1 is critical (no overshoot), under 1 rebounds. */
  dampingRatio: number;
  /** The non-interruptible fallback: cubic-bezier control points and duration. */
  bezier: readonly [number, number, number, number];
  duration: number;
};

const token = (stiffness: number, dampingRatio: number, bezier: MotionToken['bezier'], duration: number): MotionToken => ({
  stiffness,
  dampingRatio,
  bezier,
  duration,
});

export const motionTokens = {
  spatial: {
    expressive: {
      fast: token(800, 0.6, [0.42, 1.67, 0.21, 0.9], 350),
      default: token(380, 0.8, [0.38, 1.21, 0.22, 1.0], 500),
      slow: token(200, 0.8, [0.39, 1.29, 0.35, 0.98], 650),
    },
    standard: {
      fast: token(1400, 0.9, [0.27, 1.06, 0.18, 1.0], 350),
      default: token(700, 0.9, [0.27, 1.06, 0.18, 1.0], 500),
    },
  },
  // Effects are critically damped: damping ratio exactly 1, so they never overshoot.
  effects: {
    fast: token(3800, 1, [0.31, 0.94, 0.34, 1.0], 150),
    default: token(1600, 1, [0.34, 0.8, 0.34, 1.0], 200),
    slow: token(800, 1, [0.34, 0.88, 0.34, 1.0], 300),
  },
} as const;

/**
 * Animated.spring config for a token, on the native driver. The damping
 * coefficient is the ratio times critical damping, 2·√(k·m). Effects also clamp
 * overshoot, so float error can never push an opacity past its target.
 */
export function springOf(t: MotionToken, extra: { velocity?: number; overshootClamping?: boolean } = {}) {
  return {
    stiffness: t.stiffness,
    damping: t.dampingRatio * 2 * Math.sqrt(t.stiffness),
    mass: 1,
    overshootClamping: t.dampingRatio >= 1,
    restDisplacementThreshold: 0.001,
    restSpeedThreshold: 0.001,
    useNativeDriver: true,
    ...extra,
  } as const;
}

/** Animated.timing config for a token: the fallback when a spring cannot be used. */
export function timingOf(t: MotionToken) {
  return { duration: t.duration, easing: Easing.bezier(...t.bezier), useNativeDriver: true } as const;
}

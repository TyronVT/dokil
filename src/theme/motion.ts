import { Easing, ReduceMotion } from 'react-native-reanimated';

const reduceMotion = ReduceMotion.System;
/** Screens, sheets, anything a finger moved. Settles without overshoot. */
export const GLIDE = { duration: 420, dampingRatio: 1, reduceMotion };
/** Press release, snapping back. */
export const SNAP = { duration: 260, dampingRatio: 1, reduceMotion };
/** The two sides meeting. The only spring that overshoots. */
export const MEET = { duration: 520, dampingRatio: 0.72, reduceMotion };
export const FADE_IN = { duration: 180, easing: Easing.bezier(0.23, 1, 0.32, 1), reduceMotion };
export const FADE_OUT = { duration: 120, easing: Easing.bezier(0.4, 0, 1, 1), reduceMotion };
export const DRAW = { duration: 320, easing: Easing.bezier(0.77, 0, 0.175, 1), reduceMotion };

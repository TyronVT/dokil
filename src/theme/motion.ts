import { Easing, ReduceMotion } from 'react-native-reanimated';

const reduceMotion = ReduceMotion.System;
/** Screens, sheets, anything a finger moved. Settles without overshoot. */
export const GLIDE = { duration: 420, dampingRatio: 1, reduceMotion };
/** Press release, snapping back. */
export const SNAP = { duration: 260, dampingRatio: 1, reduceMotion };
/** The two sides meeting. The only spring that overshoots. */
export const MEET = { duration: 520, dampingRatio: 0.72, reduceMotion };
/** The welcome dots pulled into one by surface tension: fast, and it may overshoot because it is the meeting. */
export const TENSION = { duration: 320, dampingRatio: 0.7, reduceMotion };
/** The joined drop ringing out, tall then wide a few times, each smaller. The meeting again, so it may bounce. */
export const WOBBLE = { duration: 1200, dampingRatio: 0.26, reduceMotion };
export const FADE_IN = { duration: 180, easing: Easing.bezier(0.23, 1, 0.32, 1), reduceMotion };
export const FADE_OUT = { duration: 120, easing: Easing.bezier(0.4, 0, 1, 1), reduceMotion };
/** The arrow between the two sides when the money has moved. Starts at once, so no dot waits on screen. */
export const POINT = { duration: 340, easing: Easing.bezier(0.23, 1, 0.32, 1), reduceMotion };
export const DRAW = { duration: 320, easing: Easing.bezier(0.77, 0, 0.175, 1), reduceMotion };

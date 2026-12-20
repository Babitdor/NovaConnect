import * as Expo from 'expo-haptics';

import { getPref } from './prefs';

/** expo-haptics behind the app's Vibration setting: import this one, never the module itself. */
export { ImpactFeedbackStyle, NotificationFeedbackType } from 'expo-haptics';

const off = Promise.resolve();
export const selectionAsync = () => (getPref('haptics') ? Expo.selectionAsync() : off);
export const impactAsync = (style?: Expo.ImpactFeedbackStyle) => (getPref('haptics') ? Expo.impactAsync(style) : off);
export const notificationAsync = (kind?: Expo.NotificationFeedbackType) => (getPref('haptics') ? Expo.notificationAsync(kind) : off);

import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { AppState, Platform } from 'react-native';

import { callTool, respondApproval, sendMessage, type Computer } from './api';
import { getPref, prefsReady } from './prefs';
import { getItem } from './storage';

/**
 * Notifications from the paired computers: a task or bot that needs you, or
 * is done. Each computer reached over the relay gets this phone's Expo push
 * token (push_register); it sends the type of request ("Approve: run a command"),
 * a name and where to open, never the request's content.
 */

export type Tab = 'code' | 'desk' | 'bots';
export type Opened = { computer: string; tab: Tab; item?: string };

Notifications.setNotificationHandler({
  // Open in front, the panes already show what changed: no banner on top of them.
  handleNotification: async () => ({ shouldShowBanner: AppState.currentState !== 'active', shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

/** Asks once, then tells every relay computer where to send notifications, or to send none when they are off here. */
export async function registerPush(computers: Computer[]): Promise<void> {
  const relayed = computers.filter((c) => c.kind === 'relay');
  if (!relayed.length) return;
  await prefsReady;
  if (!getPref('notifications')) {
    // Said again at every start: a computer that was off when you turned them off hears it now.
    await Promise.all(relayed.map(unregisterPush));
    return;
  }
  if (Platform.OS === 'android') {
    // What needs you is loud; a task finishing or failing is quieter, so you can mute one and keep the other.
    await Notifications.setNotificationChannelAsync('nova', {
      name: 'Needs you',
      description: 'Approvals, questions, plans to review and apps to connect',
      importance: AndroidImportance.HIGH,
    });
    await Notifications.setNotificationChannelAsync('nova-updates', {
      name: 'Task updates',
      description: 'A task or bot finished or failed',
      importance: AndroidImportance.DEFAULT,
    });
  }
  // A tool approval comes with buttons; the computer marks it with this category.
  await Notifications.setNotificationCategoryAsync('approval', [
    { identifier: 'approve', buttonTitle: 'Approve', options: { opensAppToForeground: false } },
    { identifier: 'deny', buttonTitle: 'Deny', options: { opensAppToForeground: false, isDestructive: true } },
    {
      identifier: 'comment',
      buttonTitle: 'Deny with comment',
      textInput: { submitButtonTitle: 'Send', placeholder: 'What to do instead' },
      options: { opensAppToForeground: false, isDestructive: true },
    },
  ]);
  const { status } = await Notifications.requestPermissionsAsync();
  if (status !== 'granted') return;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  // A computer from before notifications refuses the tool; it simply sends none.
  await Promise.all(relayed.map((c) => callTool(c, 'push_register', { token, computer: c.id }).catch(() => {})));
}

/** Stops a computer's notifications before the phone forgets it. */
export const unregisterPush = (computer: Computer) => callTool(computer, 'push_register', { token: '' }).then(() => {}, () => {});

// A tapped notification, kept until the pane it opens has taken it: on a cold
// start the pane mounts after the tap is known.
let pending: Opened | null = null;
const listeners = new Set<(opened: Opened) => void>();

/**
 * Approve, Deny or Deny with comment, pressed on an approval notification. The
 * computer is the one that sent it, read from this phone's own storage, and the
 * answer goes over its paired link; a comment follows the denial as a message.
 */
async function answered(response: Notifications.NotificationResponse): Promise<void> {
  const action = response.actionIdentifier;
  const data = response.notification.request.content.data as Record<string, unknown> | undefined;
  const { computer: id, item, approval } = data ?? {};
  if (!['approve', 'deny', 'comment'].includes(action) || typeof id !== 'string' || typeof item !== 'string' || typeof approval !== 'string') return;
  await Notifications.dismissNotificationAsync(response.notification.request.identifier).catch(() => {});
  const saved = await getItem(`novaconnect.computer.${id}`);
  if (!saved) return;
  const computer = JSON.parse(saved) as Computer;
  // One answered already (at the computer, or this same press heard twice) fails here: nothing more is sent.
  const ok = await respondApproval(computer, item, approval, action === 'approve').then(() => true, () => false);
  const text = response.userText?.trim();
  if (ok && action === 'comment' && text) await sendMessage(computer, item, text).catch(() => {});
}

// Android runs this for a button pressed while the app is in the background or closed.
const ACTIONS = 'novaconnect-notification-actions';
TaskManager.defineTask<Notifications.NotificationTaskPayload>(ACTIONS, async ({ data }) => {
  if (data && 'actionIdentifier' in data) await answered(data);
});
if (Platform.OS === 'android') Notifications.registerTaskAsync(ACTIONS).catch(() => {});

function opened(response: Notifications.NotificationResponse | null) {
  if (response && response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) {
    // In the foreground the listener hears the button; in the background the task above does.
    if (AppState.currentState === 'active') answered(response);
    return;
  }
  const data = response?.notification.request.content.data as Partial<Opened> | undefined;
  if (!data || typeof data.computer !== 'string' || !['code', 'desk', 'bots'].includes(data.tab as string)) return;
  pending = { computer: data.computer, tab: data.tab as Tab, item: typeof data.item === 'string' ? data.item : undefined };
  for (const listener of listeners) listener(pending);
}

Notifications.getLastNotificationResponseAsync().then(opened, () => {});
Notifications.addNotificationResponseReceivedListener(opened);

/** Calls back with each tapped notification, and one tapped before this subscribed. */
export function onOpened(listener: (opened: Opened) => void): () => void {
  listeners.add(listener);
  const earlier = pending;
  if (earlier) queueMicrotask(() => listeners.has(listener) && listener(earlier));
  return () => {
    listeners.delete(listener);
  };
}

/** The pane that opened the notification's item: it is not replayed again. */
export function taken() {
  pending = null;
}

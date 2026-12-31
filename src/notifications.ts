import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Preferences } from '@capacitor/preferences';

export const NOTIFICATION_CHANNEL_ID = 'texora_creator_alerts';
export const TOKEN_PREF_KEY = 'texora_creator_app_token_v1';

let channelReady = false;

export async function saveTokenToNativePrefs(token: string): Promise<void> {
  try {
    localStorage.setItem(TOKEN_PREF_KEY, token);
  } catch {
    // ignore
  }
  try {
    await Preferences.set({ key: TOKEN_PREF_KEY, value: token });
  } catch {
    // ignore on web
  }
}

export async function clearTokenFromNativePrefs(): Promise<void> {
  try {
    localStorage.removeItem(TOKEN_PREF_KEY);
  } catch {
    // ignore
  }
  try {
    await Preferences.remove({ key: TOKEN_PREF_KEY });
  } catch {
    // ignore on web
  }
}

export async function loadTokenFromNativePrefs(): Promise<string> {
  try {
    const local = localStorage.getItem(TOKEN_PREF_KEY) || '';
    if (local) return local;
  } catch {
    // ignore
  }
  try {
    const { value } = await Preferences.get({ key: TOKEN_PREF_KEY });
    return value || '';
  } catch {
    return '';
  }
}

export async function ensureNotificationChannel(): Promise<void> {
  if (channelReady || !Capacitor.isNativePlatform()) return;
  try {
    await LocalNotifications.createChannel({
      id: NOTIFICATION_CHANNEL_ID,
      name: 'إشعارات أرباح تكسورا',
      description: 'تنبيهات الأرباح المجمدة والمتاحة وطلبات السحب والزيارات الجديدة',
      importance: 5,
      visibility: 1,
      vibration: true,
      lights: true,
      lightColor: '#10B981',
    });
    channelReady = true;
  } catch {
    // ignore
  }
}

/**
 * Triggers the real Android 13+ runtime dialog:
 * "السماح لتكسورا بإرسال الإشعارات؟"
 */
export async function requestRealNotificationPermission(): Promise<'granted' | 'denied' | 'prompt'> {
  if (Capacitor.isNativePlatform()) {
    try {
      await ensureNotificationChannel();
      const current = await LocalNotifications.checkPermissions();
      if (current.display === 'granted') return 'granted';
      const req = await LocalNotifications.requestPermissions();
      return req.display === 'granted' ? 'granted' : 'denied';
    } catch {
      return 'denied';
    }
  }

  // Fallback for browser preview
  if (typeof Notification !== 'undefined') {
    if (Notification.permission === 'granted') return 'granted';
    if (Notification.permission === 'denied') return 'denied';
    try {
      const p = await Notification.requestPermission();
      return p === 'granted' ? 'granted' : 'denied';
    } catch {
      return 'denied';
    }
  }

  return 'denied';
}

export async function checkNotificationPermissionStatus(): Promise<'granted' | 'denied' | 'prompt'> {
  if (Capacitor.isNativePlatform()) {
    try {
      const current = await LocalNotifications.checkPermissions();
      if (current.display === 'granted') return 'granted';
      if (current.display === 'denied') return 'denied';
      return 'prompt';
    } catch {
      return 'prompt';
    }
  }
  if (typeof Notification !== 'undefined') {
    if (Notification.permission === 'granted') return 'granted';
    if (Notification.permission === 'denied') return 'denied';
    return 'prompt';
  }
  return 'prompt';
}

/**
 * Fires a REAL Android system notification (status bar, lock screen, sound, vibration).
 */
export async function sendSystemNotification(params: {
  title: string;
  body: string;
}): Promise<void> {
  try {
    if (Capacitor.isNativePlatform()) {
      await ensureNotificationChannel();
      const perm = await LocalNotifications.checkPermissions();
      if (perm.display !== 'granted') return;

      const id = Math.floor(Date.now() % 2147483000);
      await LocalNotifications.schedule({
        notifications: [
          {
            id,
            title: params.title,
            body: params.body,
            channelId: NOTIFICATION_CHANNEL_ID,
            smallIcon: 'ic_stat_texora',
            largeIcon: 'ic_texora_large',
            schedule: { at: new Date(Date.now() + 150) },
          },
        ],
      });
      return;
    }

    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification(params.title, {
        body: params.body,
        icon: './texora-logo.png',
      });
    }
  } catch {
    // non-blocking
  }
}

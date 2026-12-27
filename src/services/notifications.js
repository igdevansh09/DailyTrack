import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { getTodayKey } from "../utils/dates";

const REMINDER_CHANNEL_ID = "daily-reminders";
const NUDGE_CHANNEL_ID = "squad-nudges";
const NUDGE_LOG_KEY = "@dailytrack_nudge_log";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export const ensureNotificationChannels = async () => {
  if (Platform.OS !== "android") return;
  try {
    await Promise.all([
      Notifications.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
        name: "Daily Reminders",
        importance: Notifications.AndroidImportance.DEFAULT,
      }),
      Notifications.setNotificationChannelAsync(NUDGE_CHANNEL_ID, {
        name: "Squad Nudges",
        importance: Notifications.AndroidImportance.HIGH,
      }),
    ]);
  } catch (err) {
    // Expected in Android Expo Go; works normally in dev/preview APK builds
    console.warn("Notification channel skipped:", err?.message || err);
  }
};

export const registerForExpoPushToken = async () => {
  if (Platform.OS === "web") return null;

  // Expo Go on Android cannot register remote push tokens
  if (Constants.executionEnvironment === "storeClient") {
    return null;
  }

  try {
    const granted = await requestNotificationPermissions();
    if (!granted) return null;

    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ??
      Constants.easConfig?.projectId;

    if (!projectId) return null;

    const tokenRes = await Notifications.getExpoPushTokenAsync({ projectId });
    return tokenRes?.data || null;
  } catch (err) {
    console.warn("Expo push token unavailable:", err?.message || err);
    return null;
  }
};

export const requestNotificationPermissions = async () => {
  if (Platform.OS === "web") return false;
  await ensureNotificationChannels();
  const existing = await Notifications.getPermissionsAsync();
  if (existing.status === "granted") return true;
  const requested = await Notifications.requestPermissionsAsync();
  return requested.status === "granted";
};

export const syncEveningReminder = async (settings, tasks) => {
  if (Platform.OS === "web") return;
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
    if (!settings?.reminderEnabled || !tasks?.length) return;

    const { status } = await Notifications.getPermissionsAsync();
    if (status !== "granted") return;

    await ensureNotificationChannels();

    const now = new Date();
    const remaining = tasks.filter((t) => !t.completed).length;
    const pct = Math.round(((tasks.length - remaining) / tasks.length) * 100);

    for (let offset = 0; offset <= 7; offset += 1) {
      if (offset === 0 && remaining === 0) continue;

      const fireDate = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + offset,
        settings.reminderHour,
        settings.reminderMinute,
        0,
        0,
      );

      if (fireDate.getTime() <= Date.now() + 15000) continue;

      const body =
        offset === 0
          ? `${remaining} task${remaining === 1 ? "" : "s"} left today (${pct}% done). Finish before midnight.`
          : "Check in and lock your daily tasks before midnight.";

      await Notifications.scheduleNotificationAsync({
        content: {
          title: "DailyTrack",
          body,
          sound: "default",
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: fireDate,
          channelId: REMINDER_CHANNEL_ID,
        },
      });
    }
  } catch (err) {
    console.warn("Reminder sync failed:", err?.message || err);
  }
};

const getNudgeLog = async () => {
  try {
    const raw = await AsyncStorage.getItem(NUDGE_LOG_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

export const hasNudgedToday = async (targetUid) => {
  const log = await getNudgeLog();
  return log[targetUid] === getTodayKey();
};

export const sendFriendNudge = async ({
  targetUid,
  targetToken,
  fromUsername,
}) => {
  if (!targetToken || !targetToken.startsWith("ExponentPushToken[")) {
    throw new Error("This friend has not enabled push notifications yet.");
  }

  const today = getTodayKey();
  const log = await getNudgeLog();
  if (log[targetUid] === today) {
    throw new Error("You already nudged them today.");
  }

  const response = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Accept-Encoding": "gzip, deflate",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      to: targetToken,
      sound: "default",
      channelId: NUDGE_CHANNEL_ID,
      title: "Squad Nudge",
      body: `@${fromUsername} nudged you — stop stalling and finish today's tasks.`,
    }),
  });

  if (!response.ok) {
    throw new Error("Failed to send push nudge. Try again later.");
  }

  const json = await response.json();
  if (json?.data?.status === "error") {
    throw new Error(json.data.message || "Push delivery failed.");
  }

  // Keep only today's entries so the log never grows unbounded
  const cleaned = {};
  for (const [k, v] of Object.entries(log)) {
    if (v === today) cleaned[k] = v;
  }
  cleaned[targetUid] = today;
  await AsyncStorage.setItem(NUDGE_LOG_KEY, JSON.stringify(cleaned));
};

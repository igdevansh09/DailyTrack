import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  backfillHistory,
  getTodayKey,
  isValidDateKey,
  MAX_HISTORY_DAYS,
} from "../utils/dates";

const keyFor = (uid, suffix) => `@dailytrack_u_${uid}_${suffix}`;

export const DEFAULT_SETTINGS = {
  reminderEnabled: false,
  reminderHour: 21,
  reminderMinute: 30,
  seasonalEffects: true,
};

export const DEFAULT_LOCK = {
  lockedDate: null,
  lockedTaskIds: [],
  pendingDeletes: [],
};

export const DEFAULT_TASKS = [
  { id: "1", title: "Solve 2 DSA problems", completed: false, isPublic: true },
  { id: "2", title: "Workout (60 mins)", completed: false, isPublic: true },
  {
    id: "3",
    title: "Read / build project (1 hr)",
    completed: false,
    isPublic: false,
  },
];

const safeParse = (raw, fallback) => {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
};

export const sanitizeTask = (task, idx = 0) => ({
  id: String(task.id || `${Date.now()}_${idx}`),
  title: String(task.title || "").trim(),
  completed: Boolean(task.completed),
  isPublic: Boolean(task.isPublic),
});

export const loadAndRolloverLocalState = async (uid) => {
  if (!uid) {
    return {
      tasks: [],
      history: [],
      lock: { ...DEFAULT_LOCK },
      settings: { ...DEFAULT_SETTINGS },
      profile: null,
      lastDate: getTodayKey(),
      didRollover: false,
      hasLocalCache: false,
    };
  }

  const today = getTodayKey();
  const [rawTasks, rawHistory, lastDate, rawLock, rawSettings, rawProfile] =
    await Promise.all([
      AsyncStorage.getItem(keyFor(uid, "tasks")),
      AsyncStorage.getItem(keyFor(uid, "history")),
      AsyncStorage.getItem(keyFor(uid, "last_date")),
      AsyncStorage.getItem(keyFor(uid, "lock")),
      AsyncStorage.getItem(keyFor(uid, "settings")),
      AsyncStorage.getItem(keyFor(uid, "profile")),
    ]);

  const hasLocalCache = Boolean(rawTasks || lastDate);

  let tasks = safeParse(rawTasks, DEFAULT_TASKS)
    .map(sanitizeTask)
    .filter((t) => t.title.length > 0);
  let history = safeParse(rawHistory, []);
  let lock = { ...DEFAULT_LOCK, ...safeParse(rawLock, DEFAULT_LOCK) };
  const settings = {
    ...DEFAULT_SETTINGS,
    ...safeParse(rawSettings, DEFAULT_SETTINGS),
  };
  const profile = safeParse(rawProfile, null);

  let didRollover = false;

  if (lastDate && lastDate < today) {
    didRollover = true;
    const total = tasks.length;
    const completed = tasks.filter((t) => t.completed).length;
    const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;
    const wasLocked = lock.lockedDate === lastDate;

    history = backfillHistory(history, lastDate, today, {
      completed,
      total,
      percentage,
      locked: wasLocked,
    });

    const deleteSet = new Set(lock.pendingDeletes || []);
    tasks = tasks
      .filter((t) => !deleteSet.has(t.id))
      .map((t) => ({ ...t, completed: false }));

    lock = { ...DEFAULT_LOCK };

    await Promise.all([
      AsyncStorage.setItem(keyFor(uid, "tasks"), JSON.stringify(tasks)),
      AsyncStorage.setItem(keyFor(uid, "history"), JSON.stringify(history)),
      AsyncStorage.setItem(keyFor(uid, "lock"), JSON.stringify(lock)),
      AsyncStorage.setItem(keyFor(uid, "last_date"), today),
    ]);
  } else if (!lastDate && hasLocalCache) {
    await AsyncStorage.setItem(keyFor(uid, "last_date"), today);
  }

  return {
    tasks,
    history,
    lock,
    settings,
    profile,
    lastDate: today,
    didRollover,
    hasLocalCache,
  };
};

export const saveTasksLocal = (uid, tasks) =>
  uid
    ? AsyncStorage.setItem(keyFor(uid, "tasks"), JSON.stringify(tasks))
    : Promise.resolve();

export const saveHistoryLocal = (uid, history) =>
  uid
    ? AsyncStorage.setItem(keyFor(uid, "history"), JSON.stringify(history))
    : Promise.resolve();

export const saveLockLocal = (uid, lock) =>
  uid
    ? AsyncStorage.setItem(keyFor(uid, "lock"), JSON.stringify(lock))
    : Promise.resolve();

export const saveSettingsLocal = (uid, settings) =>
  uid
    ? AsyncStorage.setItem(keyFor(uid, "settings"), JSON.stringify(settings))
    : Promise.resolve();

export const saveProfileLocal = (uid, profile) => {
  if (!uid) return Promise.resolve();
  return profile
    ? AsyncStorage.setItem(keyFor(uid, "profile"), JSON.stringify(profile))
    : AsyncStorage.removeItem(keyFor(uid, "profile"));
};

export const replaceAllLocalState = async (
  uid,
  { tasks, history, lock, settings },
) => {
  if (!uid) return;
  const today = getTodayKey();
  const ops = [AsyncStorage.setItem(keyFor(uid, "last_date"), today)];
  if (tasks)
    ops.push(AsyncStorage.setItem(keyFor(uid, "tasks"), JSON.stringify(tasks)));
  if (history)
    ops.push(
      AsyncStorage.setItem(keyFor(uid, "history"), JSON.stringify(history)),
    );
  if (lock)
    ops.push(AsyncStorage.setItem(keyFor(uid, "lock"), JSON.stringify(lock)));
  if (settings)
    ops.push(
      AsyncStorage.setItem(keyFor(uid, "settings"), JSON.stringify(settings)),
    );
  await Promise.all(ops);
};

export const buildBackupJson = ({ tasks, history, settings }) =>
  JSON.stringify(
    {
      app: "DailyTrack",
      version: 2,
      exportedAt: new Date().toISOString(),
      tasks,
      history,
      settings,
    },
    null,
    2,
  );

export const parseAndValidateBackup = (rawText, fallbackSettings) => {
  const parsed = JSON.parse(rawText.trim());
  if (!Array.isArray(parsed.tasks) || !Array.isArray(parsed.history)) {
    throw new Error('Backup must contain "tasks" and "history" arrays.');
  }

  const tasks = parsed.tasks
    .filter(
      (t) => t && typeof t.title === "string" && t.title.trim().length > 0,
    )
    .map(sanitizeTask);

  const history = parsed.history
    .filter((h) => h && isValidDateKey(h.date))
    .map((h) => {
      const total = Math.max(0, Number(h.total) || 0);
      const completed = Math.max(0, Math.min(total, Number(h.completed) || 0));
      const percentage = Math.max(
        0,
        Math.min(100, Math.round(Number(h.percentage) || 0)),
      );
      return {
        date: h.date,
        completed,
        total,
        percentage,
        locked: Boolean(h.locked),
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-MAX_HISTORY_DAYS);

  const settings =
    parsed.settings && typeof parsed.settings === "object"
      ? {
          reminderEnabled: Boolean(parsed.settings.reminderEnabled),
          reminderHour: Math.max(
            0,
            Math.min(23, Number(parsed.settings.reminderHour) || 21),
          ),
          reminderMinute: Math.max(
            0,
            Math.min(59, Number(parsed.settings.reminderMinute) || 30),
          ),
          seasonalEffects:
            parsed.settings.seasonalEffects === undefined
              ? true
              : Boolean(parsed.settings.seasonalEffects),
        }
      : fallbackSettings;

  return { tasks, history, settings };
};

export const MAX_HISTORY_DAYS = 365;
export const STREAK_THRESHOLD = 80;

// Always build YYYY-MM-DD in local time (avoid Date(str) UTC shifts)
export const toDateKey = (dateObj) => {
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, "0");
  const day = String(dateObj.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export const getTodayKey = () => toDateKey(new Date());

export const parseDateKey = (dateStr) => {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d);
};

export const isValidDateKey = (str) => {
  if (typeof str !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const parsed = parseDateKey(str);
  return !Number.isNaN(parsed.getTime()) && toDateKey(parsed) === str;
};

export const addDays = (dateStr, days) => {
  const dt = parseDateKey(dateStr);
  dt.setDate(dt.getDate() + days);
  return toDateKey(dt);
};

export const formatShortDate = (dateStr) => {
  const parts = dateStr.split("-");
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}`;
};

const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export const formatShortWeekday = (dateStr) => {
  if (!isValidDateKey(dateStr)) return dateStr;
  return SHORT_DAYS[parseDateKey(dateStr).getDay()];
};

export const formatReadableDate = (dateStr) => {
  if (!isValidDateKey(dateStr)) return dateStr;
  const dt = parseDateKey(dateStr);
  return `${dt.getDate()} ${SHORT_MONTHS[dt.getMonth()]} · ${SHORT_DAYS[dt.getDay()]}`;
};


export const formatTime = (hour, minute) => {
  const h = String(hour).padStart(2, "0");
  const m = String(minute).padStart(2, "0");
  return `${h}:${m}`;
};

// Normalize either a local history array or a Firestore heatmap map into Map<dateKey, entry>
export const normalizeHistoryMap = (historyOrMap) => {
  const map = new Map();
  if (!historyOrMap) return map;

  if (Array.isArray(historyOrMap)) {
    for (const item of historyOrMap) {
      if (item && isValidDateKey(item.date)) {
        map.set(item.date, {
          date: item.date,
          completed: Number(item.completed) || 0,
          total: Number(item.total) || 0,
          percentage:
            typeof item.percentage === "number"
              ? item.percentage
              : Number(item.pct) || 0,
          locked: Boolean(item.locked),
        });
      }
    }
    return map;
  }

  if (typeof historyOrMap === "object") {
    for (const [date, val] of Object.entries(historyOrMap)) {
      if (!isValidDateKey(date) || !val || typeof val !== "object") continue;
      map.set(date, {
        date,
        completed: typeof val.completed === "number" ? val.completed : null,
        total: typeof val.total === "number" ? val.total : null,
        percentage:
          typeof val.percentage === "number"
            ? val.percentage
            : Number(val.pct) || 0,
        locked: Boolean(val.locked),
      });
    }
  }

  return map;
};

/**
 * Commits lastDate's real snapshot and backfills every skipped calendar day
 * between lastDate and today as 0% so averages and streaks stay honest.
 */
export const backfillHistory = (
  currentHistory,
  lastDate,
  todayKey,
  lastDaySnapshot,
) => {
  if (
    !isValidDateKey(lastDate) ||
    !isValidDateKey(todayKey) ||
    lastDate >= todayKey
  ) {
    return currentHistory;
  }

  const map = normalizeHistoryMap(currentHistory);

  map.set(lastDate, {
    date: lastDate,
    completed: lastDaySnapshot.completed,
    total: lastDaySnapshot.total,
    percentage: lastDaySnapshot.percentage,
    locked: Boolean(lastDaySnapshot.locked),
  });

  let cursor = addDays(lastDate, 1);
  let guard = 0;
  while (cursor < todayKey && guard < MAX_HISTORY_DAYS) {
    if (!map.has(cursor)) {
      map.set(cursor, {
        date: cursor,
        completed: 0,
        total: lastDaySnapshot.total,
        percentage: 0,
        locked: false,
      });
    }
    cursor = addDays(cursor, 1);
    guard += 1;
  }

  return Array.from(map.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-MAX_HISTORY_DAYS);
};

/**
 * Compact map for Firestore public profile docs (keeps 1-read profile lookups tiny).
 * Stores up to the last 91 days + today.
 */
export const buildPublicHeatmapObject = (history, todayEntry) => {
  const map = normalizeHistoryMap(history);
  if (todayEntry && isValidDateKey(todayEntry.date)) {
    map.set(todayEntry.date, todayEntry);
  }

  const sorted = Array.from(map.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-95);

  const out = {};
  for (const item of sorted) {
    out[item.date] = {
      pct: item.percentage,
      locked: Boolean(item.locked),
    };
  }
  return out;
};

/**
 * Strict calendar-day metrics:
 * - streak: consecutive days >= 80%
 * - lockedStreak: consecutive LOCKED days >= 80%
 * - avg7d: average over last 6 logged days + today
 * - integrityPct: % of locked days (past 30 days) finished >= 80%
 */
export const computeMetrics = (historyOrMap, todayEntry) => {
  const todayKey = todayEntry?.date || getTodayKey();
  const map = normalizeHistoryMap(historyOrMap);
  const todayPct = todayEntry?.percentage ?? 0;
  const todayLocked = Boolean(todayEntry?.locked);

  // 7-day average (only counts existing days up to 6 days back + today; skipped days are already 0%)
  const recentValues = [todayPct];
  for (let i = 1; i <= 6; i += 1) {
    const entry = map.get(addDays(todayKey, -i));
    if (entry) recentValues.push(entry.percentage);
  }
  const avg7d = Math.round(
    recentValues.reduce((sum, v) => sum + v, 0) / recentValues.length,
  );

  // Regular streak (>= 80%)
  let streak = todayPct >= STREAK_THRESHOLD ? 1 : 0;
  let cursor = addDays(todayKey, -1);
  let guard = 0;
  while (guard < MAX_HISTORY_DAYS) {
    const entry = map.get(cursor);
    if (entry && entry.percentage >= STREAK_THRESHOLD) {
      streak += 1;
      cursor = addDays(cursor, -1);
      guard += 1;
    } else {
      break;
    }
  }

  // Locked streak (locked && >= 80%)
  let lockedStreak = todayLocked && todayPct >= STREAK_THRESHOLD ? 1 : 0;
  cursor = addDays(todayKey, -1);
  guard = 0;
  while (guard < MAX_HISTORY_DAYS) {
    const entry = map.get(cursor);
    if (entry && entry.locked && entry.percentage >= STREAK_THRESHOLD) {
      lockedStreak += 1;
      cursor = addDays(cursor, -1);
      guard += 1;
    } else {
      break;
    }
  }

  // 30-day lock integrity
  let lockedCount30 = 0;
  let lockedPassed30 = 0;
  for (let i = 1; i <= 30; i += 1) {
    const entry = map.get(addDays(todayKey, -i));
    if (entry && entry.locked) {
      lockedCount30 += 1;
      if (entry.percentage >= STREAK_THRESHOLD) lockedPassed30 += 1;
    }
  }
  if (todayLocked && todayPct >= STREAK_THRESHOLD) {
    lockedCount30 += 1;
    lockedPassed30 += 1;
  }

  const integrityPct =
    lockedCount30 > 0
      ? Math.round((lockedPassed30 / lockedCount30) * 100)
      : null;

  return {
    avg7d,
    streak,
    lockedStreak,
    lockedCount30,
    integrityPct,
  };
};

/**
 * Builds a Mon-Sun 13-week (~90-day) heatmap matrix usable for both
 * the local user and any friend's public profile.
 */
export const buildHeatmapWeeks = (historyOrMap, todayEntry, numWeeks = 13) => {
  const todayKey = todayEntry?.date || getTodayKey();
  const map = normalizeHistoryMap(historyOrMap);

  const todayDate = parseDateKey(todayKey);
  const mondayOffset = (todayDate.getDay() + 6) % 7; // Mon = 0 .. Sun = 6
  const thisMonday = new Date(
    todayDate.getFullYear(),
    todayDate.getMonth(),
    todayDate.getDate() - mondayOffset,
  );
  const startMonday = new Date(
    thisMonday.getFullYear(),
    thisMonday.getMonth(),
    thisMonday.getDate() - (numWeeks - 1) * 7,
  );

  const weeks = [];
  for (let w = 0; w < numWeeks; w += 1) {
    const days = [];
    for (let d = 0; d < 7; d += 1) {
      const dt = new Date(
        startMonday.getFullYear(),
        startMonday.getMonth(),
        startMonday.getDate() + w * 7 + d,
      );
      const key = toDateKey(dt);
      const isFuture = key > todayKey;
      const isToday = key === todayKey;
      const entry = isToday
        ? todayEntry || map.get(key) || null
        : map.get(key) || null;
      days.push({ date: key, isFuture, isToday, entry });
    }
    weeks.push(days);
  }

  return weeks;
};

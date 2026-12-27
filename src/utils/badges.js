import { addDays, getTodayKey, normalizeHistoryMap } from "./dates";

/**
 * Pure client-computed status pills (zero Firestore writes).
 * Accepts either local state or a friend's public profile fields.
 *
 * Returns array of: { id, label, tone }
 */
export const computeStatusTags = ({
  historyOrMap,
  todayKey = getTodayKey(),
  todayPct = 0,
  todayLocked = false,
  streak = 0,
  lockedStreak = 0,
}) => {
  const tags = [];
  const map = normalizeHistoryMap(historyOrMap);

  // 1. Brutal accountability check: locked yesterday (or 2 days ago) and quit under 50%
  // Cleared early if user already locked in and hit >= 80% today.
  const redeemedToday = todayLocked && todayPct >= 80;
  if (!redeemedToday) {
    const yesterday = map.get(addDays(todayKey, -1));
    const twoDaysAgo = map.get(addDays(todayKey, -2));
    const flakedRecently =
      (yesterday && yesterday.locked && yesterday.percentage < 50) ||
      (twoDaysAgo && twoDaysAgo.locked && twoDaysAgo.percentage < 50);

    if (flakedRecently) {
      tags.push({
        id: "flaked",
        label: "Flaked",
        tone: "red",
      });
    }
  }

  // 2. Iron Month: 30+ consecutive days >= 80%
  if (streak >= 30) {
    tags.push({
      id: "iron_month",
      label: "Iron Month",
      tone: "purple",
    });
  }

  // 3. Locked In: 7+ consecutive LOCKED days >= 80%
  if (lockedStreak >= 7) {
    tags.push({
      id: "locked_in",
      label: "Locked In",
      tone: "orange",
    });
  }

  // 4. Today's execution proof
  if (todayPct === 100 && todayLocked) {
    tags.push({
      id: "clean_sweep",
      label: "100% Locked",
      tone: "green",
    });
  } else if (todayPct === 100) {
    tags.push({
      id: "hundred_day",
      label: "100% Day",
      tone: "green",
    });
  } else if (todayLocked) {
    tags.push({
      id: "committed",
      label: "Locked Today",
      tone: "blue",
    });
  }

  return tags;
};

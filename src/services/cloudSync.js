import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
  deleteUser,
  updateProfile,
} from "firebase/auth";
import {
  doc,
  getDoc,
  getDocs,
  collection,
  query,
  where,
  limit,
  writeBatch,
  updateDoc,
  serverTimestamp,
} from "firebase/firestore";
import { auth, db, isFirebaseConfigured } from "./firebase";
import {
  buildPublicHeatmapObject,
  computeMetrics,
  getTodayKey,
} from "../utils/dates";
import { DEFAULT_LOCK, DEFAULT_SETTINGS, DEFAULT_TASKS } from "./localStore";

// Prevents onAuthStateChanged from reading Firestore before signup batch commits
let pendingAuthSync = Promise.resolve();
export const waitForPendingAuthSync = () => pendingAuthSync;

export const normalizeUsername = (raw) =>
  String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/^@+/, "");

export const isValidUsername = (handle) => /^[a-z0-9_]{3,20}$/.test(handle);

export const normalizeSquadCode = (raw) =>
  String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

export const isValidSquadCode = (code) => /^[A-Z0-9]{4,12}$/.test(code);

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const generateSquadCode = () => {
  let out = "";
  for (let i = 0; i < 6; i += 1) {
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return out;
};

const assertConfigured = () => {
  if (!isFirebaseConfigured || !auth || !db) {
    throw new Error(
      "Firebase is not configured. Add EXPO_PUBLIC_FIREBASE_* keys to .env.",
    );
  }
};

export const checkUsernameAvailable = async (rawHandle) => {
  assertConfigured();
  const handle = normalizeUsername(rawHandle);
  if (!isValidUsername(handle)) return false;
  const snap = await getDoc(doc(db, "usernames", handle));
  return !snap.exists();
};

export const claimUsernameForExistingUser = async ({
  uid,
  username,
  displayName,
}) => {
  assertConfigured();
  const handle = normalizeUsername(username);
  if (!isValidUsername(handle)) {
    throw new Error(
      "Username must be 3-20 characters (lowercase letters, numbers, underscores).",
    );
  }

  const available = await checkUsernameAvailable(handle);
  if (!available) {
    throw new Error(`@${handle} is already taken.`);
  }

  const cleanName =
    String(displayName || handle)
      .trim()
      .slice(0, 32) || handle;

  if (auth.currentUser && auth.currentUser.uid === uid) {
    await updateProfile(auth.currentUser, { displayName: cleanName }).catch(
      () => {},
    );
  }

  const batch = writeBatch(db);
  batch.set(doc(db, "usernames", handle), {
    uid,
    createdAt: serverTimestamp(),
  });
  batch.set(
    doc(db, "users", uid),
    {
      uid,
      username: handle,
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
  await batch.commit();

  return { uid, username: handle, displayName: cleanName };
};

export const signUpWithUsername = async ({
  email,
  password,
  username,
  displayName,
}) => {
  assertConfigured();
  const handle = normalizeUsername(username);
  if (!isValidUsername(handle)) {
    throw new Error(
      "Username must be 3-20 characters (lowercase letters, numbers, underscores).",
    );
  }

  const available = await checkUsernameAvailable(handle);
  if (!available) {
    throw new Error(`@${handle} is already taken.`);
  }

  const cleanName =
    String(displayName || handle)
      .trim()
      .slice(0, 32) || handle;

  let releaseAuthSync;
  pendingAuthSync = new Promise((resolve) => {
    releaseAuthSync = resolve;
  });

  try {
    const cred = await createUserWithEmailAndPassword(
      auth,
      email.trim(),
      password,
    );
    const uid = cred.user.uid;
    const today = getTodayKey();

    await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});

    const publicProfile = {
      uid,
      username: handle,
      displayName: cleanName,
      squadCode: null,
      squadName: null,
      expoPushToken: null,
      todayDate: today,
      todayPct: 0,
      todayCompleted: 0,
      todayTotal: DEFAULT_TASKS.length,
      todayLocked: false,
      streak: 0,
      lockedStreak: 0,
      avg7d: 0,
      publicTasks: DEFAULT_TASKS.filter((t) => t.isPublic).map((t) => ({
        id: t.id,
        title: t.title,
        completed: t.completed,
      })),
      heatmap: {},
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const privateState = {
      tasks: DEFAULT_TASKS,
      history: [],
      lastDate: today,
      lockedDate: null,
      lockedTaskIds: [],
      pendingDeletes: [],
      settings: DEFAULT_SETTINGS,
      updatedAt: serverTimestamp(),
    };

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, "usernames", handle), {
        uid,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, "users", uid), publicProfile);
      batch.set(doc(db, "users", uid, "private", "state"), privateState);
      await batch.commit();
    } catch (err) {
      try {
        await deleteUser(cred.user);
      } catch {
        // Ignore cleanup failure
      }
      throw err;
    }

    return { uid, profile: publicProfile };
  } finally {
    releaseAuthSync();
  }
};

export const signInWithEmail = async ({ email, password }) => {
  assertConfigured();
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
};

export const sendPasswordReset = async (email) => {
  assertConfigured();
  await sendPasswordResetEmail(auth, email.trim());
};

export const signOutUser = async () => {
  if (!auth) return;
  await signOut(auth);
};

export const fetchMyCloudState = async (uid) => {
  assertConfigured();
  const [publicSnap, privateSnap] = await Promise.all([
    getDoc(doc(db, "users", uid)),
    getDoc(doc(db, "users", uid, "private", "state")),
  ]);

  return {
    profile: publicSnap.exists() ? { uid, ...publicSnap.data() } : null,
    privateState: privateSnap.exists() ? privateSnap.data() : null,
  };
};

export const syncStateToCloud = async ({
  uid,
  profile,
  tasks,
  history,
  lock = DEFAULT_LOCK,
  settings = DEFAULT_SETTINGS,
  expoPushToken,
}) => {
  if (!isFirebaseConfigured || !db || !uid) return;

  const todayKey = getTodayKey();
  const total = tasks.length;
  const completed = tasks.filter((t) => t.completed).length;
  const todayPct = total > 0 ? Math.round((completed / total) * 100) : 0;
  const todayLocked = lock.lockedDate === todayKey;

  const todayEntry = {
    date: todayKey,
    completed,
    total,
    percentage: todayPct,
    locked: todayLocked,
  };

  const metrics = computeMetrics(history, todayEntry);
  const heatmap = buildPublicHeatmapObject(history, todayEntry);
  const publicTasks = tasks
    .filter((t) => t.isPublic)
    .map((t) => ({
      id: t.id,
      title: t.title,
      completed: Boolean(t.completed),
    }));

  const publicPatch = {
    todayDate: todayKey,
    todayPct,
    todayCompleted: completed,
    todayTotal: total,
    todayLocked,
    streak: metrics.streak,
    lockedStreak: metrics.lockedStreak,
    avg7d: metrics.avg7d,
    publicTasks,
    heatmap,
    updatedAt: serverTimestamp(),
  };

  if (profile?.username) publicPatch.username = profile.username;
  if (profile?.displayName) publicPatch.displayName = profile.displayName;
  if (expoPushToken !== undefined) publicPatch.expoPushToken = expoPushToken;

  const privatePayload = {
    tasks,
    history: history.slice(-365),
    lastDate: todayKey,
    lockedDate: lock.lockedDate || null,
    lockedTaskIds: lock.lockedTaskIds || [],
    pendingDeletes: lock.pendingDeletes || [],
    settings,
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, "users", uid), publicPatch, { merge: true });
  batch.set(doc(db, "users", uid, "private", "state"), privatePayload, {
    merge: true,
  });
  await batch.commit();
};

export const createSquad = async ({ uid, username, name, customCode }) => {
  assertConfigured();
  const cleanName = String(name || "")
    .trim()
    .slice(0, 28);
  if (cleanName.length < 2) {
    throw new Error("Give your squad a name (at least 2 characters).");
  }

  const code = customCode
    ? normalizeSquadCode(customCode)
    : generateSquadCode();
  if (!isValidSquadCode(code)) {
    throw new Error(
      "Squad code must be 4-12 letters or numbers (e.g., NSUT27).",
    );
  }

  const squadRef = doc(db, "squads", code);
  const existing = await getDoc(squadRef);
  if (existing.exists()) {
    throw new Error(`Code ${code} is already taken. Pick another or join it.`);
  }

  const batch = writeBatch(db);
  batch.set(squadRef, {
    code,
    name: cleanName,
    createdBy: uid,
    createdByUsername: username || "",
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db, "users", uid), {
    squadCode: code,
    squadName: cleanName,
    updatedAt: serverTimestamp(),
  });
  await batch.commit();

  return { squadCode: code, squadName: cleanName };
};

export const joinSquadByCode = async ({ uid, rawCode }) => {
  assertConfigured();
  const code = normalizeSquadCode(rawCode);
  if (!isValidSquadCode(code)) {
    throw new Error("Enter a valid 4-12 character squad code.");
  }

  const squadSnap = await getDoc(doc(db, "squads", code));
  let squadName = code;

  if (squadSnap.exists()) {
    squadName = squadSnap.data().name || code;
  } else {
    const memberSnap = await getDocs(
      query(collection(db, "users"), where("squadCode", "==", code), limit(1)),
    );
    if (memberSnap.empty) {
      throw new Error(
        `No squad found with code "${code}". Check the code or create it.`,
      );
    }
  }

  await updateDoc(doc(db, "users", uid), {
    squadCode: code,
    squadName,
    updatedAt: serverTimestamp(),
  });

  return { squadCode: code, squadName };
};

export const leaveSquad = async (uid) => {
  assertConfigured();
  await updateDoc(doc(db, "users", uid), {
    squadCode: null,
    squadName: null,
    updatedAt: serverTimestamp(),
  });
  return { squadCode: null, squadName: null };
};

export const searchUserByUsername = async (rawHandle) => {
  assertConfigured();
  const handle = normalizeUsername(rawHandle);
  if (!isValidUsername(handle)) return null;

  const mapSnap = await getDoc(doc(db, "usernames", handle));
  if (!mapSnap.exists()) return null;

  const { uid } = mapSnap.data();
  const userSnap = await getDoc(doc(db, "users", uid));
  if (!userSnap.exists()) return null;

  return { uid, ...userSnap.data() };
};

export const fetchSquadMembers = async (rawCode) => {
  assertConfigured();
  const code = normalizeSquadCode(rawCode);
  if (!code) return [];

  const q = query(
    collection(db, "users"),
    where("squadCode", "==", code),
    limit(30),
  );
  const snap = await getDocs(q);
  const today = getTodayKey();

  const members = snap.docs.map((d) => {
    const data = d.data();
    const isSyncedToday = data.todayDate === today;
    return {
      uid: d.id,
      ...data,
      effectiveTodayPct: isSyncedToday ? data.todayPct || 0 : 0,
      effectiveTodayLocked: isSyncedToday ? Boolean(data.todayLocked) : false,
    };
  });

  return members.sort((a, b) => {
    if (b.effectiveTodayPct !== a.effectiveTodayPct) {
      return b.effectiveTodayPct - a.effectiveTodayPct;
    }
    if (b.effectiveTodayLocked !== a.effectiveTodayLocked) {
      return Number(b.effectiveTodayLocked) - Number(a.effectiveTodayLocked);
    }
    return (b.streak || 0) - (a.streak || 0);
  });
};

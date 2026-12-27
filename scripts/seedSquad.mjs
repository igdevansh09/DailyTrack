import { initializeApp } from "firebase/app";
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
} from "firebase/firestore";

const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
};

if (!firebaseConfig.apiKey || !firebaseConfig.projectId) {
  console.error(
    "Missing .env vars. Run with: node --env-file=.env scripts/seedSquad.mjs",
  );
  process.exit(1);
}

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app, "dailytrack");

const toKey = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return toKey(d);
};

const buildHeatmap = (totalDays, generator) => {
  const map = {};
  for (let i = totalDays; i >= 1; i -= 1) {
    map[daysAgo(i)] = generator(i);
  }
  return map;
};

const TODAY = daysAgo(0);

const DUMMY_FRIENDS = [
  {
    email: "ananya.test@dailytrack.dev",
    password: "Password123!",
    username: "ananya_dev",
    displayName: "Ananya Verma",
    squadCode: "NSUT27",
    todayPct: 100,
    todayCompleted: 4,
    todayTotal: 4,
    todayLocked: true,
    streak: 32,
    lockedStreak: 14,
    avg7d: 97,
    publicTasks: [
      { id: "a1", title: "LeetCode Daily + 2 DP mediums", completed: true },
      { id: "a2", title: "System Design chapter 4", completed: true },
      { id: "a3", title: "5km morning run", completed: true },
    ],
    heatmap: buildHeatmap(45, (ago) => ({
      pct: ago <= 31 ? (ago % 4 === 0 ? 80 : 100) : ago % 3 === 0 ? 60 : 80,
      locked: ago <= 15 || ago % 2 === 0,
    })),
  },
  {
    email: "rahul.test@dailytrack.dev",
    password: "Password123!",
    username: "rahul_cp",
    displayName: "Rahul Sharma",
    squadCode: "NSUT27",
    todayPct: 50,
    todayCompleted: 2,
    todayTotal: 4,
    todayLocked: true,
    streak: 9,
    lockedStreak: 9,
    avg7d: 81,
    publicTasks: [
      { id: "r1", title: "CP-31 sheet (3 problems)", completed: true },
      { id: "r2", title: "Finish backend PR review", completed: false },
    ],
    heatmap: buildHeatmap(35, (ago) => ({
      pct: ago <= 9 ? (ago % 2 === 0 ? 100 : 80) : ago % 4 === 0 ? 0 : 60,
      locked: ago <= 9,
    })),
  },
  {
    email: "kabir.test@dailytrack.dev",
    password: "Password123!",
    username: "kabir_flk",
    displayName: "Kabir Mehta",
    squadCode: "NSUT27",
    todayPct: 20,
    todayCompleted: 1,
    todayTotal: 5,
    todayLocked: false,
    streak: 0,
    lockedStreak: 0,
    avg7d: 34,
    publicTasks: [],
    heatmap: buildHeatmap(30, (ago) => {
      if (ago === 1) return { pct: 25, locked: true }; // Triggers "Flaked"
      if (ago === 2) return { pct: 40, locked: false };
      return { pct: ago % 3 === 0 ? 0 : 60, locked: false };
    }),
  },
];

async function seed() {
  for (const friend of DUMMY_FRIENDS) {
    let cred;
    try {
      cred = await createUserWithEmailAndPassword(
        auth,
        friend.email,
        friend.password,
      );
      console.log(`Created auth user: @${friend.username}`);
    } catch (err) {
      if (err.code === "auth/email-already-in-use") {
        cred = await signInWithEmailAndPassword(
          auth,
          friend.email,
          friend.password,
        );
        console.log(`Signed in existing user: @${friend.username}`);
      } else {
        throw err;
      }
    }

    const uid = cred.user.uid;
    const handleRef = doc(db, "usernames", friend.username);
    const handleSnap = await getDoc(handleRef);
    if (!handleSnap.exists()) {
      await setDoc(handleRef, { uid, createdAt: serverTimestamp() });
    }

    const heatmapWithToday = {
      ...friend.heatmap,
      [TODAY]: { pct: friend.todayPct, locked: friend.todayLocked },
    };

    await setDoc(
      doc(db, "users", uid),
      {
        uid,
        username: friend.username,
        displayName: friend.displayName,
        squadCode: friend.squadCode,
        expoPushToken: null,
        todayDate: TODAY,
        todayPct: friend.todayPct,
        todayCompleted: friend.todayCompleted,
        todayTotal: friend.todayTotal,
        todayLocked: friend.todayLocked,
        streak: friend.streak,
        lockedStreak: friend.lockedStreak,
        avg7d: friend.avg7d,
        publicTasks: friend.publicTasks,
        heatmap: heatmapWithToday,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );

    await signOut(auth);
    console.log(
      `Seeded Firestore profile: @${friend.username} (squad ${friend.squadCode})`,
    );
  }

  console.log(
    "\nDone. Join squad code NSUT27 in the app to see all 3 friends.",
  );
  process.exit(0);
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});

import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  AppState,
  Platform,
  Alert,
  ActivityIndicator,
} from "react-native";
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import * as ExpoNavigationBar from "expo-navigation-bar";
import * as SystemUI from "expo-system-ui";
import { onAuthStateChanged } from "firebase/auth";

import { NOTION } from "./src/theme/notion";
import { backfillHistory, getTodayKey } from "./src/utils/dates";
import { fireHaptic } from "./src/utils/haptics";
import { auth, isFirebaseConfigured } from "./src/services/firebase";
import {
  DEFAULT_LOCK,
  DEFAULT_SETTINGS,
  DEFAULT_TASKS,
  loadAndRolloverLocalState,
  replaceAllLocalState,
  saveLockLocal,
  saveProfileLocal,
  saveSettingsLocal,
  saveTasksLocal,
  sanitizeTask,
} from "./src/services/localStore";
import {
  createSquad,
  fetchMyCloudState,
  joinSquadByCode,
  leaveSquad,
  signOutUser,
  syncStateToCloud,
} from "./src/services/cloudSync";
import {
  registerForExpoPushToken,
  requestNotificationPermissions,
  syncEveningReminder,
} from "./src/services/notifications";

import SeasonalOverlay from "./src/components/SeasonalOverlay";
import AuthScreen from "./src/screens/AuthScreen";
import TodayScreen from "./src/screens/TodayScreen";
import SquadScreen from "./src/screens/SquadScreen";

SystemUI.setBackgroundColorAsync(NOTION.bg).catch(() => {});

const NavBarComponent = ExpoNavigationBar.NavigationBar;

function DailyTrackRoot() {
  const insets = useSafeAreaInsets();

  const [authReady, setAuthReady] = useState(!isFirebaseConfigured);
  const [user, setUser] = useState(null);
  const [dataReady, setDataReady] = useState(false);
  const [activeTab, setActiveTab] = useState("today");

  const [tasks, setTasks] = useState([]);
  const [history, setHistory] = useState([]);
  const [lock, setLock] = useState(DEFAULT_LOCK);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [profile, setProfile] = useState(null);
  const [syncStatus, setSyncStatus] = useState("Synced");

  const pushTokenRef = useRef(undefined);
  const hydratedUidRef = useRef(null);
  const isRollingOverRef = useRef(false);

  useEffect(() => {
    if (
      Platform.OS === "android" &&
      !NavBarComponent &&
      typeof ExpoNavigationBar.setStyle === "function"
    ) {
      ExpoNavigationBar.setStyle("light");
    }
  }, []);

  const pushToCloud = useCallback(
    async ({
      uid = user?.uid,
      nextProfile = profile,
      nextTasks = tasks,
      nextHistory = history,
      nextLock = lock,
      nextSettings = settings,
      expoPushToken = pushTokenRef.current,
    }) => {
      if (!uid || !isFirebaseConfigured) return;
      setSyncStatus("Syncing...");
      try {
        await syncStateToCloud({
          uid,
          profile: nextProfile,
          tasks: nextTasks,
          history: nextHistory,
          lock: nextLock,
          settings: nextSettings,
          expoPushToken,
        });
        setSyncStatus("Synced");
      } catch (err) {
        console.warn("Cloud sync failed:", err?.message || err);
        setSyncStatus("Offline");
      }
    },
    [user?.uid, profile, tasks, history, lock, settings],
  );

  // Midnight rollover check when returning from background for the signed-in user
  const checkForegroundRollover = useCallback(async () => {
    const uid = user?.uid;
    if (!uid || !dataReady || isRollingOverRef.current) return;
    isRollingOverRef.current = true;
    try {
      const state = await loadAndRolloverLocalState(uid);
      if (state.didRollover) {
        setTasks(state.tasks);
        setHistory(state.history);
        setLock(state.lock);
        pushToCloud({
          uid,
          nextTasks: state.tasks,
          nextHistory: state.history,
          nextLock: state.lock,
        });
      }
    } finally {
      isRollingOverRef.current = false;
    }
  }, [user?.uid, dataReady, pushToCloud]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") checkForegroundRollover();
    });
    return () => sub.remove();
  }, [checkForegroundRollover]);

  // Strict per-UID hydration on auth state change
  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setAuthReady(true);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setAuthReady(true);

      if (!firebaseUser) {
        // Complete state wipe on logout so next user never sees stale data
        hydratedUidRef.current = null;
        pushTokenRef.current = undefined;
        setUser(null);
        setDataReady(false);
        setTasks([]);
        setHistory([]);
        setLock(DEFAULT_LOCK);
        setSettings(DEFAULT_SETTINGS);
        setProfile(null);
        setActiveTab("today");
        return;
      }

      setUser(firebaseUser);
      if (hydratedUidRef.current === firebaseUser.uid) return;
      hydratedUidRef.current = firebaseUser.uid;
      const uid = firebaseUser.uid;

      // Step 1: Load THIS user's local cache immediately (instant offline boot)
      const localState = await loadAndRolloverLocalState(uid);
      if (localState.hasLocalCache) {
        setTasks(localState.tasks);
        setHistory(localState.history);
        setLock(localState.lock);
        setSettings(localState.settings);
        if (localState.profile) setProfile(localState.profile);
        setDataReady(true);
      }

      // Step 2: Hydrate authoritative cloud state for THIS uid
      try {
        setSyncStatus("Syncing...");
        const [{ profile: cloudProfile, privateState }, token] =
          await Promise.all([
            fetchMyCloudState(uid),
            registerForExpoPushToken(),
          ]);

        if (token) pushTokenRef.current = token;

        if (cloudProfile) {
          setProfile(cloudProfile);
          await saveProfileLocal(uid, cloudProfile);
        }

        const today = getTodayKey();

        if (privateState && Array.isArray(privateState.tasks)) {
          let mergedTasks = privateState.tasks
            .map(sanitizeTask)
            .filter((t) => t.title.length > 0);
          let mergedHistory = Array.isArray(privateState.history)
            ? privateState.history
            : [];
          let mergedLock = {
            lockedDate: privateState.lockedDate || null,
            lockedTaskIds: Array.isArray(privateState.lockedTaskIds)
              ? privateState.lockedTaskIds
              : [],
            pendingDeletes: Array.isArray(privateState.pendingDeletes)
              ? privateState.pendingDeletes
              : [],
          };
          const mergedSettings = {
            ...DEFAULT_SETTINGS,
            ...(privateState.settings || {}),
          };

          if (privateState.lastDate && privateState.lastDate < today) {
            const total = mergedTasks.length;
            const completed = mergedTasks.filter((t) => t.completed).length;
            const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
            const wasLocked = mergedLock.lockedDate === privateState.lastDate;

            mergedHistory = backfillHistory(
              mergedHistory,
              privateState.lastDate,
              today,
              { completed, total, percentage: pct, locked: wasLocked },
            );

            const delSet = new Set(mergedLock.pendingDeletes);
            mergedTasks = mergedTasks
              .filter((t) => !delSet.has(t.id))
              .map((t) => ({ ...t, completed: false }));
            mergedLock = { ...DEFAULT_LOCK };
          }

          await replaceAllLocalState(uid, {
            tasks: mergedTasks,
            history: mergedHistory,
            lock: mergedLock,
            settings: mergedSettings,
          });

          setTasks(mergedTasks);
          setHistory(mergedHistory);
          setLock(mergedLock);
          setSettings(mergedSettings);

          await syncStateToCloud({
            uid,
            profile: cloudProfile,
            tasks: mergedTasks,
            history: mergedHistory,
            lock: mergedLock,
            settings: mergedSettings,
            expoPushToken: token || undefined,
          });
        } else {
          // Fresh account with no cloud privateState yet -> always start clean
          const freshTasks = DEFAULT_TASKS.map((t) => ({ ...t }));
          await replaceAllLocalState(uid, {
            tasks: freshTasks,
            history: [],
            lock: DEFAULT_LOCK,
            settings: DEFAULT_SETTINGS,
          });
          setTasks(freshTasks);
          setHistory([]);
          setLock(DEFAULT_LOCK);
          setSettings(DEFAULT_SETTINGS);

          await syncStateToCloud({
            uid,
            profile: cloudProfile,
            tasks: freshTasks,
            history: [],
            lock: DEFAULT_LOCK,
            settings: DEFAULT_SETTINGS,
            expoPushToken: token || undefined,
          });
        }

        setDataReady(true);
        setSyncStatus("Synced");
      } catch (err) {
        console.warn("Cloud hydration error:", err?.message || err);
        if (!localState.hasLocalCache) {
          setTasks(DEFAULT_TASKS);
          setHistory([]);
          setLock(DEFAULT_LOCK);
          setSettings(DEFAULT_SETTINGS);
        }
        setDataReady(true);
        setSyncStatus("Offline");
      }
    });

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!dataReady || !user) return;
    syncEveningReminder(settings, tasks);
  }, [dataReady, user, settings, tasks]);

  // Task Actions
  const handleAddTask = async (title) => {
    if (!user?.uid) return;
    fireHaptic("light");
    const updated = [
      ...tasks,
      { id: Date.now().toString(), title, completed: false, isPublic: false },
    ];
    setTasks(updated);
    await saveTasksLocal(user.uid, updated);
    pushToCloud({ nextTasks: updated });
  };

  const handleToggleTask = async (id) => {
    if (!user?.uid) return;
    const updated = tasks.map((t) =>
      t.id === id ? { ...t, completed: !t.completed } : t,
    );
    const allDoneNow = updated.length > 0 && updated.every((t) => t.completed);
    const wasAllDone = tasks.length > 0 && tasks.every((t) => t.completed);
    fireHaptic(allDoneNow && !wasAllDone ? "success" : "light");

    setTasks(updated);
    await saveTasksLocal(user.uid, updated);
    pushToCloud({ nextTasks: updated });
  };

  const handleTogglePublic = async (id) => {
    if (!user?.uid) return;
    fireHaptic("selection");
    const updated = tasks.map((t) =>
      t.id === id ? { ...t, isPublic: !t.isPublic } : t,
    );
    setTasks(updated);
    await saveTasksLocal(user.uid, updated);
    pushToCloud({ nextTasks: updated });
  };

  const handleEditTask = async (id, newTitle, isPublic) => {
    if (!user?.uid) return;
    const todayKey = getTodayKey();
    if (
      lock.lockedDate === todayKey &&
      (lock.lockedTaskIds || []).includes(id)
    ) {
      return;
    }
    const updated = tasks.map((t) =>
      t.id === id ? { ...t, title: newTitle, isPublic } : t,
    );
    setTasks(updated);
    await saveTasksLocal(user.uid, updated);
    pushToCloud({ nextTasks: updated });
  };

  const handleMoveTask = async (index, direction) => {
    if (!user?.uid) return;
    const target = index + direction;
    if (target < 0 || target >= tasks.length) return;
    fireHaptic("selection");
    const updated = [...tasks];
    const [moved] = updated.splice(index, 1);
    updated.splice(target, 0, moved);
    setTasks(updated);
    await saveTasksLocal(user.uid, updated);
    pushToCloud({ nextTasks: updated });
  };

  const handleDeleteOrQueueTask = (task) => {
    if (!user?.uid) return;
    const todayKey = getTodayKey();
    const isTaskLocked =
      lock.lockedDate === todayKey &&
      (lock.lockedTaskIds || []).includes(task.id);

    if (isTaskLocked) {
      fireHaptic("selection");
      const existing = new Set(lock.pendingDeletes || []);
      if (existing.has(task.id)) existing.delete(task.id);
      else existing.add(task.id);
      const nextLock = { ...lock, pendingDeletes: Array.from(existing) };
      setLock(nextLock);
      saveLockLocal(user.uid, nextLock);
      pushToCloud({ nextLock });
      return;
    }

    fireHaptic("medium");
    Alert.alert("Delete Task", `Remove "${task.title}"?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          const updated = tasks.filter((t) => t.id !== task.id);
          setTasks(updated);
          await saveTasksLocal(user.uid, updated);
          pushToCloud({ nextTasks: updated });
        },
      },
    ]);
  };

  const handleLockToday = async () => {
    if (!user?.uid) return;
    const todayKey = getTodayKey();
    const nextLock = {
      lockedDate: todayKey,
      lockedTaskIds: tasks.map((t) => t.id),
      pendingDeletes: [],
    };
    fireHaptic("success");
    setLock(nextLock);
    await saveLockLocal(user.uid, nextLock);
    pushToCloud({ nextLock });
  };

  // Preferences & Dev Backup Actions
  const handleToggleReminder = async (enabled) => {
    if (!user?.uid) return;
    fireHaptic("selection");
    if (enabled) {
      const granted = await requestNotificationPermissions();
      if (!granted) {
        Alert.alert(
          "Permission Required",
          "Enable notifications for DailyTrack in phone settings.",
        );
        return;
      }
    }
    const nextSettings = { ...settings, reminderEnabled: enabled };
    setSettings(nextSettings);
    await saveSettingsLocal(user.uid, nextSettings);
    pushToCloud({ nextSettings });
  };

  const handleStepReminderTime = async (deltaMinutes) => {
    if (!user?.uid) return;
    fireHaptic("selection");
    const totalMins =
      (settings.reminderHour * 60 +
        settings.reminderMinute +
        deltaMinutes +
        1440) %
      1440;
    const nextSettings = {
      ...settings,
      reminderHour: Math.floor(totalMins / 60),
      reminderMinute: totalMins % 60,
    };
    setSettings(nextSettings);
    await saveSettingsLocal(user.uid, nextSettings);
    pushToCloud({ nextSettings });
  };

  const handleToggleSeasonal = async (enabled) => {
    if (!user?.uid) return;
    fireHaptic("selection");
    const nextSettings = { ...settings, seasonalEffects: enabled };
    setSettings(nextSettings);
    await saveSettingsLocal(user.uid, nextSettings);
    pushToCloud({ nextSettings });
  };

  const handleRestoreBackup = async (validated) => {
    if (!user?.uid) return;
    const nextLock = { ...DEFAULT_LOCK };
    await replaceAllLocalState(user.uid, {
      tasks: validated.tasks,
      history: validated.history,
      lock: nextLock,
      settings: validated.settings,
    });
    setTasks(validated.tasks);
    setHistory(validated.history);
    setLock(nextLock);
    setSettings(validated.settings);
    fireHaptic("success");
    pushToCloud({
      nextTasks: validated.tasks,
      nextHistory: validated.history,
      nextLock,
      nextSettings: validated.settings,
    });
  };

  // Squad Actions
  const handleCreateSquad = async ({ name, customCode }) => {
    const res = await createSquad({
      uid: user.uid,
      username: profile?.username,
      name,
      customCode,
    });
    const updatedProfile = { ...(profile || {}), ...res };
    setProfile(updatedProfile);
    await saveProfileLocal(user.uid, updatedProfile);
    return res;
  };

  const handleJoinSquad = async (code) => {
    const res = await joinSquadByCode({ uid: user.uid, rawCode: code });
    const updatedProfile = { ...(profile || {}), ...res };
    setProfile(updatedProfile);
    await saveProfileLocal(user.uid, updatedProfile);
    return res;
  };

  const handleLeaveSquad = async () => {
    const res = await leaveSquad(user.uid);
    const updatedProfile = { ...(profile || {}), ...res };
    setProfile(updatedProfile);
    await saveProfileLocal(user.uid, updatedProfile);
  };

  const handleSignOut = async () => {
    await signOutUser();
  };

  // Boot / Auth Gate
  if (!authReady) {
    return (
      <View style={styles.splashCenter}>
        <StatusBar style="light" />
        <ActivityIndicator color={NOTION.blueText} />
      </View>
    );
  }

  if (!user) {
    return (
      <>
        <StatusBar style="light" />
        {NavBarComponent ? <NavBarComponent style="light" /> : null}
        <AuthScreen
          onAuthSuccess={(newProfile) => {
            if (newProfile) setProfile(newProfile);
          }}
        />
      </>
    );
  }

  if (!dataReady) {
    return (
      <View style={styles.splashCenter}>
        <StatusBar style="light" />
        <ActivityIndicator color={NOTION.blueText} />
        <Text style={styles.loadingText}>Loading your workspace...</Text>
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <StatusBar style="light" />
      {NavBarComponent ? <NavBarComponent style="light" /> : null}
      <SeasonalOverlay enabled={settings.seasonalEffects !== false} />

      <View style={styles.topBar}>
        <View style={styles.tabGroup}>
          <TouchableOpacity
            style={[
              styles.tabBtn,
              activeTab === "today" && styles.tabBtnActive,
            ]}
            onPress={() => {
              fireHaptic("selection");
              setActiveTab("today");
            }}
          >
            <Text
              style={[
                styles.tabText,
                activeTab === "today" && styles.tabTextActive,
              ]}
            >
              Today
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.tabBtn,
              activeTab === "squad" && styles.tabBtnActive,
            ]}
            onPress={() => {
              fireHaptic("selection");
              setActiveTab("squad");
            }}
          >
            <Text
              style={[
                styles.tabText,
                activeTab === "squad" && styles.tabTextActive,
              ]}
            >
              Squad
            </Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={styles.handlePill}
          onPress={() => {
            fireHaptic("selection");
            setActiveTab("squad");
          }}
        >
          <Text style={styles.handlePillText}>
            @{profile?.username || "account"}
          </Text>
        </TouchableOpacity>
      </View>

      {activeTab === "today" ? (
        <TodayScreen
          tasks={tasks}
          history={history}
          lock={lock}
          settings={settings}
          syncStatus={syncStatus}
          bottomInset={insets.bottom}
          onAddTask={handleAddTask}
          onToggleTask={handleToggleTask}
          onTogglePublic={handleTogglePublic}
          onEditTask={handleEditTask}
          onMoveTask={handleMoveTask}
          onDeleteOrQueueTask={handleDeleteOrQueueTask}
          onLockToday={handleLockToday}
          onToggleReminder={handleToggleReminder}
          onStepReminderTime={handleStepReminderTime}
          onToggleSeasonal={handleToggleSeasonal}
          onRestoreBackup={handleRestoreBackup}
        />
      ) : (
        <SquadScreen
          user={user}
          profile={profile}
          bottomInset={insets.bottom}
          onCreateSquad={handleCreateSquad}
          onJoinSquad={handleJoinSquad}
          onLeaveSquad={handleLeaveSquad}
          onSignOut={handleSignOut}
        />
      )}
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider style={{ flex: 1, backgroundColor: NOTION.bg }}>
      <DailyTrackRoot />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: NOTION.bg,
  },
  splashCenter: {
    flex: 1,
    backgroundColor: NOTION.bg,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  loadingText: {
    color: NOTION.textMuted,
    fontSize: 13,
  },
  topBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 6,
  },
  tabGroup: {
    flexDirection: "row",
    backgroundColor: NOTION.surface,
    borderRadius: 6,
    padding: 2,
    borderWidth: 1,
    borderColor: NOTION.border,
  },
  tabBtn: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 4,
  },
  tabBtnActive: {
    backgroundColor: NOTION.surfaceHover,
  },
  tabText: {
    color: NOTION.textSubtle,
    fontSize: 12,
    fontWeight: "600",
  },
  tabTextActive: {
    color: NOTION.text,
  },
  handlePill: {
    backgroundColor: NOTION.surface,
    borderWidth: 1,
    borderColor: NOTION.border,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 5,
  },
  handlePillText: {
    color: NOTION.textMuted,
    fontSize: 11,
    fontWeight: "500",
  },
});

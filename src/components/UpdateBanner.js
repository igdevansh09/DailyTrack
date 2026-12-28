import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  ActivityIndicator,
  Animated,
  AppState,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Updates from "expo-updates";
import { NOTION } from "../theme/notion";
import { fireHaptic } from "../utils/haptics";

const LAST_UPDATE_ID_KEY = "@dailytrack_last_update_id";
const CHECK_COOLDOWN_MS = 30000;
const AUTO_HIDE_APPLIED_MS = 4000;
const AUTO_HIDE_READY_MS = 8000;

export default function UpdateBanner({ topInset = 0 }) {
  // null | 'downloading' | 'ready' | 'applied'
  const [phase, setPhase] = useState(null);
  const [reloading, setReloading] = useState(false);

  const translateY = useRef(new Animated.Value(-96)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const hideTimerRef = useRef(null);
  const isCheckingRef = useRef(false);
  const lastCheckAtRef = useRef(0);
  const mountedRef = useRef(true);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const hideBanner = useCallback(() => {
    clearHideTimer();
    Animated.parallel([
      Animated.timing(translateY, {
        toValue: -96,
        duration: 220,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (finished && mountedRef.current) {
        setPhase(null);
      }
    });
  }, [clearHideTimer, opacity, translateY]);

  const showBanner = useCallback(
    (nextPhase, autoHideMs = 0) => {
      if (!mountedRef.current) return;
      clearHideTimer();
      setPhase(nextPhase);

      Animated.parallel([
        Animated.spring(translateY, {
          toValue: 0,
          friction: 9,
          tension: 70,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start();

      if (autoHideMs > 0) {
        hideTimerRef.current = setTimeout(() => {
          hideBanner();
        }, autoHideMs);
      }
    },
    [clearHideTimer, hideBanner, opacity, translateY],
  );

  const checkForOtaUpdate = useCallback(async () => {
    if (__DEV__ || !Updates.isEnabled) return;

    const now = Date.now();
    if (
      isCheckingRef.current ||
      now - lastCheckAtRef.current < CHECK_COOLDOWN_MS
    ) {
      return;
    }

    isCheckingRef.current = true;
    lastCheckAtRef.current = now;

    try {
      const check = await Updates.checkForUpdateAsync();
      if (!check.isAvailable || !mountedRef.current) return;

      showBanner("downloading");
      const fetched = await Updates.fetchUpdateAsync();

      if (fetched.isNew && mountedRef.current) {
        fireHaptic("success");
        showBanner("ready", AUTO_HIDE_READY_MS);
      } else {
        hideBanner();
      }
    } catch (err) {
      console.warn("OTA update check skipped:", err?.message || err);
      if (mountedRef.current) hideBanner();
    } finally {
      isCheckingRef.current = false;
    }
  }, [hideBanner, showBanner]);

  // 1. On boot: show a brief auto-dismissing confirmation if a new OTA bundle just loaded
  useEffect(() => {
    mountedRef.current = true;

    const handleBootCheck = async () => {
      if (__DEV__ || !Updates.isEnabled) return;

      try {
        const currentId = Updates.updateId;
        if (currentId) {
          const lastSeenId = await AsyncStorage.getItem(LAST_UPDATE_ID_KEY);
          if (lastSeenId !== currentId) {
            await AsyncStorage.setItem(LAST_UPDATE_ID_KEY, currentId);
            if (!Updates.isEmbeddedLaunch) {
              fireHaptic("light");
              showBanner("applied", AUTO_HIDE_APPLIED_MS);
            }
          }
        }
      } catch (err) {
        console.warn("OTA boot banner check failed:", err?.message || err);
      }

      // Then check if an even newer update is waiting on the channel
      await checkForOtaUpdate();
    };

    handleBootCheck();

    const sub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") {
        checkForOtaUpdate();
      }
    });

    return () => {
      mountedRef.current = false;
      clearHideTimer();
      sub.remove();
    };
  }, [checkForOtaUpdate, clearHideTimer, showBanner]);

  const handleRestart = async () => {
    if (reloading) return;
    setReloading(true);
    clearHideTimer();
    fireHaptic("medium");
    try {
      await Updates.reloadAsync();
    } catch (err) {
      console.warn("OTA reload failed:", err?.message || err);
      setReloading(false);
      hideBanner();
    }
  };

  if (!phase) return null;

  const isReady = phase === "ready";
  const isApplied = phase === "applied";

  return (
    <Animated.View
      style={[
        styles.wrapper,
        {
          top: topInset + 8,
          opacity,
          transform: [{ translateY }],
        },
      ]}
    >
      <View
        style={[
          styles.banner,
          isReady && styles.bannerReady,
          isApplied && styles.bannerApplied,
        ]}
      >
        <View style={styles.leftRow}>
          {phase === "downloading" ? (
            <ActivityIndicator size="small" color={NOTION.blueText} />
          ) : (
            <View
              style={[
                styles.statusDot,
                { backgroundColor: isApplied ? NOTION.green : NOTION.orange },
              ]}
            />
          )}

          <View style={styles.textWrap}>
            <Text style={styles.title} numberOfLines={1}>
              {phase === "downloading"
                ? "Downloading update..."
                : isReady
                  ? "New update ready"
                  : "Updated to latest version"}
            </Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {phase === "downloading"
                ? "Syncing latest changes in background"
                : isReady
                  ? "Restart to apply now, or auto-applies next launch"
                  : `Running ${Updates.channel || "preview"} build`}
            </Text>
          </View>
        </View>

        <View style={styles.rightRow}>
          {isReady && (
            <TouchableOpacity
              style={styles.restartBtn}
              disabled={reloading}
              onPress={handleRestart}
              activeOpacity={0.8}
            >
              {reloading ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.restartText}>Restart</Text>
              )}
            </TouchableOpacity>
          )}

          {phase !== "downloading" && (
            <TouchableOpacity
              onPress={hideBanner}
              hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
            >
              <Text style={styles.dismissText}>✕</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: "absolute",
    left: 16,
    right: 16,
    zIndex: 999,
    elevation: 12,
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#232830",
    borderWidth: 1,
    borderColor: "rgba(82, 156, 202, 0.45)",
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 10,
    gap: 10,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
  },
  bannerReady: {
    backgroundColor: "#27231D",
    borderColor: "rgba(255, 163, 68, 0.5)",
  },
  bannerApplied: {
    backgroundColor: "#1B2825",
    borderColor: "rgba(77, 171, 154, 0.5)",
  },
  leftRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  textWrap: {
    flex: 1,
  },
  title: {
    color: NOTION.text,
    fontSize: 13,
    fontWeight: "700",
  },
  subtitle: {
    color: NOTION.textMuted,
    fontSize: 11,
    marginTop: 1,
  },
  rightRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  restartBtn: {
    backgroundColor: NOTION.blue,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 5,
    minWidth: 62,
    alignItems: "center",
  },
  restartText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "700",
  },
  dismissText: {
    color: NOTION.textMuted,
    fontSize: 14,
  },
});

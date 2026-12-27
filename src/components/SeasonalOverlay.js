import React, { useEffect, useMemo, useRef, useState, memo } from "react";
import {
  Animated,
  AppState,
  Dimensions,
  Easing,
  StyleSheet,
  View,
} from "react-native";

const { width: W, height: H } = Dimensions.get("window");
const TOTAL_DISTANCE = H + 40;

const isWinterMonth = () => {
  const m = new Date().getMonth(); // 0=Jan, 1=Feb, 10=Nov, 11=Dec
  return m === 10 || m === 11 || m === 0 || m === 1;
};

const SnowFlake = memo(function SnowFlake({ config, resumeTick }) {
  const translateY = useRef(new Animated.Value(config.startY)).current;
  const animRef = useRef(null);
  const mountedRef = useRef(true);

  const translateX = useMemo(
    () =>
      translateY.interpolate({
        inputRange: [-20, H * 0.33, H * 0.66, H + 20],
        outputRange: [0, config.drift, -config.drift, 0],
      }),
    [translateY, config.drift],
  );

  useEffect(() => {
    mountedRef.current = true;

    const fallFrom = (fromY) => {
      if (!mountedRef.current) return;
      translateY.setValue(fromY);

      const remaining = Math.max(1, H + 20 - fromY);
      const duration = Math.max(
        600,
        Math.round((remaining / TOTAL_DISTANCE) * config.duration),
      );

      const anim = Animated.timing(translateY, {
        toValue: H + 20,
        duration,
        easing: Easing.linear,
        useNativeDriver: true,
      });

      animRef.current = anim;
      anim.start(({ finished }) => {
        if (finished && mountedRef.current) {
          fallFrom(-20);
        }
      });
    };

    fallFrom(config.startY);

    return () => {
      mountedRef.current = false;
      animRef.current?.stop();
    };
  }, [config.startY, config.duration, resumeTick, translateY]);

  return (
    <Animated.View
      style={[
        styles.flake,
        {
          left: config.x,
          width: config.size,
          height: config.size,
          borderRadius: config.size / 2,
          opacity: config.opacity,
          transform: [{ translateY }, { translateX }],
        },
      ]}
    />
  );
});

function SeasonalOverlay({ enabled = true }) {
  const active = enabled && isWinterMonth();
  const [resumeTick, setResumeTick] = useState(0);
  const appStateRef = useRef(AppState.currentState);

  useEffect(() => {
    if (!active) return undefined;
    const sub = AppState.addEventListener("change", (nextState) => {
      const wasBackgrounded =
        appStateRef.current === "background" ||
        appStateRef.current === "inactive";
      appStateRef.current = nextState;

      if (wasBackgrounded && nextState === "active") {
        setResumeTick((t) => t + 1);
      }
    });
    return () => sub.remove();
  }, [active]);

  const flakes = useMemo(
    () =>
      Array.from({ length: 20 }, (_, i) => ({
        id: i,
        x: ((i * 53 + 17) % 96) * (W / 100),
        startY: -20 + ((i * 37) % 100) * (TOTAL_DISTANCE / 100),
        size: 2.5 + (i % 3) * 1.4,
        opacity: 0.14 + (i % 4) * 0.05,
        duration: 7500 + (i % 5) * 1800,
        drift: (i % 2 === 0 ? 1 : -1) * (8 + (i % 4) * 4),
      })),
    [],
  );

  if (!active) return null;

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {flakes.map((f) => (
        <SnowFlake key={f.id} config={f} resumeTick={resumeTick} />
      ))}
    </View>
  );
}

export default memo(SeasonalOverlay);

const styles = StyleSheet.create({
  flake: {
    position: "absolute",
    top: 0,
    backgroundColor: "#E6F1FF",
  },
});

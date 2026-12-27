import React, { useState, useMemo, useRef, useEffect } from "react";
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Dimensions,
  PanResponder,
  Animated,
} from "react-native";
import { LineChart } from "react-native-gifted-charts";
import {
  NOTION,
  HEAT_COLORS,
  TONE_STYLES,
  getHeatColor,
} from "../theme/notion";
import {
  buildHeatmapWeeks,
  computeMetrics,
  formatReadableDate,
  formatShortDate,
  formatShortWeekday,
  getTodayKey,
  normalizeHistoryMap,
} from "../utils/dates";
import { computeStatusTags } from "../utils/badges";
import { fireHaptic } from "../utils/haptics";

const { width: SCREEN_WIDTH } = Dimensions.get("window");

const Y_AXIS_WIDTH = 34;
const INITIAL_SPACING = 12;
const END_SPACING = 12;
const HEATMAP_WEEKS = 13;
const HEATMAP_GAP = 3;
const DAY_LABEL_WIDTH = 16;

export default function AnalyticsCard({
  historyOrMap,
  todayEntry,
  defaultView = "7d",
  showStatusTags = true,
  compact = false,
}) {
  const [chartView, setChartView] = useState(defaultView);
  const [scrubIndex, setScrubIndex] = useState(null);
  const [selectedHeatCell, setSelectedHeatCell] = useState(null);
  const [innerWidth, setInnerWidth] = useState(
    Math.max(220, SCREEN_WIDTH - (compact ? 104 : 72)),
  );

  const fadeAnim = useRef(new Animated.Value(1)).current;
  const lastScrubIdxRef = useRef(null);
  const todayKey = todayEntry?.date || getTodayKey();

  // Smooth native-thread transition when switching 7D / 90D
  useEffect(() => {
    fadeAnim.setValue(0.35);
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 240,
      useNativeDriver: true,
    }).start();
  }, [chartView, fadeAnim]);

  const plotWidth = Math.max(160, innerWidth - Y_AXIS_WIDTH);
  const usablePlotWidth = Math.max(
    100,
    plotWidth - INITIAL_SPACING - END_SPACING,
  );
  const heatCellSize = Math.max(
    9,
    Math.floor(
      (innerWidth - DAY_LABEL_WIDTH - (HEATMAP_WEEKS - 1) * HEATMAP_GAP) /
        HEATMAP_WEEKS,
    ),
  );

  const { chartData, metrics, heatmapWeeks, statusTags } = useMemo(() => {
    const map = normalizeHistoryMap(historyOrMap);
    const pastEntries = Array.from(map.values())
      .filter((item) => item.date < todayKey)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-6);

    // 3-char weekday on X-axis prevents overlap on narrow screens; full date shows in tooltip
    const mappedPast = pastEntries.map((item) => ({
      value: item.percentage,
      label: formatShortWeekday(item.date),
      fullLabel: formatReadableDate(item.date),
      customLabel:
        typeof item.completed === "number" && typeof item.total === "number"
          ? `${item.completed}/${item.total}`
          : "",
      locked: Boolean(item.locked),
    }));

    const todayPct = todayEntry?.percentage ?? 0;
    const todayCustom =
      typeof todayEntry?.completed === "number" &&
      typeof todayEntry?.total === "number"
        ? `${todayEntry.completed}/${todayEntry.total}`
        : "";

    const combined = [
      ...mappedPast,
      {
        value: todayPct,
        label: "Now",
        fullLabel: `Today · ${formatShortDate(todayKey)}`,
        customLabel: todayCustom,
        locked: Boolean(todayEntry?.locked),
      },
    ];

    const finalChartData =
      combined.length === 1
        ? [
            {
              value: 0,
              label: "Start",
              fullLabel: "Start",
              customLabel: "",
              locked: false,
            },
            ...combined,
          ]
        : combined;

    const computedMetrics = computeMetrics(historyOrMap, todayEntry);
    const weeks = buildHeatmapWeeks(historyOrMap, todayEntry, HEATMAP_WEEKS);
    const tags = showStatusTags
      ? computeStatusTags({
          historyOrMap,
          todayKey,
          todayPct,
          todayLocked: Boolean(todayEntry?.locked),
          streak: computedMetrics.streak,
          lockedStreak: computedMetrics.lockedStreak,
        })
      : [];

    return {
      chartData: finalChartData,
      metrics: computedMetrics,
      heatmapWeeks: weeks,
      statusTags: tags,
    };
  }, [historyOrMap, todayEntry, todayKey, showStatusTags]);

  const pointSpacing =
    chartData.length > 1 ? usablePlotWidth / (chartData.length - 1) : 60;

  const panResponder = useMemo(() => {
    const updateScrubFromX = (x) => {
      const clampedIdx = Math.max(
        0,
        Math.min(
          chartData.length - 1,
          Math.round((x - INITIAL_SPACING) / pointSpacing),
        ),
      );
      if (lastScrubIdxRef.current !== clampedIdx) {
        lastScrubIdxRef.current = clampedIdx;
        fireHaptic("selection");
      }
      setScrubIndex(clampedIdx);
    };

    const resetScrub = () => {
      lastScrubIdxRef.current = null;
      setScrubIndex(null);
    };

    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (evt) => updateScrubFromX(evt.nativeEvent.locationX),
      onPanResponderMove: (evt) => updateScrubFromX(evt.nativeEvent.locationX),
      onPanResponderRelease: resetScrub,
      onPanResponderTerminate: resetScrub,
    });
  }, [chartData.length, pointSpacing]);

  const handleCardLayout = (evt) => {
    const measured = Math.floor(evt.nativeEvent.layout.width) - 32;
    if (measured > 160 && Math.abs(measured - innerWidth) > 2) {
      setInnerWidth(measured);
    }
  };

  const activePoint =
    scrubIndex !== null && chartData[scrubIndex] ? chartData[scrubIndex] : null;
  const scrubX =
    scrubIndex !== null ? INITIAL_SPACING + scrubIndex * pointSpacing : 0;
  const tooltipOnLeft = scrubX > plotWidth * 0.55;

  return (
    <View
      style={[styles.card, compact && styles.cardCompact]}
      onLayout={handleCardLayout}
    >
      <View style={styles.cardHeader}>
        <View style={styles.segmentedControl}>
          <TouchableOpacity
            style={[
              styles.segmentBtn,
              chartView === "7d" && styles.segmentBtnActive,
            ]}
            onPress={() => {
              fireHaptic("selection");
              setChartView("7d");
            }}
          >
            <Text
              style={[
                styles.segmentText,
                chartView === "7d" && styles.segmentTextActive,
              ]}
            >
              7D
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.segmentBtn,
              chartView === "90d" && styles.segmentBtnActive,
            ]}
            onPress={() => {
              fireHaptic("selection");
              setChartView("90d");
            }}
          >
            <Text
              style={[
                styles.segmentText,
                chartView === "90d" && styles.segmentTextActive,
              ]}
            >
              90D
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.statsRow}>
          <View style={[styles.statPill, { backgroundColor: NOTION.blueBg }]}>
            <Text style={[styles.statText, { color: NOTION.blueText }]}>
              Avg {metrics.avg7d}%
            </Text>
          </View>
          <View style={[styles.statPill, { backgroundColor: NOTION.orangeBg }]}>
            <Text style={[styles.statText, { color: NOTION.orange }]}>
              Streak {metrics.streak}d
            </Text>
          </View>
        </View>
      </View>

      {statusTags.length > 0 && (
        <View style={styles.tagsRow}>
          {statusTags.map((tag) => {
            const palette = TONE_STYLES[tag.tone] || TONE_STYLES.blue;
            return (
              <View
                key={tag.id}
                style={[styles.statusTag, { backgroundColor: palette.bg }]}
              >
                <Text style={[styles.statusTagText, { color: palette.text }]}>
                  {tag.label}
                </Text>
              </View>
            );
          })}
          {metrics.integrityPct !== null && (
            <View
              style={[
                styles.statusTag,
                { backgroundColor: NOTION.surfaceHover },
              ]}
            >
              <Text style={[styles.statusTagText, { color: NOTION.textMuted }]}>
                Integrity {metrics.integrityPct}%
              </Text>
            </View>
          )}
        </View>
      )}

      <Animated.View style={{ opacity: fadeAnim }}>
        {chartView === "7d" ? (
          <>
            <View style={[styles.chartWrapper, { width: innerWidth }]}>
              <LineChart
                areaChart
                curved
                disableScroll
                isAnimated={false}
                data={chartData}
                maxValue={100}
                noOfSections={4}
                stepValue={25}
                height={142}
                width={plotWidth}
                yAxisLabelWidth={Y_AXIS_WIDTH}
                yAxisLabelSuffix="%"
                spacing={pointSpacing}
                initialSpacing={INITIAL_SPACING}
                endSpacing={END_SPACING}
                color={NOTION.blueText}
                thickness={2.5}
                startFillColor="rgba(82, 156, 202, 0.28)"
                endFillColor="rgba(82, 156, 202, 0.01)"
                startOpacity={0.9}
                endOpacity={0.05}
                dataPointsColor={NOTION.orange}
                dataPointsRadius={4}
                rulesType="dashed"
                rulesColor="#2B2B2B"
                dashWidth={4}
                dashGap={4}
                xAxisColor={NOTION.border}
                yAxisColor="transparent"
                yAxisTextStyle={{ color: NOTION.textSubtle, fontSize: 9.5 }}
                xAxisLabelTextStyle={{
                  color: NOTION.textMuted,
                  fontSize: 9.5,
                  width: 32,
                  textAlign: "center",
                }}
                showReferenceLine1
                referenceLine1Position={80}
                referenceLine1Config={{
                  color: NOTION.green,
                  dashWidth: 4,
                  dashGap: 4,
                  thickness: 1.25,
                }}
              />

              {activePoint && (
                <View
                  pointerEvents="none"
                  style={[
                    styles.plotOverlay,
                    { left: Y_AXIS_WIDTH, width: plotWidth },
                  ]}
                >
                  <View style={[styles.scrubLine, { left: scrubX }]} />
                  <View
                    style={[
                      styles.tooltip,
                      tooltipOnLeft ? { left: 8 } : { right: 8 },
                    ]}
                  >
                    <Text style={styles.tooltipDate}>
                      {activePoint.fullLabel}
                      {activePoint.locked ? " · Locked" : ""}
                    </Text>
                    <Text style={styles.tooltipValue}>
                      {activePoint.value}%
                      {activePoint.customLabel
                        ? ` (${activePoint.customLabel})`
                        : ""}
                    </Text>
                  </View>
                </View>
              )}

              <View
                style={[
                  styles.plotOverlay,
                  { left: Y_AXIS_WIDTH, width: plotWidth },
                ]}
                {...panResponder.panHandlers}
              />
            </View>

            <View style={styles.legendRow}>
              <View style={styles.legendItem}>
                <View
                  style={[styles.legendDot, { backgroundColor: NOTION.green }]}
                />
                <Text style={styles.legendText}>80% target</Text>
              </View>
              <Text style={styles.legendHint}>
                {activePoint
                  ? `${activePoint.fullLabel} · ${activePoint.value}%`
                  : "Drag graph to inspect"}
              </Text>
            </View>
          </>
        ) : (
          <>
            <View style={styles.heatmapContainer}>
              <View style={styles.dayLabelsCol}>
                {["M", "", "W", "", "F", "", "S"].map((lbl, idx) => (
                  <View
                    key={idx}
                    style={[styles.dayLabelCell, { height: heatCellSize }]}
                  >
                    <Text style={styles.dayLabelText}>{lbl}</Text>
                  </View>
                ))}
              </View>

              <View style={styles.heatmapGrid}>
                {heatmapWeeks.map((week, wIdx) => (
                  <View key={wIdx} style={styles.heatmapCol}>
                    {week.map((cell) => {
                      if (cell.isFuture) {
                        return (
                          <View
                            key={cell.date}
                            style={{
                              width: heatCellSize,
                              height: heatCellSize,
                            }}
                          />
                        );
                      }
                      const isSelected = selectedHeatCell?.date === cell.date;
                      const isLockedDay = Boolean(cell.entry?.locked);
                      return (
                        <TouchableOpacity
                          key={cell.date}
                          activeOpacity={0.7}
                          onPress={() => {
                            fireHaptic("selection");
                            setSelectedHeatCell(cell);
                          }}
                          style={[
                            styles.heatCell,
                            {
                              width: heatCellSize,
                              height: heatCellSize,
                              backgroundColor: getHeatColor(cell.entry),
                            },
                            cell.isToday && styles.heatCellToday,
                            isSelected && styles.heatCellSelected,
                          ]}
                        >
                          {isLockedDay && <View style={styles.lockedDot} />}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ))}
              </View>
            </View>

            <View style={styles.legendRow}>
              <View style={styles.heatLegendScale}>
                <Text style={styles.legendText}>Less</Text>
                {[
                  HEAT_COLORS.empty,
                  HEAT_COLORS.low,
                  HEAT_COLORS.mid,
                  HEAT_COLORS.high,
                  HEAT_COLORS.full,
                ].map((color, idx) => (
                  <View
                    key={idx}
                    style={[styles.heatSwatch, { backgroundColor: color }]}
                  />
                ))}
                <Text style={styles.legendText}>More · Dot = Locked</Text>
              </View>
              <Text style={styles.legendHint}>
                {selectedHeatCell
                  ? selectedHeatCell.entry
                    ? `${formatReadableDate(selectedHeatCell.date)} · ${
                        selectedHeatCell.entry.percentage
                      }%`
                    : `${formatReadableDate(selectedHeatCell.date)} · No log`
                  : "Tap a square"}
              </Text>
            </View>
          </>
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: NOTION.surface,
    marginHorizontal: 20,
    marginBottom: 14,
    padding: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: NOTION.border,
    overflow: "hidden",
  },
  cardCompact: {
    marginHorizontal: 0,
    marginBottom: 12,
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  segmentedControl: {
    flexDirection: "row",
    backgroundColor: NOTION.bg,
    borderRadius: 6,
    padding: 2,
    borderWidth: 1,
    borderColor: NOTION.border,
  },
  segmentBtn: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 4,
  },
  segmentBtnActive: {
    backgroundColor: NOTION.surfaceHover,
  },
  segmentText: {
    fontSize: 11,
    fontWeight: "600",
    color: NOTION.textSubtle,
  },
  segmentTextActive: {
    color: NOTION.text,
  },
  statsRow: {
    flexDirection: "row",
    gap: 6,
  },
  statPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
  },
  statText: {
    fontSize: 11,
    fontWeight: "600",
  },
  tagsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 10,
  },
  statusTag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
  },
  statusTagText: {
    fontSize: 10,
    fontWeight: "600",
  },
  chartWrapper: {
    position: "relative",
  },
  plotOverlay: {
    position: "absolute",
    top: 0,
    bottom: 22,
  },
  scrubLine: {
    position: "absolute",
    top: 4,
    bottom: 0,
    width: 1.5,
    backgroundColor: NOTION.orange,
  },
  tooltip: {
    position: "absolute",
    top: 4,
    backgroundColor: NOTION.bg,
    borderColor: NOTION.border,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 9,
    paddingVertical: 5,
    alignItems: "center",
  },
  tooltipDate: {
    color: NOTION.textMuted,
    fontSize: 10,
  },
  tooltipValue: {
    color: NOTION.text,
    fontSize: 12,
    fontWeight: "600",
  },
  heatmapContainer: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingVertical: 4,
  },
  dayLabelsCol: {
    width: DAY_LABEL_WIDTH,
    gap: HEATMAP_GAP,
  },
  dayLabelCell: {
    justifyContent: "center",
  },
  dayLabelText: {
    fontSize: 9,
    color: NOTION.textSubtle,
  },
  heatmapGrid: {
    flexDirection: "row",
    gap: HEATMAP_GAP,
  },
  heatmapCol: {
    gap: HEATMAP_GAP,
  },
  heatCell: {
    borderRadius: 3,
    alignItems: "center",
    justifyContent: "center",
  },
  heatCellToday: {
    borderWidth: 1,
    borderColor: NOTION.blueText,
  },
  heatCellSelected: {
    borderWidth: 1.5,
    borderColor: NOTION.orange,
  },
  lockedDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: "rgba(255, 255, 255, 0.78)",
  },
  heatLegendScale: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  heatSwatch: {
    width: 8,
    height: 8,
    borderRadius: 2,
  },
  legendRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 10,
    gap: 8,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
  },
  legendDot: {
    width: 8,
    height: 2,
    borderRadius: 1,
    marginRight: 6,
  },
  legendText: {
    color: NOTION.textMuted,
    fontSize: 10,
  },
  legendHint: {
    color: NOTION.textSubtle,
    fontSize: 10,
    flexShrink: 1,
    textAlign: "right",
  },
});

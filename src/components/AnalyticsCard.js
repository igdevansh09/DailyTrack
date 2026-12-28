import React, { useState, useMemo, useRef, useEffect } from "react";
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Pressable,
  ScrollView,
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
  getTodayKey,
  normalizeHistoryMap,
} from "../utils/dates";
import { computeStatusTags } from "../utils/badges";
import { fireHaptic } from "../utils/haptics";

const { width: SCREEN_WIDTH } = Dimensions.get("window");

const Y_AXIS_WIDTH = 34;
const CHART_HEIGHT = 142;
const INITIAL_SPACING = 22;
const END_SPACING = 22;
const MIN_POINT_SPACING = 44; // Guaranteed gap for 5-char dates (27/12) on small phones
const PAGE_SIZE = 90; // Keeps SVG width well under Android GPU texture limits

const HEATMAP_WEEKS = 13;
const HEATMAP_GAP = 3;
const DAY_LABEL_WIDTH = 16;

const normalizeView = (view) =>
  view === "90d" || view === "grid" ? "grid" : "trend";

export default function AnalyticsCard({
  historyOrMap,
  todayEntry,
  defaultView = "trend",
  showStatusTags = true,
  compact = false,
}) {
  const [chartView, setChartView] = useState(() => normalizeView(defaultView));
  const [dragMode, setDragMode] = useState("pan"); // 'pan' | 'scrub'
  const [pageOffset, setPageOffset] = useState(0); // 0 = latest 90d, 1 = previous 90d...
  const [scrubIndex, setScrubIndex] = useState(null);
  const [selectedHeatCell, setSelectedHeatCell] = useState(null);
  const [innerWidth, setInnerWidth] = useState(
    Math.max(220, SCREEN_WIDTH - (compact ? 104 : 72)),
  );

  const fadeAnim = useRef(new Animated.Value(1)).current;
  const scrollRef = useRef(null);
  const scrollXRef = useRef(0);
  const hasAutoScrolledRef = useRef(false);
  const lastScrubIdxRef = useRef(null);

  const todayKey = todayEntry?.date || getTodayKey();

  useEffect(() => {
    fadeAnim.setValue(0.35);
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 220,
      useNativeDriver: true,
    }).start();
  }, [chartView, pageOffset, fadeAnim]);

  const plotViewportWidth = Math.max(160, innerWidth - Y_AXIS_WIDTH);
  const heatCellSize = Math.max(
    9,
    Math.floor(
      (innerWidth - DAY_LABEL_WIDTH - (HEATMAP_WEEKS - 1) * HEATMAP_GAP) /
        HEATMAP_WEEKS,
    ),
  );

  const {
    allChartData,
    visibleChartData,
    totalPages,
    metrics,
    heatmapWeeks,
    statusTags,
  } = useMemo(() => {
    const map = normalizeHistoryMap(historyOrMap);
    const pastEntries = Array.from(map.values())
      .filter((item) => item.date < todayKey)
      .sort((a, b) => a.date.localeCompare(b.date));

    const mappedPast = pastEntries.map((item) => ({
      value: item.percentage,
      label: formatShortDate(item.date),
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

    const fullSeries =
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

    const pages = Math.max(1, Math.ceil(fullSeries.length / PAGE_SIZE));
    const safePage = Math.min(pageOffset, pages - 1);
    const endIdx = fullSeries.length - safePage * PAGE_SIZE;
    const startIdx = Math.max(0, endIdx - PAGE_SIZE);
    const slice = fullSeries.slice(startIdx, endIdx);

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
      allChartData: fullSeries,
      visibleChartData: slice,
      totalPages: pages,
      metrics: computedMetrics,
      heatmapWeeks: weeks,
      statusTags: tags,
    };
  }, [historyOrMap, todayEntry, todayKey, pageOffset, showStatusTags]);

  const count = visibleChartData.length;
  const minNeededWidth =
    INITIAL_SPACING + Math.max(1, count - 1) * MIN_POINT_SPACING + END_SPACING;
  const isScrollable = minNeededWidth > plotViewportWidth + 2;

  const pointSpacing = isScrollable
    ? MIN_POINT_SPACING
    : count > 1
      ? (plotViewportWidth - INITIAL_SPACING - END_SPACING) / (count - 1)
      : 60;

  const chartContentWidth = isScrollable ? minNeededWidth : plotViewportWidth;
  const isScrubActive = !isScrollable || dragMode === "scrub";

  // Reset auto-scroll anchor whenever switching back to Trend or changing pages
  useEffect(() => {
    hasAutoScrolledRef.current = false;
    setScrubIndex(null);
  }, [chartView, pageOffset]);

  const panResponder = useMemo(() => {
    const updateScrubFromViewportX = (viewportX) => {
      const contentX = viewportX + (isScrollable ? scrollXRef.current : 0);
      const clampedIdx = Math.max(
        0,
        Math.min(
          count - 1,
          Math.round((contentX - INITIAL_SPACING) / pointSpacing),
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
      onPanResponderGrant: (evt) =>
        updateScrubFromViewportX(evt.nativeEvent.locationX),
      onPanResponderMove: (evt) =>
        updateScrubFromViewportX(evt.nativeEvent.locationX),
      onPanResponderRelease: resetScrub,
      onPanResponderTerminate: resetScrub,
    });
  }, [count, pointSpacing, isScrollable]);

  const handleCardLayout = (evt) => {
    const measured = Math.floor(evt.nativeEvent.layout.width) - 32;
    if (measured > 160 && Math.abs(measured - innerWidth) > 2) {
      setInnerWidth(measured);
    }
  };

  const handleContentSizeChange = (contentW) => {
    if (isScrollable && !hasAutoScrolledRef.current) {
      hasAutoScrolledRef.current = true;
      const maxScroll = Math.max(0, contentW - plotViewportWidth);
      scrollXRef.current = maxScroll;
      scrollRef.current?.scrollTo({ x: maxScroll, animated: false });
    }
  };

  const handleTapPoint = (evt) => {
    const contentX = evt.nativeEvent.locationX;
    const idx = Math.max(
      0,
      Math.min(
        count - 1,
        Math.round((contentX - INITIAL_SPACING) / pointSpacing),
      ),
    );
    fireHaptic("selection");
    setScrubIndex((prev) => (prev === idx ? null : idx));
  };

  const activePoint =
    scrubIndex !== null && visibleChartData[scrubIndex]
      ? visibleChartData[scrubIndex]
      : null;
  const scrubContentX =
    scrubIndex !== null ? INITIAL_SPACING + scrubIndex * pointSpacing : 0;
  const scrubViewportX =
    scrubContentX - (isScrollable ? scrollXRef.current : 0);
  const tooltipOnLeft = scrubViewportX > plotViewportWidth * 0.55;

  return (
    <View
      style={[styles.card, compact && styles.cardCompact]}
      onLayout={handleCardLayout}
    >
      {/* Header Row: Graph / Grid Toggle + Pan/Scrub Toggle + Stats */}
      <View style={styles.cardHeader}>
        <View style={styles.leftControls}>
          <View style={styles.segmentedControl}>
            <TouchableOpacity
              style={[
                styles.segmentBtn,
                chartView === "trend" && styles.segmentBtnActive,
              ]}
              onPress={() => {
                fireHaptic("selection");
                setChartView("trend");
              }}
            >
              <Text
                style={[
                  styles.segmentText,
                  chartView === "trend" && styles.segmentTextActive,
                ]}
              >
                Graph
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.segmentBtn,
                chartView === "grid" && styles.segmentBtnActive,
              ]}
              onPress={() => {
                fireHaptic("selection");
                setChartView("grid");
              }}
            >
              <Text
                style={[
                  styles.segmentText,
                  chartView === "grid" && styles.segmentTextActive,
                ]}
              >
                Grid
              </Text>
            </TouchableOpacity>
          </View>

          {chartView === "trend" && isScrollable && (
            <TouchableOpacity
              style={[
                styles.modePill,
                dragMode === "scrub" && styles.modePillActive,
              ]}
              onPress={() => {
                fireHaptic("selection");
                setScrubIndex(null);
                setDragMode((prev) => (prev === "pan" ? "scrub" : "pan"));
              }}
            >
              <Text
                style={[
                  styles.modePillText,
                  dragMode === "scrub" && styles.modePillTextActive,
                ]}
              >
                {dragMode === "scrub" ? "Scrub" : "Pan"}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.statsRow}>
          <View style={[styles.statPill, { backgroundColor: NOTION.blueBg }]}>
            <Text style={[styles.statText, { color: NOTION.blueText }]}>
              Avg {metrics.avg7d}%
            </Text>
          </View>
          <View style={[styles.statPill, { backgroundColor: NOTION.orangeBg }]}>
            <Text style={[styles.statText, { color: NOTION.orange }]}>
              {metrics.streak}d
            </Text>
          </View>
        </View>
      </View>

      {/* Client-Computed Status Tags */}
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
        {chartView === "trend" ? (
          <>
            <View style={[styles.chartRow, { width: innerWidth }]}>
              {/* Sticky Y-Axis (never scrolls off-screen) */}
              <View style={styles.stickyYAxis}>
                {["100%", "75%", "50%", "25%", "0%"].map((lbl) => (
                  <Text key={lbl} style={styles.yAxisLabel}>
                    {lbl}
                  </Text>
                ))}
              </View>

              {/* Scrollable Plot Viewport */}
              <View style={[styles.plotViewport, { width: plotViewportWidth }]}>
                <ScrollView
                  ref={scrollRef}
                  horizontal
                  scrollEnabled={isScrollable && dragMode === "pan"}
                  showsHorizontalScrollIndicator={false}
                  bounces={false}
                  scrollEventThrottle={16}
                  onContentSizeChange={handleContentSizeChange}
                  onScrollBeginDrag={() => {
                    if (scrubIndex !== null) setScrubIndex(null);
                  }}
                  onScroll={(e) => {
                    scrollXRef.current = e.nativeEvent.contentOffset.x;
                  }}
                >
                  <View
                    style={{ width: chartContentWidth, position: "relative" }}
                  >
                    <LineChart
                      areaChart
                      curved
                      disableScroll
                      isAnimated={false}
                      hideYAxisText
                      yAxisThickness={0}
                      yAxisLabelWidth={0}
                      data={visibleChartData}
                      maxValue={100}
                      noOfSections={4}
                      stepValue={25}
                      height={CHART_HEIGHT}
                      width={chartContentWidth}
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
                      dataPointsRadius={3.8}
                      rulesType="dashed"
                      rulesColor="#2B2B2B"
                      dashWidth={4}
                      dashGap={4}
                      xAxisColor={NOTION.border}
                      xAxisLabelTextStyle={{
                        color: NOTION.textMuted,
                        fontSize: 9.5,
                        width: 38,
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

                    {/* Vertical Indicator Line Glued to Exact Data Point */}
                    {activePoint && (
                      <View
                        pointerEvents="none"
                        style={[styles.scrubLine, { left: scrubContentX }]}
                      />
                    )}

                    {/* Tap-to-Inspect Surface in Pan Mode (yields cleanly to ScrollView drags) */}
                    {!isScrubActive && (
                      <Pressable
                        style={styles.contentTapOverlay}
                        onPress={handleTapPoint}
                      />
                    )}
                  </View>
                </ScrollView>

                {/* Continuous Scrub Surface in Scrub Mode (or when <= 6 days) */}
                {isScrubActive && (
                  <View
                    style={styles.viewportScrubOverlay}
                    {...panResponder.panHandlers}
                  />
                )}

                {/* Floating Tooltip Pinned Inside Visible Viewport */}
                {activePoint && (
                  <View
                    pointerEvents="none"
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
                )}
              </View>
            </View>

            {/* Footer Legend + Optional Pager for >90 Days History */}
            <View style={styles.legendRow}>
              <View style={styles.legendItem}>
                <View
                  style={[styles.legendDot, { backgroundColor: NOTION.green }]}
                />
                <Text style={styles.legendText}>
                  80% · {allChartData.length}d
                </Text>
              </View>

              {totalPages > 1 ? (
                <View style={styles.pagerRow}>
                  <TouchableOpacity
                    disabled={pageOffset >= totalPages - 1}
                    onPress={() => {
                      fireHaptic("selection");
                      setPageOffset((p) => Math.min(totalPages - 1, p + 1));
                    }}
                  >
                    <Text
                      style={[
                        styles.pagerText,
                        pageOffset >= totalPages - 1 && styles.pagerDisabled,
                      ]}
                    >
                      ← Older
                    </Text>
                  </TouchableOpacity>
                  <Text style={styles.legendHint}>
                    {pageOffset === 0
                      ? "Latest"
                      : `-${pageOffset * PAGE_SIZE}d`}
                  </Text>
                  <TouchableOpacity
                    disabled={pageOffset === 0}
                    onPress={() => {
                      fireHaptic("selection");
                      setPageOffset((p) => Math.max(0, p - 1));
                    }}
                  >
                    <Text
                      style={[
                        styles.pagerText,
                        pageOffset === 0 && styles.pagerDisabled,
                      ]}
                    >
                      Newer →
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <Text style={styles.legendHint}>
                  {activePoint
                    ? `${activePoint.fullLabel} · ${activePoint.value}%`
                    : isScrollable
                      ? dragMode === "pan"
                        ? "Drag to scroll · Tap point"
                        : "Drag to scrub · Tap Scrub to scroll"
                      : "Drag graph to inspect"}
                </Text>
              )}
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
    gap: 6,
  },
  leftControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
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
    paddingHorizontal: 9,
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
  modePill: {
    backgroundColor: NOTION.bg,
    borderWidth: 1,
    borderColor: NOTION.border,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 5,
  },
  modePillActive: {
    backgroundColor: NOTION.orangeBg,
    borderColor: "rgba(255, 163, 68, 0.4)",
  },
  modePillText: {
    fontSize: 10.5,
    fontWeight: "600",
    color: NOTION.textMuted,
  },
  modePillTextActive: {
    color: NOTION.orange,
  },
  statsRow: {
    flexDirection: "row",
    gap: 5,
  },
  statPill: {
    paddingHorizontal: 7,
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
  chartRow: {
    flexDirection: "row",
    alignItems: "flex-start",
  },
  stickyYAxis: {
    width: Y_AXIS_WIDTH,
    height: CHART_HEIGHT,
    marginTop: 10,
    justifyContent: "space-between",
    alignItems: "flex-end",
    paddingRight: 6,
  },
  yAxisLabel: {
    color: NOTION.textSubtle,
    fontSize: 9.5,
    lineHeight: 11,
  },
  plotViewport: {
    position: "relative",
    overflow: "hidden",
  },
  contentTapOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 20,
  },
  viewportScrubOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 20,
  },
  scrubLine: {
    position: "absolute",
    top: 6,
    bottom: 22,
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
  pagerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  pagerText: {
    color: NOTION.blueText,
    fontSize: 10.5,
    fontWeight: "600",
  },
  pagerDisabled: {
    color: NOTION.textSubtle,
    opacity: 0.45,
  },
});

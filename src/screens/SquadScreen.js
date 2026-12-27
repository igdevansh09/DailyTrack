import React, { useState, useEffect, useCallback } from "react";
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  FlatList,
  RefreshControl,
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  Share,
} from "react-native";
import { NOTION, TONE_STYLES } from "../theme/notion";
import { computeMetrics, getTodayKey } from "../utils/dates";
import { computeStatusTags } from "../utils/badges";
import { fireHaptic } from "../utils/haptics";
import {
  fetchSquadMembers,
  searchUserByUsername,
  normalizeUsername,
} from "../services/cloudSync";
import { hasNudgedToday, sendFriendNudge } from "../services/notifications";
import AnalyticsCard from "../components/AnalyticsCard";
import { SquadModal } from "../components/Modals";

const getInitials = (name, username) => {
  const src = String(name || username || "?").trim();
  const parts = src.split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return src.slice(0, 2).toUpperCase();
};

const buildFriendTodayEntry = (friend) => {
  const todayKey = getTodayKey();
  const isSyncedToday = friend?.todayDate === todayKey;
  return {
    date: todayKey,
    completed: isSyncedToday ? Number(friend.todayCompleted) || 0 : 0,
    total: isSyncedToday ? Number(friend.todayTotal) || 0 : 0,
    percentage: isSyncedToday ? Number(friend.todayPct) || 0 : 0,
    locked: isSyncedToday ? Boolean(friend.todayLocked) : false,
  };
};

export default function SquadScreen({
  user,
  profile,
  bottomInset,
  onCreateSquad,
  onJoinSquad,
  onLeaveSquad,
  onSignOut,
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [members, setMembers] = useState([]);
  const [loadingSquad, setLoadingSquad] = useState(false);
  const [nudgedMap, setNudgedMap] = useState({});
  const [nudgingUid, setNudgingUid] = useState(null);
  const [squadModalVisible, setSquadModalVisible] = useState(false);
  const [selectedFriend, setSelectedFriend] = useState(null);

  const loadSquad = useCallback(async () => {
    if (!user || !profile?.squadCode) {
      setMembers([]);
      return;
    }
    setLoadingSquad(true);
    try {
      const list = await fetchSquadMembers(profile.squadCode);
      setMembers(list);

      const nudgeChecks = await Promise.all(
        list.map(async (m) => [m.uid, await hasNudgedToday(m.uid)]),
      );
      setNudgedMap(Object.fromEntries(nudgeChecks));
    } catch (err) {
      console.warn("Failed to load squad:", err?.message || err);
    } finally {
      setLoadingSquad(false);
    }
  }, [user, profile?.squadCode]);

  useEffect(() => {
    loadSquad();
  }, [loadSquad]);

  const handleSearch = async () => {
    const handle = normalizeUsername(searchQuery);
    if (!handle) return;
    fireHaptic("selection");
    setSearching(true);
    try {
      const found = await searchUserByUsername(handle);
      if (!found) {
        Alert.alert("Not Found", `No user found with handle @${handle}.`);
        return;
      }
      const alreadyNudged = await hasNudgedToday(found.uid);
      setNudgedMap((prev) => ({ ...prev, [found.uid]: alreadyNudged }));
      setSelectedFriend(found);
      setSearchQuery("");
    } catch (err) {
      Alert.alert("Search Failed", err?.message || "Could not look up user.");
    } finally {
      setSearching(false);
    }
  };

  const handleNudge = async (friend) => {
    if (!profile?.username || !friend?.uid) return;
    setNudgingUid(friend.uid);
    try {
      await sendFriendNudge({
        targetUid: friend.uid,
        targetToken: friend.expoPushToken,
        fromUsername: profile.username,
      });
      fireHaptic("success");
      setNudgedMap((prev) => ({ ...prev, [friend.uid]: true }));
      Alert.alert("Nudged", `Sent a nudge to @${friend.username}.`);
    } catch (err) {
      fireHaptic("warning");
      Alert.alert("Cannot Nudge", err?.message || "Push delivery failed.");
    } finally {
      setNudgingUid(null);
    }
  };

  const handleInviteShare = () => {
    if (!profile?.squadCode) return;
    fireHaptic("selection");
    Share.share({
      message: `Join my DailyTrack squad "${
        profile.squadName || profile.squadCode
      }" with code: ${profile.squadCode}`,
    });
  };

  const renderFriendCard = ({ item, index }) => {
    const isMe = item.uid === user?.uid;
    const todayEntry = buildFriendTodayEntry(item);
    const metrics = computeMetrics(item.heatmap || {}, todayEntry);
    const tags = computeStatusTags({
      historyOrMap: item.heatmap || {},
      todayKey: todayEntry.date,
      todayPct: todayEntry.percentage,
      todayLocked: todayEntry.locked,
      streak: metrics.streak,
      lockedStreak: metrics.lockedStreak,
    });
    const canNudge =
      !isMe && todayEntry.percentage < 100 && !nudgedMap[item.uid];

    return (
      <TouchableOpacity
        style={styles.memberCard}
        activeOpacity={0.75}
        onPress={() => {
          fireHaptic("selection");
          setSelectedFriend(item);
        }}
      >
        <View style={styles.memberTop}>
          <View style={styles.memberIdentity}>
            <View style={[styles.avatar, isMe && styles.avatarMe]}>
              <Text style={styles.avatarText}>
                {getInitials(item.displayName, item.username)}
              </Text>
            </View>
            <View style={styles.nameBlock}>
              <Text style={styles.memberName} numberOfLines={1}>
                #{index + 1} {item.displayName || item.username}
                {isMe ? " (You)" : ""}
              </Text>
              <Text style={styles.memberHandle}>
                @{item.username} · Streak {metrics.streak}d · Avg{" "}
                {metrics.avg7d}%
              </Text>
            </View>
          </View>

          <View style={styles.memberRight}>
            <View
              style={[
                styles.pctPill,
                todayEntry.percentage === 100 && styles.pctPillDone,
              ]}
            >
              <Text
                style={[
                  styles.pctPillText,
                  todayEntry.percentage === 100 && styles.pctPillTextDone,
                ]}
              >
                {todayEntry.percentage}%
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.memberBottom}>
          <View style={styles.tagsWrap}>
            {tags.slice(0, 3).map((tag) => {
              const palette = TONE_STYLES[tag.tone] || TONE_STYLES.blue;
              return (
                <View
                  key={tag.id}
                  style={[styles.tagPill, { backgroundColor: palette.bg }]}
                >
                  <Text style={[styles.tagText, { color: palette.text }]}>
                    {tag.label}
                  </Text>
                </View>
              );
            })}
          </View>

          {!isMe && todayEntry.percentage < 100 && (
            <TouchableOpacity
              style={[styles.nudgeBtn, !canNudge && styles.nudgeBtnDone]}
              disabled={!canNudge || nudgingUid === item.uid}
              onPress={() => handleNudge(item)}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            >
              {nudgingUid === item.uid ? (
                <ActivityIndicator color={NOTION.orange} size="small" />
              ) : (
                <Text
                  style={[
                    styles.nudgeBtnText,
                    !canNudge && styles.nudgeBtnTextDone,
                  ]}
                >
                  {nudgedMap[item.uid] ? "Nudged" : "Nudge"}
                </Text>
              )}
            </TouchableOpacity>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  const selectedTodayEntry = selectedFriend
    ? buildFriendTodayEntry(selectedFriend)
    : null;
  const selectedIsMe = selectedFriend?.uid === user?.uid;
  const selectedCanNudge =
    selectedFriend &&
    !selectedIsMe &&
    selectedTodayEntry.percentage < 100 &&
    !nudgedMap[selectedFriend.uid];

  return (
    <View style={styles.flex}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerTitleWrap}>
          <Text style={styles.title} numberOfLines={1}>
            {profile?.squadName || "Squad"}
          </Text>
          <Text style={styles.subtitle}>
            @{profile?.username || "..."}
            {profile?.squadCode
              ? ` · Code: ${profile.squadCode}`
              : " · No squad"}
          </Text>
        </View>

        <View style={styles.headerBtns}>
          {profile?.squadCode ? (
            <TouchableOpacity
              style={styles.utilityBtn}
              onPress={handleInviteShare}
            >
              <Text style={styles.utilityBtnText}>Invite</Text>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            style={styles.utilityBtn}
            onPress={() => {
              fireHaptic("selection");
              setSquadModalVisible(true);
            }}
          >
            <Text style={styles.utilityBtnText}>
              {profile?.squadCode ? "Switch" : "Create / Join"}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.utilityBtn}
            onPress={() => {
              Alert.alert("Sign Out?", "You can sign back in anytime.", [
                { text: "Cancel", style: "cancel" },
                { text: "Sign Out", style: "destructive", onPress: onSignOut },
              ]);
            }}
          >
            <Text style={styles.utilityBtnText}>Out</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.pageDivider} />

      {/* @username Lookup Bar */}
      <View style={styles.searchRow}>
        <TextInput
          style={styles.searchInput}
          placeholder="Search @username (e.g. rahul_cp)"
          placeholderTextColor={NOTION.textSubtle}
          value={searchQuery}
          onChangeText={setSearchQuery}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={handleSearch}
        />
        <TouchableOpacity
          style={styles.searchBtn}
          disabled={searching}
          onPress={handleSearch}
        >
          {searching ? (
            <ActivityIndicator color="#FFFFFF" size="small" />
          ) : (
            <Text style={styles.searchBtnText}>View</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* Squad Board */}
      {!profile?.squadCode ? (
        <View style={styles.emptySquadWrap}>
          <View style={styles.calloutBox}>
            <Text style={styles.calloutTitle}>No Squad Yet</Text>
            <Text style={styles.calloutBody}>
              Create a squad for your college group and share the invite code,
              or enter an existing code from a friend.
            </Text>
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={() => {
                fireHaptic("selection");
                setSquadModalVisible(true);
              }}
            >
              <Text style={styles.primaryBtnText}>Create or Join Squad</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <FlatList
          data={members}
          keyExtractor={(item) => item.uid}
          renderItem={renderFriendCard}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: Math.max(bottomInset, 16) + 20 },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={loadingSquad}
              onRefresh={loadSquad}
              tintColor={NOTION.blueText}
              colors={[NOTION.blueText]}
            />
          }
          ListHeaderComponent={
            <View style={styles.boardHeader}>
              <Text style={styles.boardLabel}>
                {profile.squadCode} · {members.length} MEMBER
                {members.length === 1 ? "" : "S"}
              </Text>
              <Text style={styles.boardHint}>
                Pull to refresh · Tap for graph
              </Text>
            </View>
          }
          ListEmptyComponent={
            !loadingSquad ? (
              <Text style={styles.emptyText}>
                Share code {profile.squadCode} so your friends appear here.
              </Text>
            ) : null
          }
        />
      )}

      {/* Create / Join / Leave Squad Modal */}
      <SquadModal
        visible={squadModalVisible}
        currentCode={profile?.squadCode}
        onClose={() => setSquadModalVisible(false)}
        onCreateSquad={onCreateSquad}
        onJoinSquad={onJoinSquad}
        onLeaveSquad={onLeaveSquad}
      />

      {/* Friend Profile Detail Sheet */}
      <Modal
        visible={Boolean(selectedFriend)}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedFriend(null)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.friendSheet,
              { paddingBottom: Math.max(bottomInset, 16) + 8 },
            ]}
          >
            {selectedFriend && (
              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={styles.sheetHeader}>
                  <View style={{ flex: 1, marginRight: 12 }}>
                    <Text style={styles.sheetName} numberOfLines={1}>
                      {selectedFriend.displayName || selectedFriend.username}
                    </Text>
                    <Text style={styles.sheetHandle}>
                      @{selectedFriend.username}
                      {selectedFriend.squadCode
                        ? ` · ${selectedFriend.squadCode}`
                        : ""}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setSelectedFriend(null)}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <Text style={styles.closeBtn}>✕</Text>
                  </TouchableOpacity>
                </View>

                <AnalyticsCard
                  historyOrMap={selectedFriend.heatmap || {}}
                  todayEntry={selectedTodayEntry}
                  defaultView="90d"
                  compact
                />

                <Text style={styles.publicHeader}>PUBLIC TASKS TODAY</Text>
                {Array.isArray(selectedFriend.publicTasks) &&
                selectedFriend.publicTasks.length > 0 ? (
                  selectedFriend.publicTasks.map((t, idx) => (
                    <View key={t.id || idx} style={styles.publicTaskRow}>
                      <View
                        style={[
                          styles.miniCheck,
                          t.completed && styles.miniCheckDone,
                        ]}
                      >
                        {t.completed && (
                          <Text style={styles.miniCheckMark}>✓</Text>
                        )}
                      </View>
                      <Text
                        style={[
                          styles.publicTaskText,
                          t.completed && styles.publicTaskTextDone,
                        ]}
                      >
                        {t.title}
                      </Text>
                    </View>
                  ))
                ) : (
                  <Text style={styles.noPublicText}>
                    All tasks are marked private.
                  </Text>
                )}

                {!selectedIsMe && selectedTodayEntry.percentage < 100 && (
                  <TouchableOpacity
                    style={[
                      styles.sheetNudgeBtn,
                      !selectedCanNudge && styles.sheetNudgeBtnDisabled,
                    ]}
                    disabled={
                      !selectedCanNudge || nudgingUid === selectedFriend.uid
                    }
                    onPress={() => handleNudge(selectedFriend)}
                  >
                    <Text style={styles.sheetNudgeText}>
                      {nudgedMap[selectedFriend.uid]
                        ? "Already Nudged Today"
                        : `Nudge @${selectedFriend.username}`}
                    </Text>
                  </TouchableOpacity>
                )}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    paddingHorizontal: 20,
    paddingTop: 4,
    paddingBottom: 12,
  },
  headerTitleWrap: {
    flex: 1,
    marginRight: 10,
  },
  title: {
    fontSize: 26,
    fontWeight: "700",
    letterSpacing: -0.5,
    color: NOTION.text,
  },
  subtitle: {
    fontSize: 12,
    color: NOTION.textMuted,
    marginTop: 2,
  },
  headerBtns: {
    flexDirection: "row",
    gap: 6,
  },
  utilityBtn: {
    backgroundColor: NOTION.surface,
    borderWidth: 1,
    borderColor: NOTION.border,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 5,
  },
  utilityBtnText: {
    color: NOTION.textMuted,
    fontSize: 11,
    fontWeight: "500",
  },
  pageDivider: {
    height: 1,
    backgroundColor: NOTION.divider,
    marginHorizontal: 20,
    marginBottom: 12,
  },
  searchRow: {
    flexDirection: "row",
    paddingHorizontal: 20,
    marginBottom: 14,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    backgroundColor: NOTION.surface,
    borderWidth: 1,
    borderColor: NOTION.border,
    borderRadius: 6,
    color: NOTION.text,
    fontSize: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  searchBtn: {
    backgroundColor: NOTION.blue,
    borderRadius: 6,
    paddingHorizontal: 16,
    justifyContent: "center",
    alignItems: "center",
  },
  searchBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "600",
  },
  emptySquadWrap: {
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  calloutBox: {
    backgroundColor: NOTION.surface,
    borderWidth: 1,
    borderColor: NOTION.border,
    borderRadius: 10,
    padding: 18,
  },
  calloutTitle: {
    color: NOTION.text,
    fontSize: 16,
    fontWeight: "700",
    marginBottom: 6,
  },
  calloutBody: {
    color: NOTION.textMuted,
    fontSize: 13,
    lineHeight: 20,
    marginBottom: 16,
  },
  primaryBtn: {
    backgroundColor: NOTION.blue,
    borderRadius: 6,
    paddingVertical: 11,
    alignItems: "center",
  },
  primaryBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "600",
  },
  listContent: {
    paddingHorizontal: 20,
  },
  boardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  boardLabel: {
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.7,
    color: NOTION.textMuted,
  },
  boardHint: {
    fontSize: 10,
    color: NOTION.textSubtle,
  },
  memberCard: {
    backgroundColor: NOTION.surface,
    borderWidth: 1,
    borderColor: NOTION.border,
    borderRadius: 8,
    padding: 14,
    marginBottom: 10,
  },
  memberTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  memberIdentity: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginRight: 10,
  },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 6,
    backgroundColor: NOTION.surfaceHover,
    borderWidth: 1,
    borderColor: NOTION.border,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  avatarMe: {
    backgroundColor: NOTION.blueBg,
    borderColor: "rgba(82, 156, 202, 0.4)",
  },
  avatarText: {
    color: NOTION.text,
    fontSize: 12,
    fontWeight: "700",
  },
  nameBlock: {
    flex: 1,
  },
  memberName: {
    color: NOTION.text,
    fontSize: 14,
    fontWeight: "600",
  },
  memberHandle: {
    color: NOTION.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  memberRight: {
    alignItems: "flex-end",
  },
  pctPill: {
    backgroundColor: NOTION.bg,
    borderWidth: 1,
    borderColor: NOTION.border,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 5,
  },
  pctPillDone: {
    backgroundColor: NOTION.greenBg,
    borderColor: "rgba(77, 171, 154, 0.4)",
  },
  pctPillText: {
    color: NOTION.text,
    fontSize: 12,
    fontWeight: "700",
  },
  pctPillTextDone: {
    color: NOTION.green,
  },
  memberBottom: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 10,
    gap: 8,
  },
  tagsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 5,
    flex: 1,
  },
  tagPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
  },
  tagText: {
    fontSize: 10,
    fontWeight: "600",
  },
  nudgeBtn: {
    backgroundColor: NOTION.orangeBg,
    borderWidth: 1,
    borderColor: "rgba(255, 163, 68, 0.35)",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 5,
  },
  nudgeBtnDone: {
    backgroundColor: NOTION.surfaceHover,
    borderColor: NOTION.border,
  },
  nudgeBtnText: {
    color: NOTION.orange,
    fontSize: 11,
    fontWeight: "600",
  },
  nudgeBtnTextDone: {
    color: NOTION.textSubtle,
  },
  emptyText: {
    color: NOTION.textSubtle,
    textAlign: "center",
    marginTop: 28,
    fontSize: 14,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.72)",
    justifyContent: "flex-end",
  },
  friendSheet: {
    backgroundColor: NOTION.bg,
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    borderTopWidth: 1,
    borderColor: NOTION.border,
    padding: 20,
    maxHeight: "86%",
  },
  sheetHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 14,
  },
  sheetName: {
    color: NOTION.text,
    fontSize: 20,
    fontWeight: "700",
  },
  sheetHandle: {
    color: NOTION.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    color: NOTION.textMuted,
    fontSize: 18,
  },
  publicHeader: {
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.7,
    color: NOTION.textMuted,
    marginTop: 6,
    marginBottom: 8,
  },
  publicTaskRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: NOTION.divider,
  },
  miniCheck: {
    width: 16,
    height: 16,
    borderRadius: 3,
    borderWidth: 1.5,
    borderColor: NOTION.textMuted,
    marginRight: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  miniCheckDone: {
    backgroundColor: NOTION.blue,
    borderColor: NOTION.blue,
  },
  miniCheckMark: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "700",
  },
  publicTaskText: {
    color: NOTION.text,
    fontSize: 14,
    flex: 1,
  },
  publicTaskTextDone: {
    color: NOTION.textSubtle,
    textDecorationLine: "line-through",
  },
  noPublicText: {
    color: NOTION.textSubtle,
    fontSize: 13,
    marginBottom: 10,
  },
  sheetNudgeBtn: {
    marginTop: 16,
    backgroundColor: NOTION.orangeBg,
    borderWidth: 1,
    borderColor: "rgba(255, 163, 68, 0.4)",
    borderRadius: 6,
    paddingVertical: 11,
    alignItems: "center",
  },
  sheetNudgeBtnDisabled: {
    backgroundColor: NOTION.surfaceHover,
    borderColor: NOTION.border,
    opacity: 0.6,
  },
  sheetNudgeText: {
    color: NOTION.orange,
    fontSize: 13,
    fontWeight: "600",
  },
});

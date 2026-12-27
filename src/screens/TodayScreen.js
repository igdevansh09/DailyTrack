import React, { useState, useMemo } from "react";
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  FlatList,
  KeyboardAvoidingView,
  Alert,
} from "react-native";
import { NOTION } from "../theme/notion";
import { formatTime, getTodayKey } from "../utils/dates";
import { fireHaptic } from "../utils/haptics";
import AnalyticsCard from "../components/AnalyticsCard";
import TaskRow from "../components/TaskRow";
import {
  EditTaskModal,
  ReminderModal,
  BackupModal,
} from "../components/Modals";

export default function TodayScreen({
  tasks,
  history,
  lock,
  settings,
  syncStatus,
  bottomInset,
  onAddTask,
  onToggleTask,
  onTogglePublic,
  onEditTask,
  onMoveTask,
  onDeleteOrQueueTask,
  onLockToday,
  onToggleReminder,
  onStepReminderTime,
  onToggleSeasonal,
  onRestoreBackup,
}) {
  const [newTaskText, setNewTaskText] = useState("");
  const [editingTask, setEditingTask] = useState(null);
  const [isReordering, setIsReordering] = useState(false);
  const [reminderModalVisible, setReminderModalVisible] = useState(false);
  const [backupModalVisible, setBackupModalVisible] = useState(false);

  const todayKey = getTodayKey();
  const isDayLocked = lock?.lockedDate === todayKey;
  const lockedIdSet = useMemo(
    () => new Set(isDayLocked ? lock.lockedTaskIds || [] : []),
    [isDayLocked, lock?.lockedTaskIds],
  );
  const pendingDeleteSet = useMemo(
    () => new Set(isDayLocked ? lock.pendingDeletes || [] : []),
    [isDayLocked, lock?.pendingDeletes],
  );

  const totalTasks = tasks.length;
  const completedTasks = tasks.filter((t) => t.completed).length;
  const todayPercentage =
    totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  const todayEntry = useMemo(
    () => ({
      date: todayKey,
      completed: completedTasks,
      total: totalTasks,
      percentage: todayPercentage,
      locked: isDayLocked,
    }),
    [todayKey, completedTasks, totalTasks, todayPercentage, isDayLocked],
  );

  const handleAdd = async () => {
    const trimmed = newTaskText.trim();
    if (!trimmed) return;
    setNewTaskText("");
    await onAddTask(trimmed);
  };

  const handleLockedTap = () => {
    fireHaptic("warning");
    Alert.alert(
      "Task Locked for Today",
      "Locked tasks cannot be edited or deleted until midnight. You can still check them off, add new tasks, or tap ✕ to schedule removal for tomorrow.",
    );
  };

  const handleLockPress = () => {
    if (tasks.length === 0) {
      fireHaptic("warning");
      Alert.alert(
        "Add Tasks First",
        "Add at least one task before locking today.",
      );
      return;
    }

    fireHaptic("medium");
    Alert.alert(
      "Lock Today's Tasks?",
      `Freezes your current ${tasks.length} task${
        tasks.length === 1 ? "" : "s"
      } until midnight. You will not be able to edit or delete them today — only finish them or add extra tasks.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Lock In",
          style: "default",
          onPress: () => {
            setEditingTask(null);
            setIsReordering(false);
            onLockToday();
          },
        },
      ],
    );
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.flex}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Today</Text>
          <Text style={styles.dateText}>
            {todayKey} · {syncStatus}
          </Text>
        </View>

        <View style={styles.headerRight}>
          <View style={styles.utilityRow}>
            <TouchableOpacity
              style={[
                styles.utilityBtn,
                settings.reminderEnabled && styles.utilityBtnActive,
              ]}
              onPress={() => {
                fireHaptic("selection");
                setReminderModalVisible(true);
              }}
              activeOpacity={0.7}
            >
              <Text
                style={[
                  styles.utilityBtnText,
                  settings.reminderEnabled && styles.utilityBtnTextActive,
                ]}
              >
                {settings.reminderEnabled
                  ? formatTime(settings.reminderHour, settings.reminderMinute)
                  : "Prefs"}
              </Text>
            </TouchableOpacity>

            {/* Automatically hidden in production / preview APKs */}
            {__DEV__ && (
              <TouchableOpacity
                style={styles.utilityBtn}
                onPress={() => {
                  fireHaptic("selection");
                  setBackupModalVisible(true);
                }}
                activeOpacity={0.7}
              >
                <Text style={styles.utilityBtnText}>JSON</Text>
              </TouchableOpacity>
            )}
          </View>

          <View
            style={[
              styles.progressTag,
              todayPercentage === 100 && styles.progressTagDone,
            ]}
          >
            <Text
              style={[
                styles.progressTagText,
                todayPercentage === 100 && styles.progressTagTextDone,
              ]}
            >
              {completedTasks}/{totalTasks} · {todayPercentage}%
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.pageDivider} />

      <AnalyticsCard historyOrMap={history} todayEntry={todayEntry} />

      <View style={styles.sectionHeader}>
        <View style={styles.sectionTitleGroup}>
          <Text style={styles.sectionLabel}>TO-DO</Text>
          <Text style={styles.sectionCount}>{tasks.length}</Text>
        </View>

        <View style={styles.sectionActions}>
          {isDayLocked ? (
            <View style={styles.lockedBadge}>
              <Text style={styles.lockedBadgeText}>LOCKED · 00:00</Text>
            </View>
          ) : (
            <TouchableOpacity
              style={styles.lockBtn}
              onPress={handleLockPress}
              activeOpacity={0.75}
            >
              <Text style={styles.lockBtnText}>Lock Today</Text>
            </TouchableOpacity>
          )}

          {tasks.length > 1 && (
            <TouchableOpacity
              onPress={() => {
                fireHaptic("selection");
                setIsReordering((prev) => !prev);
              }}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text
                style={[
                  styles.reorderToggle,
                  isReordering && styles.reorderToggleActive,
                ]}
              >
                {isReordering ? "Done" : "Reorder"}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <FlatList
        data={tasks}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <Text style={styles.emptyText}>
            Empty list. Add a recurring daily block below.
          </Text>
        }
        renderItem={({ item, index }) => (
          <TaskRow
            task={item}
            index={index}
            totalCount={tasks.length}
            isLocked={lockedIdSet.has(item.id)}
            isPendingDelete={pendingDeleteSet.has(item.id)}
            isReordering={isReordering}
            onToggleComplete={onToggleTask}
            onTogglePublic={onTogglePublic}
            onOpenEdit={(task) => {
              fireHaptic("selection");
              setEditingTask(task);
            }}
            onMove={onMoveTask}
            onDeleteOrQueue={onDeleteOrQueueTask}
            onLockedTap={handleLockedTap}
          />
        )}
      />

      <View
        style={[
          styles.inputRow,
          { paddingBottom: Math.max(bottomInset, 12) + 6 },
        ]}
      >
        <TextInput
          style={styles.input}
          placeholder={
            isDayLocked ? "Add extra task for today..." : "New daily to-do..."
          }
          placeholderTextColor={NOTION.textSubtle}
          value={newTaskText}
          onChangeText={setNewTaskText}
          onSubmitEditing={handleAdd}
          returnKeyType="done"
        />
        <TouchableOpacity
          style={styles.addBtn}
          onPress={handleAdd}
          activeOpacity={0.8}
        >
          <Text style={styles.addBtnText}>+</Text>
        </TouchableOpacity>
      </View>

      <EditTaskModal
        visible={Boolean(editingTask)}
        task={editingTask}
        onClose={() => setEditingTask(null)}
        onSave={onEditTask}
      />

      <ReminderModal
        visible={reminderModalVisible}
        settings={settings}
        onClose={() => setReminderModalVisible(false)}
        onToggleReminder={onToggleReminder}
        onStepTime={onStepReminderTime}
        onToggleSeasonal={onToggleSeasonal}
      />

      {__DEV__ && (
        <BackupModal
          visible={backupModalVisible}
          tasks={tasks}
          history={history}
          settings={settings}
          isDayLocked={isDayLocked}
          onClose={() => setBackupModalVisible(false)}
          onRestoreBackup={onRestoreBackup}
        />
      )}
    </KeyboardAvoidingView>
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
  title: {
    fontSize: 26,
    fontWeight: "700",
    letterSpacing: -0.5,
    color: NOTION.text,
  },
  dateText: {
    fontSize: 12,
    color: NOTION.textMuted,
    marginTop: 2,
  },
  headerRight: {
    alignItems: "flex-end",
    gap: 6,
  },
  utilityRow: {
    flexDirection: "row",
    gap: 6,
  },
  utilityBtn: {
    backgroundColor: NOTION.surface,
    borderWidth: 1,
    borderColor: NOTION.border,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
  },
  utilityBtnActive: {
    backgroundColor: NOTION.blueBg,
    borderColor: "rgba(82, 156, 202, 0.35)",
  },
  utilityBtnText: {
    color: NOTION.textMuted,
    fontSize: 11,
    fontWeight: "500",
  },
  utilityBtnTextActive: {
    color: NOTION.blueText,
  },
  progressTag: {
    backgroundColor: NOTION.surfaceHover,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: NOTION.border,
  },
  progressTagDone: {
    backgroundColor: NOTION.greenBg,
    borderColor: "rgba(77, 171, 154, 0.35)",
  },
  progressTagText: {
    color: NOTION.text,
    fontWeight: "500",
    fontSize: 12,
  },
  progressTagTextDone: {
    color: NOTION.green,
  },
  pageDivider: {
    height: 1,
    backgroundColor: NOTION.divider,
    marginHorizontal: 20,
    marginBottom: 12,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    marginBottom: 6,
  },
  sectionTitleGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.8,
    color: NOTION.textMuted,
  },
  sectionCount: {
    fontSize: 11,
    color: NOTION.textSubtle,
  },
  sectionActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  lockBtn: {
    backgroundColor: NOTION.orangeBg,
    borderWidth: 1,
    borderColor: "rgba(255, 163, 68, 0.35)",
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 5,
  },
  lockBtnText: {
    color: NOTION.orange,
    fontSize: 11,
    fontWeight: "600",
  },
  lockedBadge: {
    backgroundColor: NOTION.surfaceHover,
    borderWidth: 1,
    borderColor: "rgba(255, 163, 68, 0.45)",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
  },
  lockedBadgeText: {
    color: NOTION.orange,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  reorderToggle: {
    fontSize: 12,
    color: NOTION.textMuted,
    fontWeight: "500",
  },
  reorderToggleActive: {
    color: NOTION.blueText,
    fontWeight: "600",
  },
  listContent: {
    paddingHorizontal: 20,
    paddingBottom: 16,
  },
  emptyText: {
    color: NOTION.textSubtle,
    textAlign: "center",
    marginTop: 28,
    fontSize: 14,
  },
  inputRow: {
    flexDirection: "row",
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: NOTION.border,
    backgroundColor: NOTION.bg,
  },
  input: {
    flex: 1,
    backgroundColor: NOTION.surface,
    color: NOTION.text,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: NOTION.border,
    marginRight: 10,
    fontSize: 15,
  },
  addBtn: {
    backgroundColor: NOTION.blue,
    width: 44,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  addBtnText: {
    color: "#FFFFFF",
    fontSize: 24,
    fontWeight: "500",
    marginTop: -2,
  },
});

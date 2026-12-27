import React from "react";
import { StyleSheet, Text, View, TouchableOpacity } from "react-native";
import { NOTION } from "../theme/notion";

export default function TaskRow({
  task,
  index,
  totalCount,
  isLocked,
  isPendingDelete,
  isReordering,
  onToggleComplete,
  onTogglePublic,
  onOpenEdit,
  onMove,
  onDeleteOrQueue,
  onLockedTap,
}) {
  return (
    <View style={styles.taskRow}>
      <TouchableOpacity
        onPress={() => onToggleComplete(task.id)}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        activeOpacity={0.7}
      >
        <View
          style={[
            styles.checkbox,
            isLocked && !task.completed && styles.checkboxLocked,
            task.completed && styles.checkboxDone,
          ]}
        >
          {task.completed && <Text style={styles.checkmark}>✓</Text>}
        </View>
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.taskTitleTap}
        onPress={() => (isLocked ? onLockedTap?.() : onOpenEdit(task))}
        onLongPress={() => onDeleteOrQueue(task)}
        activeOpacity={0.65}
      >
        <Text style={[styles.taskText, task.completed && styles.taskTextDone]}>
          {task.title}
        </Text>
        {(isLocked || isPendingDelete) && (
          <View style={styles.metaRow}>
            {isLocked && <Text style={styles.lockMeta}>LOCKED</Text>}
            {isPendingDelete && (
              <Text style={styles.pendingDelMeta}>REMOVES TOMORROW</Text>
            )}
          </View>
        )}
      </TouchableOpacity>

      {isReordering ? (
        <View style={styles.reorderBtns}>
          <TouchableOpacity
            style={[styles.moveBtn, index === 0 && styles.moveBtnDisabled]}
            disabled={index === 0}
            onPress={() => onMove(index, -1)}
          >
            <Text style={styles.moveBtnText}>↑</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.moveBtn,
              index === totalCount - 1 && styles.moveBtnDisabled,
            ]}
            disabled={index === totalCount - 1}
            onPress={() => onMove(index, 1)}
          >
            <Text style={styles.moveBtnText}>↓</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.actionGroup}>
          <TouchableOpacity
            style={[styles.visPill, task.isPublic && styles.visPillPublic]}
            onPress={() => onTogglePublic(task.id)}
            hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
            activeOpacity={0.7}
          >
            <Text
              style={[
                styles.visPillText,
                task.isPublic && styles.visPillTextPublic,
              ]}
            >
              {task.isPublic ? "Public" : "Private"}
            </Text>
          </TouchableOpacity>

          {!isLocked && (
            <TouchableOpacity
              onPress={() => onOpenEdit(task)}
              hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
            >
              <Text style={styles.editBtn}>✎</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            onPress={() => onDeleteOrQueue(task)}
            hitSlop={{ top: 10, bottom: 10, left: 6, right: 10 }}
          >
            <Text
              style={[
                styles.deleteBtn,
                isPendingDelete && styles.deleteBtnQueued,
              ]}
            >
              {isPendingDelete ? "↺" : "✕"}
            </Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  taskRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 11,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: NOTION.divider,
  },
  checkbox: {
    width: 19,
    height: 19,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: NOTION.textMuted,
    marginRight: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxLocked: {
    borderColor: NOTION.orange,
  },
  checkboxDone: {
    backgroundColor: NOTION.blue,
    borderColor: NOTION.blue,
  },
  checkmark: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 12,
    marginTop: -1,
  },
  taskTitleTap: {
    flex: 1,
    paddingVertical: 2,
    paddingRight: 8,
  },
  taskText: {
    fontSize: 15,
    lineHeight: 21,
    color: NOTION.text,
  },
  taskTextDone: {
    textDecorationLine: "line-through",
    color: NOTION.textSubtle,
  },
  metaRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 2,
  },
  lockMeta: {
    fontSize: 9,
    fontWeight: "700",
    letterSpacing: 0.6,
    color: NOTION.orange,
  },
  pendingDelMeta: {
    fontSize: 9,
    fontWeight: "700",
    letterSpacing: 0.5,
    color: NOTION.red,
  },
  actionGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  visPill: {
    backgroundColor: NOTION.surface,
    borderWidth: 1,
    borderColor: NOTION.border,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  visPillPublic: {
    backgroundColor: NOTION.blueBg,
    borderColor: "rgba(82, 156, 202, 0.35)",
  },
  visPillText: {
    fontSize: 10,
    fontWeight: "500",
    color: NOTION.textSubtle,
  },
  visPillTextPublic: {
    color: NOTION.blueText,
  },
  editBtn: {
    color: NOTION.textMuted,
    fontSize: 14,
  },
  reorderBtns: {
    flexDirection: "row",
    gap: 6,
    marginLeft: 8,
  },
  moveBtn: {
    backgroundColor: NOTION.surfaceHover,
    borderWidth: 1,
    borderColor: NOTION.border,
    width: 28,
    height: 26,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  moveBtnDisabled: {
    opacity: 0.3,
  },
  moveBtnText: {
    color: NOTION.text,
    fontSize: 13,
    fontWeight: "600",
  },
  deleteBtn: {
    color: NOTION.textSubtle,
    fontSize: 14,
  },
  deleteBtnQueued: {
    color: NOTION.red,
    fontSize: 15,
  },
});

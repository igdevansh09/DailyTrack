import React, { useState, useEffect } from "react";
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  Modal,
  Switch,
  KeyboardAvoidingView,
  Platform,
  Alert,
  Share,
  ActivityIndicator,
} from "react-native";
import * as Clipboard from "expo-clipboard";
import { NOTION } from "../theme/notion";
import { formatTime } from "../utils/dates";
import { fireHaptic } from "../utils/haptics";
import {
  buildBackupJson,
  parseAndValidateBackup,
} from "../services/localStore";
import {
  generateSquadCode,
  normalizeSquadCode,
  isValidSquadCode,
} from "../services/cloudSync";

export function EditTaskModal({ visible, task, onClose, onSave }) {
  const [title, setTitle] = useState("");
  const [isPublic, setIsPublic] = useState(false);

  useEffect(() => {
    if (visible && task) {
      setTitle(task.title);
      setIsPublic(Boolean(task.isPublic));
    }
  }, [visible, task]);

  const handleSave = () => {
    const trimmed = title.trim();
    if (!trimmed) {
      Alert.alert("Empty Task", "Task title cannot be blank.");
      return;
    }
    fireHaptic("light");
    onSave(task.id, trimmed, isPublic);
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView behavior="padding" style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Edit Task</Text>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Text style={styles.modalClose}>✕</Text>
            </TouchableOpacity>
          </View>

          <TextInput
            style={styles.textField}
            value={title}
            onChangeText={setTitle}
            placeholder="Task title..."
            placeholderTextColor={NOTION.textSubtle}
            autoFocus
            returnKeyType="done"
            onSubmitEditing={handleSave}
          />

          <View style={styles.settingRow}>
            <View style={{ flex: 1, marginRight: 12 }}>
              <Text style={styles.settingLabel}>Visible to Squad</Text>
              <Text style={styles.settingSub}>
                Show this task title when friends tap your profile
              </Text>
            </View>
            <Switch
              value={isPublic}
              onValueChange={(val) => {
                fireHaptic("selection");
                setIsPublic(val);
              }}
              trackColor={{ false: "#333333", true: NOTION.blue }}
              thumbColor="#FFFFFF"
            />
          </View>

          <View style={[styles.btnRow, { marginTop: 14 }]}>
            <TouchableOpacity style={styles.secondaryBtn} onPress={onClose}>
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.primaryBtn, { flex: 1 }]}
              onPress={handleSave}
            >
              <Text style={styles.primaryBtnText}>Save Changes</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function ReminderModal({
  visible,
  settings,
  onClose,
  onToggleReminder,
  onStepTime,
  onToggleSeasonal,
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Preferences</Text>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Text style={styles.modalClose}>✕</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.modalDesc}>
            100% local evening reminder. Auto-cancels tonight once you hit 100%.
          </Text>

          <View style={styles.settingRow}>
            <Text style={styles.settingLabel}>Evening nudge</Text>
            <Switch
              value={settings.reminderEnabled}
              onValueChange={onToggleReminder}
              trackColor={{ false: "#333333", true: NOTION.blue }}
              thumbColor="#FFFFFF"
            />
          </View>

          <View style={styles.settingRow}>
            <Text style={styles.settingLabel}>Reminder time</Text>
            <View style={styles.timeStepper}>
              <TouchableOpacity
                style={styles.stepBtn}
                onPress={() => onStepTime(-30)}
              >
                <Text style={styles.stepBtnText}>-30m</Text>
              </TouchableOpacity>
              <Text style={styles.timeDisplay}>
                {formatTime(settings.reminderHour, settings.reminderMinute)}
              </Text>
              <TouchableOpacity
                style={styles.stepBtn}
                onPress={() => onStepTime(30)}
              >
                <Text style={styles.stepBtnText}>+30m</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.settingRow}>
            <View style={{ flex: 1, marginRight: 12 }}>
              <Text style={styles.settingLabel}>Winter ambient snow</Text>
              <Text style={styles.settingSub}>
                Subtle native particles (Nov–Feb)
              </Text>
            </View>
            <Switch
              value={settings.seasonalEffects !== false}
              onValueChange={onToggleSeasonal}
              trackColor={{ false: "#333333", true: NOTION.blue }}
              thumbColor="#FFFFFF"
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function BackupModal({
  visible,
  tasks,
  history,
  settings,
  isDayLocked,
  onClose,
  onRestoreBackup,
}) {
  const [importText, setImportText] = useState("");
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    fireHaptic("light");
    await Clipboard.setStringAsync(
      buildBackupJson({ tasks, history, settings }),
    );
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleShare = async () => {
    fireHaptic("light");
    try {
      await Share.share({
        title: "DailyTrack Backup",
        message: buildBackupJson({ tasks, history, settings }),
      });
    } catch (err) {
      Alert.alert("Share failed", String(err?.message || err));
    }
  };

  const handlePaste = async () => {
    fireHaptic("selection");
    const text = await Clipboard.getStringAsync();
    if (text) setImportText(text);
  };

  const handleImport = () => {
    if (isDayLocked) {
      fireHaptic("warning");
      Alert.alert(
        "Today Is Locked",
        "You cannot overwrite today’s tasks while the daily lock is active.",
      );
      return;
    }

    if (!importText.trim()) {
      Alert.alert("Empty Input", "Paste a valid DailyTrack JSON backup first.");
      return;
    }

    let validated;
    try {
      validated = parseAndValidateBackup(importText, settings);
    } catch (err) {
      Alert.alert("Invalid Backup", err?.message || "Could not parse JSON.");
      return;
    }

    Alert.alert(
      "Restore Backup?",
      `Replace current data with ${validated.tasks.length} tasks and ${validated.history.length} saved days?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Restore",
          style: "destructive",
          onPress: async () => {
            await onRestoreBackup(validated);
            setImportText("");
            onClose();
          },
        },
      ],
    );
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView behavior="padding" style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Dev Backup (JSON)</Text>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Text style={styles.modalClose}>✕</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.modalDesc}>
            Hidden automatically in production builds. {tasks.length} tasks ·{" "}
            {history.length} saved days.
          </Text>

          <View style={styles.btnRow}>
            <TouchableOpacity style={styles.secondaryBtn} onPress={handleCopy}>
              <Text style={styles.secondaryBtnText}>
                {copied ? "Copied!" : "Copy JSON"}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondaryBtn} onPress={handleShare}>
              <Text style={styles.secondaryBtnText}>Share Backup</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.modalDivider} />

          <View style={styles.importHeader}>
            <Text style={styles.settingLabel}>Restore from JSON</Text>
            <TouchableOpacity onPress={handlePaste}>
              <Text style={styles.pasteLink}>Paste Clipboard</Text>
            </TouchableOpacity>
          </View>

          <TextInput
            style={styles.importInput}
            multiline
            placeholder='{"app":"DailyTrack","tasks":[...],"history":[...]}'
            placeholderTextColor={NOTION.textSubtle}
            value={importText}
            onChangeText={setImportText}
            textAlignVertical="top"
            autoCapitalize="none"
            autoCorrect={false}
          />

          <TouchableOpacity style={styles.primaryBtn} onPress={handleImport}>
            <Text style={styles.primaryBtnText}>Import & Replace Data</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function SquadModal({
  visible,
  currentCode,
  onClose,
  onCreateSquad,
  onJoinSquad,
  onLeaveSquad,
}) {
  const [tab, setTab] = useState("join"); // 'join' | 'create'
  const [joinCode, setJoinCode] = useState("");
  const [squadName, setSquadName] = useState("");
  const [customCode, setCustomCode] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (visible) {
      setJoinCode(currentCode || "");
      setSquadName("");
      setCustomCode(generateSquadCode());
      setError("");
    }
  }, [visible, currentCode]);

  const handleJoin = async () => {
    const clean = normalizeSquadCode(joinCode);
    if (!isValidSquadCode(clean)) {
      setError("Enter a 4-12 character squad code (e.g., NSUT27).");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onJoinSquad(clean);
      fireHaptic("success");
      onClose();
    } catch (err) {
      setError(err?.message || "Could not join squad.");
    } finally {
      setSaving(false);
    }
  };

  const handleCreate = async () => {
    if (squadName.trim().length < 2) {
      setError("Enter a squad name (e.g., NSUT 27 Grind).");
      return;
    }
    const clean = normalizeSquadCode(customCode);
    if (!isValidSquadCode(clean)) {
      setError("Code must be 4-12 letters/numbers.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const created = await onCreateSquad({
        name: squadName.trim(),
        customCode: clean,
      });
      fireHaptic("success");
      onClose();
      Alert.alert(
        "Squad Created",
        `Share code "${created.squadCode}" with your friends so they can join ${created.squadName}.`,
        [
          { text: "Done", style: "cancel" },
          {
            text: "Share Code",
            onPress: () =>
              Share.share({
                message: `Join my DailyTrack squad "${created.squadName}" using code: ${created.squadCode}`,
              }),
          },
        ],
      );
    } catch (err) {
      setError(err?.message || "Could not create squad.");
    } finally {
      setSaving(false);
    }
  };

  const handleLeave = async () => {
    setSaving(true);
    setError("");
    try {
      await onLeaveSquad();
      fireHaptic("light");
      onClose();
    } catch (err) {
      setError(err?.message || "Could not leave squad.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView behavior="padding" style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>College Squad</Text>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Text style={styles.modalClose}>✕</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.modeSwitch}>
            <TouchableOpacity
              style={[styles.modeBtn, tab === "join" && styles.modeBtnActive]}
              onPress={() => {
                fireHaptic("selection");
                setTab("join");
                setError("");
              }}
            >
              <Text
                style={[
                  styles.modeText,
                  tab === "join" && styles.modeTextActive,
                ]}
              >
                Join Squad
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.modeBtn, tab === "create" && styles.modeBtnActive]}
              onPress={() => {
                fireHaptic("selection");
                setTab("create");
                setError("");
              }}
            >
              <Text
                style={[
                  styles.modeText,
                  tab === "create" && styles.modeTextActive,
                ]}
              >
                Create Squad
              </Text>
            </TouchableOpacity>
          </View>

          {tab === "join" ? (
            <>
              <Text style={styles.modalDesc}>
                Enter the code shared by a friend to join their leaderboard.
              </Text>
              <TextInput
                style={styles.squadInput}
                placeholder="e.g. NSUT27"
                placeholderTextColor={NOTION.textSubtle}
                value={joinCode}
                onChangeText={(val) => {
                  setJoinCode(val.toUpperCase());
                  if (error) setError("");
                }}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={12}
                returnKeyType="done"
                onSubmitEditing={handleJoin}
              />
            </>
          ) : (
            <>
              <Text style={styles.fieldLabel}>SQUAD NAME</Text>
              <TextInput
                style={styles.textField}
                placeholder="e.g. NSUT 27 Grind"
                placeholderTextColor={NOTION.textSubtle}
                value={squadName}
                onChangeText={(val) => {
                  setSquadName(val);
                  if (error) setError("");
                }}
                maxLength={28}
              />

              <View style={styles.importHeader}>
                <Text style={styles.fieldLabel}>INVITE CODE</Text>
                <TouchableOpacity
                  onPress={() => {
                    fireHaptic("selection");
                    setCustomCode(generateSquadCode());
                  }}
                >
                  <Text style={styles.pasteLink}>Randomize</Text>
                </TouchableOpacity>
              </View>
              <TextInput
                style={styles.squadInput}
                placeholder="4-12 chars"
                placeholderTextColor={NOTION.textSubtle}
                value={customCode}
                onChangeText={(val) => {
                  setCustomCode(val.toUpperCase().replace(/[^A-Z0-9]/g, ""));
                  if (error) setError("");
                }}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={12}
              />
            </>
          )}

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          <View style={styles.btnRow}>
            {currentCode ? (
              <TouchableOpacity
                style={styles.dangerBtn}
                disabled={saving}
                onPress={handleLeave}
              >
                <Text style={styles.dangerBtnText}>Leave</Text>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              style={[styles.primaryBtn, { flex: 1 }]}
              disabled={saving}
              onPress={tab === "join" ? handleJoin : handleCreate}
            >
              {saving ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text style={styles.primaryBtnText}>
                  {tab === "join" ? "Join Squad" : "Create & Join"}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.72)",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  modalCard: {
    backgroundColor: NOTION.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: NOTION.border,
    padding: 18,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  modalTitle: {
    color: NOTION.text,
    fontSize: 16,
    fontWeight: "700",
  },
  modalClose: {
    color: NOTION.textMuted,
    fontSize: 16,
  },
  modalDesc: {
    color: NOTION.textMuted,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 12,
  },
  modeSwitch: {
    flexDirection: "row",
    backgroundColor: NOTION.bg,
    borderRadius: 6,
    padding: 3,
    borderWidth: 1,
    borderColor: NOTION.border,
    marginBottom: 14,
  },
  modeBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 4,
    alignItems: "center",
  },
  modeBtnActive: {
    backgroundColor: NOTION.surfaceHover,
  },
  modeText: {
    fontSize: 12,
    fontWeight: "600",
    color: NOTION.textSubtle,
  },
  modeTextActive: {
    color: NOTION.text,
  },
  fieldLabel: {
    fontSize: 10,
    fontWeight: "600",
    letterSpacing: 0.7,
    color: NOTION.textMuted,
    marginBottom: 6,
  },
  textField: {
    backgroundColor: NOTION.bg,
    borderWidth: 1,
    borderColor: NOTION.border,
    borderRadius: 6,
    color: NOTION.text,
    fontSize: 15,
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginBottom: 12,
  },
  settingRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: NOTION.divider,
  },
  settingLabel: {
    color: NOTION.text,
    fontSize: 14,
    fontWeight: "500",
  },
  settingSub: {
    color: NOTION.textSubtle,
    fontSize: 11,
    marginTop: 2,
  },
  timeStepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  stepBtn: {
    backgroundColor: NOTION.surfaceHover,
    borderWidth: 1,
    borderColor: NOTION.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 5,
  },
  stepBtnText: {
    color: NOTION.text,
    fontSize: 12,
    fontWeight: "600",
  },
  timeDisplay: {
    color: NOTION.blueText,
    fontSize: 16,
    fontWeight: "700",
    minWidth: 50,
    textAlign: "center",
  },
  btnRow: {
    flexDirection: "row",
    gap: 10,
  },
  secondaryBtn: {
    flex: 1,
    backgroundColor: NOTION.surfaceHover,
    borderWidth: 1,
    borderColor: NOTION.border,
    paddingVertical: 10,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryBtnText: {
    color: NOTION.text,
    fontSize: 13,
    fontWeight: "600",
  },
  modalDivider: {
    height: 1,
    backgroundColor: NOTION.divider,
    marginVertical: 14,
  },
  importHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
  },
  pasteLink: {
    color: NOTION.blueText,
    fontSize: 12,
    fontWeight: "600",
  },
  importInput: {
    backgroundColor: NOTION.bg,
    borderWidth: 1,
    borderColor: NOTION.border,
    borderRadius: 6,
    color: NOTION.text,
    fontSize: 12,
    height: 96,
    padding: 10,
    marginBottom: 12,
  },
  squadInput: {
    backgroundColor: NOTION.bg,
    borderWidth: 1,
    borderColor: NOTION.border,
    borderRadius: 6,
    color: NOTION.text,
    fontSize: 16,
    fontWeight: "600",
    letterSpacing: 1.5,
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginBottom: 12,
  },
  errorText: {
    color: NOTION.red,
    fontSize: 12,
    marginBottom: 10,
  },
  primaryBtn: {
    backgroundColor: NOTION.blue,
    paddingVertical: 11,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "600",
  },
  dangerBtn: {
    backgroundColor: NOTION.redBg,
    borderWidth: 1,
    borderColor: "rgba(235, 87, 87, 0.35)",
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  dangerBtnText: {
    color: NOTION.red,
    fontSize: 13,
    fontWeight: "600",
  },
});

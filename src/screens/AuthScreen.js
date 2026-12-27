import React, { useState, useRef } from "react";
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Alert,
  ScrollView,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { NOTION, HEAT_COLORS } from "../theme/notion";
import { fireHaptic } from "../utils/haptics";
import { isFirebaseConfigured } from "../services/firebase";
import {
  signInWithEmail,
  signUpWithUsername,
  sendPasswordReset,
  normalizeUsername,
  isValidUsername,
} from "../services/cloudSync";
import SeasonalOverlay from "../components/SeasonalOverlay";

const PREVIEW_GRID = [
  [3, 4, 4, 2, 4, 4, 4],
  [4, 4, 3, 4, 4, 1, 4],
  [2, 3, 4, 4, 4, 4, 4],
];

const PREVIEW_SHADES = [
  HEAT_COLORS.empty,
  HEAT_COLORS.low,
  HEAT_COLORS.mid,
  HEAT_COLORS.high,
  HEAT_COLORS.full,
];

const friendlyAuthError = (err) => {
  const code = err?.code || "";
  if (code === "auth/email-already-in-use")
    return "That email is already registered.";
  if (code === "auth/invalid-email") return "Enter a valid email address.";
  if (code === "auth/weak-password")
    return "Password must be at least 6 characters.";
  if (
    code === "auth/user-not-found" ||
    code === "auth/wrong-password" ||
    code === "auth/invalid-credential"
  ) {
    return "Wrong email or password.";
  }
  if (code === "auth/too-many-requests") {
    return "Too many attempts. Wait a minute and try again.";
  }
  return err?.message || "Authentication failed.";
};

export default function AuthScreen({ onAuthSuccess }) {
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState("welcome"); // 'welcome' | 'signin' | 'signup'
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const emailRef = useRef(null);
  const passwordRef = useRef(null);
  const displayNameRef = useRef(null);

  const handleSubmit = async () => {
    if (!isFirebaseConfigured) {
      setError("Firebase keys missing in .env.");
      return;
    }

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setError("Email and password are required.");
      return;
    }

    if (step === "signup") {
      const handle = normalizeUsername(username);
      if (!isValidUsername(handle)) {
        setError("Username: 3-20 chars (lowercase letters, numbers, or _).");
        return;
      }
      if (password.length < 6) {
        setError("Password must be at least 6 characters.");
        return;
      }
    }

    setLoading(true);
    setError("");

    try {
      if (step === "signup") {
        const res = await signUpWithUsername({
          email: cleanEmail,
          password,
          username,
          displayName: displayName.trim() || normalizeUsername(username),
        });
        fireHaptic("success");
        onAuthSuccess?.(res.profile);
      } else {
        await signInWithEmail({ email: cleanEmail, password });
        fireHaptic("success");
        onAuthSuccess?.(null);
      }
    } catch (err) {
      fireHaptic("error");
      setError(friendlyAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError("Enter your email above first, then tap Forgot password.");
      return;
    }
    try {
      await sendPasswordReset(cleanEmail);
      fireHaptic("light");
      Alert.alert(
        "Reset Link Sent",
        `Check ${cleanEmail} (including spam) for the reset link.`,
      );
    } catch (err) {
      setError(friendlyAuthError(err));
    }
  };

  // 1. Crisp Welcome / Starting Screen
  if (step === "welcome") {
    return (
      <View
        style={[
          styles.container,
          {
            paddingTop: insets.top + 20,
            paddingBottom: Math.max(insets.bottom, 20) + 8,
          },
        ]}
      >
        <SeasonalOverlay enabled />

        <View style={styles.welcomeBody}>
          <View style={styles.brandRow}>
            <View style={styles.brandIcon}>
              <Text style={styles.brandCheck}>✓</Text>
            </View>
            <Text style={styles.brandName}>DailyTrack</Text>
          </View>

          <Text style={styles.heroTitle}>
            Lock your day.{"\n"}
            <Text style={styles.heroAccent}>Stop faking streaks.</Text>
          </Text>

          <Text style={styles.heroSub}>
            Daily checklists that reset at midnight, freeze once locked, and put
            your real 90-day consistency in front of your squad.
          </Text>

          {/* Mini Live-Style Heatmap Preview Card */}
          <View style={styles.previewCard}>
            <View style={styles.previewHeader}>
              <Text style={styles.previewHandle}>@your_squad</Text>
              <View style={styles.previewPill}>
                <Text style={styles.previewPillText}>14d Locked Streak</Text>
              </View>
            </View>

            <View style={styles.previewGrid}>
              {PREVIEW_GRID.map((row, rIdx) => (
                <View key={rIdx} style={styles.previewRow}>
                  {row.map((level, cIdx) => (
                    <View
                      key={cIdx}
                      style={[
                        styles.previewCell,
                        { backgroundColor: PREVIEW_SHADES[level] },
                      ]}
                    >
                      {level === 4 && <View style={styles.previewDot} />}
                    </View>
                  ))}
                </View>
              ))}
            </View>

            <View style={styles.pillarRow}>
              <View style={styles.pillarItem}>
                <Text style={styles.pillarTitle}>Lock</Text>
                <Text style={styles.pillarDesc}>No 11 PM deletes</Text>
              </View>
              <View style={styles.pillarDivider} />
              <View style={styles.pillarItem}>
                <Text style={styles.pillarTitle}>Squad</Text>
                <Text style={styles.pillarDesc}>Live friend board</Text>
              </View>
              <View style={styles.pillarDivider} />
              <View style={styles.pillarItem}>
                <Text style={styles.pillarTitle}>Nudge</Text>
                <Text style={styles.pillarDesc}>Call out slackers</Text>
              </View>
            </View>
          </View>
        </View>

        <View style={styles.welcomeFooter}>
          <TouchableOpacity
            style={styles.primaryBtn}
            activeOpacity={0.85}
            onPress={() => {
              fireHaptic("selection");
              setStep("signup");
            }}
          >
            <Text style={styles.primaryBtnText}>Claim @username & Start</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.ghostBtn}
            activeOpacity={0.75}
            onPress={() => {
              fireHaptic("selection");
              setStep("signin");
            }}
          >
            <Text style={styles.ghostBtnText}>
              Already have an account?{" "}
              <Text style={styles.ghostBtnAccent}>Sign In</Text>
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  // 2. Keyboard-Safe Sign In / Sign Up Screen
  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <SeasonalOverlay enabled />

      <KeyboardAvoidingView behavior="padding" style={styles.flex}>
        <ScrollView
          contentContainerStyle={[
            styles.formScroll,
            { paddingBottom: Math.max(insets.bottom, 24) + 32 },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => {
              fireHaptic("selection");
              setError("");
              setStep("welcome");
            }}
          >
            <Text style={styles.backBtnText}>← Back</Text>
          </TouchableOpacity>

          <Text style={styles.formTitle}>
            {step === "signup" ? "Claim your handle" : "Welcome back"}
          </Text>
          <Text style={styles.formSub}>
            {step === "signup"
              ? "Your tasks and 90-day history stay tied to your unique ID."
              : "Sign in to sync your locked tasks and squad board."}
          </Text>

          <View style={styles.card}>
            {step === "signup" && (
              <>
                <Text style={styles.label}>USERNAME</Text>
                <View style={styles.handleInputWrap}>
                  <Text style={styles.atPrefix}>@</Text>
                  <TextInput
                    style={styles.handleInput}
                    placeholder="devansh_09"
                    placeholderTextColor={NOTION.textSubtle}
                    value={username}
                    onChangeText={(val) =>
                      setUsername(val.toLowerCase().replace(/[^a-z0-9_]/g, ""))
                    }
                    autoCapitalize="none"
                    autoCorrect={false}
                    maxLength={20}
                    returnKeyType="next"
                    onSubmitEditing={() => displayNameRef.current?.focus()}
                  />
                </View>

                <Text style={styles.label}>DISPLAY NAME</Text>
                <TextInput
                  ref={displayNameRef}
                  style={styles.input}
                  placeholder="Devansh"
                  placeholderTextColor={NOTION.textSubtle}
                  value={displayName}
                  onChangeText={setDisplayName}
                  maxLength={32}
                  returnKeyType="next"
                  onSubmitEditing={() => emailRef.current?.focus()}
                />
              </>
            )}

            <Text style={styles.label}>EMAIL</Text>
            <TextInput
              ref={emailRef}
              style={styles.input}
              placeholder="you@college.edu"
              placeholderTextColor={NOTION.textSubtle}
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="next"
              onSubmitEditing={() => passwordRef.current?.focus()}
            />

            <View style={styles.pwHeader}>
              <Text style={styles.label}>PASSWORD</Text>
              <TouchableOpacity onPress={() => setShowPassword((p) => !p)}>
                <Text style={styles.showPwText}>
                  {showPassword ? "Hide" : "Show"}
                </Text>
              </TouchableOpacity>
            </View>
            <TextInput
              ref={passwordRef}
              style={styles.input}
              placeholder="Min 6 characters"
              placeholderTextColor={NOTION.textSubtle}
              value={password}
              onChangeText={setPassword}
              secureTextEntry={!showPassword}
              returnKeyType="done"
              onSubmitEditing={handleSubmit}
            />

            {error ? <Text style={styles.errorText}>{error}</Text> : null}

            <TouchableOpacity
              style={[
                styles.primaryBtn,
                { marginTop: 18 },
                loading && styles.btnDisabled,
              ]}
              disabled={loading}
              onPress={handleSubmit}
              activeOpacity={0.85}
            >
              {loading ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text style={styles.primaryBtnText}>
                  {step === "signup" ? "Create Account" : "Sign In"}
                </Text>
              )}
            </TouchableOpacity>

            {step === "signin" && (
              <TouchableOpacity
                style={styles.forgotBtn}
                onPress={handleResetPassword}
              >
                <Text style={styles.forgotText}>Forgot password?</Text>
              </TouchableOpacity>
            )}
          </View>

          <TouchableOpacity
            style={styles.switchLink}
            onPress={() => {
              fireHaptic("selection");
              setError("");
              setStep(step === "signup" ? "signin" : "signup");
            }}
          >
            <Text style={styles.ghostBtnText}>
              {step === "signup" ? "Already have an account? " : "New here? "}
              <Text style={styles.ghostBtnAccent}>
                {step === "signup" ? "Sign In" : "Claim @username"}
              </Text>
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: NOTION.bg,
  },
  flex: { flex: 1 },
  welcomeBody: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 20,
  },
  brandIcon: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: NOTION.blue,
    alignItems: "center",
    justifyContent: "center",
  },
  brandCheck: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "800",
  },
  brandName: {
    color: NOTION.text,
    fontSize: 18,
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  heroTitle: {
    fontSize: 34,
    fontWeight: "800",
    lineHeight: 40,
    letterSpacing: -0.8,
    color: NOTION.text,
  },
  heroAccent: {
    color: NOTION.blueText,
  },
  heroSub: {
    fontSize: 14,
    lineHeight: 21,
    color: NOTION.textMuted,
    marginTop: 12,
    marginBottom: 26,
  },
  previewCard: {
    backgroundColor: NOTION.surface,
    borderWidth: 1,
    borderColor: NOTION.border,
    borderRadius: 12,
    padding: 16,
  },
  previewHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 14,
  },
  previewHandle: {
    color: NOTION.textMuted,
    fontSize: 12,
    fontWeight: "600",
  },
  previewPill: {
    backgroundColor: NOTION.orangeBg,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
  },
  previewPillText: {
    color: NOTION.orange,
    fontSize: 11,
    fontWeight: "600",
  },
  previewGrid: {
    gap: 6,
    marginBottom: 16,
  },
  previewRow: {
    flexDirection: "row",
    gap: 6,
  },
  previewCell: {
    flex: 1,
    height: 22,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  previewDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.75)",
  },
  pillarRow: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderTopColor: NOTION.divider,
    paddingTop: 12,
  },
  pillarItem: {
    flex: 1,
    alignItems: "center",
  },
  pillarDivider: {
    width: 1,
    backgroundColor: NOTION.divider,
  },
  pillarTitle: {
    color: NOTION.text,
    fontSize: 12,
    fontWeight: "700",
  },
  pillarDesc: {
    color: NOTION.textSubtle,
    fontSize: 10,
    marginTop: 2,
  },
  welcomeFooter: {
    paddingHorizontal: 24,
    gap: 10,
  },
  formScroll: {
    flexGrow: 1,
    paddingHorizontal: 22,
    paddingTop: 16,
  },
  backBtn: {
    alignSelf: "flex-start",
    paddingVertical: 6,
    paddingRight: 12,
    marginBottom: 12,
  },
  backBtnText: {
    color: NOTION.textMuted,
    fontSize: 14,
    fontWeight: "500",
  },
  formTitle: {
    fontSize: 28,
    fontWeight: "700",
    letterSpacing: -0.5,
    color: NOTION.text,
  },
  formSub: {
    fontSize: 13,
    lineHeight: 19,
    color: NOTION.textMuted,
    marginTop: 6,
    marginBottom: 20,
  },
  card: {
    backgroundColor: NOTION.surface,
    borderWidth: 1,
    borderColor: NOTION.border,
    borderRadius: 10,
    padding: 18,
  },
  label: {
    fontSize: 10,
    fontWeight: "600",
    letterSpacing: 0.7,
    color: NOTION.textMuted,
    marginBottom: 6,
    marginTop: 10,
  },
  handleInputWrap: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: NOTION.bg,
    borderWidth: 1,
    borderColor: NOTION.border,
    borderRadius: 6,
    paddingHorizontal: 12,
  },
  atPrefix: {
    color: NOTION.blueText,
    fontSize: 16,
    fontWeight: "700",
    marginRight: 4,
  },
  handleInput: {
    flex: 1,
    color: NOTION.text,
    fontSize: 15,
    paddingVertical: 11,
  },
  input: {
    backgroundColor: NOTION.bg,
    borderWidth: 1,
    borderColor: NOTION.border,
    borderRadius: 6,
    color: NOTION.text,
    fontSize: 15,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  pwHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
  },
  showPwText: {
    color: NOTION.blueText,
    fontSize: 11,
    fontWeight: "600",
    marginBottom: 6,
  },
  errorText: {
    color: NOTION.red,
    fontSize: 12,
    marginTop: 12,
    lineHeight: 17,
  },
  primaryBtn: {
    backgroundColor: NOTION.blue,
    borderRadius: 8,
    paddingVertical: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  btnDisabled: {
    opacity: 0.65,
  },
  primaryBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "600",
  },
  ghostBtn: {
    paddingVertical: 10,
    alignItems: "center",
  },
  ghostBtnText: {
    color: NOTION.textMuted,
    fontSize: 13,
  },
  ghostBtnAccent: {
    color: NOTION.blueText,
    fontWeight: "600",
  },
  forgotBtn: {
    alignItems: "center",
    marginTop: 14,
  },
  forgotText: {
    color: NOTION.textMuted,
    fontSize: 12,
  },
  switchLink: {
    alignItems: "center",
    marginTop: 18,
  },
});

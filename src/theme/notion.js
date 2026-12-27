export const NOTION = {
  bg: "#191919",
  surface: "#202020",
  surfaceHover: "#262626",
  border: "#2F2F2F",
  divider: "#262626",
  text: "rgba(255, 255, 255, 0.87)",
  textMuted: "#9B9A97",
  textSubtle: "#6F6E69",
  blue: "#2383E2",
  blueText: "#529CCA",
  blueBg: "rgba(35, 131, 226, 0.16)",
  orange: "#FFA344",
  orangeBg: "rgba(217, 115, 13, 0.16)",
  green: "#4DAB9A",
  greenBg: "rgba(68, 131, 97, 0.18)",
  red: "#EB5757",
  redBg: "rgba(235, 87, 87, 0.15)",
  purple: "#9A6DD7",
  purpleBg: "rgba(154, 109, 215, 0.16)",
};

export const HEAT_COLORS = {
  empty: "#242424",
  zero: "#2D2525",
  low: "#1E3A35",
  mid: "#2A5B51",
  high: "#3B8473",
  full: "#4DAB9A",
};

export const getHeatColor = (entry) => {
  if (!entry) return HEAT_COLORS.empty;
  const pct =
    typeof entry.percentage === "number" ? entry.percentage : entry.pct;
  if (typeof pct !== "number") return HEAT_COLORS.empty;
  if (pct === 0) return HEAT_COLORS.zero;
  if (pct < 40) return HEAT_COLORS.low;
  if (pct < 80) return HEAT_COLORS.mid;
  if (pct < 100) return HEAT_COLORS.high;
  return HEAT_COLORS.full;
};

export const TONE_STYLES = {
  green: { bg: NOTION.greenBg, text: NOTION.green },
  blue: { bg: NOTION.blueBg, text: NOTION.blueText },
  orange: { bg: NOTION.orangeBg, text: NOTION.orange },
  red: { bg: NOTION.redBg, text: NOTION.red },
  purple: { bg: NOTION.purpleBg, text: NOTION.purple },
};

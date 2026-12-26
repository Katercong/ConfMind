export type ThemeId = "sky" | "scholar" | "cream" | "midnight";

export interface ThemeOption {
  id: ThemeId;
  name: string;
  shortName: string;
  desc: string;
  swatches: [string, string, string];
  isDark: boolean;
}

export const THEMES: ThemeOption[] = [
  {
    id: "scholar",
    name: "闽派书院新中式",
    shortName: "闽派书院",
    desc: "宣纸雅韵配朱砂印章与青瓷墨色（默认）",
    swatches: ["#F5F0E6", "#B63A2B", "#2B6B5E"],
    isDark: false,
  },
  {
    id: "sky",
    name: "晴空玻璃拟态",
    shortName: "晴空玻璃",
    desc: "通透蓝白毛玻璃与学术明快质感",
    swatches: ["#EAF4FF", "#1D6FE2", "#10B981"],
    isDark: false,
  },
  {
    id: "cream",
    name: "暖阳奶油手账",
    shortName: "暖阳手账",
    desc: "柔和奶油纸感与舒适会务卡片",
    swatches: ["#FBF6EC", "#E07A38", "#2E8B67"],
    isDark: false,
  },
  {
    id: "midnight",
    name: "书院夜灯墨韵",
    shortName: "书院夜灯",
    desc: "深墨夜色配温润暖金与紫霄夜景灯火",
    swatches: ["#121110", "#DCA35E", "#C95D4B"],
    isDark: true,
  },
];

const THEME_KEY = "confmind_theme_v1";

export function loadSavedTheme(): ThemeId {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved && THEMES.some((t) => t.id === saved)) {
      return saved as ThemeId;
    }
  } catch {
    // Ignore storage failures.
  }
  return "scholar";
}

export function applyTheme(id: ThemeId): void {
  document.documentElement.dataset.theme = id;
  try {
    localStorage.setItem(THEME_KEY, id);
  } catch {
    // Ignore storage failures.
  }
}

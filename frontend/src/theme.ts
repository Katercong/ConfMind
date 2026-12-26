export type ThemeId = "scholar" | "sky" | "cream" | "midnight";

export interface ThemeOption {
  id: ThemeId;
  name: string;
  shortName: string;
  desc: string;
  swatches: [string, string, string];
  isDark: boolean;
}

export const DEFAULT_THEME: ThemeId = "scholar";
export const THEME_STORAGE_KEY = "confmind_theme_v1";

export const THEMES: ThemeOption[] = [
  {
    id: "scholar",
    name: "闽派书院新中式",
    shortName: "闽派书院",
    desc: "宣纸素底配朱砂印红与竹青点缀，沉稳典雅",
    swatches: ["#F7F4ED", "#A93226", "#26695C"],
    isDark: false,
  },
  {
    id: "sky",
    name: "晴空玻璃",
    shortName: "晴空玻璃",
    desc: "通透晴蓝与清润翠绿，适合日常会务高对比度浏览",
    swatches: ["#F4F8FF", "#1D6FE2", "#0E7A57"],
    isDark: false,
  },
  {
    id: "cream",
    name: "暖阳手账",
    shortName: "暖阳手账",
    desc: "柔和米白纸感搭配暖橙与林绿，温和护眼",
    swatches: ["#FCF7EE", "#C9621F", "#257354"],
    isDark: false,
  },
  {
    id: "midnight",
    name: "书院夜灯",
    shortName: "书院夜灯",
    desc: "深墨夜色配琥珀金与松石青，适合夜间值守",
    swatches: ["#101012", "#DCA35E", "#6CC5AE"],
    isDark: true,
  },
];

export function isValidTheme(v: unknown): v is ThemeId {
  return v === "scholar" || v === "sky" || v === "cream" || v === "midnight";
}

export function isDarkTheme(id: ThemeId): boolean {
  return THEMES.find((theme) => theme.id === id)?.isDark ?? false;
}

export function loadSavedTheme(): ThemeId {
  if (typeof window === "undefined") {
    return DEFAULT_THEME;
  }
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isValidTheme(saved) ? saved : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

export function applyTheme(id: ThemeId): void {
  const resolved: ThemeId = isValidTheme(id) ? id : DEFAULT_THEME;

  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = resolved;
    document.documentElement.dataset.skin = resolved;
  }

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, resolved);
    } catch {
      // Ignore storage errors in restricted environments
    }
  }
}

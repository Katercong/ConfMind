import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Lock,
  Plus,
  RefreshCw,
  Sparkles,
  Unlock,
} from "lucide-react";
import { THEMES, type ThemeId } from "../theme";
import type { ConferenceSummary, NavTabId } from "../types";
import { SpringNavBar, type NavTabCounts } from "./SpringNavBar";

export interface TopBarProps {
  conferences: ConferenceSummary[];
  activeCode: string;
  onSelectConference: (code: string) => void;
  onOpenCreateConference: () => void;
  isOrganizerUnlocked: boolean;
  onAuthAction: () => void;
  onRefresh: () => void;
  refreshing: boolean;
  onOpenMuse: () => void;
  theme: ThemeId;
  onThemeChange: (id: ThemeId) => void;
  activeTab: NavTabId;
  onTabChange: (tab: NavTabId) => void;
  navCounts: NavTabCounts;
}

const THEME_COMPACT_LABELS: Record<ThemeId, string> = {
  scholar: "书院",
  sky: "晴空",
  cream: "手账",
  midnight: "夜灯",
};

export function TopBar({
  conferences,
  activeCode,
  onSelectConference,
  onOpenCreateConference,
  isOrganizerUnlocked,
  onAuthAction,
  onRefresh,
  refreshing,
  onOpenMuse,
  theme,
  onThemeChange,
  activeTab,
  onTabChange,
  navCounts,
}: TopBarProps) {
  const [confOpen, setConfOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);

  const confWrapRef = useRef<HTMLDivElement | null>(null);
  const themeWrapRef = useRef<HTMLDivElement | null>(null);

  const activeTheme = THEMES.find((item) => item.id === theme) ?? THEMES[0];

  useEffect(() => {
    if (!confOpen && !themeOpen) {
      return undefined;
    }

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (confOpen && confWrapRef.current && !confWrapRef.current.contains(target)) {
        setConfOpen(false);
      }
      if (themeOpen && themeWrapRef.current && !themeWrapRef.current.contains(target)) {
        setThemeOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setConfOpen(false);
        setThemeOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [confOpen, themeOpen]);

  return (
    <header className="cm-topbar">
      <div className="cm-topbar-inner">
        <div className="cm-topbar-left">
          <div className="cm-brand">
            <div className="cm-logo" aria-hidden="true">
              CM
            </div>
            <div className="cm-brand-line">
              <span className="cm-brand-title">ConfMind</span>
              <span className="cm-brand-tag">智会通</span>
            </div>
          </div>

          <span className="cm-topbar-div" aria-hidden="true" />

          <div ref={confWrapRef} className="cm-popover-wrap">
            <button
              type="button"
              className="cm-trigger-pill"
              data-testid="conference-switcher-btn"
              aria-expanded={confOpen}
              aria-haspopup="menu"
              onClick={() => {
                setConfOpen((prev) => !prev);
                setThemeOpen(false);
              }}
              title="切换当前会议或新建会议"
            >
              <span className="tabular">{activeCode || "选择会议"}</span>
              <ChevronDown size={13} aria-hidden="true" />
            </button>

            {confOpen ? (
              <div className="cm-popover-menu" role="menu" aria-label="会议切换菜单">
                {conferences.length === 0 ? (
                  <div className="cm-muted px-2.5 py-2">加载会议列表中...</div>
                ) : (
                  conferences.map((conf) => {
                    const isCurrent = conf.code === activeCode;
                    return (
                      <button
                        key={conf.code}
                        type="button"
                        role="menuitemradio"
                        aria-checked={isCurrent}
                        className={isCurrent ? "cm-conf-opt active" : "cm-conf-opt"}
                        onClick={() => {
                          setConfOpen(false);
                          if (conf.code !== activeCode) {
                            onSelectConference(conf.code);
                          }
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div className="tabular text-xs font-bold">{conf.code}</div>
                          <div className="truncate text-[11.5px] opacity-80">
                            {conf.title}
                          </div>
                        </div>
                        {isCurrent ? <Check size={14} aria-hidden="true" /> : null}
                      </button>
                    );
                  })
                )}

                <div className="cm-popover-foot">
                  <button
                    type="button"
                    className="cm-btn cm-btn-sm w-full justify-start"
                    data-testid="conference-create-btn"
                    onClick={() => {
                      setConfOpen(false);
                      onOpenCreateConference();
                    }}
                  >
                    <Plus size={14} aria-hidden="true" />
                    <span>+ 新建学术会议</span>
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <SpringNavBar
          activeTab={activeTab}
          onTabChange={onTabChange}
          counts={navCounts}
        />

        <div className="cm-topbar-right">
          <div ref={themeWrapRef} className="cm-popover-wrap">
            <button
              type="button"
              className="cm-trigger-pill"
              data-testid="theme-palette-btn"
              aria-expanded={themeOpen}
              aria-haspopup="dialog"
              aria-label="切换界面主题皮肤"
              onClick={() => {
                setThemeOpen((prev) => !prev);
                setConfOpen(false);
              }}
              title={`当前皮肤：${activeTheme.name}`}
            >
              <span
                className="cm-swatch-dot"
                style={{ backgroundColor: activeTheme.swatches[1] }}
                aria-hidden="true"
              />
              <span>{THEME_COMPACT_LABELS[activeTheme.id]}</span>
              <ChevronDown size={13} aria-hidden="true" />
            </button>

            {themeOpen ? (
              <div
                className="cm-popover-menu right cm-theme-popover"
                role="dialog"
                aria-label="主题皮肤调色盘"
              >
                <div className="mb-2 flex items-center justify-between px-1">
                  <span className="text-xs font-semibold" style={{ color: "var(--cm-ink)" }}>
                    界面皮肤
                  </span>
                  <span className="text-[11px]" style={{ color: "var(--cm-muted)" }}>
                    4 套雅致风格
                  </span>
                </div>
                <div className="cm-theme-grid">
                  {THEMES.map((item) => {
                    const isActive = item.id === theme;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`theme-option-${item.id}`}
                        className={isActive ? "cm-theme-card active" : "cm-theme-card"}
                        onClick={() => {
                          onThemeChange(item.id);
                          setThemeOpen(false);
                        }}
                      >
                        <div
                          className="cm-theme-strip"
                          style={{ backgroundColor: item.swatches[0] }}
                        >
                          <div
                            className="cm-theme-chip"
                            style={{
                              backgroundColor: item.isDark
                                ? "rgba(255, 255, 255, 0.08)"
                                : "rgba(255, 255, 255, 0.72)",
                            }}
                          >
                            <span
                              className="cm-theme-bar"
                              style={{ backgroundColor: item.swatches[1] }}
                            />
                          </div>
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: item.swatches[2] }}
                          />
                        </div>
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold">{item.shortName}</span>
                          {isActive ? (
                            <Check
                              size={13}
                              style={{ color: "var(--cm-accent)" }}
                              aria-hidden="true"
                            />
                          ) : null}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>

          <button
            type="button"
            className={
              isOrganizerUnlocked
                ? "cm-trigger-pill cm-trigger-pill-ok"
                : "cm-trigger-pill"
            }
            data-testid="organizer-lock-btn"
            onClick={onAuthAction}
            title={
              isOrganizerUnlocked
                ? "已解锁主办方管理权限，点击可锁定退出"
                : "点击输入主办方管理口令以解锁敏感数据与写操作"
            }
          >
            {isOrganizerUnlocked ? (
              <>
                <Unlock size={13} aria-hidden="true" />
                <span>已解锁</span>
              </>
            ) : (
              <>
                <Lock size={13} aria-hidden="true" />
                <span>锁定</span>
              </>
            )}
          </button>

          <button
            type="button"
            className="cm-trigger-pill cm-trigger-pill-icon"
            data-testid="refresh-btn"
            onClick={onRefresh}
            disabled={refreshing}
            aria-label="刷新数据"
            title="刷新当前会议数据"
          >
            <RefreshCw
              size={14}
              className={refreshing ? "cm-spin" : undefined}
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            className="cm-btn cm-btn-sm cm-btn-primary"
            data-testid="open-muse-btn"
            onClick={onOpenMuse}
            title="打开智会 Muse AI 会务助手"
          >
            <Sparkles size={13} aria-hidden="true" />
            <span>智会 Muse</span>
          </button>
        </div>
      </div>
    </header>
  );
}

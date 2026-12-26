import { Lock, Plus, RefreshCw, Sparkles, Unlock } from "lucide-react";
import { THEMES, type ThemeId } from "../theme";
import type { ConferenceSummary } from "../types";
import { SpringSegment, type SegmentOption } from "./SpringSegment";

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
}

const THEME_OPTIONS: SegmentOption<ThemeId>[] = THEMES.map((t) => ({
  id: t.id,
  label: t.shortName,
  title: t.desc,
  swatch: t.swatches[1],
}));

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
}: TopBarProps) {
  return (
    <header className="cm-topbar">
      <div className="cm-topbar-inner">
        <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
          <div className="cm-logo" aria-hidden="true">
            CM
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="cm-brand-title">ConfMind 智会通</div>
            <div className="cm-brand-sub">学术会议会务服务系统 · 闽派学术雅致版</div>
          </div>
        </div>

        <div className="cm-topbar-controls">
          <select
            className="cm-select"
            aria-label="切换当前会议"
            value={activeCode}
            onChange={(event) => onSelectConference(event.target.value)}
            disabled={conferences.length === 0}
          >
            {conferences.length === 0 ? (
              <option value={activeCode}>加载会议列表中...</option>
            ) : (
              conferences.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} · {c.title}
                </option>
              ))
            )}
          </select>

          <button
            type="button"
            className="cm-btn cm-btn-sm"
            onClick={onOpenCreateConference}
            title="新建学术会议"
          >
            <Plus size={14} aria-hidden="true" />
            <span>新建会议</span>
          </button>

          <button
            type="button"
            className={isOrganizerUnlocked ? "cm-btn cm-btn-sm cm-btn-ok" : "cm-btn cm-btn-sm"}
            onClick={onAuthAction}
            title={
              isOrganizerUnlocked
                ? "已解锁主办方管理权限，点击可锁定退出"
                : "点击输入主办方管理口令以解锁敏感数据与写操作"
            }
          >
            {isOrganizerUnlocked ? (
              <>
                <Unlock size={14} aria-hidden="true" />
                <span>主办方已解锁</span>
              </>
            ) : (
              <>
                <Lock size={14} aria-hidden="true" />
                <span>主办方已锁定</span>
              </>
            )}
          </button>

          <button
            type="button"
            className="cm-btn cm-btn-sm"
            onClick={onRefresh}
            disabled={refreshing}
            aria-label="刷新当前会议数据"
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
            onClick={onOpenMuse}
            title="打开智会 Muse AI 会务助手"
          >
            <Sparkles size={14} aria-hidden="true" />
            <span>智会 Muse</span>
          </button>

          <SpringSegment<ThemeId>
            options={THEME_OPTIONS}
            value={theme}
            onChange={onThemeChange}
            ariaLabel="切换界面主题风格"
          />

          <span className="cm-sim-inline" title="当前展示为虚构模拟演示数据，与真实业务隔离">
            模拟演示数据 · 隐私隔离已开启
          </span>
        </div>
      </div>
    </header>
  );
}

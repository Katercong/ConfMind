import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  FileText,
  QrCode,
  Sparkles,
  Users,
} from "lucide-react";
import {
  ApiError,
  DEFAULT_CONFERENCE_CODE,
  clearOrganizerToken,
  createConference,
  getConferenceOverview,
  listConferences,
  loadOrganizerToken,
  saveOrganizerToken,
  verifyOrganizerToken,
} from "./api/client";
import { AgendaPanel } from "./components/AgendaPanel";
import { CheckinPanel } from "./components/CheckinPanel";
import { CommandPill } from "./components/CommandPill";
import { CreateConferenceModal } from "./components/CreateConferenceModal";
import { MaterialsPanel } from "./components/MaterialsPanel";
import { ModalFrame } from "./components/ModalFrame";
import { MuseSidebar } from "./components/MuseSidebar";
import { OverviewBoard, type PopupBoardKey } from "./components/OverviewBoard";
import { RegistrationsPanel } from "./components/RegistrationsPanel";
import type { NavTabCounts } from "./components/SpringNavBar";
import { EmptyState, ErrorRetryState, LoadingSkeleton } from "./components/StatePanels";
import { ToastStack, useToasts } from "./components/ToastStack";
import { TopBar } from "./components/TopBar";
import { UnlockModal } from "./components/UnlockModal";
import { THEMES, applyTheme, loadSavedTheme, type ThemeId } from "./theme";
import type {
  ConferenceCreate,
  ConferenceOverview,
  ConferenceSummary,
  NavTabId,
} from "./types";

const ACTIVE_CONF_STORAGE_KEY = "confmind_active_conf_v1";

interface BoardMeta {
  title: string;
  subtitle: string;
}

const BOARD_META: Record<PopupBoardKey, BoardMeta> = {
  agenda: {
    title: "议程排期管理",
    subtitle: "维护大会议程场次、报告人、分会场与时间排期",
  },
  registrations: {
    title: "参会报名审核",
    subtitle: "检索参会名单、新增报名、切换状态与导出 CSV 名录",
  },
  checkin: {
    title: "现场核销签到台",
    subtitle: "输入签到码或扫码核销参会资格，实时同步签到率",
  },
  materials: {
    title: "资料与公告中心",
    subtitle: "管理会议手册、汇报幻灯片、下载计数与会务公告",
  },
};

function loadSavedActiveCode(): string {
  if (typeof window === "undefined") {
    return DEFAULT_CONFERENCE_CODE;
  }
  try {
    const saved = window.sessionStorage.getItem(ACTIVE_CONF_STORAGE_KEY);
    return saved && saved.trim().length > 0 ? saved.trim() : DEFAULT_CONFERENCE_CODE;
  } catch {
    return DEFAULT_CONFERENCE_CODE;
  }
}

function saveActiveCode(code: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.setItem(ACTIVE_CONF_STORAGE_KEY, code);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    return err.detail || err.message || fallback;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

export default function App() {
  const [theme, setTheme] = useState<ThemeId>(loadSavedTheme);
  const [activeTab, setActiveTab] = useState<NavTabId>("overview");
  const [popupBoard, setPopupBoard] = useState<PopupBoardKey | null>(null);
  const [checkinPresetCode, setCheckinPresetCode] = useState<string>("");

  const [conferences, setConferences] = useState<ConferenceSummary[]>([]);
  const [activeCode, setActiveCode] = useState<string>(loadSavedActiveCode);
  const activeCodeRef = useRef(activeCode);
  const overviewSeq = useRef(0);
  const [refreshSeq, setRefreshSeq] = useState(0);
  const [overview, setOverview] = useState<ConferenceOverview | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [organizerToken, setOrganizerToken] = useState<string>(loadOrganizerToken);
  const [organizerUnlocked, setOrganizerUnlocked] = useState<boolean>(false);
  const [unlockOpen, setUnlockOpen] = useState<boolean>(false);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [createConfOpen, setCreateConfOpen] = useState<boolean>(false);
  const [museOpen, setMuseOpen] = useState<boolean>(false);

  const { toasts, pushToast, dismissToast, pauseAll, resumeAll } = useToasts();

  const selectCode = useCallback((code: string) => {
    activeCodeRef.current = code;
    setActiveCode(code);
    saveActiveCode(code);
    setOverview(null);
    setError(null);
    setPopupBoard(null);
    setCheckinPresetCode("");
  }, []);

  useEffect(() => {
    let cancelled = false;

    const savedToken = loadOrganizerToken().trim();
    if (savedToken) {
      void verifyOrganizerToken(savedToken)
        .then(() => {
          if (!cancelled) {
            setOrganizerToken(savedToken);
            setOrganizerUnlocked(true);
          }
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          if (err instanceof ApiError && err.isUnauthorized) {
            clearOrganizerToken();
            setOrganizerToken("");
            setOrganizerUnlocked(false);
          }
        });
    }

    const bootstrap = async () => {
      const seq = ++overviewSeq.current;
      const stale = () => cancelled || seq !== overviewSeq.current;
      setLoading(true);
      setError(null);
      try {
        const list = await listConferences();
        if (stale()) return;
        setConferences(list);

        let targetCode = loadSavedActiveCode();
        if (list.length > 0 && !list.some((item) => item.code === targetCode)) {
          targetCode = list[0].code;
          selectCode(targetCode);
        }

        try {
          const data = await getConferenceOverview(targetCode);
          if (stale()) return;
          setOverview(data);
        } catch (overviewErr) {
          if (stale()) return;
          if (
            overviewErr instanceof ApiError &&
            overviewErr.isNotFound &&
            list.length > 0 &&
            list[0].code !== targetCode
          ) {
            const fallbackCode = list[0].code;
            selectCode(fallbackCode);
            const fallbackData = await getConferenceOverview(fallbackCode);
            if (stale()) return;
            setOverview(fallbackData);
          } else {
            throw overviewErr;
          }
        }
      } catch (err) {
        if (stale()) return;
        setError(extractErrorMessage(err, "无法连接后端服务，请确认后端已启动。"));
      } finally {
        if (!stale()) {
          setLoading(false);
        }
      }
    };

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, [selectCode]);

  const handleThemeChange = useCallback(
    (next: ThemeId) => {
      setTheme(next);
      applyTheme(next);
      const label = THEMES.find((item) => item.id === next)?.name ?? next;
      pushToast({
        tone: "info",
        title: `已切换为「${label}」皮肤`,
      });
    },
    [pushToast]
  );

  const handleSelectConference = useCallback(
    async (code: string, created = false) => {
      const seq = ++overviewSeq.current;
      selectCode(code);
      setLoading(true);
      setRefreshing(true);
      try {
        const data = await getConferenceOverview(code);
        if (seq !== overviewSeq.current) return;
        setOverview(data);
        pushToast({
          tone: "ok",
          title: created ? `已创建并切换至会议 ${code}` : `已切换至会议 ${code}`,
        });
      } catch (err) {
        if (seq !== overviewSeq.current) return;
        const msg = extractErrorMessage(err, `加载会议 ${code} 失败`);
        setError(msg);
        pushToast({
          tone: "bad",
          title: "切换会议失败",
          detail: msg,
        });
      } finally {
        if (seq === overviewSeq.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [pushToast, selectCode]
  );

  const handleAuthAction = useCallback(() => {
    if (organizerUnlocked) {
      clearOrganizerToken();
      setOrganizerToken("");
      setOrganizerUnlocked(false);
      pushToast({
        tone: "info",
        title: "已切换为只读浏览模式",
      });
      return;
    }
    setUnlockOpen(true);
  }, [organizerUnlocked, pushToast]);

  const handleCloseUnlock = useCallback(() => {
    setUnlockOpen(false);
    setPendingAction(null);
  }, []);

  const handleRequestUnlock = useCallback((afterUnlock?: () => void) => {
    if (afterUnlock) {
      setPendingAction(() => afterUnlock);
    } else {
      setPendingAction(null);
    }
    setUnlockOpen(true);
  }, []);

  const onUnauthorized = useCallback((afterUnlock?: () => void) => {
    clearOrganizerToken();
    setOrganizerToken("");
    setOrganizerUnlocked(false);
    handleRequestUnlock(afterUnlock);
  }, [handleRequestUnlock]);

  const handleVerifyToken = useCallback(
    async (token: string) => {
      await verifyOrganizerToken(token);
      saveOrganizerToken(token);
      setOrganizerToken(token);
      setOrganizerUnlocked(true);
      pushToast({
        tone: "ok",
        title: "主办方管理权限已解锁",
      });
      const action = pendingAction;
      if (action) {
        setPendingAction(null);
        action();
      }
    },
    [pendingAction, pushToast]
  );

  const handleOpenCreateConference = useCallback(() => {
    if (!organizerUnlocked) {
      setPendingAction(() => () => setCreateConfOpen(true));
      setUnlockOpen(true);
      pushToast({
        tone: "warn",
        title: "新建会议需先验证主办方口令",
      });
      return;
    }
    setCreateConfOpen(true);
  }, [organizerUnlocked, pushToast]);

  const handleCreateConference = useCallback(
    async (payload: ConferenceCreate): Promise<ConferenceSummary> => {
      const seq = overviewSeq.current;
      const created = await createConference(payload);
      const list = await listConferences();
      if (seq === overviewSeq.current) {
        setConferences(list);
        await handleSelectConference(created.code, true);
      }
      return created;
    },
    [handleSelectConference]
  );

  const loadOverview = useCallback(async (manual: boolean) => {
    if (activeCode !== activeCodeRef.current) return false;
    const seq = ++overviewSeq.current;
    if (manual) {
      setRefreshing(true);
      setRefreshSeq((prev) => prev + 1);
    }
    try {
      const [list, data] = await Promise.all([
        listConferences(),
        getConferenceOverview(activeCode),
      ]);
      if (seq !== overviewSeq.current) return false;
      setConferences(list);
      setOverview(data);
      setError(null);
      if (manual) pushToast({ tone: "ok", title: "会议数据已刷新" });
      return true;
    } catch (err) {
      if (seq !== overviewSeq.current) return false;
      const msg = extractErrorMessage(err, manual ? "无法连接后端服务，请稍后重试。" : "后台同步会议统计失败");
      if (manual) setError(msg);
      pushToast({
        tone: manual ? "bad" : "warn",
        title: manual ? "刷新失败" : "统计同步提醒",
        detail: msg,
      });
      return false;
    } finally {
      if (seq === overviewSeq.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [activeCode, pushToast]);

  const handleRefresh = useCallback(() => loadOverview(true), [loadOverview]);
  const handleBoardChanged = useCallback(() => loadOverview(false), [loadOverview]);

  const handleQuickCheckin = useCallback(
    (code: string) => {
      setCheckinPresetCode(code);
      if (popupBoard === "registrations") {
        setPopupBoard("checkin");
        return;
      }
      setPopupBoard(null);
      setActiveTab("checkin");
    },
    [popupBoard]
  );

  const handleOpenMuse = useCallback(() => {
    setMuseOpen(true);
  }, []);

  const handleCloseMuse = useCallback(() => {
    setMuseOpen(false);
  }, []);

  const handleCommandOpenBoard = useCallback((board: PopupBoardKey) => {
    setPopupBoard(board);
  }, []);

  const handleMuseOpenBoard = useCallback(
    (board: PopupBoardKey) => {
      setMuseOpen(false);
      if (activeTab === "overview") {
        setPopupBoard(board);
      } else {
        setActiveTab(board);
      }
    },
    [activeTab]
  );

  const museContextLabel = popupBoard
    ? popupBoard === "agenda"
      ? "议程管理弹窗"
      : popupBoard === "registrations"
        ? "报名审核弹窗"
        : popupBoard === "checkin"
          ? "现场核销弹窗"
          : "资料与公告弹窗"
    : activeTab === "overview"
      ? "会议总览"
      : activeTab === "agenda"
        ? "议程管理"
        : activeTab === "registrations"
          ? "报名审核"
          : activeTab === "checkin"
            ? "现场核销"
            : "资料与公告";

  const handleQuickCopyCode = useCallback(
    (code: string) => {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        void navigator.clipboard
          .writeText(code)
          .then(() => {
            pushToast({
              tone: "ok",
              title: `已复制会议码 ${code}`,
            });
          })
          .catch(() => {
            pushToast({
              tone: "info",
              title: `会议码：${code}`,
              detail: "当前浏览器环境不支持自动写入剪贴板，请手动复制。",
            });
          });
        return;
      }
      pushToast({
        tone: "info",
        title: `会议码：${code}`,
      });
    },
    [pushToast]
  );

  const stats = overview?.conference.stats;
  const navCounts: NavTabCounts = {
    overview: stats?.announcement_count ?? 0,
    agenda: stats?.session_count ?? 0,
    registrations: stats?.registration_count ?? 0,
    checkin: stats ? `${stats.checked_in_count}/${stats.registration_count}` : "0/0",
    materials: stats?.material_count ?? 0,
  };

  const renderBoardPanel = (board: PopupBoardKey) => {
    if (!overview) return null;
    const { conference, sessions, registrations, materials, announcements } = overview;

    switch (board) {
      case "agenda":
        return (
          <AgendaPanel
            conferenceCode={conference.code}
            sessions={sessions}
            isOrganizerUnlocked={organizerUnlocked}
            onUnauthorized={onUnauthorized}
            onRequestUnlock={handleRequestUnlock}
            onChanged={handleBoardChanged}
            onToast={pushToast}
          />
        );
      case "registrations":
        return (
          <RegistrationsPanel
            refreshSeq={refreshSeq}
            conferenceCode={conference.code}
            overviewCount={conference.stats.registration_count}
            checkedInCount={conference.stats.checked_in_count}
            isOrganizerUnlocked={organizerUnlocked}
            onUnauthorized={onUnauthorized}
            onRequestUnlock={handleRequestUnlock}
            onChanged={handleBoardChanged}
            onToast={pushToast}
            onQuickCheckin={handleQuickCheckin}
          />
        );
      case "checkin":
        return (
          <CheckinPanel
            conferenceCode={conference.code}
            sampleRegistrations={registrations}
            initialCode={checkinPresetCode}
            onChanged={handleBoardChanged}
            onToast={pushToast}
          />
        );
      case "materials":
        return (
          <MaterialsPanel
            conferenceCode={conference.code}
            materials={materials}
            announcements={announcements}
            sessions={sessions}
            isOrganizerUnlocked={organizerUnlocked}
            onUnauthorized={onUnauthorized}
            onRequestUnlock={handleRequestUnlock}
            onChanged={handleBoardChanged}
            onToast={pushToast}
          />
        );
    }
  };

  const renderStandaloneHeader = (board: PopupBoardKey) => {
    const meta = BOARD_META[board];
    const icon =
      board === "agenda" ? (
        <CalendarClock size={18} aria-hidden="true" />
      ) : board === "registrations" ? (
        <Users size={18} aria-hidden="true" />
      ) : board === "checkin" ? (
        <QrCode size={18} aria-hidden="true" />
      ) : (
        <FileText size={18} aria-hidden="true" />
      );

    return (
      <div className="cm-card flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            {icon}
            <h2 className="text-base font-bold theme-ink-primary">{meta.title}</h2>
            <span className="cm-badge cm-badge-accent">{overview?.conference.code}</span>
          </div>
          <p className="mt-1 text-xs theme-ink-secondary">{meta.subtitle}</p>
        </div>
        <button
          type="button"
          className="cm-btn cm-btn-sm"
          onClick={() => setActiveTab("overview")}
        >
          <ArrowLeft size={14} aria-hidden="true" />
          <span>返回总览</span>
        </button>
      </div>
    );
  };

  const renderTabContent = () => {
    if (!overview) return null;

    if (activeTab === "overview") {
      return (
        <>
          <OverviewBoard
            overview={overview}
            theme={theme}
            onOpenBoard={setPopupBoard}
            onNavigateTab={setActiveTab}
            onQuickCopyCode={handleQuickCopyCode}
            isOrganizerUnlocked={organizerUnlocked}
          />

          <div className="cm-card flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs theme-ink-secondary">
              <Sparkles size={16} aria-hidden="true" />
              <span className="font-medium theme-ink-primary">
                PTU 会务工作台 · Web 全功能就绪
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="cm-btn cm-btn-sm cm-btn-primary"
                onClick={handleOpenMuse}
              >
                <Sparkles size={13} aria-hidden="true" />
                <span>唤起智会 Muse</span>
              </button>
              <button
                type="button"
                className="cm-btn cm-btn-sm"
                onClick={() => {
                  window.dispatchEvent(
                    new KeyboardEvent("keydown", { key: "k", ctrlKey: true })
                  );
                }}
              >
                <span>快捷键 Ctrl+K</span>
              </button>
            </div>
          </div>
        </>
      );
    }

    return (
      <>
        {renderStandaloneHeader(activeTab)}
        {renderBoardPanel(activeTab)}
      </>
    );
  };

  const activeBoardMeta = popupBoard ? BOARD_META[popupBoard] : null;

  return (
    <div className="cm-app">
      <TopBar
        conferences={conferences}
        activeCode={activeCode}
        onSelectConference={(code) => void handleSelectConference(code)}
        onOpenCreateConference={handleOpenCreateConference}
        isOrganizerUnlocked={organizerUnlocked}
        onAuthAction={handleAuthAction}
        onRefresh={() => void handleRefresh()}
        refreshing={refreshing}
        onOpenMuse={handleOpenMuse}
        theme={theme}
        onThemeChange={handleThemeChange}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        navCounts={navCounts}
      />

      <main className="cm-shell">

        {loading && !overview ? (
          <LoadingSkeleton />
        ) : error && !overview ? (
          <ErrorRetryState
            title="无法加载会议数据"
            message={error}
            hint="uv run python -m confmind.cli"
            onRetry={() => void handleRefresh()}
            retrying={refreshing}
          />
        ) : !overview ? (
          <EmptyState
            title="暂无可展示的会议"
            description="请确认后端已初始化演示会议或点击重新加载。"
            actionLabel="重新加载"
            onAction={() => void handleRefresh()}
          />
        ) : (
          <section key={`${activeCode}-${activeTab}`} className="cm-panel cm-view-in">
            {error ? (
              <div
                className="cm-card flex flex-wrap items-center justify-between gap-3"
                role="alert"
                style={{ borderColor: "var(--cm-warn)" }}
              >
                <div className="flex items-center gap-2 text-xs theme-ink-primary">
                  <AlertTriangle
                    size={15}
                    style={{ color: "var(--cm-warn)" }}
                    aria-hidden="true"
                  />
                  <span>后台刷新失败（当前展示最近一次缓存数据）：{error}</span>
                </div>
                <button
                  type="button"
                  className="cm-btn cm-btn-sm"
                  onClick={() => void handleRefresh()}
                  disabled={refreshing}
                >
                  重试
                </button>
              </div>
            ) : null}

            {renderTabContent()}

            {overview.conference.is_demo ? (
              <footer className="cm-workspace-footer" data-testid="workspace-footer">
                <span>模拟演示数据 · 隐私隔离已开启</span>
                <span>PTU 学术会议会务服务系统 · Web 主办方工作台</span>
              </footer>
            ) : null}
          </section>
        )}
      </main>

      <CommandPill
        overview={overview}
        isOrganizerUnlocked={organizerUnlocked}
        onOpenBoard={handleCommandOpenBoard}
        onNavigateTab={setActiveTab}
        onOpenMuse={handleOpenMuse}
        onOpenCreateConference={handleOpenCreateConference}
        onAuthAction={handleAuthAction}
        onQuickCheckin={handleQuickCheckin}
      />

      <ModalFrame
        open={popupBoard !== null && overview !== null}
        width="lg"
        title={activeBoardMeta?.title ?? ""}
        subtitle={
          overview && activeBoardMeta
            ? `${overview.conference.code} · ${activeBoardMeta.subtitle}`
            : undefined
        }
        onClose={() => setPopupBoard(null)}
        headerExtra={
          <button
            type="button"
            className="cm-btn cm-btn-sm"
            onClick={() => {
              if (!popupBoard) return;
              setActiveTab(popupBoard);
              setPopupBoard(null);
            }}
          >
            展开为独立分栏
          </button>
        }
      >
        {popupBoard ? renderBoardPanel(popupBoard) : null}
      </ModalFrame>

      <MuseSidebar
        open={museOpen}
        onClose={handleCloseMuse}
        overview={overview}
        contextLabel={museContextLabel}
        isOrganizerUnlocked={organizerUnlocked}
        onUnauthorized={onUnauthorized}
        onRequestUnlock={handleRequestUnlock}
        onChanged={handleBoardChanged}
        onOpenBoard={handleMuseOpenBoard}
        onToast={pushToast}
      />

      <ToastStack
        toasts={toasts}
        onDismiss={dismissToast}
        onPauseAll={pauseAll}
        onResumeAll={resumeAll}
      />

      <UnlockModal
        open={unlockOpen}
        onClose={handleCloseUnlock}
        onVerify={handleVerifyToken}
        initialToken={organizerToken}
      />

      <CreateConferenceModal
        open={createConfOpen}
        onClose={() => setCreateConfOpen(false)}
        onUnauthorized={onUnauthorized}
        onCreate={handleCreateConference}
      />
    </div>
  );
}

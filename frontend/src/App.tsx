import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  FileText,
  Lock,
  MapPin,
  Megaphone,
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
import { CreateConferenceModal } from "./components/CreateConferenceModal";
import { SpringNavBar, type NavTabCounts } from "./components/SpringNavBar";
import { EmptyState, ErrorRetryState, LoadingSkeleton } from "./components/StatePanels";
import { ToastStack, useToasts } from "./components/ToastStack";
import { TopBar } from "./components/TopBar";
import { UnlockModal } from "./components/UnlockModal";
import { THEMES, applyTheme, isDarkTheme, loadSavedTheme, type ThemeId } from "./theme";
import type {
  ConferenceCreate,
  ConferenceOverview,
  ConferenceSummary,
  NavTabId,
} from "./types";

const ACTIVE_CONF_STORAGE_KEY = "confmind_active_conf_v1";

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
  const [conferences, setConferences] = useState<ConferenceSummary[]>([]);
  const [activeCode, setActiveCode] = useState<string>(loadSavedActiveCode);
  const [overview, setOverview] = useState<ConferenceOverview | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [organizerToken, setOrganizerToken] = useState<string>(loadOrganizerToken);
  const [organizerUnlocked, setOrganizerUnlocked] = useState<boolean>(false);
  const [unlockOpen, setUnlockOpen] = useState<boolean>(false);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [createConfOpen, setCreateConfOpen] = useState<boolean>(false);

  const { toasts, pushToast, dismissToast, pauseAll, resumeAll } = useToasts();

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
      setLoading(true);
      setError(null);
      try {
        const list = await listConferences();
        if (cancelled) return;
        setConferences(list);

        let targetCode = loadSavedActiveCode();
        if (list.length > 0 && !list.some((item) => item.code === targetCode)) {
          targetCode = list[0].code;
          setActiveCode(targetCode);
          saveActiveCode(targetCode);
        }

        try {
          const data = await getConferenceOverview(targetCode);
          if (cancelled) return;
          setOverview(data);
        } catch (overviewErr) {
          if (
            overviewErr instanceof ApiError &&
            overviewErr.isNotFound &&
            list.length > 0 &&
            list[0].code !== targetCode
          ) {
            const fallbackCode = list[0].code;
            setActiveCode(fallbackCode);
            saveActiveCode(fallbackCode);
            const fallbackData = await getConferenceOverview(fallbackCode);
            if (cancelled) return;
            setOverview(fallbackData);
          } else {
            throw overviewErr;
          }
        }
      } catch (err) {
        if (cancelled) return;
        setError(extractErrorMessage(err, "无法连接后端服务，请确认后端已启动。"));
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, []);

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
    async (code: string) => {
      setActiveCode(code);
      saveActiveCode(code);
      setRefreshing(true);
      try {
        const data = await getConferenceOverview(code);
        setOverview(data);
        setError(null);
        pushToast({
          tone: "ok",
          title: `已切换至会议 ${code}`,
        });
      } catch (err) {
        const msg = extractErrorMessage(err, `加载会议 ${code} 失败`);
        setError(msg);
        pushToast({
          tone: "bad",
          title: "切换会议失败",
          detail: msg,
        });
      } finally {
        setRefreshing(false);
      }
    },
    [pushToast]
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
      const created = await createConference(payload);
      const list = await listConferences();
      setConferences(list);
      setActiveCode(created.code);
      saveActiveCode(created.code);
      const nextOverview = await getConferenceOverview(created.code);
      setOverview(nextOverview);
      setError(null);
      pushToast({
        tone: "ok",
        title: `已创建并切换至会议 ${created.code}`,
      });
      return created;
    },
    [pushToast]
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const [list, data] = await Promise.all([
        listConferences(),
        getConferenceOverview(activeCode),
      ]);
      setConferences(list);
      setOverview(data);
      setError(null);
      pushToast({
        tone: "ok",
        title: "会议数据已刷新",
      });
    } catch (err) {
      const msg = extractErrorMessage(err, "无法连接后端服务，请稍后重试。");
      setError(msg);
      pushToast({
        tone: "bad",
        title: "刷新失败",
        detail: msg,
      });
    } finally {
      setRefreshing(false);
    }
  }, [activeCode, pushToast]);

  const stats = overview?.conference.stats;
  const navCounts: NavTabCounts = {
    overview: stats?.announcement_count ?? 0,
    agenda: stats?.session_count ?? 0,
    registrations: stats?.registration_count ?? 0,
    checkin: stats ? `${stats.checked_in_count}/${stats.registration_count}` : "0/0",
    materials: stats?.material_count ?? 0,
  };

  const darkMode = isDarkTheme(theme);
  const bannerSrc = darkMode
    ? "/campus/zixiao-library-night.jpg"
    : "/campus/zixiao-library-banner.jpg";

  const renderTabContent = () => {
    if (!overview) return null;
    const { conference, sessions, registrations, materials, announcements } = overview;

    if (activeTab === "overview") {
      return (
        <>
          <div className="cm-card p-0 overflow-hidden">
            <div className="relative h-52 w-full overflow-hidden sm:h-60">
              <img
                src={bannerSrc}
                alt="PTU 紫霄学术报告厅视觉图"
                className="h-full w-full object-cover object-center"
              />
              <div
                className="absolute inset-0"
                style={{
                  background: darkMode
                    ? "linear-gradient(180deg, rgba(16,16,18,0.22) 0%, rgba(16,16,18,0.88) 100%)"
                    : "linear-gradient(180deg, rgba(247,244,237,0.14) 0%, rgba(24,20,16,0.78) 100%)",
                }}
              />
              <div className="absolute inset-x-0 bottom-0 p-5 text-white sm:p-6">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="cm-badge cm-badge-accent bg-white/90 text-slate-900">
                    {conference.code}
                  </span>
                  {conference.is_demo ? (
                    <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-medium backdrop-blur-sm">
                      模拟演示会议数据
                    </span>
                  ) : null}
                  <span className="rounded-full bg-black/30 px-2.5 py-0.5 text-xs backdrop-blur-sm">
                    {conference.organizer}
                  </span>
                </div>
                <h1 className="mt-2 text-xl font-bold tracking-tight sm:text-2xl">
                  {conference.title}
                </h1>
                {conference.subtitle ? (
                  <p className="mt-1 text-xs text-white/85 sm:text-sm">{conference.subtitle}</p>
                ) : null}
                <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-white/90 sm:text-sm">
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin size={14} aria-hidden="true" />
                    <span>{conference.venue}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 tabular">
                    <CalendarClock size={14} aria-hidden="true" />
                    <span>
                      {conference.start_date} 至 {conference.end_date}
                    </span>
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <button
              type="button"
              className="cm-card cm-card-interactive text-left"
              onClick={() => setActiveTab("registrations")}
            >
              <div className="flex items-center justify-between text-xs theme-ink-muted">
                <span>报名人数</span>
                <Users size={15} aria-hidden="true" />
              </div>
              <div className="mt-2 text-2xl font-bold tabular theme-ink-primary">
                {conference.stats.registration_count}
              </div>
              <div className="mt-1 text-xs theme-ink-secondary">点击前往报名审核</div>
            </button>

            <button
              type="button"
              className="cm-card cm-card-interactive text-left"
              onClick={() => setActiveTab("checkin")}
            >
              <div className="flex items-center justify-between text-xs theme-ink-muted">
                <span>已核销人数</span>
                <CheckCircle2 size={15} aria-hidden="true" />
              </div>
              <div className="mt-2 text-2xl font-bold tabular theme-ink-primary">
                {conference.stats.checked_in_count}
                <span className="ml-1.5 text-xs font-medium theme-ink-muted">
                  ({conference.stats.checkin_rate}%)
                </span>
              </div>
              <div className="mt-1 text-xs theme-ink-secondary">点击前往现场核销</div>
            </button>

            <button
              type="button"
              className="cm-card cm-card-interactive text-left"
              onClick={() => setActiveTab("agenda")}
            >
              <div className="flex items-center justify-between text-xs theme-ink-muted">
                <span>大会议程</span>
                <CalendarClock size={15} aria-hidden="true" />
              </div>
              <div className="mt-2 text-2xl font-bold tabular theme-ink-primary">
                {conference.stats.session_count}
              </div>
              <div className="mt-1 text-xs theme-ink-secondary">点击查看议程排期</div>
            </button>

            <button
              type="button"
              className="cm-card cm-card-interactive text-left"
              onClick={() => setActiveTab("materials")}
            >
              <div className="flex items-center justify-between text-xs theme-ink-muted">
                <span>会议资料</span>
                <FileText size={15} aria-hidden="true" />
              </div>
              <div className="mt-2 text-2xl font-bold tabular theme-ink-primary">
                {conference.stats.material_count}
              </div>
              <div className="mt-1 text-xs theme-ink-secondary">点击查看资料与公告</div>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="cm-card space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold theme-ink-primary">
                  <CalendarClock size={16} aria-hidden="true" />
                  <span>实时议程概览</span>
                </div>
                <span className="cm-badge tabular">{sessions.length} 场议程</span>
              </div>
              {sessions.length > 0 ? (
                <div className="space-y-2">
                  {sessions.slice(0, 3).map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl p-3 theme-subtile flex flex-col gap-1"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="cm-badge cm-badge-accent">{item.track}</span>
                        <span className="tabular theme-ink-muted">
                          {item.start_time.slice(11, 16)} – {item.end_time.slice(11, 16)} ·{" "}
                          {item.room}
                        </span>
                      </div>
                      <div className="text-sm font-semibold theme-ink-primary">{item.title}</div>
                      <div className="text-xs theme-ink-secondary">
                        {item.speaker} · {item.affiliation}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs theme-ink-muted">当前会议暂未配置议程。</p>
              )}
            </div>

            <div className="cm-card space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold theme-ink-primary">
                  <Megaphone size={16} aria-hidden="true" />
                  <span>最新会务公告</span>
                </div>
                <span className="cm-badge tabular">{announcements.length} 条公告</span>
              </div>
              {announcements.length > 0 ? (
                <div className="space-y-2">
                  {announcements.slice(0, 3).map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl p-3 theme-subtile flex flex-col gap-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold theme-ink-primary">
                          {item.title}
                        </span>
                        <span
                          className={
                            item.level === "important"
                              ? "cm-badge cm-badge-warn"
                              : "cm-badge"
                          }
                        >
                          {item.level === "important" ? "重要" : "通知"}
                        </span>
                      </div>
                      <p className="text-xs theme-ink-secondary line-clamp-2">{item.body}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs theme-ink-muted">当前会议暂无已发布公告。</p>
              )}
            </div>
          </div>

          <div className="cm-card flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs theme-ink-secondary">
              <Sparkles size={16} aria-hidden="true" />
              <span>
                Phase 2.1 工作台外壳已就绪：完整居中弹窗业务面板将于{" "}
                <strong className="theme-ink-primary">Phase 2.2</strong> 接入，Muse AI 助手侧边栏与{" "}
                <strong className="theme-ink-primary">Ctrl+K</strong> 快捷指令胶囊将于{" "}
                <strong className="theme-ink-primary">Phase 2.3</strong> 上线。
              </span>
            </div>
            <span className="cm-badge cm-badge-ok">Phase 2.1 实时联调中</span>
          </div>
        </>
      );
    }

    if (activeTab === "agenda") {
      return (
        <div className="cm-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <CalendarClock size={18} aria-hidden="true" />
                <h2 className="text-base font-bold theme-ink-primary">议程管理</h2>
                <span className="cm-badge cm-badge-accent">Phase 2.2 完整交互弹窗</span>
              </div>
              <p className="mt-1 text-xs theme-ink-secondary">
                当前会议共有 <span className="tabular font-semibold">{sessions.length}</span>{" "}
                场议程，完整议程增删改弹窗与赛道筛选将于 Phase 2.2 接入。
              </p>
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

          <div className="space-y-2">
            {sessions.slice(0, 5).map((item) => (
              <div key={item.id} className="rounded-xl p-3.5 theme-subtile space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="cm-badge cm-badge-accent">{item.track}</span>
                  <span className="tabular theme-ink-muted">
                    {item.start_time.slice(11, 16)} – {item.end_time.slice(11, 16)} · {item.room}
                  </span>
                </div>
                <div className="text-sm font-semibold theme-ink-primary">{item.title}</div>
                <div className="text-xs theme-ink-secondary">
                  {item.speaker} · {item.affiliation}
                </div>
              </div>
            ))}
            {sessions.length === 0 ? (
              <p className="text-xs theme-ink-muted">暂无议程数据。</p>
            ) : null}
          </div>
        </div>
      );
    }

    if (activeTab === "registrations") {
      return (
        <div className="cm-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Users size={18} aria-hidden="true" />
                <h2 className="text-base font-bold theme-ink-primary">报名审核</h2>
                <span className="cm-badge cm-badge-accent">Phase 2.2 完整交互弹窗</span>
              </div>
              <p className="mt-1 text-xs theme-ink-secondary">
                当前共有{" "}
                <span className="tabular font-semibold">
                  {conference.stats.registration_count}
                </span>{" "}
                条报名记录，完整报名审核、新增参会者与 CSV 导出将于 Phase 2.2 接入。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!organizerUnlocked ? (
                <button
                  type="button"
                  className="cm-btn cm-btn-sm cm-btn-primary"
                  onClick={() => setUnlockOpen(true)}
                >
                  <Lock size={14} aria-hidden="true" />
                  <span>解锁主办方口令以管理报名与导出 CSV</span>
                </button>
              ) : null}
              <button
                type="button"
                className="cm-btn cm-btn-sm"
                onClick={() => setActiveTab("overview")}
              >
                <ArrowLeft size={14} aria-hidden="true" />
                <span>返回总览</span>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            {registrations.slice(0, 5).map((reg) => (
              <div
                key={reg.id}
                className="rounded-xl p-3 theme-subtile flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-semibold theme-ink-primary">{reg.name}</span>
                  <span className="ml-2 theme-ink-secondary">{reg.organization}</span>
                  <span className="ml-2 tabular theme-ink-muted">{reg.checkin_code}</span>
                </div>
                <span
                  className={
                    reg.status === "checked_in"
                      ? "cm-badge cm-badge-ok"
                      : reg.status === "cancelled"
                        ? "cm-badge cm-badge-bad"
                        : "cm-badge"
                  }
                >
                  {reg.status === "checked_in"
                    ? "已核销"
                    : reg.status === "cancelled"
                      ? "已取消"
                      : "待签到"}
                </span>
              </div>
            ))}
            {registrations.length === 0 ? (
              <p className="text-xs theme-ink-muted">暂无报名记录。</p>
            ) : null}
          </div>
        </div>
      );
    }

    if (activeTab === "checkin") {
      return (
        <div className="cm-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <QrCode size={18} aria-hidden="true" />
                <h2 className="text-base font-bold theme-ink-primary">现场核销</h2>
                <span className="cm-badge cm-badge-accent">Phase 2.2 完整交互弹窗</span>
              </div>
              <p className="mt-1 text-xs theme-ink-secondary">
                已核销{" "}
                <span className="tabular font-semibold">
                  {conference.stats.checked_in_count}
                </span>{" "}
                /{" "}
                <span className="tabular font-semibold">
                  {conference.stats.registration_count}
                </span>{" "}
                人（签到率{" "}
                <span className="tabular font-semibold">{conference.stats.checkin_rate}%</span>
                ），完整扫码枪/签到码核销与朱砂印章动效台将于 Phase 2.2 接入。
              </p>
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

          <div className="space-y-2">
            {registrations.slice(0, 5).map((reg) => (
              <div
                key={reg.id}
                className="rounded-xl p-3 theme-subtile flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-semibold theme-ink-primary">{reg.name}</span>
                  <span className="ml-2 tabular theme-ink-muted">{reg.checkin_code}</span>
                </div>
                <span
                  className={
                    reg.status === "checked_in" ? "cm-badge cm-badge-ok" : "cm-badge"
                  }
                >
                  {reg.status === "checked_in" ? "已核销" : "待核销"}
                </span>
              </div>
            ))}
          </div>
        </div>
      );
    }

    return (
      <div className="cm-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <FileText size={18} aria-hidden="true" />
              <h2 className="text-base font-bold theme-ink-primary">资料与公告</h2>
              <span className="cm-badge cm-badge-accent">Phase 2.2 完整交互弹窗</span>
            </div>
            <p className="mt-1 text-xs theme-ink-secondary">
              当前已收录{" "}
              <span className="tabular font-semibold">{materials.length}</span> 份会议资料与{" "}
              <span className="tabular font-semibold">{announcements.length}</span>{" "}
              条公告，完整资料发布、下载计数与公告推送面板将于 Phase 2.2 接入。
            </p>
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

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {materials.slice(0, 6).map((mat) => (
            <div key={mat.id} className="rounded-xl p-3.5 theme-subtile space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="cm-badge cm-badge-accent uppercase">{mat.category}</span>
                <span className="tabular theme-ink-muted">
                  {mat.file_size} · {mat.download_count} 次查阅
                </span>
              </div>
              <div className="text-sm font-semibold theme-ink-primary">{mat.title}</div>
              <p className="text-xs theme-ink-secondary">{mat.summary}</p>
            </div>
          ))}
        </div>
      </div>
    );
  };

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
        theme={theme}
        onThemeChange={handleThemeChange}
      />

      <main className="cm-shell">
        <SpringNavBar
          activeTab={activeTab}
          onChange={setActiveTab}
          counts={navCounts}
        />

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
          </section>
        )}
      </main>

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
        onCreate={handleCreateConference}
      />
    </div>
  );
}

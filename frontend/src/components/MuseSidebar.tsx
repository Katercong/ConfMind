import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  FileText,
  Maximize2,
  Minimize2,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type {
  AiAskResponse,
  AnnouncementLevel,
  ConferenceOverview,
} from "../types";
import { askAiAssistant, createAnnouncement, ApiError } from "../api/client";
import type { PopupBoardKey } from "./OverviewBoard";
import type { PushToastInput } from "./ToastStack";
import {
  DEFAULT_MUSE_SCOPES,
  type MuseScopeKey,
  type MuseScopes,
  type MuseReplyStyle,
  type AnnouncementDraft,
  detectSessionConflicts,
  buildRetrievalTrace,
  isAnnouncementDraftIntent,
  buildAnnouncementDraft,
  mapSourceCardToBoard,
  formatSourceCardLabel,
  formatAiModeLabel,
} from "../utils/muse";

export interface MuseSidebarProps {
  open: boolean;
  onClose: () => void;
  overview: ConferenceOverview | null;
  contextLabel: string;
  isOrganizerUnlocked: boolean;
  onUnauthorized: (afterUnlock?: () => void) => void;
  onRequestUnlock: (afterUnlock?: () => void) => void;
  onChanged: () => Promise<boolean>;
  onOpenBoard: (board: PopupBoardKey) => void;
  onToast: (toast: PushToastInput) => void;
}

type SpaceKey = "stats" | "agenda" | "draft_ann" | "materials";

interface DraftCardState extends AnnouncementDraft {
  conferenceCode: string;
  status: "pending" | "publishing" | "published" | "dismissed";
  error?: string;
}

interface StatsSnapshot {
  checkedIn: number;
  total: number;
  rate: number;
}

interface MuseTurn {
  id: string;
  question: string;
  trace: string;
  modeLabel: string;
  answer: string;
  mode: AiAskResponse["mode"];
  sourceCards: AiAskResponse["source_cards"];
  fallbackReason: string | null;
  showStatsBlock: boolean;
  statsSnapshot: StatsSnapshot | null;
  conflicts: string[];
  draft: DraftCardState | null;
  isError?: boolean;
}

const DEFENSE_SUFFIX =
  "\n\n【答辩说明】本次回答仅基于已勾选的脱敏会议数据，已自动过滤全部参会者联系方式；云端模型不可用时无缝回退离线有据模式。";

const SPACE_PROMPTS: Record<SpaceKey, string> = {
  stats: "生成当前会议签到态势速报",
  agenda: "巡检议程安排与时间冲突",
  draft_ann: "帮我草拟一条现场签到与分论坛衔接公告",
  materials: "汇总当前会议资料与会场指引",
};

function isStatsIntent(question: string, space?: SpaceKey): boolean {
  if (space === "stats") return true;
  return /签到|核销|统计|进度|态势|到场/.test(question);
}

function isAgendaConflictIntent(question: string, space?: SpaceKey): boolean {
  if (space === "agenda") return true;
  return /议程|冲突|重叠|时间|排期|日程/.test(question);
}

export function MuseSidebar({
  open,
  onClose,
  overview,
  contextLabel,
  isOrganizerUnlocked,
  onRequestUnlock,
  onUnauthorized,
  onChanged,
  onOpenBoard,
  onToast,
}: MuseSidebarProps) {
  const [turns, setTurns] = useState<MuseTurn[]>([]);
  const [question, setQuestion] = useState<string>("");
  const [thinking, setThinking] = useState<boolean>(false);
  const [wide, setWide] = useState<boolean>(false);
  const [workMode, setWorkMode] = useState<boolean>(false);
  const [replyStyle, setReplyStyle] = useState<MuseReplyStyle>("concise");
  const [simulateFallback, setSimulateFallback] = useState<boolean>(false);
  const [scopes, setScopes] = useState<MuseScopes>(() => ({
    ...DEFAULT_MUSE_SCOPES,
  }));

  const bodyRef = useRef<HTMLDivElement | null>(null);
  const turnsRef = useRef<MuseTurn[]>([]);
  const pointerStartedOnBackdropRef = useRef<boolean>(false);
  const activeCodeRef = useRef<string | null>(null);
  const reqSeqRef = useRef(0);
  const submittedDrafts = useRef(new WeakSet<DraftCardState>());

  turnsRef.current = turns;

  const conferenceCode = overview?.conference.code ?? null;

  // Reset conversation turns cleanly when active conference switches
  useLayoutEffect(() => {
    activeCodeRef.current = conferenceCode;
    reqSeqRef.current++;
    setTurns([]);
    setThinking(false);
  }, [conferenceCode]);

  // Escape key & body scroll lock while drawer is open
  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  // Auto-scroll message viewport when turns or thinking state update
  useEffect(() => {
    if (!open) return;
    const container = bodyRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  }, [open, turns, thinking]);

  const liveConflicts = useMemo(
    () => (overview ? detectSessionConflicts(overview.sessions) : []),
    [overview],
  );

  const scopeItems = useMemo(() => {
    const sessionCount = overview?.sessions.length ?? 0;
    const materialCount = overview?.materials.length ?? 0;
    const announcementCount = overview?.announcements.length ?? 0;
    return [
      { key: "stats" as MuseScopeKey, label: "签到统计" },
      { key: "sessions" as MuseScopeKey, label: `议程 ${sessionCount}` },
      { key: "materials" as MuseScopeKey, label: `资料 ${materialCount}` },
      {
        key: "announcements" as MuseScopeKey,
        label: `公告 ${announcementCount}`,
      },
    ];
  }, [overview]);

  const toggleScope = (key: MuseScopeKey) => {
    setScopes((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const publishDraft = useCallback(
    async (turnId: string) => {
      if (!overview) return;
      const targetTurn = turnsRef.current.find((t) => t.id === turnId);
      const draft = targetTurn?.draft;
      if (!draft || draft.status !== "pending" || draft.conferenceCode !== activeCodeRef.current) {
        return;
      }

      const trimmedTitle = draft.title.trim();
      const trimmedBody = draft.body.trim();
      if (!trimmedTitle || !trimmedBody) {
        onToast({
          tone: "warn",
          title: "公告标题和正文不能为空",
          detail: "请先补充完整后再批准发布。",
        });
        return;
      }

      // React commits the publishing state after the click handler returns.
      if (submittedDrafts.current.has(draft)) return;
      submittedDrafts.current.add(draft);
      setTurns((prev) =>
        prev.map((t) =>
          t.id === turnId && t.draft
            ? {
                ...t,
                draft: { ...t.draft, status: "publishing", error: undefined },
              }
            : t,
        ),
      );

      try {
        await createAnnouncement(draft.conferenceCode, {
          title: trimmedTitle,
          body: trimmedBody,
          level: draft.level,
        });

        setTurns((prev) =>
          prev.map((t) =>
            t.id === turnId && t.draft
              ? {
                  ...t,
                  draft: { ...t.draft, status: "published", error: undefined },
                }
              : t,
          ),
        );
      } catch (err) {
        submittedDrafts.current.delete(draft);
        if (err instanceof ApiError && err.isUnauthorized) {
          setTurns((prev) =>
            prev.map((t) =>
              t.id === turnId && t.draft
                ? {
                    ...t,
                    draft: {
                      ...t.draft,
                      status: "pending",
                      error: "需要验证主办方口令后才能发布公告",
                    },
                  }
                : t,
            ),
          );
          onUnauthorized(() => {
            void publishDraft(turnId);
          });
          return;
        }

        const detail =
          err instanceof Error ? err.message : "公告发布失败，请稍后重试";
        setTurns((prev) =>
          prev.map((t) =>
            t.id === turnId && t.draft
              ? {
                  ...t,
                  draft: { ...t.draft, status: "pending", error: detail },
                }
              : t,
          ),
        );
        onToast({
          tone: "bad",
          title: "公告发布失败",
          detail,
        });
        return;
      }

      const refreshed = await onChanged().catch(() => false);
      if (!refreshed) {
        onToast({ tone: "warn", title: "公告已发布，但看板刷新失败" });
        return;
      }
      onToast({
        tone: "ok",
        title: "公告草稿已批准发布",
        detail: "已同步至总览看板与资料公告中心",
      });
    },
    [overview, onChanged, onUnauthorized, onToast],
  );

  const handleApproveDraft = (turnId: string) => {
    const draft = turnsRef.current.find((t) => t.id === turnId)?.draft;
    if (!draft || draft.conferenceCode !== activeCodeRef.current) return;
    if (!isOrganizerUnlocked) {
      onRequestUnlock(() => {
        void publishDraft(turnId);
      });
      return;
    }
    void publishDraft(turnId);
  };

  const handleDismissDraft = (turnId: string) => {
    setTurns((prev) =>
      prev.map((t) =>
        t.id === turnId && t.draft
          ? {
              ...t,
              draft: { ...t.draft, status: "dismissed", error: undefined },
            }
          : t,
      ),
    );
    onToast({
      tone: "info",
      title: "已放弃该公告草稿",
    });
  };

  const updateDraftField = (
    turnId: string,
    patch: Partial<Pick<DraftCardState, "title" | "body" | "level">>,
  ) => {
    setTurns((prev) =>
      prev.map((t) =>
        t.id === turnId && t.draft && t.draft.status === "pending"
          ? {
              ...t,
              draft: { ...t.draft, ...patch, error: undefined },
            }
          : t,
      ),
    );
  };

  const handleSend = useCallback(
    async (rawText: string, space?: SpaceKey) => {
      const trimmed = rawText.trim();
      if (!trimmed || thinking) return;

      if (!overview) {
        onToast({
          tone: "warn",
          title: "尚未加载会议数据",
          detail: "请先选择或等待会议总览加载完成。",
        });
        return;
      }

      const seq = ++reqSeqRef.current;
      const isCurrent = () =>
        seq === reqSeqRef.current && activeCodeRef.current === overview.conference.code;

      setQuestion("");
      setThinking(true);

      const trace = buildRetrievalTrace(scopes, overview);
      const conflicts = isAgendaConflictIntent(trimmed, space)
        ? detectSessionConflicts(overview.sessions)
        : [];
      const showStatsBlock = isStatsIntent(trimmed, space);
      const statsSnapshot: StatsSnapshot | null = showStatsBlock
        ? {
            checkedIn: overview.conference.stats.checked_in_count,
            total: overview.conference.stats.registration_count,
            rate: overview.conference.stats.checkin_rate,
          }
        : null;

      let draft: DraftCardState | null = null;
      if (space === "draft_ann" || isAnnouncementDraftIntent(trimmed)) {
        const initialDraft = buildAnnouncementDraft(overview, trimmed);
        draft = {
          ...initialDraft,
          conferenceCode: overview.conference.code,
          status: "pending",
        };
      }

      const turnId = `turn-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      try {
        const res = await askAiAssistant(overview.conference.code, {
          question: trimmed,
        });

        if (!isCurrent()) return;
        const fallbackReason =
          res.fallback_reason ??
          (simulateFallback ? "llm_timeout（演示回退离线有据答案）" : null);

        const formattedAnswer =
          replyStyle === "defense" ? `${res.answer}${DEFENSE_SUFFIX}` : res.answer;

        const nextTurn: MuseTurn = {
          id: turnId,
          question: trimmed,
          trace,
          mode: res.mode,
          modeLabel: formatAiModeLabel(res.mode),
          answer: formattedAnswer,
          sourceCards: res.source_cards ?? [],
          fallbackReason,
          showStatsBlock,
          statsSnapshot,
          conflicts: conflicts.map((c) => c.summary),
          draft,
        };

        setTurns((prev) => [...prev, nextTurn]);
      } catch (err) {
        if (!isCurrent()) return;
        const detail =
          err instanceof Error
            ? err.message
            : "无法连接 AI 助手接口，已切换为本地安全提示。";

        const fallbackAnswer = [
          `当前未能连接到后端 AI 接口（${detail}）。`,
          showStatsBlock && statsSnapshot
            ? `本地缓存态势：有效报名 ${statsSnapshot.total} 人，已签到 ${statsSnapshot.checkedIn} 人（${statsSnapshot.rate}%）。`
            : "请确认后端服务已启动，或稍后重试。",
        ].join("\n");

        const errorTurn: MuseTurn = {
          id: turnId,
          question: trimmed,
          trace,
          mode: "offline_grounded",
          modeLabel: formatAiModeLabel("offline_grounded"),
          answer:
            replyStyle === "defense"
              ? `${fallbackAnswer}${DEFENSE_SUFFIX}`
              : fallbackAnswer,
          sourceCards: [],
          fallbackReason: "后端接口暂不可达（离线安全提示）",
          showStatsBlock,
          statsSnapshot,
          conflicts: conflicts.map((c) => c.summary),
          draft,
          isError: true,
        };

        setTurns((prev) => [...prev, errorTurn]);
      } finally {
        if (isCurrent()) setThinking(false);
      }
    },
    [overview, replyStyle, scopes, simulateFallback, thinking, onToast],
  );

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void handleSend(question);
    }
  };

  const handleBackdropMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    pointerStartedOnBackdropRef.current = event.target === event.currentTarget;
  };

  const handleBackdropClick = (event: MouseEvent<HTMLDivElement>) => {
    const startedOnBackdrop = pointerStartedOnBackdropRef.current;
    pointerStartedOnBackdropRef.current = false;
    if (startedOnBackdrop && event.target === event.currentTarget) {
      onClose();
    }
  };

  if (!open) {
    return null;
  }

  const lastTurn = turns[turns.length - 1];
  const subtitleText = (() => {
    const code = overview?.conference.code ?? "PTU-2026";
    if (simulateFallback) {
      return `${code} · 模拟回退已开启`;
    }
    if (lastTurn?.mode === "llm_augmented" && !lastTurn.fallbackReason) {
      return `${code} · 云端增强模式`;
    }
    return `${code} · 离线有据已就绪`;
  })();

  const drawerClasses = [
    "cm-drawer",
    "cm-animate-drawer",
    wide ? "wide" : "",
    workMode ? "work-mode" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const regCount = overview?.conference.stats.registration_count ?? 0;
  const checkedInCount = overview?.conference.stats.checked_in_count ?? 0;
  const checkinRate = overview?.conference.stats.checkin_rate ?? 0;
  const pendingCount = Math.max(0, regCount - checkedInCount);

  return (
    <div
      className="cm-drawer-backdrop cm-animate-backdrop"
      onMouseDown={handleBackdropMouseDown}
      onClick={handleBackdropClick}
    >
      <aside
        className={drawerClasses}
        role="dialog"
        aria-modal="true"
        aria-label="智会 Muse AI 助手"
      >
        {/* Header */}
        <header className="cm-muse-head">
          <div className="cm-muse-glow" />
          <div className="cm-muse-id">
            <div className="cm-muse-avatar">
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M12 3l1.9 5.3L19.2 10l-5.3 1.9L12 17.2l-1.9-5.3L4.8 10l5.3-1.7L12 3z"
                  fill="currentColor"
                />
                <circle
                  cx="18.5"
                  cy="18.5"
                  r="2.2"
                  fill="currentColor"
                  opacity="0.8"
                />
              </svg>
              <span className="cm-muse-dot" />
            </div>
            <div className="min-w-0">
              <h3
                className="m-0 text-[15.5px] font-bold leading-tight"
                style={{ color: "var(--cm-ink)" }}
              >
                智会 Muse
              </h3>
              <div
                className="truncate text-xs"
                style={{ color: "var(--cm-muted)" }}
              >
                {subtitleText}
              </div>
            </div>
          </div>

          <div className="cm-muse-head-acts">
            <button
              type="button"
              className={`cm-muse-chip-btn ${workMode ? "active" : ""}`}
              onClick={() => setWorkMode((prev) => !prev)}
              title="切换无气泡文档精读模式"
            >
              <FileText className="h-3 w-3" />
              文档
            </button>
            <button
              type="button"
              className={`cm-muse-chip-btn ${wide ? "active" : ""}`}
              onClick={() => setWide((prev) => !prev)}
              title="加宽或收窄侧栏"
            >
              {wide ? (
                <Minimize2 className="h-3 w-3" />
              ) : (
                <Maximize2 className="h-3 w-3" />
              )}
              {wide ? "收窄" : "加宽"}
            </button>
            {turns.length > 0 && (
              <button
                type="button"
                className="cm-muse-chip-btn"
                onClick={() => setTurns([])}
                title="清空当前对话"
              >
                <Trash2 className="h-3 w-3" />
                清空
              </button>
            )}
            <button
              type="button"
              className="cm-modal-close"
              onClick={onClose}
              aria-label="关闭助手"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Context Scope Attachment Bar */}
        <div className="cm-muse-ctx">
          <div className="text-xs" style={{ color: "var(--cm-muted)" }}>
            已挂载当前视图「{contextLabel}」，点击可开关检索范围：
          </div>
          <div className="cm-muse-ctx-row">
            {scopeItems.map((item) => {
              const active = scopes[item.key];
              return (
                <button
                  key={item.key}
                  type="button"
                  className={`cm-ctx-pill ${active ? "active" : ""}`}
                  onClick={() => toggleScope(item.key)}
                >
                  <span className="cm-ctx-dot" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Message Body */}
        <div className="cm-muse-body" ref={bodyRef}>
          {turns.length === 0 && !thinking ? (
            <>
              <div className="cm-muse-pulse cm-stagger">
                <div className="flex items-center justify-between gap-2">
                  <strong
                    className="text-sm font-bold"
                    style={{ color: "var(--cm-ink)" }}
                  >
                    你好，我是智会 Muse
                  </strong>
                  <span
                    className="tabular text-xs font-medium"
                    style={{ color: "var(--cm-muted)" }}
                  >
                    {overview?.conference.code ?? "PTU-2026"}
                  </span>
                </div>
                <p
                  className="m-0 text-[13px] leading-relaxed"
                  style={{ color: "var(--cm-ink2)" }}
                >
                  当前有效报名{" "}
                  <strong className="tabular">{regCount}</strong> 人，已签到{" "}
                  <strong className="tabular">{checkedInCount}</strong> 人（
                  <strong className="tabular">{checkinRate}%</strong>），尚有{" "}
                  <strong className="tabular">{pendingCount}</strong> 人待核销。
                </p>
                <div className="cm-bar-track mt-0">
                  <div
                    className="cm-bar-fill"
                    style={{
                      width: `${Math.max(0, Math.min(100, checkinRate))}%`,
                    }}
                  />
                </div>
                {liveConflicts.length > 0 && (
                  <div className="cm-banner-msg cm-banner-warn mt-0 flex items-start gap-2 text-xs">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>巡检发现时间重叠：{liveConflicts[0].summary}</span>
                  </div>
                )}
              </div>

              <div className="cm-space-grid cm-stagger">
                <button
                  type="button"
                  className="cm-space-tile"
                  onClick={() => void handleSend(SPACE_PROMPTS.stats, "stats")}
                >
                  <span className="cm-space-icon">◎</span>
                  <strong
                    className="text-[13px]"
                    style={{ color: "var(--cm-ink)" }}
                  >
                    签到态势速报
                  </strong>
                  <span className="text-xs" style={{ color: "var(--cm-muted)" }}>
                    生成进度条与待签统计
                  </span>
                </button>

                <button
                  type="button"
                  className="cm-space-tile"
                  onClick={() => void handleSend(SPACE_PROMPTS.agenda, "agenda")}
                >
                  <span className="cm-space-icon">▤</span>
                  <strong
                    className="text-[13px]"
                    style={{ color: "var(--cm-ink)" }}
                  >
                    议程与冲突巡检
                  </strong>
                  <span className="text-xs" style={{ color: "var(--cm-muted)" }}>
                    扫描重叠并列时间线
                  </span>
                </button>

                <button
                  type="button"
                  className="cm-space-tile"
                  onClick={() =>
                    void handleSend(SPACE_PROMPTS.draft_ann, "draft_ann")
                  }
                >
                  <span className="cm-space-icon">✎</span>
                  <strong
                    className="text-[13px]"
                    style={{ color: "var(--cm-ink)" }}
                  >
                    草拟会务公告
                  </strong>
                  <span className="text-xs" style={{ color: "var(--cm-muted)" }}>
                    生成待审批公告草稿
                  </span>
                </button>

                <button
                  type="button"
                  className="cm-space-tile"
                  onClick={() =>
                    void handleSend(SPACE_PROMPTS.materials, "materials")
                  }
                >
                  <span className="cm-space-icon">◈</span>
                  <strong
                    className="text-[13px]"
                    style={{ color: "var(--cm-ink)" }}
                  >
                    资料与会场指引
                  </strong>
                  <span className="text-xs" style={{ color: "var(--cm-muted)" }}>
                    汇总讲义与查阅热度
                  </span>
                </button>
              </div>
            </>
          ) : (
            <>
              {turns.map((turn) => (
                <div key={turn.id} className="cm-muse-turn">
                  <div className="cm-muse-user-q">{turn.question}</div>
                  <div className="cm-muse-reply">
                    <div className="cm-muse-trace">
                      <Sparkles className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {turn.trace} · {turn.modeLabel}
                      </span>
                    </div>

                    {turn.fallbackReason && (
                      <div className="cm-banner-msg cm-banner-warn mt-0 flex items-start gap-2 text-xs">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>已触发安全回退：{turn.fallbackReason}</span>
                      </div>
                    )}

                    {turn.showStatsBlock && turn.statsSnapshot && (
                      <div className="cm-gen-block">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <strong style={{ color: "var(--cm-ink)" }}>
                            实时签到进度
                          </strong>
                          <span
                            className="tabular"
                            style={{ color: "var(--cm-ink2)" }}
                          >
                            {turn.statsSnapshot.checkedIn} /{" "}
                            {turn.statsSnapshot.total}（
                            {turn.statsSnapshot.rate}%）
                          </span>
                        </div>
                        <div className="cm-bar-track">
                          <div
                            className="cm-bar-fill"
                            style={{
                              width: `${Math.max(
                                0,
                                Math.min(100, turn.statsSnapshot.rate),
                              )}%`,
                            }}
                          />
                        </div>
                        <div className="mt-2">
                          <button
                            type="button"
                            className="cm-btn cm-btn-sm"
                            onClick={() => onOpenBoard("checkin")}
                          >
                            弹出核销看板
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )}

                    {turn.conflicts.length > 0 && (
                      <div className="cm-banner-msg cm-banner-warn mt-0 flex items-start gap-2 text-xs">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          <strong>时间冲突巡检：</strong>
                          {turn.conflicts[0]}
                        </span>
                      </div>
                    )}

                    <div
                      className="whitespace-pre-line text-[13px] leading-relaxed"
                      style={{
                        color: turn.isError ? "var(--cm-ink2)" : "var(--cm-ink)",
                      }}
                    >
                      {turn.answer}
                    </div>

                    {/* Human-in-the-Loop Announcement Draft Card */}
                    {turn.draft && (
                      <div className="cm-approval-card">
                        <div className="flex items-center justify-between gap-2">
                          <strong
                            className="inline-flex items-center gap-1.5 text-[13px]"
                            style={{ color: "var(--cm-ink)" }}
                          >
                            <ShieldCheck
                              className="h-4 w-4"
                              style={{ color: "var(--cm-accent)" }}
                            />
                            待人工批准：发布公告草稿
                          </strong>
                          <span
                            className={
                              turn.draft.status === "published"
                                ? "cm-badge cm-badge-ok"
                                : turn.draft.status === "dismissed"
                                  ? "cm-badge cm-badge-bad"
                                  : "cm-badge cm-badge-warn"
                            }
                          >
                            {turn.draft.status === "published" ? (
                              <>
                                <CheckCircle2 className="h-3 w-3" />
                                已发布
                              </>
                            ) : turn.draft.status === "publishing" ? (
                              "发布中…"
                            ) : turn.draft.status === "dismissed" ? (
                              "已放弃"
                            ) : (
                              "待确认"
                            )}
                          </span>
                        </div>

                        {turn.draft.status === "pending" ? (
                          <div className="flex flex-col gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="text"
                                className="cm-input min-w-0 flex-1 text-xs"
                                value={turn.draft.title}
                                onChange={(e) =>
                                  updateDraftField(turn.id, {
                                    title: e.target.value,
                                  })
                                }
                                placeholder="公告标题"
                                aria-label="公告标题"
                              />
                              <select
                                className="cm-input w-auto text-xs"
                                value={turn.draft.level}
                                onChange={(e) =>
                                  updateDraftField(turn.id, {
                                    level: e.target.value as AnnouncementLevel,
                                  })
                                }
                                aria-label="公告级别"
                              >
                                <option value="info">普通通知</option>
                                <option value="important">重要公告</option>
                              </select>
                            </div>
                            <textarea
                              className="cm-input text-xs leading-relaxed"
                              rows={3}
                              value={turn.draft.body}
                              onChange={(e) =>
                                updateDraftField(turn.id, {
                                  body: e.target.value,
                                })
                              }
                              placeholder="公告正文内容"
                              aria-label="公告正文"
                            />
                            {turn.draft.error && (
                              <div
                                className="text-xs"
                                style={{ color: "var(--cm-bad)" }}
                              >
                                {turn.draft.error}
                              </div>
                            )}
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                className="cm-btn cm-btn-primary cm-btn-sm"
                                onClick={() => handleApproveDraft(turn.id)}
                              >
                                <ShieldCheck className="h-3.5 w-3.5" />
                                批准并发布
                              </button>
                              <button
                                type="button"
                                className="cm-btn cm-btn-sm"
                                onClick={() => handleDismissDraft(turn.id)}
                              >
                                放弃草稿
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div
                              className="text-[13px] font-semibold"
                              style={{ color: "var(--cm-ink)" }}
                            >
                              {turn.draft.title}
                            </div>
                            <div
                              className="text-xs leading-relaxed"
                              style={{ color: "var(--cm-muted)" }}
                            >
                              {turn.draft.body}
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {/* Source Jump Chips */}
                    {turn.sourceCards.length > 0 && (
                      <div className="cm-src-row">
                        {turn.sourceCards.slice(0, 4).map((card, idx) => {
                          const board = mapSourceCardToBoard(card.kind);
                          const label = formatSourceCardLabel(card);
                          return (
                            <button
                              key={`${turn.id}-src-${idx}`}
                              type="button"
                              className="cm-muse-chip-btn"
                              disabled={!board}
                              onClick={() => {
                                if (board) {
                                  onOpenBoard(board);
                                }
                              }}
                            >
                              <span>{label}</span>
                              {board && <ArrowUpRight className="h-3 w-3" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {thinking && (
                <div className="cm-muse-turn">
                  <div className="cm-muse-reply">
                    <div
                      className="text-xs"
                      style={{ color: "var(--cm-muted)" }}
                    >
                      正在检索已挂载的会议数据并过滤隐私字段…
                    </div>
                    <div className="cm-thinking-track">
                      <div className="cm-thinking-bar" />
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Floating Multiline Composer */}
        <footer className="cm-muse-composer-wrap">
          <div className="cm-muse-composer">
            <textarea
              className="cm-muse-textarea"
              rows={2}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={handleComposerKeyDown}
              placeholder="问议程、签到进度，或让我草拟会务公告（Enter 发送，Shift+Enter 换行）"
              aria-label="向智会 Muse 提问"
            />
            <div className="cm-muse-composer-foot">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  className={`cm-muse-chip-btn ${replyStyle === "concise" ? "active" : ""}`}
                  onClick={() => setReplyStyle("concise")}
                >
                  精简
                </button>
                <button
                  type="button"
                  className={`cm-muse-chip-btn ${replyStyle === "defense" ? "active" : ""}`}
                  onClick={() => setReplyStyle("defense")}
                >
                  答辩详述
                </button>
                <button
                  type="button"
                  className={`cm-muse-chip-btn ${simulateFallback ? "active" : ""}`}
                  onClick={() => setSimulateFallback((prev) => !prev)}
                >
                  模拟回退
                </button>
              </div>
              <button
                type="button"
                className="cm-muse-send"
                disabled={thinking || question.trim().length === 0}
                onClick={() => void handleSend(question)}
                aria-label="发送消息"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
          </div>
        </footer>
      </aside>
    </div>
  );
}

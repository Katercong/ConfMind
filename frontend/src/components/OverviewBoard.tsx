import { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  ArrowUpRight,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  MapPin,
  Megaphone,
  QrCode,
  Users,
} from "lucide-react";
import type { ConferenceOverview, MaterialCategory, NavTabId } from "../types";
import { isDarkTheme, type ThemeId } from "../theme";
import {
  formatDateTimeShort,
  formatMaterialCategoryLabel,
  formatRoleDistribution,
} from "../utils/format";
import { buildBentoMetrics } from "../utils/overview";
import { ArchBackdropSvg, MiniRingSvg } from "./Icons";

export type PopupBoardKey = "agenda" | "registrations" | "checkin" | "materials";

export interface OverviewBoardProps {
  overview: ConferenceOverview;
  theme: ThemeId;
  onOpenBoard: (board: PopupBoardKey) => void;
  onNavigateTab: (tab: NavTabId) => void;
  onQuickCopyCode: (code: string) => void;
  isOrganizerUnlocked: boolean;
}

const RING_RADIUS = 52;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function formatConferenceStatus(status: string): string {
  switch (status) {
    case "ongoing":
      return "进行中";
    case "ended":
      return "已结束";
    case "upcoming":
    default:
      return "即将开幕";
  }
}

export function OverviewBoard({
  overview,
  theme,
  onOpenBoard,
  onNavigateTab,
  onQuickCopyCode,
  isOrganizerUnlocked,
}: OverviewBoardProps) {
  const { conference, sessions, registrations, materials, announcements } = overview;
  const { stats } = conference;

  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [qrPopoverOpen, setQrPopoverOpen] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const copyTimerRef = useRef<number | null>(null);
  const qrWrapRef = useRef<HTMLDivElement | null>(null);

  const dark = isDarkTheme(theme);
  const statusLabel = formatConferenceStatus(conference.status);
  const bento = useMemo(() => buildBentoMetrics(overview), [overview]);

  useEffect(() => {
    let cancelled = false;
    const payload = `CONFMIND:${conference.code}:PORTAL`;
    QRCode.toDataURL(payload, { width: 160, margin: 1 })
      .then((url) => {
        if (!cancelled) {
          setQrDataUrl(url);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQrDataUrl("");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [conference.code]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!qrPopoverOpen) {
      return undefined;
    }

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && qrWrapRef.current && !qrWrapRef.current.contains(target)) {
        setQrPopoverOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setQrPopoverOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [qrPopoverOpen]);

  const handleCopyCode = () => {
    onQuickCopyCode(conference.code);
    setCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 1800);
  };

  const roleDistribution = useMemo(
    () => formatRoleDistribution(registrations),
    [registrations],
  );

  const activeRegistrationCount = useMemo(
    () => registrations.filter((item) => item.status !== "cancelled").length,
    [registrations],
  );

  const materialCategorySummary = useMemo(() => {
    if (materials.length === 0) {
      return "暂无公开会议资料";
    }
    const counts = new Map<MaterialCategory, number>();
    for (const item of materials) {
      counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([cat, count]) => `${formatMaterialCategoryLabel(cat)} ${count}`)
      .join(" · ");
  }, [materials]);

  const clampedRate = Math.max(0, Math.min(100, stats.checkin_rate));
  const ringOffset = RING_CIRCUMFERENCE * (1 - clampedRate / 100);

  const previewSessions = sessions.slice(0, 4);
  const previewAnnouncements = announcements.slice(0, 3);

  return (
    <div className="flex flex-col gap-4">
      {/* 1. Asymmetric 2-Column Bento Hero */}
      <section className="cm-bento-hero">
        {/* Left: Conference Atmosphere Card */}
        <article className="cm-bento-conf">
          <div className="cm-banner-glow" aria-hidden="true" />
          <ArchBackdropSvg dark={dark} />

          <div className="cm-bento-conf-top">
            <span className="cm-bento-pill accent tabular">{conference.code}</span>
            <span className="cm-bento-pill">{statusLabel}</span>
            {conference.is_demo ? (
              <span className="cm-bento-pill">模拟演示</span>
            ) : null}
          </div>

          <div className="cm-bento-conf-body">
            <h1 className="cm-bento-title">{conference.title}</h1>
            <p className="cm-bento-desc">
              {conference.subtitle ||
                `${conference.organizer} · 覆盖报名注册、议程发布、现场核销与 AI 会务问答全流程。`}
            </p>
          </div>

          <div className="cm-bento-conf-foot">
            <div className="cm-bento-meta">
              <span className="cm-meta-chip tabular inline-flex items-center gap-1.5">
                <CalendarClock size={12} aria-hidden="true" />
                {conference.start_date} – {conference.end_date}
              </span>
              <span className="cm-meta-chip inline-flex items-center gap-1.5">
                <MapPin size={12} aria-hidden="true" />
                {conference.venue}
              </span>
              <span className="cm-meta-chip inline-flex items-center gap-1.5">
                <Users size={12} aria-hidden="true" />
                {conference.organizer}
              </span>
            </div>

            <div ref={qrWrapRef} className="cm-popover-wrap">
              <button
                type="button"
                className="cm-qr-trigger"
                data-testid="overview-qr-trigger"
                aria-expanded={qrPopoverOpen}
                aria-haspopup="dialog"
                onClick={() => setQrPopoverOpen((prev) => !prev)}
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-white p-0.5">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={`会议码 ${conference.code} 预览二维码`}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <QrCode size={16} style={{ color: "var(--cm-muted)" }} />
                  )}
                </span>
                <span className="text-left">
                  <span className="block text-[11px] font-medium" style={{ color: "var(--cm-muted)" }}>
                    参会端码
                  </span>
                  <span className="block text-xs font-semibold">小程序电子参会证</span>
                </span>
              </button>

              {qrPopoverOpen ? (
                <div
                  className="cm-popover-menu right cm-qr-popover"
                  data-testid="overview-qr-popover"
                  role="dialog"
                  aria-label="小程序电子参会证二维码"
                >
                  <div className="flex flex-col items-center gap-2.5 p-2 text-center">
                    <div
                      className="flex h-[132px] w-[132px] items-center justify-center overflow-hidden rounded-xl border bg-white p-2"
                      style={{ borderColor: "var(--cm-border)" }}
                    >
                      {qrDataUrl ? (
                        <img
                          src={qrDataUrl}
                          alt={`会议码 ${conference.code} 参会端二维码`}
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <QrCode size={48} style={{ color: "var(--cm-muted)" }} />
                      )}
                    </div>
                    <div>
                      <div className="text-[11px]" style={{ color: "var(--cm-muted)" }}>
                        参会端会议码
                      </div>
                      <div className="tabular text-sm font-bold tracking-wide">
                        {conference.code}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="cm-btn cm-btn-sm w-full justify-center"
                      onClick={handleCopyCode}
                    >
                      {copied ? (
                        <>
                          <Check size={13} style={{ color: "var(--cm-ok)" }} />
                          <span>已复制会议码</span>
                        </>
                      ) : (
                        <>
                          <Copy size={13} />
                          <span>复制会议码</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </article>

        {/* Right: 2x2 Live-Status Feature Micro-Preview Cards */}
        <div className="cm-bento-grid">
          <button
            type="button"
            className="cm-bento-tile"
            data-testid="bento-card-agenda"
            onClick={() => onNavigateTab("agenda")}
          >
            <div className="cm-bento-tile-head">
              <span className="cm-bento-icon" aria-hidden="true">
                <CalendarClock size={16} />
              </span>
              <span className="cm-bento-arrow" aria-hidden="true">
                ↗
              </span>
            </div>
            <div>
              <div className="cm-bento-tile-title">议程管理</div>
              <div className="cm-bento-tile-val">
                {bento.agenda.count}{" "}
                <span className="text-xs font-medium" style={{ color: "var(--cm-muted)" }}>
                  场议程
                </span>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <div className="cm-mini-track">
                <div
                  className="cm-mini-fill"
                  style={{ width: bento.agenda.count > 0 ? "68%" : "0%" }}
                />
              </div>
              <div className="cm-bento-tile-sub" title={bento.agenda.nextLabel}>
                {bento.agenda.nextLabel}
              </div>
            </div>
          </button>

          <button
            type="button"
            className="cm-bento-tile"
            data-testid="bento-card-registrations"
            onClick={() => onNavigateTab("registrations")}
          >
            <div className="cm-bento-tile-head">
              <span className="cm-bento-icon" aria-hidden="true">
                <Users size={16} />
              </span>
              <span className="cm-bento-arrow" aria-hidden="true">
                ↗
              </span>
            </div>
            <div>
              <div className="cm-bento-tile-title">报名审核</div>
              <div
                className="cm-bento-tile-val"
                style={{
                  color:
                    bento.registrations.pendingCount > 0
                      ? "var(--cm-warn)"
                      : "var(--cm-ok)",
                }}
              >
                {bento.registrations.pendingCount > 0
                  ? `待签 ${bento.registrations.pendingCount} 人`
                  : "全员已签"}
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <div className="cm-mini-track">
                <div
                  className="cm-mini-fill"
                  style={{ width: `${bento.registrations.checkinRate}%` }}
                />
              </div>
              <div className="cm-bento-tile-sub tabular">
                总报名 {bento.registrations.total} 人 · 签到率{" "}
                {bento.registrations.checkinRate.toFixed(1)}%
              </div>
            </div>
          </button>

          <button
            type="button"
            className="cm-bento-tile"
            data-testid="bento-card-checkin"
            onClick={() => onNavigateTab("checkin")}
          >
            <div className="cm-bento-tile-head">
              <span className="cm-bento-icon" aria-hidden="true">
                <QrCode size={16} />
              </span>
              <span className="cm-bento-arrow" aria-hidden="true">
                ↗
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="cm-bento-tile-title">现场核销</div>
                <div
                  className="cm-bento-tile-val"
                  style={{ color: "var(--cm-accent)" }}
                >
                  {bento.checkin.rate.toFixed(1)}%
                </div>
              </div>
              <MiniRingSvg rate={bento.checkin.rate} />
            </div>
            <div className="cm-bento-tile-sub tabular">
              已签到 {bento.checkin.checkedIn} / {bento.checkin.total} · 点击直达核销台
            </div>
          </button>

          <button
            type="button"
            className="cm-bento-tile"
            data-testid="bento-card-materials"
            onClick={() => onNavigateTab("materials")}
          >
            <div className="cm-bento-tile-head">
              <span className="cm-bento-icon" aria-hidden="true">
                <FileText size={16} />
              </span>
              <span className="cm-bento-arrow" aria-hidden="true">
                ↗
              </span>
            </div>
            <div>
              <div className="cm-bento-tile-title">资料与公告</div>
              <div className="cm-bento-tile-val">
                {bento.materials.materialCount}{" "}
                <span className="text-xs font-medium" style={{ color: "var(--cm-muted)" }}>
                  份资料 · {bento.materials.announcementCount} 条公告
                </span>
              </div>
            </div>
            <div className="cm-bento-tile-sub" title={bento.materials.latestTitle}>
              {bento.materials.latestTitle}
            </div>
          </button>
        </div>
      </section>

      {/* 2. Two-Column Content Row */}
      <div className="cm-grid-2 grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Left Column */}
        <div className="flex flex-col gap-4">
          {/* 近期议程预览 */}
          <section className="cm-card flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarClock
                  className="h-4 w-4"
                  style={{ color: "var(--cm-accent)" }}
                />
                <h2
                  className="m-0 text-sm font-bold"
                  style={{ color: "var(--cm-ink)" }}
                >
                  近期议程预览
                </h2>
              </div>
              <button
                type="button"
                className="cm-btn cm-btn-ghost cm-btn-sm"
                onClick={() => onOpenBoard("agenda")}
              >
                管理全部
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {previewSessions.length === 0 ? (
              <div
                className="rounded-xl border border-dashed px-4 py-6 text-center text-xs"
                style={{
                  borderColor: "var(--cm-border-strong)",
                  color: "var(--cm-muted)",
                }}
              >
                暂未编排大会议程，点击右上角「管理全部」新增议程。
              </div>
            ) : (
              <div className="flex flex-col divide-y" style={{ borderColor: "var(--cm-border)" }}>
                {previewSessions.map((session) => (
                  <button
                    key={session.id}
                    type="button"
                    className="cm-list-item cm-list-click flex w-full flex-col gap-1 rounded-xl border-0 bg-transparent px-2.5 py-2.5 text-left"
                    onClick={() => onOpenBoard("agenda")}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className="tabular text-xs"
                        style={{ color: "var(--cm-muted)" }}
                      >
                        {formatDateTimeShort(session.start_time)} –{" "}
                        {formatDateTimeShort(session.end_time)} · {session.room}
                      </span>
                      {session.track && (
                        <span className="cm-badge">{session.track}</span>
                      )}
                    </div>
                    <div
                      className="text-[13.5px] font-semibold"
                      style={{ color: "var(--cm-ink)" }}
                    >
                      {session.title}
                    </div>
                    <div
                      className="text-xs"
                      style={{ color: "var(--cm-ink2)" }}
                    >
                      {session.speaker}
                      {session.affiliation ? ` · ${session.affiliation}` : ""}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* 最新公告与资料速览 */}
          <section className="cm-card flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Megaphone
                  className="h-4 w-4"
                  style={{ color: "var(--cm-accent)" }}
                />
                <h2
                  className="m-0 text-sm font-bold"
                  style={{ color: "var(--cm-ink)" }}
                >
                  最新公告与资料速览
                </h2>
              </div>
              <button
                type="button"
                className="cm-btn cm-btn-ghost cm-btn-sm"
                onClick={() => onOpenBoard("materials")}
              >
                发布与管理
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {previewAnnouncements.length === 0 ? (
              <div
                className="rounded-xl border border-dashed px-4 py-5 text-center text-xs"
                style={{
                  borderColor: "var(--cm-border-strong)",
                  color: "var(--cm-muted)",
                }}
              >
                暂无会议公告，点击右上角可发布重要会务通知。
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {previewAnnouncements.map((ann) => (
                  <button
                    key={ann.id}
                    type="button"
                    className="cm-list-item cm-list-click flex w-full flex-col gap-1 rounded-xl border px-3 py-2.5 text-left"
                    style={{
                      borderColor: "var(--cm-border)",
                      backgroundColor: "var(--cm-panel)",
                    }}
                    onClick={() => onOpenBoard("materials")}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-[13px] font-semibold"
                        style={{ color: "var(--cm-ink)" }}
                      >
                        {ann.title}
                      </span>
                      <span
                        className={
                          ann.level === "important"
                            ? "cm-badge cm-badge-warn"
                            : "cm-badge"
                        }
                      >
                        {ann.level === "important" ? "重要" : "通知"}
                      </span>
                    </div>
                    <p
                      className="m-0 line-clamp-2 text-xs leading-relaxed"
                      style={{ color: "var(--cm-ink2)" }}
                    >
                      {ann.body}
                    </p>
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              className="cm-list-item cm-list-click flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs"
              style={{
                borderColor: "var(--cm-border)",
                backgroundColor: "var(--cm-subtle)",
                color: "var(--cm-ink2)",
              }}
              onClick={() => onOpenBoard("materials")}
            >
              <span className="inline-flex items-center gap-1.5">
                <FileText className="h-3.5 w-3.5 shrink-0" />
                <span>
                  共 <strong className="tabular">{stats.material_count}</strong> 份资料：
                  {materialCategorySummary}
                </span>
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
            </button>
          </section>
        </div>

        {/* Right Column */}
        <div className="flex flex-col gap-4">
          {/* 实时签到率环形图 */}
          <section className="cm-card flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2
                  className="h-4 w-4"
                  style={{ color: "var(--cm-ok)" }}
                />
                <h2
                  className="m-0 text-sm font-bold"
                  style={{ color: "var(--cm-ink)" }}
                >
                  实时签到率
                </h2>
              </div>
              <span
                className={
                  clampedRate >= 60
                    ? "cm-status cm-status-ok cm-badge cm-badge-ok"
                    : "cm-status cm-status-warn cm-badge cm-badge-warn"
                }
              >
                {clampedRate >= 60 ? "核销顺畅" : "待现场核销"}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-5">
              <div className="relative flex h-[132px] w-[132px] shrink-0 items-center justify-center">
                <svg
                  width="132"
                  height="132"
                  viewBox="0 0 132 132"
                  aria-label={`实时签到率 ${clampedRate.toFixed(1)}%`}
                >
                  <circle
                    cx="66"
                    cy="66"
                    r={RING_RADIUS}
                    fill="none"
                    stroke="var(--cm-subtle)"
                    strokeWidth="12"
                    className="cm-ring-track"
                  />
                  <circle
                    cx="66"
                    cy="66"
                    r={RING_RADIUS}
                    fill="none"
                    stroke="var(--cm-accent)"
                    strokeWidth="12"
                    strokeLinecap="round"
                    strokeDasharray={RING_CIRCUMFERENCE}
                    strokeDashoffset={ringOffset}
                    transform="rotate(-90 66 66)"
                    className="cm-ring-progress"
                    style={{
                      transition:
                        "stroke-dashoffset 620ms cubic-bezier(0.22, 1, 0.36, 1)",
                    }}
                  />
                </svg>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span
                    className="tabular text-xl font-bold"
                    style={{ color: "var(--cm-ink)" }}
                  >
                    {clampedRate.toFixed(1)}%
                  </span>
                  <span
                    className="tabular text-[11px]"
                    style={{ color: "var(--cm-muted)" }}
                  >
                    {stats.checked_in_count} / {stats.registration_count} 人
                  </span>
                </div>
              </div>

              <div className="flex min-w-[180px] flex-1 flex-col gap-2.5">
                <p
                  className="m-0 text-xs leading-relaxed"
                  style={{ color: "var(--cm-ink2)" }}
                >
                  当前已完成{" "}
                  <strong className="tabular">{stats.checked_in_count}</strong>{" "}
                  位参会者现场核销，支持扫码枪、签到码与人工检索三种核销方式。
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="cm-btn cm-btn-primary cm-btn-sm"
                    onClick={() => onOpenBoard("checkin")}
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    进入现场核销
                  </button>
                  <button
                    type="button"
                    className="cm-btn cm-btn-ghost cm-btn-sm"
                    onClick={() => onNavigateTab("checkin")}
                  >
                    切换核销页
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* 参会身份分布 */}
          <section className="cm-card flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users
                  className="h-4 w-4"
                  style={{ color: "var(--cm-accent)" }}
                />
                <h2
                  className="m-0 text-sm font-bold"
                  style={{ color: "var(--cm-ink)" }}
                >
                  参会身份分布
                </h2>
              </div>
              <span className="cm-badge tabular">
                {activeRegistrationCount} 人有效
              </span>
            </div>

            {roleDistribution.length === 0 ? (
              <div
                className="rounded-xl border border-dashed px-4 py-6 text-center text-xs"
                style={{
                  borderColor: "var(--cm-border-strong)",
                  color: "var(--cm-muted)",
                }}
              >
                暂无有效报名记录，待参会者通过小程序或网页端报名后自动统计。
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {roleDistribution.map((item) => (
                  <div key={item.role} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-xs">
                      <span
                        className="font-medium"
                        style={{ color: "var(--cm-ink)" }}
                      >
                        {item.role}
                      </span>
                      <span
                        className="tabular"
                        style={{ color: "var(--cm-muted)" }}
                      >
                        {item.count} 人（{item.pct}%）
                      </span>
                    </div>
                    <div
                      className="cm-bar-track h-2 w-full overflow-hidden rounded-full"
                      style={{ backgroundColor: "var(--cm-subtle)" }}
                    >
                      <div
                        className="cm-bar-fill h-full rounded-full"
                        style={{
                          width: `${item.pct}%`,
                          backgroundColor: "var(--cm-accent)",
                          transition:
                            "width 480ms cubic-bezier(0.22, 1, 0.36, 1)",
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div
              className="mt-1 rounded-xl border px-3 py-2 text-xs leading-relaxed"
              style={{
                borderColor: "var(--cm-border)",
                backgroundColor: "var(--cm-subtle)",
                color: "var(--cm-muted)",
              }}
            >
              {isOrganizerUnlocked
                ? "主办方权限已解锁，可在「报名审核」看板中查看参会者联系方式与导出花名册。"
                : "隐私保护提示：总览仅展示脱敏统计分布，个人联系方式需在「报名审核」看板解锁主办方口令后查看。"}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

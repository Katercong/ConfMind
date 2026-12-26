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
  Sparkles,
  Users,
} from "lucide-react";
import type { ConferenceOverview, MaterialCategory, NavTabId } from "../types";
import { isDarkTheme, type ThemeId } from "../theme";
import {
  formatDateTimeShort,
  formatMaterialCategoryLabel,
  formatRoleDistribution,
} from "../utils/format";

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

function formatConferenceStatus(status: string): {
  label: string;
  badgeClass: string;
} {
  switch (status) {
    case "ongoing":
      return { label: "进行中", badgeClass: "cm-badge cm-badge-ok" };
    case "ended":
      return { label: "已结束", badgeClass: "cm-badge" };
    case "upcoming":
    default:
      return { label: "即将开幕", badgeClass: "cm-badge cm-badge-accent" };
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
  const [copied, setCopied] = useState<boolean>(false);
  const copyTimerRef = useRef<number | null>(null);

  const dark = isDarkTheme(theme);
  const heroImageSrc = dark
    ? "/campus/zixiao-library-night.jpg"
    : "/campus/zixiao-library-banner.jpg";

  const statusMeta = formatConferenceStatus(conference.status);

  useEffect(() => {
    let cancelled = false;
    const payload = `CONFMIND:${conference.code}:PORTAL`;
    QRCode.toDataURL(payload, { width: 120, margin: 1 })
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

  const heroOverlayStyle = {
    background: dark
      ? "linear-gradient(102deg, rgba(16, 16, 18, 0.94) 0%, rgba(16, 16, 18, 0.84) 56%, rgba(16, 16, 18, 0.62) 100%)"
      : "linear-gradient(102deg, rgba(255, 253, 248, 0.95) 0%, rgba(255, 253, 248, 0.86) 56%, rgba(255, 253, 248, 0.64) 100%)",
  };

  return (
    <div className="flex flex-col gap-4">
      {/* 1. Hero Banner */}
      <section
        className="cm-card cm-hero relative overflow-hidden p-0"
        style={{ padding: 0 }}
      >
        <img
          src={heroImageSrc}
          alt="PTU 紫霄学术报告厅视觉图"
          className="cm-hero-img pointer-events-none absolute inset-0 h-full w-full object-cover"
        />
        <div
          className="cm-hero-overlay pointer-events-none absolute inset-0"
          style={heroOverlayStyle}
        />

        <div className="relative z-10 flex flex-col gap-5 p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="cm-badge cm-badge-accent tabular">
                {conference.code}
              </span>
              <span className={statusMeta.badgeClass}>{statusMeta.label}</span>
              {conference.is_demo && (
                <span className="cm-badge cm-badge-warn">
                  <Sparkles className="h-3 w-3" />
                  模拟演示会议数据
                </span>
              )}
            </div>

            <h1
              className="mt-3 text-xl font-bold tracking-tight sm:text-2xl"
              style={{ color: "var(--cm-ink)" }}
            >
              {conference.title}
            </h1>

            {conference.subtitle && (
              <p
                className="mt-1 text-sm"
                style={{ color: "var(--cm-ink2)" }}
              >
                {conference.subtitle}
              </p>
            )}

            <div
              className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs sm:text-[13px]"
              style={{ color: "var(--cm-muted)" }}
            >
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                {conference.venue}
              </span>
              <span className="inline-flex items-center gap-1.5 tabular">
                <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                {conference.start_date} 至 {conference.end_date}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 shrink-0" />
                {conference.organizer}
              </span>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="cm-btn cm-btn-primary cm-btn-sm"
                onClick={() => onOpenBoard("checkin")}
              >
                <QrCode className="h-3.5 w-3.5" />
                打开现场核销
              </button>
              <button
                type="button"
                className="cm-btn cm-btn-sm"
                onClick={() => onOpenBoard("agenda")}
              >
                <CalendarClock className="h-3.5 w-3.5" />
                管理议程
              </button>
              <button
                type="button"
                className="cm-btn cm-btn-sm"
                onClick={() => onOpenBoard("registrations")}
              >
                <Users className="h-3.5 w-3.5" />
                报名审核
              </button>
              <button
                type="button"
                className="cm-btn cm-btn-sm"
                onClick={() => onOpenBoard("materials")}
              >
                <FileText className="h-3.5 w-3.5" />
                资料与公告
              </button>
            </div>
          </div>

          {/* Right-side QR & Conference Code Card */}
          <div
            className="cm-qr-box flex shrink-0 flex-row items-center gap-3.5 rounded-2xl border p-3.5 sm:flex-col sm:items-center sm:text-center"
            style={{
              backgroundColor: "var(--cm-glass)",
              borderColor: "var(--cm-border-strong)",
              backdropFilter: "blur(12px)",
            }}
          >
            <div
              className="flex h-[108px] w-[108px] shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-white p-1.5"
              style={{ borderColor: "var(--cm-border)" }}
            >
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`会议码 ${conference.code} 参会端二维码`}
                  className="h-full w-full object-contain"
                />
              ) : (
                <QrCode
                  className="h-10 w-10"
                  style={{ color: "var(--cm-muted)" }}
                />
              )}
            </div>

            <div className="flex flex-col gap-1.5 sm:items-center">
              <div
                className="text-[11px] font-medium"
                style={{ color: "var(--cm-muted)" }}
              >
                参会端会议码
              </div>
              <div
                className="tabular text-sm font-bold tracking-wide"
                style={{ color: "var(--cm-ink)" }}
              >
                {conference.code}
              </div>
              <button
                type="button"
                className="cm-btn cm-btn-sm"
                onClick={handleCopyCode}
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5" style={{ color: "var(--cm-ok)" }} />
                    已复制
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    复制会议码
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Four Clickable KPI Cards */}
      <section className="cm-kpi-grid grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          className="cm-card cm-kpi flex flex-col justify-between text-left"
          onClick={() => onOpenBoard("registrations")}
        >
          <div
            className="cm-kpi-label flex items-center justify-between text-xs font-semibold"
            style={{ color: "var(--cm-muted)" }}
          >
            <span>报名人数</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </div>
          <div
            className="cm-kpi-val tabular mt-2 text-2xl font-bold"
            style={{ color: "var(--cm-ink)" }}
          >
            {stats.registration_count}
          </div>
          <div
            className="cm-kpi-hint mt-1.5 text-xs"
            style={{ color: "var(--cm-muted)" }}
          >
            点击弹出报名审核看板
          </div>
        </button>

        <button
          type="button"
          className="cm-card cm-kpi flex flex-col justify-between text-left"
          onClick={() => onOpenBoard("checkin")}
        >
          <div
            className="cm-kpi-label flex items-center justify-between text-xs font-semibold"
            style={{ color: "var(--cm-muted)" }}
          >
            <span>已核销人数</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </div>
          <div
            className="cm-kpi-val tabular mt-2 text-2xl font-bold"
            style={{ color: "var(--cm-accent)" }}
          >
            {stats.checked_in_count}
          </div>
          <div
            className="cm-kpi-hint tabular mt-1.5 text-xs"
            style={{ color: "var(--cm-muted)" }}
          >
            签到率 {stats.checkin_rate}% · 点击核销
          </div>
        </button>

        <button
          type="button"
          className="cm-card cm-kpi flex flex-col justify-between text-left"
          onClick={() => onOpenBoard("agenda")}
        >
          <div
            className="cm-kpi-label flex items-center justify-between text-xs font-semibold"
            style={{ color: "var(--cm-muted)" }}
          >
            <span>大会议程</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </div>
          <div
            className="cm-kpi-val tabular mt-2 text-2xl font-bold"
            style={{ color: "var(--cm-ink)" }}
          >
            {stats.session_count}
          </div>
          <div
            className="cm-kpi-hint mt-1.5 text-xs"
            style={{ color: "var(--cm-muted)" }}
          >
            点击弹出议程编排看板
          </div>
        </button>

        <button
          type="button"
          className="cm-card cm-kpi flex flex-col justify-between text-left"
          onClick={() => onOpenBoard("materials")}
        >
          <div
            className="cm-kpi-label flex items-center justify-between text-xs font-semibold"
            style={{ color: "var(--cm-muted)" }}
          >
            <span>会议资料</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </div>
          <div
            className="cm-kpi-val tabular mt-2 text-2xl font-bold"
            style={{ color: "var(--cm-ink)" }}
          >
            {stats.material_count}
          </div>
          <div
            className="cm-kpi-hint tabular mt-1.5 text-xs"
            style={{ color: "var(--cm-muted)" }}
          >
            含 {stats.announcement_count} 条公告 · 点击管理
          </div>
        </button>
      </section>

      {/* 3. Two-Column Content Row */}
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

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  QrCode,
  ScanLine,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Volume2,
  VolumeX,
} from "lucide-react";
import { ApiError, submitCheckin } from "../api/client";
import type { CheckinMethod, CheckinResult, PublicRegistrationItem } from "../types";
import {
  formatCheckinMethodLabel,
  formatDateTimeShort,
  normalizeCheckinInput,
  playCheckinChime,
} from "../utils/format";
import type { PushToastInput } from "./ToastStack";

export interface CheckinPanelProps {
  conferenceCode: string;
  sampleRegistrations: PublicRegistrationItem[];
  initialCode?: string;
  onChanged: () => Promise<boolean>;
  onToast: (toast: PushToastInput) => void;
}

interface CheckinFeedEntry {
  id: string;
  kind: "first" | "dup" | "error";
  code: string;
  name?: string;
  organization?: string;
  method: CheckinMethod;
  operator: string;
  message: string;
  timestamp: string;
}

const METHOD_OPTIONS: Array<{ value: CheckinMethod; label: string }> = [
  { value: "code", label: "签到码核销" },
  { value: "qr", label: "二维码扫码" },
  { value: "manual", label: "人工核销" },
];

export function CheckinPanel({
  conferenceCode,
  sampleRegistrations,
  initialCode,
  onChanged,
  onToast,
}: CheckinPanelProps) {
  const [rawInput, setRawInput] = useState(initialCode ?? "");
  const [method, setMethod] = useState<CheckinMethod>("code");
  const [operator, setOperator] = useState("会务签到台");
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [lastResult, setLastResult] = useState<CheckinResult | null>(null);
  const [stampSeq, setStampSeq] = useState(0);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [sessionLogs, setSessionLogs] = useState<CheckinFeedEntry[]>([]);

  useEffect(() => {
    if (initialCode !== undefined && initialCode.trim().length > 0) {
      setRawInput(initialCode);
      setErrorBanner(null);
    }
  }, [initialCode]);

  const quickSamples = useMemo(
    () =>
      sampleRegistrations
        .filter((reg) => reg.status !== "cancelled")
        .slice(0, 4),
    [sampleRegistrations]
  );

  const recentCheckedIn = useMemo(() => {
    return sampleRegistrations
      .filter((reg) => reg.status === "checked_in" && reg.checked_in_at)
      .slice()
      .sort((a, b) => {
        const ta = a.checked_in_at ?? "";
        const tb = b.checked_in_at ?? "";
        return tb.localeCompare(ta);
      })
      .slice(0, 8);
  }, [sampleRegistrations]);

  const normalizedPreview = useMemo(
    () => normalizeCheckinInput(rawInput),
    [rawInput]
  );

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    if (next) {
      playCheckinChime("first", true);
    }
  };

  const handleFillSample = (codeValue: string) => {
    setRawInput(codeValue);
    setErrorBanner(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalizedCode = normalizeCheckinInput(rawInput);
    if (!normalizedCode) {
      setErrorBanner("请输入签到码（如 CF-100001）或完整扫码内容（CONFMIND:会议码:签到码）。");
      playCheckinChime("error", soundEnabled);
      return;
    }

    const operatorName = operator.trim() || "会务签到台";
    setSubmitting(true);
    setErrorBanner(null);

    try {
      const result = await submitCheckin(conferenceCode, {
        checkin_code: normalizedCode,
        method,
        operator: operatorName,
      });

      setLastResult(result);
      if (!result.already_checked_in) {
        setStampSeq((prev) => prev + 1);
      }

      const logKind: "first" | "dup" = result.already_checked_in ? "dup" : "first";
      playCheckinChime(logKind, soundEnabled);

      setSessionLogs((prev) => [
        {
          id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: logKind,
          code: result.registration.checkin_code,
          name: result.registration.name,
          organization: result.registration.organization,
          method: result.method,
          operator: result.operator,
          message: result.already_checked_in
            ? "重复核销幂等拦截（未重复计入人数）"
            : "首次核销成功",
          timestamp: result.checked_in_at,
        },
        ...prev.slice(0, 19),
      ]);

      onToast(
        result.already_checked_in
          ? {
              tone: "warn",
              title: `${result.registration.name} 已完成过核销`,
              detail: "幂等保护已生效，未重复计入实到人数。",
            }
          : {
              tone: "ok",
              title: `${result.registration.name} 核销成功`,
              detail: `签到码 ${result.registration.checkin_code} · 实到 ${result.checked_in_count}/${result.registration_count}`,
            }
      );

      await onChanged();
    } catch (err) {
      playCheckinChime("error", soundEnabled);
      const detail =
        err instanceof ApiError
          ? err.status === 404
            ? `未找到签到码「${normalizedCode}」对应的有效报名记录（HTTP 404）。`
            : err.status === 409
              ? err.detail || `签到码「${normalizedCode}」当前状态不允许核销（HTTP 409）。`
              : err.detail || err.message
          : err instanceof Error
            ? err.message
            : "核销请求失败，请稍后重试。";

      setErrorBanner(detail);
      setSessionLogs((prev) => [
        {
          id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: "error",
          code: normalizedCode,
          method,
          operator: operatorName,
          message: detail,
          timestamp: new Date().toISOString(),
        },
        ...prev.slice(0, 19),
      ]);

      onToast({
        tone: "bad",
        title: "核销未通过",
        detail,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="cm-panel">
        <div className="cm-toolbar-row">
          <div>
            <h2 className="m-0 flex items-center gap-2 text-base font-bold">
              <ScanLine size={18} aria-hidden="true" style={{ color: "var(--cm-accent)" }} />
              <span>现场核销签到台</span>
            </h2>
            <p className="mt-1 mb-0 text-xs" style={{ color: "var(--cm-muted)" }}>
              支持输入签到码（如 CF-100001）或扫码载荷（CONFMIND:{conferenceCode}:CF-XXXXXX），重复核销自动幂等拦截。
            </p>
          </div>

          <button
            type="button"
            className="cm-btn cm-btn-sm"
            onClick={handleToggleSound}
            aria-pressed={soundEnabled}
            title={soundEnabled ? "点击关闭核销提示音" : "点击开启核销提示音"}
          >
            {soundEnabled ? (
              <Volume2 size={14} aria-hidden="true" style={{ color: "var(--cm-ok)" }} />
            ) : (
              <VolumeX size={14} aria-hidden="true" style={{ color: "var(--cm-muted)" }} />
            )}
            <span>{soundEnabled ? "提示音已开启" : "提示音已静音"}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* 左侧：核销表单与快捷样本 */}
          <form onSubmit={handleSubmit} className="cm-card space-y-4 lg:col-span-6">
            <div className="cm-field">
              <label htmlFor="checkin-code-input" className="cm-label">
                签到码或二维码内容
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  id="checkin-code-input"
                  type="text"
                  className="cm-input flex-1 font-mono"
                  placeholder={`输入 CF-XXXXXX 或 CONFMIND:${conferenceCode}:CF-XXXXXX`}
                  value={rawInput}
                  onChange={(e) => {
                    setRawInput(e.target.value);
                    if (errorBanner) setErrorBanner(null);
                  }}
                  autoComplete="off"
                />
                <button
                  type="submit"
                  className="cm-btn cm-btn-primary"
                  disabled={submitting}
                >
                  <QrCode size={15} aria-hidden="true" />
                  <span>{submitting ? "核销中..." : "立即核销"}</span>
                </button>
              </div>
              {rawInput.trim() && normalizedPreview && normalizedPreview !== rawInput.trim().toUpperCase() ? (
                <div className="text-xs" style={{ color: "var(--cm-muted)" }}>
                  已识别为签到码：<span className="font-mono font-semibold">{normalizedPreview}</span>
                </div>
              ) : null}
            </div>

            <div className="cm-form-grid">
              <div className="cm-field">
                <label htmlFor="checkin-method-select" className="cm-label">
                  核销方式
                </label>
                <select
                  id="checkin-method-select"
                  className="cm-select"
                  value={method}
                  onChange={(e) => setMethod(e.target.value as CheckinMethod)}
                >
                  {METHOD_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="cm-field">
                <label htmlFor="checkin-operator-input" className="cm-label">
                  值守席位 / 操作员
                </label>
                <input
                  id="checkin-operator-input"
                  type="text"
                  className="cm-input"
                  value={operator}
                  maxLength={60}
                  onChange={(e) => setOperator(e.target.value)}
                  placeholder="会务签到台"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs" style={{ color: "var(--cm-muted)" }}>
                <span>快捷测试样本（点击填充）</span>
                <span>含模拟 404 无效码</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {quickSamples.map((reg) => (
                  <button
                    key={reg.id}
                    type="button"
                    className="cm-chip"
                    onClick={() => handleFillSample(reg.checkin_code)}
                    title={`填充 ${reg.name} 的签到码 ${reg.checkin_code}`}
                  >
                    <span>{reg.name}</span>
                    <span className="font-mono opacity-80">{reg.checkin_code}</span>
                  </button>
                ))}
                <button
                  type="button"
                  className="cm-chip"
                  onClick={() => handleFillSample("CF-999999")}
                  title="用于测试无效签到码 404 提示"
                >
                  <span>无效样本</span>
                  <span className="font-mono opacity-80">CF-999999</span>
                </button>
              </div>
            </div>

            {errorBanner ? (
              <div className="cm-banner-msg cm-banner-bad flex items-start gap-2" role="alert">
                <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{errorBanner}</span>
              </div>
            ) : null}
          </form>

          {/* 右侧：打孔电子票据与落印动画 */}
          <div className="lg:col-span-6">
            {lastResult ? (
              <div className="cm-ticket">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="cm-badge cm-badge-accent font-mono">
                        {lastResult.registration.checkin_code}
                      </span>
                      <span
                        className={
                          lastResult.already_checked_in
                            ? "cm-badge cm-badge-warn"
                            : "cm-badge cm-badge-ok"
                        }
                      >
                        {lastResult.already_checked_in ? "重复核销" : "首次核销"}
                      </span>
                    </div>
                    <h3 className="mt-2 mb-0 text-lg font-bold">
                      {lastResult.registration.name}
                    </h3>
                    <p className="mt-0.5 mb-0 text-xs" style={{ color: "var(--cm-ink2)" }}>
                      {lastResult.registration.organization || "独立参会代表"}
                      {lastResult.registration.role ? ` · ${lastResult.registration.role}` : ""}
                    </p>
                  </div>

                  <div className="text-right">
                    <div className="text-xs" style={{ color: "var(--cm-muted)" }}>
                      当前实到 / 有效报名
                    </div>
                    <div className="text-lg font-bold tabular" style={{ color: "var(--cm-accent)" }}>
                      {lastResult.checked_in_count} / {lastResult.registration_count}
                    </div>
                  </div>
                </div>

                <div className="cm-ticket-cut" />

                <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
                  <div>
                    <div style={{ color: "var(--cm-muted)" }}>核销方式</div>
                    <div className="mt-0.5 font-semibold">
                      {formatCheckinMethodLabel(lastResult.method)}
                    </div>
                  </div>
                  <div>
                    <div style={{ color: "var(--cm-muted)" }}>值守席位</div>
                    <div className="mt-0.5 font-semibold">{lastResult.operator}</div>
                  </div>
                  <div>
                    <div style={{ color: "var(--cm-muted)" }}>核销时间</div>
                    <div className="mt-0.5 font-semibold tabular">
                      {formatDateTimeShort(lastResult.checked_in_at)}
                    </div>
                  </div>
                </div>

                {lastResult.already_checked_in ? (
                  <div className="cm-banner-msg cm-banner-warn flex items-center gap-2">
                    <ShieldCheck size={15} className="shrink-0" aria-hidden="true" />
                    <span>幂等提醒：该代表已完成核销，未重复计入人数</span>
                  </div>
                ) : (
                  <div className="cm-banner-msg cm-banner-ok flex items-center gap-2">
                    <CheckCircle2 size={15} className="shrink-0" aria-hidden="true" />
                    <span>核销完成，已更新会议实到统计与电子入场凭证状态。</span>
                  </div>
                )}

                {!lastResult.already_checked_in ? (
                  <div
                    key={stampSeq}
                    className="cm-stamp cm-stamp-slam"
                    aria-label="已核销印章"
                  >
                    已核销
                  </div>
                ) : (
                  <div className="cm-stamp" aria-label="已核销印章">
                    已核销
                  </div>
                )}
              </div>
            ) : (
              <div className="cm-ticket flex h-full min-h-[240px] flex-col items-center justify-center text-center">
                <div
                  className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl"
                  style={{ background: "var(--cm-subtle)", color: "var(--cm-accent)" }}
                >
                  <Sparkles size={22} aria-hidden="true" />
                </div>
                <div className="text-sm font-semibold">等待核销电子入场凭证</div>
                <p className="mt-1 mb-0 max-w-sm text-xs" style={{ color: "var(--cm-muted)" }}>
                  在左侧输入签到码或点击快捷测试样本后提交，此处将生成打孔电子票据并加盖「已核销」印章。
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 实时核销流水 */}
      <div className="cm-panel">
        <div className="cm-toolbar-row">
          <h3 className="m-0 flex items-center gap-2 text-sm font-bold">
            <UserCheck size={16} aria-hidden="true" style={{ color: "var(--cm-accent)" }} />
            <span>实时核销流水</span>
          </h3>
          <span className="text-xs" style={{ color: "var(--cm-muted)" }}>
            本次值守操作 {sessionLogs.length} 条 · 已核销代表 {recentCheckedIn.length} 条
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="cm-card space-y-2.5">
            <div className="text-xs font-semibold" style={{ color: "var(--cm-ink2)" }}>
              本轮签到台操作记录（最新在前）
            </div>
            {sessionLogs.length === 0 ? (
              <div className="cm-empty-inline">暂未在本轮值守中执行核销操作</div>
            ) : (
              <ul className="m-0 list-none space-y-2 p-0">
                {sessionLogs.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                    style={{ borderColor: "var(--cm-border)", background: "var(--cm-panel)" }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-semibold">{entry.code}</span>
                        {entry.name ? <span className="font-semibold">{entry.name}</span> : null}
                        <span
                          className={
                            entry.kind === "first"
                              ? "cm-badge cm-badge-ok"
                              : entry.kind === "dup"
                                ? "cm-badge cm-badge-warn"
                                : "cm-badge cm-badge-bad"
                          }
                        >
                          {entry.kind === "first"
                            ? "首次核销"
                            : entry.kind === "dup"
                              ? "幂等拦截"
                              : "核销失败"}
                        </span>
                      </div>
                      <div className="mt-1 truncate" style={{ color: "var(--cm-muted)" }}>
                        {entry.message} · {formatCheckinMethodLabel(entry.method)} · {entry.operator}
                      </div>
                    </div>
                    <div className="shrink-0 tabular" style={{ color: "var(--cm-muted)" }}>
                      {formatDateTimeShort(entry.timestamp)}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="cm-card space-y-2.5">
            <div className="text-xs font-semibold" style={{ color: "var(--cm-ink2)" }}>
              最近已核销代表名单
            </div>
            {recentCheckedIn.length === 0 ? (
              <div className="cm-empty-inline">当前会议暂无已核销代表</div>
            ) : (
              <ul className="m-0 list-none space-y-2 p-0">
                {recentCheckedIn.map((reg) => (
                  <li
                    key={reg.id}
                    className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                    style={{ borderColor: "var(--cm-border)", background: "var(--cm-panel)" }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{reg.name}</span>
                        <span className="cm-badge font-mono">{reg.checkin_code}</span>
                      </div>
                      <div className="mt-0.5 truncate" style={{ color: "var(--cm-muted)" }}>
                        {reg.organization || "独立参会代表"}
                        {reg.role ? ` · ${reg.role}` : ""}
                      </div>
                    </div>
                    <div
                      className="flex shrink-0 items-center gap-1 tabular"
                      style={{ color: "var(--cm-ok)" }}
                    >
                      <Clock size={12} aria-hidden="true" />
                      <span>{formatDateTimeShort(reg.checked_in_at)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

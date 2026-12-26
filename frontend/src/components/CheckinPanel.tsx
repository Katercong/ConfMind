import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  ImageUp,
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
import {
  createScanCooldownGuard,
  decodeImageDataQr,
  decodeQrImageFile,
  parseScannedCheckinPayload,
} from "../utils/qrScanner";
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

  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraStatus, setCameraStatus] = useState<"idle" | "starting" | "scanning" | "error">("idle");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [continuousScan, setContinuousScan] = useState(false);
  const [decodingImage, setDecodingImage] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const inflightRef = useRef(false);
  const cooldownRef = useRef(createScanCooldownGuard(2500));

  const stopCamera = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOpen(false);
    setCameraStatus("idle");
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    stopCamera();
    cooldownRef.current.reset();
    setCameraError(null);
  }, [conferenceCode, stopCamera]);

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

  const executeCheckin = useCallback(
    async (candidateRaw: string, overrideMethod?: CheckinMethod) => {
      if (inflightRef.current) return;
      const normalizedCode = normalizeCheckinInput(candidateRaw);
      if (!normalizedCode) {
        setErrorBanner("请输入签到码（如 CF-100001）或完整扫码内容（CONFMIND:会议码:签到码）。");
        playCheckinChime("error", soundEnabled);
        return;
      }

      const activeMethod = overrideMethod ?? method;
      const operatorName = operator.trim() || "会务签到台";
      inflightRef.current = true;
      setSubmitting(true);
      setErrorBanner(null);

      try {
        const result = await submitCheckin(conferenceCode, {
          checkin_code: normalizedCode,
          method: activeMethod,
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

        if (continuousScan) {
          setRawInput("");
          window.setTimeout(() => inputRef.current?.focus(), 60);
        }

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
            method: activeMethod,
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
        inflightRef.current = false;
        setSubmitting(false);
      }
    },
    [conferenceCode, continuousScan, method, onChanged, onToast, operator, soundEnabled]
  );

  const handleDecodedQr = useCallback(
    async (decodedText: string, enforceCooldown: boolean) => {
      const parsed = parseScannedCheckinPayload(decodedText, conferenceCode);
      if (!parsed.ok) {
        if (!enforceCooldown || cooldownRef.current.shouldAccept(decodedText)) {
          setErrorBanner(parsed.reason);
          playCheckinChime("error", soundEnabled);
          onToast({ tone: "warn", title: "二维码未通过校验", detail: parsed.reason });
        }
        return;
      }
      if (enforceCooldown && !cooldownRef.current.shouldAccept(parsed.checkinCode)) {
        return;
      }
      setRawInput(parsed.payload);
      setMethod("qr");
      await executeCheckin(parsed.payload, "qr");
    },
    [conferenceCode, executeCheckin, onToast, soundEnabled]
  );

  const handleToggleCamera = async () => {
    if (cameraOpen) {
      stopCamera();
      return;
    }
    setCameraError(null);
    setErrorBanner(null);

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      const msg = "当前浏览器或非 HTTPS 环境不支持调用摄像头，请使用「识别二维码图片」、USB 扫码枪或小程序扫一扫核销。";
      setCameraError(msg);
      setCameraStatus("error");
      onToast({ tone: "warn", title: "摄像头暂不可用", detail: msg });
      return;
    }

    setCameraOpen(true);
    setCameraStatus("starting");
    cooldownRef.current.reset();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;

      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => undefined);
      }

      setCameraStatus("scanning");

      type DetectorLike = { detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>> };
      const DetectorCtor = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => DetectorLike }).BarcodeDetector;
      const detector = DetectorCtor ? new DetectorCtor({ formats: ["qr_code"] }) : null;

      timerRef.current = window.setInterval(() => {
        const vid = videoRef.current;
        if (!vid || vid.readyState < 2 || inflightRef.current) return;

        if (detector) {
          void detector
            .detect(vid)
            .then((codes) => {
              const raw = codes[0]?.rawValue;
              if (raw) void handleDecodedQr(raw, true);
            })
            .catch(() => undefined);
          return;
        }

        const canvas = canvasRef.current;
        if (!canvas) return;
        const w = vid.videoWidth;
        const h = vid.videoHeight;
        if (w <= 0 || h <= 0) return;
        const scale = Math.min(1, 640 / Math.max(w, h));
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
        const decoded = decodeImageDataQr(ctx.getImageData(0, 0, canvas.width, canvas.height));
        if (decoded) {
          void handleDecodedQr(decoded, true);
        }
      }, 200);
    } catch (err) {
      stopCamera();
      const msg =
        err instanceof Error && err.name === "NotAllowedError"
          ? "未获得摄像头权限，请在浏览器地址栏允许访问，或改用「识别二维码图片」。"
          : "无法启动摄像头，请确认设备未占用，或改用「识别二维码图片」核销。";
      setCameraError(msg);
      setCameraStatus("error");
      onToast({ tone: "bad", title: "摄像头开启失败", detail: msg });
    }
  };

  const handleImageUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setDecodingImage(true);
    setErrorBanner(null);
    try {
      const decoded = await decodeQrImageFile(file);
      if (!decoded) {
        const msg = "未能从图片中识别出二维码，请确保二维码清晰完整。";
        setErrorBanner(msg);
        playCheckinChime("error", soundEnabled);
        onToast({ tone: "warn", title: "未识别到二维码", detail: msg });
        return;
      }
      await handleDecodedQr(decoded, false);
    } catch {
      const msg = "读取二维码图片失败，请换一张 PNG/JPG 图片重试。";
      setErrorBanner(msg);
      onToast({ tone: "bad", title: "图片解析失败", detail: msg });
    } finally {
      setDecodingImage(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await executeCheckin(rawInput);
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

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="cm-btn cm-btn-sm"
              data-testid="toggle-camera-scan-btn"
              onClick={() => void handleToggleCamera()}
              aria-pressed={cameraOpen}
              title={cameraOpen ? "关闭摄像头扫码" : "使用本机摄像头实时扫参会者二维码"}
            >
              {cameraOpen ? (
                <CameraOff size={14} aria-hidden="true" style={{ color: "var(--cm-bad)" }} />
              ) : (
                <Camera size={14} aria-hidden="true" style={{ color: "var(--cm-accent)" }} />
              )}
              <span>{cameraOpen ? "关闭摄像头" : "开启摄像头扫码"}</span>
            </button>

            <button
              type="button"
              className="cm-btn cm-btn-sm"
              data-testid="upload-qr-image-btn"
              disabled={decodingImage || submitting}
              onClick={() => fileInputRef.current?.click()}
              title="选择或拖拽电子参会证二维码图片自动识别并核销"
            >
              <ImageUp size={14} aria-hidden="true" style={{ color: "var(--cm-accent)" }} />
              <span>{decodingImage ? "识别中..." : "识别二维码图片"}</span>
            </button>
            <input
              ref={fileInputRef}
              data-testid="qr-image-input"
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(e) => void handleImageUpload(e)}
            />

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
                  ref={inputRef}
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

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span style={{ color: "var(--cm-muted)" }}>
                支持外接 USB 扫码枪自动回车核销，或开启本机摄像头连续扫码。
              </span>
              <button
                type="button"
                className={continuousScan ? "cm-chip cm-chip-active" : "cm-chip"}
                data-testid="continuous-scan-toggle"
                aria-pressed={continuousScan}
                onClick={() => setContinuousScan((prev) => !prev)}
              >
                {continuousScan ? "扫码枪连扫：已开启" : "扫码枪连扫：关闭"}
              </button>
            </div>

            {cameraOpen ? (
              <div
                className="overflow-hidden rounded-xl border"
                style={{ borderColor: "var(--cm-border-strong)", background: "#14161a" }}
              >
                <div className="flex items-center justify-between px-3 py-1.5 text-xs" style={{ color: "#e5e7eb" }}>
                  <span>
                    {cameraStatus === "starting"
                      ? "正在启动摄像头…"
                      : "请将参会者二维码对准取景框（识别后自动核销）"}
                  </span>
                  <button
                    type="button"
                    className="cm-badge"
                    onClick={stopCamera}
                  >
                    停止
                  </button>
                </div>
                <video
                  ref={videoRef}
                  muted
                  playsInline
                  className="h-44 w-full object-cover"
                />
                <canvas ref={canvasRef} className="hidden" />
              </div>
            ) : cameraError ? (
              <div className="cm-banner-msg cm-banner-warn flex items-start gap-2" role="status">
                <CameraOff size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{cameraError}</span>
              </div>
            ) : null}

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

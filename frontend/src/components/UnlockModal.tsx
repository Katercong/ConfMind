import { useEffect, useRef, useState, type FormEvent } from "react";
import { AlertCircle, Eye, EyeOff, KeyRound, ShieldCheck } from "lucide-react";
import { ApiError, DEMO_ORGANIZER_TOKEN } from "../api/client";
import { ModalFrame } from "./ModalFrame";

export interface UnlockModalProps {
  open: boolean;
  onClose: () => void;
  onVerify: (token: string) => Promise<void>;
  initialToken?: string;
}

export function UnlockModal({
  open,
  onClose,
  onVerify,
  initialToken = "",
}: UnlockModalProps) {
  const [token, setToken] = useState(initialToken);
  const [showToken, setShowToken] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setToken(initialToken);
    setShowToken(false);
    setSubmitting(false);
    setError(null);

    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, initialToken]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = token.trim();
    if (!trimmed) {
      setError("请输入主办方口令。");
      inputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onVerify(trimmed);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          setError(`口令错误（返回 401）。演示口令为 ${DEMO_ORGANIZER_TOKEN}。`);
        } else {
          setError(err.detail || err.message || "验证失败，请稍后重试。");
        }
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("验证失败，请稍后重试。");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleFillDemo = () => {
    setToken(DEMO_ORGANIZER_TOKEN);
    setError(null);
    inputRef.current?.focus();
  };

  return (
    <ModalFrame
      open={open}
      onClose={onClose}
      width="sm"
      title="解锁主办方管理口令"
      subtitle="查看敏感名单、增删改议程/会议、导出 CSV 与发布资料公告需验证主办方口令。"
    >
      <form onSubmit={handleSubmit} noValidate>
        <div className="cm-field">
          <label className="cm-label" htmlFor="unlock-token">
            主办方口令
          </label>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <input
              ref={inputRef}
              id="unlock-token"
              type={showToken ? "text" : "password"}
              className="cm-input"
              value={token}
              onChange={(event) => {
                setToken(event.target.value);
                if (error) setError(null);
              }}
              placeholder="输入主办方口令"
              autoComplete="off"
              disabled={submitting}
              style={{ flex: 1 }}
            />
            <button
              type="button"
              className="cm-btn cm-btn-sm cm-btn-ghost"
              onClick={() => setShowToken((prev) => !prev)}
              aria-label={showToken ? "隐藏口令" : "显示口令"}
              title={showToken ? "隐藏口令" : "显示口令"}
              disabled={submitting}
            >
              {showToken ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
            </button>
          </div>
          {error ? (
            <div
              className="cm-field-error"
              role="alert"
              style={{ display: "flex", alignItems: "center", gap: "6px" }}
            >
              <AlertCircle size={14} aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px",
            marginTop: "16px",
            flexWrap: "wrap",
          }}
        >
          <button
            type="button"
            className="cm-btn cm-btn-sm cm-btn-ghost"
            onClick={handleFillDemo}
            disabled={submitting}
          >
            <KeyRound size={14} aria-hidden="true" />
            <span>填入演示口令</span>
          </button>

          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <button
              type="button"
              className="cm-btn cm-btn-sm cm-btn-ghost"
              onClick={onClose}
              disabled={submitting}
            >
              取消
            </button>
            <button
              type="submit"
              className="cm-btn cm-btn-sm cm-btn-primary"
              disabled={submitting}
            >
              <ShieldCheck size={14} aria-hidden="true" />
              <span>{submitting ? "验证中..." : "验证并解锁"}</span>
            </button>
          </div>
        </div>
      </form>
    </ModalFrame>
  );
}

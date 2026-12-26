import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, FocusEvent } from "react";
import type { ToastItem, ToastTone } from "../types";

const MAX_TOASTS = 3;
const DEFAULT_DURATION_MS = 3600;

interface TimerEntry {
  remainingMs: number;
  startedAt: number;
  timerId: ReturnType<typeof setTimeout> | null;
}

export type PushToastInput = Omit<ToastItem, "id"> & { id?: string };

export function useToasts() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, TimerEntry>>(new Map());
  const orderRef = useRef<string[]>([]);
  const pausedRef = useRef(false);

  const clearEntryTimer = useCallback((id: string) => {
    const entry = timersRef.current.get(id);
    if (entry?.timerId !== null && entry?.timerId !== undefined) {
      clearTimeout(entry.timerId);
    }
    timersRef.current.delete(id);
  }, []);

  const dismissToast = useCallback(
    (id: string) => {
      clearEntryTimer(id);
      orderRef.current = orderRef.current.filter((itemId) => itemId !== id);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    },
    [clearEntryTimer],
  );

  const scheduleToast = useCallback(
    (id: string, delayMs: number) => {
      const existing = timersRef.current.get(id);
      if (existing?.timerId !== null && existing?.timerId !== undefined) {
        clearTimeout(existing.timerId);
      }

      if (delayMs <= 0) {
        dismissToast(id);
        return;
      }

      if (pausedRef.current) {
        timersRef.current.set(id, {
          remainingMs: delayMs,
          startedAt: Date.now(),
          timerId: null,
        });
        return;
      }

      const timerId = setTimeout(() => {
        dismissToast(id);
      }, delayMs);

      timersRef.current.set(id, {
        remainingMs: delayMs,
        startedAt: Date.now(),
        timerId,
      });
    },
    [dismissToast],
  );

  const pushToast = useCallback(
    (input: PushToastInput) => {
      const id =
        input.id ?? `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const durationMs = input.durationMs ?? DEFAULT_DURATION_MS;
      const nextToast: ToastItem = {
        ...input,
        id,
        durationMs,
      };

      const nextOrder = [id, ...orderRef.current.filter((itemId) => itemId !== id)];
      const droppedIds = nextOrder.slice(MAX_TOASTS);
      orderRef.current = nextOrder.slice(0, MAX_TOASTS);

      for (const droppedId of droppedIds) {
        clearEntryTimer(droppedId);
      }

      setToasts((prev) =>
        [nextToast, ...prev.filter((item) => item.id !== id)].slice(0, MAX_TOASTS),
      );
      scheduleToast(id, durationMs);
      return id;
    },
    [clearEntryTimer, scheduleToast],
  );

  const clearToasts = useCallback(() => {
    for (const entry of timersRef.current.values()) {
      if (entry.timerId !== null) {
        clearTimeout(entry.timerId);
      }
    }
    timersRef.current.clear();
    orderRef.current = [];
    setToasts([]);
  }, []);

  const pauseAll = useCallback(() => {
    if (pausedRef.current) return;
    pausedRef.current = true;
    const now = Date.now();
    for (const entry of timersRef.current.values()) {
      if (entry.timerId !== null) {
        clearTimeout(entry.timerId);
        entry.timerId = null;
        const elapsed = now - entry.startedAt;
        entry.remainingMs = Math.max(0, entry.remainingMs - elapsed);
      }
    }
  }, []);

  const resumeAll = useCallback(() => {
    if (!pausedRef.current) return;
    pausedRef.current = false;
    const now = Date.now();
    for (const [id, entry] of timersRef.current.entries()) {
      if (entry.timerId === null) {
        if (entry.remainingMs <= 0) {
          dismissToast(id);
        } else {
          entry.startedAt = now;
          entry.timerId = setTimeout(() => {
            dismissToast(id);
          }, entry.remainingMs);
        }
      }
    }
  }, [dismissToast]);

  useEffect(() => {
    return () => {
      for (const entry of timersRef.current.values()) {
        if (entry.timerId !== null) {
          clearTimeout(entry.timerId);
        }
      }
      timersRef.current.clear();
    };
  }, []);

  return {
    toasts,
    pushToast,
    dismissToast,
    clearToasts,
    pauseAll,
    resumeAll,
  };
}

interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
  onPauseAll: () => void;
  onResumeAll: () => void;
}

function getToneColor(tone: ToastTone): string {
  switch (tone) {
    case "ok":
      return "var(--cm-ok)";
    case "warn":
      return "var(--cm-warn)";
    case "bad":
      return "var(--cm-bad)";
    case "info":
      return "var(--cm-accent)";
  }
}

function ToastIcon({ tone }: { tone: ToastTone }) {
  const color = getToneColor(tone);

  if (tone === "ok") {
    return (
      <span className="cm-toast-icon" style={{ color }} aria-hidden="true">
        <svg width={18} height={18} viewBox="0 0 20 20" fill="none">
          <circle cx="10" cy="10" r="8.2" stroke="currentColor" strokeWidth={1.6} opacity={0.28} />
          <path
            className="cm-check-path"
            d="M6.2 10.3l2.5 2.5 5-5.2"
            stroke="currentColor"
            strokeWidth={1.9}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    );
  }

  if (tone === "warn") {
    return (
      <span className="cm-toast-icon" style={{ color }} aria-hidden="true">
        <svg width={18} height={18} viewBox="0 0 20 20" fill="none">
          <path
            d="M10 3.2L17.4 16H2.6L10 3.2z"
            stroke="currentColor"
            strokeWidth={1.6}
            strokeLinejoin="round"
          />
          <path d="M10 8.2v3.6" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" />
          <circle cx="10" cy="13.9" r="0.9" fill="currentColor" />
        </svg>
      </span>
    );
  }

  if (tone === "bad") {
    return (
      <span className="cm-toast-icon" style={{ color }} aria-hidden="true">
        <svg width={18} height={18} viewBox="0 0 20 20" fill="none">
          <circle cx="10" cy="10" r="8.2" stroke="currentColor" strokeWidth={1.6} />
          <path d="M10 6.2v4.6" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" />
          <circle cx="10" cy="13.4" r="0.95" fill="currentColor" />
        </svg>
      </span>
    );
  }

  return (
    <span className="cm-toast-icon" style={{ color }} aria-hidden="true">
      <svg width={18} height={18} viewBox="0 0 20 20" fill="none">
        <circle cx="10" cy="10" r="8.2" stroke="currentColor" strokeWidth={1.6} />
        <path d="M10 9.2v4.4" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" />
        <circle cx="10" cy="6.6" r="0.95" fill="currentColor" />
      </svg>
    </span>
  );
}

export function ToastStack({
  toasts,
  onDismiss,
  onPauseAll,
  onResumeAll,
}: ToastStackProps) {
  const [hovered, setHovered] = useState(false);

  if (toasts.length === 0) {
    return null;
  }

  const handleMouseEnter = () => {
    setHovered(true);
    onPauseAll();
  };

  const handleMouseLeave = () => {
    setHovered(false);
    onResumeAll();
  };

  const handleFocusCapture = () => {
    setHovered(true);
    onPauseAll();
  };

  const handleBlurCapture = (event: FocusEvent<HTMLDivElement>) => {
    const nextTarget = event.relatedTarget as Node | null;
    if (!event.currentTarget.contains(nextTarget)) {
      setHovered(false);
      onResumeAll();
    }
  };

  return (
    <div
      className={hovered ? "cm-toast-stack cm-toast-paused" : "cm-toast-stack"}
      role="region"
      aria-label="操作提示"
      aria-live="polite"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onFocusCapture={handleFocusCapture}
      onBlurCapture={handleBlurCapture}
    >
      {toasts.map((toast, index) => {
        const duration = toast.durationMs ?? DEFAULT_DURATION_MS;
        const toneColor = getToneColor(toast.tone);
        const cardStyle = { "--depth": index } as CSSProperties;

        return (
          <div
            key={toast.id}
            className="cm-toast-card"
            data-tone={toast.tone}
            style={cardStyle}
            role={toast.tone === "bad" ? "alert" : "status"}
          >
            <ToastIcon tone={toast.tone} />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold leading-5 theme-ink-primary">
                {toast.title}
              </div>
              {toast.detail ? (
                <div className="mt-0.5 text-xs leading-4 theme-ink-secondary">
                  {toast.detail}
                </div>
              ) : null}
              {toast.action ? (
                <div className="mt-2">
                  <button
                    type="button"
                    className="cm-btn cm-btn-sm"
                    onClick={() => {
                      toast.action?.onClick();
                      onDismiss(toast.id);
                    }}
                  >
                    {toast.action.label}
                  </button>
                </div>
              ) : null}
            </div>
            <button
              type="button"
              className="cm-toast-close"
              aria-label="关闭提示"
              onClick={() => onDismiss(toast.id)}
            >
              <svg width={14} height={14} viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M4 4l8 8M12 4l-8 8"
                  stroke="currentColor"
                  strokeWidth={1.6}
                  strokeLinecap="round"
                />
              </svg>
            </button>
            <span
              aria-hidden="true"
              className="cm-toast-bar"
              style={{
                animationDuration: `${duration}ms`,
                backgroundColor: toneColor,
              }}
            />
          </div>
        );
      })}
    </div>
  );
}

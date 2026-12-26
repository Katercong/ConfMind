import { useEffect, useId, useRef, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

let openModalCount = 0;
let previousBodyOverflow: string | null = null;

export interface ModalFrameProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  width?: "sm" | "md" | "lg";
  children: ReactNode;
  headerExtra?: ReactNode;
}

export function ModalFrame({
  open,
  title,
  subtitle,
  onClose,
  width = "md",
  children,
  headerExtra,
}: ModalFrameProps) {
  const titleId = useId();
  const mouseDownOnBackdropRef = useRef(false);

  useEffect(() => {
    if (!open) return;

    if (openModalCount === 0) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    openModalCount += 1;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      openModalCount = Math.max(0, openModalCount - 1);
      if (openModalCount === 0) {
        document.body.style.overflow = previousBodyOverflow ?? "";
        previousBodyOverflow = null;
      }
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const handleBackdropMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    mouseDownOnBackdropRef.current = event.target === event.currentTarget;
  };

  const handleBackdropClick = (event: MouseEvent<HTMLDivElement>) => {
    const startedOnBackdrop = mouseDownOnBackdropRef.current;
    mouseDownOnBackdropRef.current = false;
    if (startedOnBackdrop && event.target === event.currentTarget) {
      onClose();
    }
  };

  const widthClass =
    width === "sm" ? "cm-modal-sm" : width === "lg" ? "cm-modal-lg" : "cm-modal-md";

  const modalContent = (
    <div
      className="cm-modal-backdrop"
      onMouseDown={handleBackdropMouseDown}
      onClick={handleBackdropClick}
    >
      <div
        className={`cm-modal ${widthClass}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: "12px",
            marginBottom: "14px",
          }}
        >
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2
              id={titleId}
              style={{
                margin: 0,
                fontSize: "18px",
                fontWeight: 700,
                lineHeight: 1.35,
              }}
            >
              {title}
            </h2>
            {subtitle ? (
              <p
                style={{
                  margin: "4px 0 0",
                  fontSize: "13px",
                  lineHeight: 1.55,
                  opacity: 0.78,
                }}
              >
                {subtitle}
              </p>
            ) : null}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
            {headerExtra}
            <button
              type="button"
              className="cm-modal-close"
              aria-label="关闭弹窗"
              title="关闭弹窗 (Esc)"
              onClick={onClose}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
        <div>{children}</div>
      </div>
    </div>
  );

  return typeof document !== "undefined"
    ? createPortal(modalContent, document.body)
    : modalContent;
}

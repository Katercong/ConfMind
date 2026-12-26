import { useLayoutEffect, useRef, useState } from "react";

export interface SegmentOption<T extends string> {
  id: T;
  label: string;
  title?: string;
  swatch?: string;
}

interface SpringSegmentProps<T extends string> {
  options: SegmentOption<T>[];
  value: T;
  onChange: (id: T) => void;
  ariaLabel: string;
  className?: string;
}

interface PillGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
  ready: boolean;
  animate: boolean;
}

export function SpringSegment<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className,
}: SpringSegmentProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const buttonMapRef = useRef<Map<T, HTMLButtonElement>>(new Map());
  const hasMeasuredRef = useRef(false);

  const [pill, setPill] = useState<PillGeometry>({
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    ready: false,
    animate: false,
  });

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const measure = () => {
      const activeBtn = buttonMapRef.current.get(value);
      if (!activeBtn) return;

      const cRect = container.getBoundingClientRect();
      const bRect = activeBtn.getBoundingClientRect();
      const x = bRect.left - cRect.left - container.clientLeft;
      const y = bRect.top - cRect.top - container.clientTop;
      const width = bRect.width;
      const height = bRect.height;

      const shouldAnimate = hasMeasuredRef.current;
      hasMeasuredRef.current = true;

      setPill({
        x,
        y,
        width,
        height,
        ready: true,
        animate: shouldAnimate,
      });
    };

    measure();

    if (typeof ResizeObserver === "undefined") {
      return undefined;
    }

    const observer = new ResizeObserver(() => {
      measure();
    });
    observer.observe(container);
    const activeBtn = buttonMapRef.current.get(value);
    if (activeBtn) {
      observer.observe(activeBtn);
    }

    return () => {
      observer.disconnect();
    };
  }, [value, options]);

  const setButtonRef = (id: T) => (el: HTMLButtonElement | null) => {
    if (el) {
      buttonMapRef.current.set(id, el);
    } else {
      buttonMapRef.current.delete(id);
    }
  };

  return (
    <div
      ref={containerRef}
      role="radiogroup"
      aria-label={ariaLabel}
      className={className ? `cm-seg ${className}` : "cm-seg"}
    >
      <span
        aria-hidden="true"
        className="cm-seg-pill"
        style={{
          transform: `translate3d(${pill.x}px, ${pill.y}px, 0)`,
          width: `${pill.width}px`,
          height: `${pill.height}px`,
          opacity: pill.ready ? 1 : 0,
          transition: pill.animate ? undefined : "none",
        }}
      />
      {options.map((option) => {
        const active = option.id === value;
        return (
          <button
            key={option.id}
            ref={setButtonRef(option.id)}
            type="button"
            role="radio"
            aria-checked={active}
            title={option.title ?? option.label}
            className="cm-seg-btn"
            data-active={active ? "true" : "false"}
            onClick={() => {
              if (!active) {
                onChange(option.id);
              }
            }}
          >
            {option.swatch ? (
              <span
                aria-hidden="true"
                className="cm-seg-swatch"
                style={{ backgroundColor: option.swatch }}
              />
            ) : null}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { NavTabId } from "../types";

export interface NavTabCounts {
  overview: number;
  agenda: number;
  registrations: number;
  checkin: string;
  materials: number;
}

interface SpringNavBarProps {
  activeTab: NavTabId;
  onTabChange: (tab: NavTabId) => void;
  counts: NavTabCounts;
}

interface TabDef {
  id: NavTabId;
  label: string;
  icon: ReactNode;
}

interface PillGeometry {
  left: number;
  top: number;
  width: number;
  height: number;
  ready: boolean;
  animate: boolean;
}

const NAV_TABS: readonly TabDef[] = [
  {
    id: "overview",
    label: "会议总览",
    icon: (
      <svg
        width={15}
        height={15}
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="2.2" y="2.2" width="4.8" height="4.8" rx="1.2" />
        <rect x="9" y="2.2" width="4.8" height="4.8" rx="1.2" />
        <rect x="2.2" y="9" width="4.8" height="4.8" rx="1.2" />
        <rect x="9" y="9" width="4.8" height="4.8" rx="1.2" />
      </svg>
    ),
  },
  {
    id: "agenda",
    label: "议程管理",
    icon: (
      <svg
        width={15}
        height={15}
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="2.2" y="3" width="11.6" height="10.8" rx="1.8" />
        <path d="M5.2 1.8v2.4M10.8 1.8v2.4M2.2 6.2h11.6M5.2 9.2h5.6" />
      </svg>
    ),
  },
  {
    id: "registrations",
    label: "报名审核",
    icon: (
      <svg
        width={15}
        height={15}
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="6.2" cy="5.2" r="2.4" />
        <path d="M2.2 13.2c.4-2.2 2-3.4 4-3.4s3.6 1.2 4 3.4" />
        <path d="M11 6.8l1.3 1.3 2.3-2.5" />
      </svg>
    ),
  },
  {
    id: "checkin",
    label: "现场核销",
    icon: (
      <svg
        width={15}
        height={15}
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M2.5 5.2V3.3a.8.8 0 0 1 .8-.8h1.9M10.8 2.5h1.9a.8.8 0 0 1 .8.8v1.9M13.5 10.8v1.9a.8.8 0 0 1-.8.8h-1.9M5.2 13.5H3.3a.8.8 0 0 1-.8-.8v-1.9" />
        <path d="M5.4 8.2l1.8 1.8 3.6-3.8" />
      </svg>
    ),
  },
  {
    id: "materials",
    label: "资料公告",
    icon: (
      <svg
        width={15}
        height={15}
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M3.2 2.4h6.4l3.2 3.2v8a.8.8 0 0 1-.8.8H3.2a.8.8 0 0 1-.8-.8V3.2a.8.8 0 0 1 .8-.8z" />
        <path d="M9.4 2.4v3.4h3.4M5.2 8.4h5.6M5.2 11h3.8" />
      </svg>
    ),
  },
];

function getTabBadge(id: NavTabId, counts: NavTabCounts): string | number {
  switch (id) {
    case "overview":
      return counts.overview;
    case "agenda":
      return counts.agenda;
    case "registrations":
      return counts.registrations;
    case "checkin":
      return counts.checkin;
    case "materials":
      return counts.materials;
  }
}

export function SpringNavBar({ activeTab, onTabChange, counts }: SpringNavBarProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Map<NavTabId, HTMLButtonElement>>(new Map());
  const hasMeasuredRef = useRef(false);

  const [pill, setPill] = useState<PillGeometry>({
    left: 0,
    top: 0,
    width: 0,
    height: 0,
    ready: false,
    animate: false,
  });

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;

    const measure = () => {
      const activeBtn = tabRefs.current.get(activeTab);
      if (!activeBtn) return;

      const listRect = list.getBoundingClientRect();
      const btnRect = activeBtn.getBoundingClientRect();
      const left = btnRect.left - listRect.left - list.clientLeft;
      const top = btnRect.top - listRect.top - list.clientTop;
      const width = btnRect.width;
      const height = btnRect.height;

      const shouldAnimate = hasMeasuredRef.current;
      hasMeasuredRef.current = true;

      setPill({
        left,
        top,
        width,
        height,
        ready: true,
        animate: shouldAnimate,
      });
    };

    measure();

    const scrollContainer = scrollRef.current;
    const activeBtn = tabRefs.current.get(activeTab);
    if (
      scrollContainer &&
      activeBtn &&
      scrollContainer.scrollWidth > scrollContainer.clientWidth &&
      typeof activeBtn.scrollIntoView === "function"
    ) {
      activeBtn.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
        inline: "center",
      });
    }

    if (typeof ResizeObserver === "undefined") {
      return undefined;
    }

    const observer = new ResizeObserver(() => {
      measure();
    });
    observer.observe(list);
    if (activeBtn) {
      observer.observe(activeBtn);
    }

    return () => {
      observer.disconnect();
    };
  }, [activeTab, counts]);

  const setTabRef = (id: NavTabId) => (el: HTMLButtonElement | null) => {
    if (el) {
      tabRefs.current.set(id, el);
    } else {
      tabRefs.current.delete(id);
    }
  };

  return (
    <nav className="cm-topbar-center" aria-label="主功能导航">
      <div ref={scrollRef} className="cm-topnav-scroll">
        <div ref={listRef} role="tablist" aria-label="主功能导航" className="cm-topnav-list">
          <span
            aria-hidden="true"
            className="cm-topnav-pill"
            style={{
              transform: `translate3d(${pill.left}px, ${pill.top}px, 0)`,
              width: `${pill.width}px`,
              height: `${pill.height}px`,
              opacity: pill.ready ? 1 : 0,
              transition: pill.animate ? undefined : "none",
            }}
          />
          {NAV_TABS.map((tab) => {
            const isActive = tab.id === activeTab;
            const badge = getTabBadge(tab.id, counts);
            return (
              <button
                key={tab.id}
                ref={setTabRef(tab.id)}
                type="button"
                role="tab"
                aria-selected={isActive}
                className="cm-topnav-btn"
                data-active={isActive ? "true" : "false"}
                data-testid={`nav-tab-${tab.id}`}
                onClick={() => onTabChange(tab.id)}
              >
                {tab.icon}
                <span>{tab.label}</span>
                <span className="cm-topnav-badge tabular">{badge}</span>
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
}

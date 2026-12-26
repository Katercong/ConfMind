import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Search, Sparkles } from "lucide-react";
import type { ConferenceOverview, NavTabId } from "../types";
import type { PopupBoardKey } from "./OverviewBoard";
import { buildCommandItems, type CommandSearchItem } from "../utils/muse";

export interface CommandPillProps {
  overview: ConferenceOverview | null;
  isOrganizerUnlocked: boolean;
  onOpenBoard: (board: PopupBoardKey) => void;
  onNavigateTab: (tab: NavTabId) => void;
  onOpenMuse: () => void;
  onOpenCreateConference: () => void;
  onAuthAction: () => void;
  onQuickCheckin: (checkinCode: string) => void;
}

export const CommandPill = memo(function CommandPill({
  overview,
  isOrganizerUnlocked,
  onOpenBoard,
  onNavigateTab,
  onOpenMuse,
  onOpenCreateConference,
  onAuthAction,
  onQuickCheckin,
}: CommandPillProps) {
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const blurTimerRef = useRef<number | null>(null);

  const clearBlurTimer = useCallback(() => {
    if (blurTimerRef.current !== null) {
      window.clearTimeout(blurTimerRef.current);
      blurTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearBlurTimer();
    };
  }, [clearBlurTimer]);

  useEffect(() => {
    const handleGlobalKeyDown = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        clearBlurTimer();
        setFocused(true);
        setActiveIndex(0);
        inputRef.current?.focus();
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => {
      window.removeEventListener("keydown", handleGlobalKeyDown);
    };
  }, [clearBlurTimer]);

  const items = useMemo(
    () => buildCommandItems(overview, query, isOrganizerUnlocked),
    [overview, query, isOrganizerUnlocked]
  );

  const safeActiveIndex =
    items.length > 0 ? Math.min(activeIndex, items.length - 1) : 0;

  const executeItem = useCallback(
    (item: CommandSearchItem) => {
      clearBlurTimer();
      switch (item.action.type) {
        case "board":
          onOpenBoard(item.action.board);
          break;
        case "tab":
          onNavigateTab(item.action.tab);
          break;
        case "muse":
          onOpenMuse();
          break;
        case "checkin":
          onQuickCheckin(item.action.code);
          break;
        case "create-conference":
          onOpenCreateConference();
          break;
        case "auth":
          onAuthAction();
          break;
      }

      setQuery("");
      setActiveIndex(0);
      setFocused(false);
      inputRef.current?.blur();
    },
    [
      clearBlurTimer,
      onAuthAction,
      onNavigateTab,
      onOpenBoard,
      onOpenCreateConference,
      onOpenMuse,
      onQuickCheckin,
    ]
  );

  const handleFocus = useCallback(() => {
    clearBlurTimer();
    setFocused(true);
    setActiveIndex(0);
  }, [clearBlurTimer]);

  const handleBlur = useCallback(() => {
    clearBlurTimer();
    blurTimerRef.current = window.setTimeout(() => {
      setFocused(false);
      blurTimerRef.current = null;
    }, 150);
  }, [clearBlurTimer]);

  const handleInputKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        if (items.length > 0) {
          setActiveIndex((prev) => (prev + 1) % items.length);
        }
        return;
      }

      if (event.key === "ArrowUp") {
        event.preventDefault();
        if (items.length > 0) {
          setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
        }
        return;
      }

      if (event.key === "Enter") {
        const selected = items[safeActiveIndex];
        if (selected) {
          event.preventDefault();
          executeItem(selected);
        }
        return;
      }

      if (event.key === "Escape") {
        event.preventDefault();
        clearBlurTimer();
        setQuery("");
        setActiveIndex(0);
        setFocused(false);
        inputRef.current?.blur();
      }
    },
    [clearBlurTimer, executeItem, items, safeActiveIndex]
  );

  return (
    <div className={`cm-cmd-wrap${focused ? " focused" : ""}`}>
      {focused ? (
        <div
          className="cm-cmd-popover"
          role="listbox"
          aria-label="快捷命令与搜索结果"
        >
          {items.length > 0 ? (
            items.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={idx === safeActiveIndex}
                className={`cm-cmd-item${idx === safeActiveIndex ? " active" : ""}`}
                onMouseEnter={() => setActiveIndex(idx)}
                onMouseDown={(event) => {
                  event.preventDefault();
                  executeItem(item);
                }}
              >
                <span>{item.label}</span>
                <span className="cm-muted">{item.meta}</span>
              </button>
            ))
          ) : (
            <div className="cm-cmd-empty cm-muted">
              未匹配到结果，试试输入议程、参会人姓名或“核销”
            </div>
          )}
        </div>
      ) : null}

      <div className="cm-cmd-pill">
        <Search size={15} className="cm-muted" aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          className="cm-cmd-input"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
          }}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onKeyDown={handleInputKeyDown}
          placeholder="快速搜索参会人、议程、资料或执行操作…"
          aria-label="快捷命令搜索"
          autoComplete="off"
        />
        <span className="cm-kbd" aria-hidden="true">
          Ctrl+K
        </span>
        <button
          type="button"
          className="cm-muse-chip-btn"
          title="打开智会 Muse AI 助手"
          onMouseDown={(event) => event.preventDefault()}
          onClick={onOpenMuse}
        >
          <Sparkles size={13} aria-hidden="true" />
          <span>Muse</span>
        </button>
      </div>
    </div>
  );
});

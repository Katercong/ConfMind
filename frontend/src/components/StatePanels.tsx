export function LoadingSkeleton() {
  return (
    <section
      className="space-y-4"
      aria-busy="true"
      aria-label="正在加载会议数据"
    >
      <div className="cm-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-2 flex-1 min-w-[220px]">
            <div className="cm-skeleton h-4 w-28 rounded-full" />
            <div className="cm-skeleton h-6 w-2/3 max-w-md rounded-lg" />
            <div className="cm-skeleton h-4 w-1/2 max-w-sm rounded-lg" />
          </div>
          <div className="cm-skeleton h-9 w-32 rounded-xl" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="cm-card p-4 space-y-2.5">
            <div className="cm-skeleton h-3.5 w-20 rounded-md" />
            <div className="cm-skeleton h-7 w-16 rounded-lg tabular" />
            <div className="cm-skeleton h-3 w-24 rounded-md" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {[0, 1].map((idx) => (
          <div key={idx} className="cm-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="cm-skeleton h-5 w-32 rounded-lg" />
              <div className="cm-skeleton h-4 w-16 rounded-md" />
            </div>
            <div className="space-y-2">
              <div className="cm-skeleton h-11 w-full rounded-xl" />
              <div className="cm-skeleton h-11 w-full rounded-xl" />
              <div className="cm-skeleton h-11 w-5/6 rounded-xl" />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

interface EmptyStateProps {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: EmptyStateProps) {
  return (
    <div className="cm-card cm-state-card">
      <div
        className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl theme-subtile theme-ink-muted"
        aria-hidden="true"
      >
        <svg width={20} height={20} viewBox="0 0 20 20" fill="none">
          <rect
            x="3.2"
            y="4.2"
            width="13.6"
            height="11.6"
            rx="2.2"
            stroke="currentColor"
            strokeWidth={1.6}
          />
          <path
            d="M3.2 8.2h13.6M7.2 12h5.6"
            stroke="currentColor"
            strokeWidth={1.6}
            strokeLinecap="round"
          />
        </svg>
      </div>
      <h3 className="text-base font-semibold theme-ink-primary">{title}</h3>
      {description ? (
        <p className="mt-1.5 text-sm theme-ink-secondary">{description}</p>
      ) : null}
      {actionLabel && onAction ? (
        <div className="mt-4">
          <button
            type="button"
            className="cm-btn cm-btn-primary cm-btn-sm"
            onClick={onAction}
          >
            {actionLabel}
          </button>
        </div>
      ) : null}
    </div>
  );
}

interface ErrorRetryStateProps {
  title: string;
  message: string;
  hint?: string;
  onRetry: () => void;
  retrying?: boolean;
}

export function ErrorRetryState({
  title,
  message,
  hint,
  onRetry,
  retrying = false,
}: ErrorRetryStateProps) {
  return (
    <div className="cm-card cm-state-card" role="alert">
      <div
        className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl theme-subtile"
        style={{ color: "var(--cm-bad)" }}
        aria-hidden="true"
      >
        <svg width={20} height={20} viewBox="0 0 20 20" fill="none">
          <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth={1.6} />
          <path
            d="M10 6.2v4.6"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
          />
          <circle cx="10" cy="13.5" r="0.95" fill="currentColor" />
        </svg>
      </div>
      <h3 className="text-base font-semibold theme-ink-primary">{title}</h3>
      <p className="mt-1.5 text-sm theme-ink-secondary">{message}</p>
      {hint ? (
        <div className="mt-3 inline-block rounded-xl px-3 py-1.5 text-xs theme-subtile theme-ink-muted">
          <code>{hint}</code>
        </div>
      ) : null}
      <div className="mt-4">
        <button
          type="button"
          className="cm-btn cm-btn-primary cm-btn-sm"
          disabled={retrying}
          onClick={onRetry}
        >
          {retrying ? "正在重试..." : "重新加载"}
        </button>
      </div>
    </div>
  );
}

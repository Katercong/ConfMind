import { useCallback, useEffect, useState } from "react";
import {
  Bot,
  CalendarClock,
  CheckCircle2,
  FileText,
  MapPin,
  QrCode,
  RefreshCw,
  Send,
  Sparkles,
  Users,
} from "lucide-react";
import { THEMES, applyTheme, loadSavedTheme, type ThemeId } from "./theme";

interface ConferenceStats {
  registration_count: number;
  checked_in_count: number;
  session_count: number;
  material_count: number;
  announcement_count: number;
  checkin_rate: number;
}

interface ConferenceSummary {
  id: number;
  code: string;
  title: string;
  subtitle: string;
  venue: string;
  start_date: string;
  end_date: string;
  organizer: string;
  status: string;
  is_demo: boolean;
  stats: ConferenceStats;
}

interface SessionItem {
  id: number;
  title: string;
  speaker: string;
  affiliation: string;
  track: string;
  room: string;
  start_time: string;
  end_time: string;
  abstract: string;
}

interface RegistrationItem {
  id: number;
  name: string;
  organization: string;
  role: string;
  checkin_code: string;
  status: "registered" | "checked_in" | "cancelled";
  checked_in_at: string | null;
}

interface MaterialItem {
  id: number;
  title: string;
  category: string;
  file_url: string;
  file_size: string;
  summary: string;
  download_count: number;
}

interface AnnouncementItem {
  id: number;
  title: string;
  body: string;
  level: "info" | "important";
}

interface ConferenceOverview {
  conference: ConferenceSummary;
  sessions: SessionItem[];
  registrations: RegistrationItem[];
  materials: MaterialItem[];
  announcements: AnnouncementItem[];
}

interface CheckinFeedback {
  ok: boolean;
  already: boolean;
  message: string;
}

interface AiAnswer {
  answer: string;
  sources: string[];
  mode: string;
}

const DEFAULT_CODE = "PTU-2026";

export default function App() {
  const [theme, setTheme] = useState<ThemeId>(loadSavedTheme);
  const [overview, setOverview] = useState<ConferenceOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [checkinCode, setCheckinCode] = useState("CF-100002");
  const [checkinBusy, setCheckinBusy] = useState(false);
  const [checkinFeedback, setCheckinFeedback] = useState<CheckinFeedback | null>(null);

  const [question, setQuestion] = useState("有哪些议程和资料？在哪里签到？");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiAnswer, setAiAnswer] = useState<AiAnswer | null>(null);

  const isDark = theme === "midnight";

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch(`/api/v1/conferences/${DEFAULT_CODE}/overview`);
      if (!resp.ok) {
        throw new Error(`接口响应异常（HTTP ${resp.status}）`);
      }
      const data: ConferenceOverview = await resp.json();
      setOverview(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message}。请确认后端已启动：uv run python -m confmind.cli`
          : "无法连接后端服务，请确认已启动 confmind.cli"
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  const handleSelectTheme = (next: ThemeId) => {
    setTheme(next);
    applyTheme(next);
  };

  const handleCheckin = async () => {
    if (!checkinCode.trim() || checkinBusy) return;
    setCheckinBusy(true);
    setCheckinFeedback(null);
    try {
      const resp = await fetch(`/api/v1/conferences/${DEFAULT_CODE}/checkins`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          checkin_code: checkinCode.trim(),
          method: "code",
          operator: "Web 主办方签到台",
        }),
      });
      const body = await resp.json();
      if (!resp.ok) {
        setCheckinFeedback({
          ok: false,
          already: false,
          message: body.detail || `核销失败（HTTP ${resp.status}）`,
        });
        return;
      }
      setCheckinFeedback({
        ok: true,
        already: Boolean(body.already_checked_in),
        message: body.message,
      });
      await fetchOverview();
    } catch {
      setCheckinFeedback({
        ok: false,
        already: false,
        message: "网络异常，请检查后端服务是否正常运行。",
      });
    } finally {
      setCheckinBusy(false);
    }
  };

  const handleAskAi = async () => {
    if (!question.trim() || aiBusy) return;
    setAiBusy(true);
    try {
      const resp = await fetch(`/api/v1/conferences/${DEFAULT_CODE}/ai/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: question.trim() }),
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const data: AiAnswer = await resp.json();
      setAiAnswer(data);
    } catch {
      setAiAnswer({
        answer: "当前无法连接会务问答接口，请先启动后端服务后重试。",
        sources: [],
        mode: "offline_grounded",
      });
    } finally {
      setAiBusy(false);
    }
  };

  const bannerSrc = isDark
    ? "/campus/zixiao-library-night.jpg"
    : "/campus/zixiao-library-banner.jpg";

  return (
    <div className="min-h-screen pb-12">
      <header className="glass-header sticky top-0 z-20 border-b">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="theme-btn-primary flex h-9 w-9 items-center justify-center rounded-xl text-sm font-bold shadow-sm">
              CM
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="theme-ink-primary text-base font-semibold tracking-tight">
                  智会通 ConfMind
                </h1>
                <span className="theme-accent-chip rounded-full px-2 py-0.5 text-[11px] font-medium">
                  PTU · {DEFAULT_CODE}
                </span>
              </div>
              <p className="theme-ink-muted text-xs">
                学术会议会务服务工作台（主办方演示端）
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="theme-subtile flex items-center gap-1 rounded-full p-1">
              {THEMES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTheme(item.id)}
                  title={item.desc}
                  className={`ui-transition rounded-full px-2.5 py-1 text-xs font-medium ${
                    theme === item.id
                      ? "theme-btn-primary shadow-sm"
                      : "theme-ink-secondary hover:opacity-80"
                  }`}
                >
                  {item.shortName}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void fetchOverview()}
              className="theme-subtile ui-transition theme-ink-secondary flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium hover:opacity-85"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              刷新
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 pt-6 sm:px-6">
        {error && (
          <div className="glass-card border-amber-500/40 p-4 text-sm">
            <p className="font-medium text-amber-600 dark:text-amber-400">后端未连接</p>
            <p className="theme-ink-secondary mt-1">{error}</p>
          </div>
        )}

        <section className="glass-card overflow-hidden">
          <div className="relative h-44 w-full overflow-hidden sm:h-52">
            <img
              src={bannerSrc}
              alt="PTU 紫霄学术报告厅视觉图"
              className="banner-img h-full w-full object-cover object-center"
            />
            <div
              className="absolute inset-0"
              style={{
                background: isDark
                  ? "linear-gradient(180deg, rgba(18,17,16,0.22) 0%, rgba(18,17,16,0.86) 100%)"
                  : "linear-gradient(180deg, rgba(245,241,232,0.16) 0%, rgba(25,22,18,0.72) 100%)",
              }}
            />
            <div className="absolute inset-x-0 bottom-0 p-5 text-white sm:p-6">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-medium backdrop-blur-sm">
                  {overview?.conference.is_demo ? "模拟演示会议数据" : "正式会议"}
                </span>
                <span className="rounded-full bg-black/30 px-2.5 py-0.5 text-xs backdrop-blur-sm">
                  选题 3 · 学术会议会务服务系统
                </span>
              </div>
              <h2 className="mt-2 text-xl font-bold tracking-tight sm:text-2xl">
                {overview?.conference.title ?? "2026 PTU 人工智能与软件工程学术研讨会"}
              </h2>
              <div className="mt-1.5 flex flex-wrap items-center gap-4 text-xs text-white/90 sm:text-sm">
                <span className="flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" />
                  {overview?.conference.venue ?? "PTU 紫霄学术报告厅"}
                </span>
                <span className="flex items-center gap-1">
                  <CalendarClock className="h-3.5 w-3.5" />
                  {overview
                    ? `${overview.conference.start_date} 至 ${overview.conference.end_date}`
                    : "加载中…"}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4 sm:p-5">
            <div className="theme-subtile rounded-xl p-3.5">
              <div className="theme-ink-muted flex items-center gap-1.5 text-xs">
                <Users className="h-3.5 w-3.5" />
                报名人数
              </div>
              <p className="tabular theme-ink-primary mt-1.5 text-2xl font-bold">
                {overview?.conference.stats.registration_count ?? "--"}
              </p>
            </div>
            <div className="theme-subtile rounded-xl p-3.5">
              <div className="theme-ink-muted flex items-center gap-1.5 text-xs">
                <CheckCircle2 className="h-3.5 w-3.5" />
                已签到 / 签到率
              </div>
              <p className="tabular theme-accent-text mt-1.5 text-2xl font-bold">
                {overview?.conference.stats.checked_in_count ?? "--"}
                <span className="theme-ink-muted ml-1.5 text-xs font-normal">
                  ({overview?.conference.stats.checkin_rate ?? 0}%)
                </span>
              </p>
            </div>
            <div className="theme-subtile rounded-xl p-3.5">
              <div className="theme-ink-muted flex items-center gap-1.5 text-xs">
                <CalendarClock className="h-3.5 w-3.5" />
                议程场次
              </div>
              <p className="tabular theme-ink-primary mt-1.5 text-2xl font-bold">
                {overview?.conference.stats.session_count ?? "--"}
              </p>
            </div>
            <div className="theme-subtile rounded-xl p-3.5">
              <div className="theme-ink-muted flex items-center gap-1.5 text-xs">
                <FileText className="h-3.5 w-3.5" />
                会议资料
              </div>
              <p className="tabular theme-ink-primary mt-1.5 text-2xl font-bold">
                {overview?.conference.stats.material_count ?? "--"}
              </p>
            </div>
          </div>
        </section>

        <div className="grid gap-6 lg:grid-cols-3">
          <section className="glass-card p-5 lg:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="theme-ink-primary flex items-center gap-2 text-base font-semibold">
                <CalendarClock className="theme-accent-text h-4 w-4" />
                大会议程一览
              </h3>
              <span className="theme-ink-muted text-xs">
                共 {overview?.sessions.length ?? 0} 场
              </span>
            </div>

            <div className="mt-4 space-y-3">
              {overview?.sessions.map((session) => (
                <article key={session.id} className="theme-subtile rounded-xl p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="theme-accent-chip rounded-full px-2 py-0.5 text-[11px] font-medium">
                      {session.track}
                    </span>
                    <span className="tabular theme-ink-muted text-xs">
                      {session.start_time.slice(11)} – {session.end_time.slice(11)} ·{" "}
                      {session.room}
                    </span>
                  </div>
                  <h4 className="theme-ink-primary mt-2 text-sm font-semibold">
                    {session.title}
                  </h4>
                  <p className="theme-ink-secondary mt-1 text-xs">
                    {session.speaker} · {session.affiliation}
                  </p>
                  <p className="theme-ink-muted mt-1.5 text-xs leading-relaxed">
                    {session.abstract}
                  </p>
                </article>
              ))}
              {!loading && !overview && (
                <p className="theme-ink-muted py-6 text-center text-sm">
                  暂无议程数据，启动后端服务后将自动加载模拟会议。
                </p>
              )}
            </div>
          </section>

          <div className="space-y-6">
            <section className="glass-card p-5">
              <h3 className="theme-ink-primary flex items-center gap-2 text-base font-semibold">
                <QrCode className="theme-accent-text h-4 w-4" />
                快速核销签到台
              </h3>
              <p className="theme-ink-muted mt-1 text-xs">
                支持重复核销防误计数（演示待签码：CF-100002、CF-100003）
              </p>
              <div className="mt-3 flex gap-2">
                <input
                  value={checkinCode}
                  onChange={(e) => setCheckinCode(e.target.value)}
                  placeholder="输入 CF-XXXXXX"
                  className="theme-subtile theme-ink-primary flex-1 rounded-xl px-3 py-2 text-sm outline-none"
                />
                <button
                  type="button"
                  disabled={checkinBusy}
                  onClick={() => void handleCheckin()}
                  className="theme-btn-primary ui-transition rounded-xl px-4 py-2 text-sm font-medium disabled:opacity-60"
                >
                  {checkinBusy ? "核销中…" : "核销"}
                </button>
              </div>
              {checkinFeedback && (
                <div
                  className={`mt-3 rounded-xl px-3 py-2 text-xs ${
                    checkinFeedback.ok
                      ? checkinFeedback.already
                        ? "bg-amber-500/12 text-amber-700 dark:text-amber-300"
                        : "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                      : "bg-rose-500/12 text-rose-700 dark:text-rose-300"
                  }`}
                >
                  {checkinFeedback.message}
                </div>
              )}

              <div className="mt-4 space-y-1.5">
                {overview?.registrations.slice(0, 4).map((reg) => (
                  <div
                    key={reg.id}
                    className="theme-subtile flex items-center justify-between rounded-lg px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="theme-ink-primary font-medium">{reg.name}</span>
                      <span className="theme-ink-muted ml-1.5">{reg.checkin_code}</span>
                    </div>
                    <span
                      className={
                        reg.status === "checked_in"
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "theme-ink-muted"
                      }
                    >
                      {reg.status === "checked_in" ? "已签到" : "待签到"}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="glass-card p-5">
              <h3 className="theme-ink-primary flex items-center gap-2 text-base font-semibold">
                <Bot className="theme-accent-text h-4 w-4" />
                离线有据 AI 会务问答
              </h3>
              <p className="theme-ink-muted mt-1 text-xs">
                基于当前会议议程、公告与资料实时作答
              </p>
              <div className="mt-3 flex gap-2">
                <input
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void handleAskAi();
                  }}
                  placeholder="问议程、签到或资料…"
                  className="theme-subtile theme-ink-primary flex-1 rounded-xl px-3 py-2 text-sm outline-none"
                />
                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={() => void handleAskAi()}
                  className="theme-btn-primary ui-transition flex items-center gap-1 rounded-xl px-3 py-2 text-sm font-medium disabled:opacity-60"
                >
                  <Send className="h-3.5 w-3.5" />
                  提问
                </button>
              </div>
              {aiAnswer && (
                <div className="theme-subtile mt-3 rounded-xl p-3 text-xs leading-relaxed">
                  <p className="theme-ink-primary whitespace-pre-line">{aiAnswer.answer}</p>
                  {aiAnswer.sources.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {aiAnswer.sources.map((src) => (
                        <span
                          key={src}
                          className="theme-accent-chip inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px]"
                        >
                          <Sparkles className="h-2.5 w-2.5" />
                          {src}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        </div>

        <section className="glass-card p-5">
          <h3 className="theme-ink-primary flex items-center gap-2 text-base font-semibold">
            <FileText className="theme-accent-text h-4 w-4" />
            会议资料分发（免建群直取）
          </h3>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {overview?.materials.map((mat) => (
              <div key={mat.id} className="theme-subtile rounded-xl p-4">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="theme-accent-chip rounded-full px-2 py-0.5 uppercase">
                    {mat.category}
                  </span>
                  <span className="tabular theme-ink-muted">
                    {mat.file_size} · {mat.download_count} 次查阅
                  </span>
                </div>
                <h4 className="theme-ink-primary mt-2 text-sm font-semibold">
                  {mat.title}
                </h4>
                <p className="theme-ink-muted mt-1 text-xs leading-relaxed">
                  {mat.summary}
                </p>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}

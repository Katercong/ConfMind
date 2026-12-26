import type {
  AiAskResponse,
  AiSourceCard,
  AnnouncementLevel,
  ConferenceOverview,
  NavTabId,
  RegistrationStatus,
  SessionItem,
} from "../types";

export type BoardTarget = "agenda" | "registrations" | "checkin" | "materials";

export type MuseScopeKey = "stats" | "sessions" | "materials" | "announcements";

export type MuseScopes = Record<MuseScopeKey, boolean>;

export type MuseReplyStyle = "concise" | "defense";

export const DEFAULT_MUSE_SCOPES: MuseScopes = {
  stats: true,
  sessions: true,
  materials: true,
  announcements: true,
};

export interface SessionConflict {
  first: SessionItem;
  second: SessionItem;
  summary: string;
}

export interface AnnouncementDraft {
  title: string;
  body: string;
  level: AnnouncementLevel;
}

export type CommandAction =
  | { type: "board"; board: BoardTarget }
  | { type: "tab"; tab: NavTabId }
  | { type: "muse" }
  | { type: "checkin"; code: string }
  | { type: "create-conference" }
  | { type: "auth" };

export interface CommandSearchItem {
  id: string;
  label: string;
  meta: string;
  category: "action" | "registration" | "session" | "material" | "announcement";
  action: CommandAction;
}

function parseSessionTimestamp(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const normalized = trimmed.includes("T") ? trimmed : trimmed.replace(" ", "T");
  const timestamp = Date.parse(normalized);
  return Number.isNaN(timestamp) ? null : timestamp;
}

export function detectSessionConflicts(sessions: SessionItem[]): SessionConflict[] {
  const parsed = sessions
    .map((session) => ({
      session,
      start: parseSessionTimestamp(session.start_time),
      end: parseSessionTimestamp(session.end_time),
    }))
    .filter(
      (item): item is { session: SessionItem; start: number; end: number } =>
        item.start !== null && item.end !== null && item.end > item.start
    );

  const conflicts: SessionConflict[] = [];
  for (let i = 0; i < parsed.length; i += 1) {
    for (let j = i + 1; j < parsed.length; j += 1) {
      const a = parsed[i];
      const b = parsed[j];
      if (a.start < b.end && b.start < a.end) {
        conflicts.push({
          first: a.session,
          second: b.session,
          summary: `《${a.session.title}》与《${b.session.title}》存在时间重叠`,
        });
      }
    }
  }
  return conflicts;
}

export function buildRetrievalTrace(
  scopes: MuseScopes,
  overview: ConferenceOverview | null
): string {
  const parts: string[] = [];
  if (scopes.stats) {
    parts.push("会务实时统计");
  }
  if (scopes.sessions) {
    const count = overview?.sessions.length;
    parts.push(count !== undefined ? `议程(${count}场)` : "议程");
  }
  if (scopes.materials) {
    const count = overview?.materials.length;
    parts.push(count !== undefined ? `资料(${count}份)` : "资料");
  }
  if (scopes.announcements) {
    const count = overview?.announcements.length;
    parts.push(count !== undefined ? `公告(${count}条)` : "公告");
  }

  if (parts.length === 0) {
    return "未勾选检索范围 · 仅使用基础会议信息";
  }

  return `已检索 ${parts.join(" / ")} · 已过滤隐私字段`;
}

export function isAnnouncementDraftIntent(question: string): boolean {
  return /(?:草拟|起草|拟定|写一条|发一条|发布公告|会务公告|公告草稿)/.test(question);
}

function limitDraftText(text: string, maxLength: number): string {
  return text.slice(0, maxLength).replace(/[\uD800-\uDBFF]$/, "");
}

export function buildAnnouncementDraft(
  overview: ConferenceOverview,
  question: string
): AnnouncementDraft {
  const { conference, sessions } = overview;
  const pendingCheckinCount = Math.max(
    0,
    conference.stats.registration_count - conference.stats.checked_in_count
  );
  const nextSession = sessions[0];
  const isImportant = question.includes("重要") || question.includes("紧急");

  const sessionNote = nextSession
    ? `首场议程《${nextSession.title}》将于 ${nextSession.start_time} 在${nextSession.room}开始，请提前 15 分钟入场。`
    : "请按会议日程准时前往对应会场。";

  return {
    title: limitDraftText(`${conference.code} PTU 会务提醒：${conference.title}报到与议程通知`, 120),
    body: limitDraftText(
      `各位参会代表您好：${conference.title}（PTU）将在${conference.venue}举行。当前已有 ${conference.stats.checked_in_count} 位代表完成签到，尚有 ${pendingCheckinCount} 位待核验，请持电子参会码至签到台核验入场。${sessionNote}`,
      2000,
    ),
    level: isImportant ? "important" : "info",
  };
}

export function mapSourceCardToBoard(kind: AiSourceCard["kind"]): BoardTarget | null {
  switch (kind) {
    case "session":
      return "agenda";
    case "registration_stats":
      return "checkin";
    case "material":
    case "announcement":
      return "materials";
    case "conference":
    default:
      return null;
  }
}

export function formatSourceCardLabel(card: AiSourceCard): string {
  const prefixMap: Record<AiSourceCard["kind"], string> = {
    conference: "会议信息",
    session: "议程",
    registration_stats: "实时统计",
    material: "资料",
    announcement: "公告",
  };
  const prefix = prefixMap[card.kind];
  const title = card.title.trim();
  const truncated = title.length > 18 ? `${title.slice(0, 18)}…` : title;
  return truncated ? `${prefix} · ${truncated}` : prefix;
}

export function formatAiModeLabel(mode: AiAskResponse["mode"]): string {
  return mode === "offline_grounded" ? "离线有据模式" : "云端增强模式";
}

function formatRegistrationStatusLabel(status: RegistrationStatus): string {
  switch (status) {
    case "checked_in":
      return "已签到";
    case "cancelled":
      return "已取消";
    case "registered":
    default:
      return "待签到";
  }
}

export function buildCommandItems(
  overview: ConferenceOverview | null,
  query: string,
  isOrganizerUnlocked: boolean
): CommandSearchItem[] {
  const q = query.trim().toLowerCase();

  const quickActions: CommandSearchItem[] = [
    {
      id: "action-muse",
      label: "打开智会 Muse",
      meta: "AI 会务助手",
      category: "action",
      action: { type: "muse" },
    },
    {
      id: "action-board-checkin",
      label: "弹出核销签到看板",
      meta: "现场签到台",
      category: "action",
      action: { type: "board", board: "checkin" },
    },
    {
      id: "action-board-agenda",
      label: "弹出议程编排看板",
      meta: "会议日程",
      category: "action",
      action: { type: "board", board: "agenda" },
    },
    {
      id: "action-board-registrations",
      label: "弹出报名审核看板",
      meta: "参会名单",
      category: "action",
      action: { type: "board", board: "registrations" },
    },
    {
      id: "action-board-materials",
      label: "弹出资料与公告看板",
      meta: "资料公告",
      category: "action",
      action: { type: "board", board: "materials" },
    },
    {
      id: "action-create-conference",
      label: "新建学术会议",
      meta: "PTU 会议创建",
      category: "action",
      action: { type: "create-conference" },
    },
    {
      id: "action-auth",
      label: isOrganizerUnlocked ? "锁定主办方口令" : "解锁主办方口令",
      meta: isOrganizerUnlocked ? "当前已解锁" : "当前只读",
      category: "action",
      action: { type: "auth" },
    },
  ];

  const matchedActions = q
    ? quickActions.filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          item.meta.toLowerCase().includes(q)
      )
    : quickActions;

  if (!overview) {
    return matchedActions.slice(0, 8);
  }

  const registrationItems: CommandSearchItem[] = overview.registrations
    .filter((reg) => {
      if (!q || reg.status === "cancelled") {
        return false;
      }
      return (
        reg.name.toLowerCase().includes(q) ||
        reg.checkin_code.toLowerCase().includes(q) ||
        reg.organization.toLowerCase().includes(q)
      );
    })
    .map((reg) => ({
      id: `reg-${reg.id}`,
      label: `${reg.name} · ${reg.checkin_code}`,
      meta: formatRegistrationStatusLabel(reg.status),
      category: "registration",
      action: { type: "checkin", code: reg.checkin_code },
    }));

  const sessionItems: CommandSearchItem[] = overview.sessions
    .filter((session) => {
      if (!q) {
        return false;
      }
      return (
        session.title.toLowerCase().includes(q) ||
        session.speaker.toLowerCase().includes(q) ||
        session.room.toLowerCase().includes(q) ||
        session.track.toLowerCase().includes(q)
      );
    })
    .map((session) => ({
      id: `session-${session.id}`,
      label: session.title,
      meta: `${session.speaker} · ${session.room}`,
      category: "session",
      action: { type: "board", board: "agenda" },
    }));

  const materialItems: CommandSearchItem[] = overview.materials
    .filter((material) => {
      if (!q) {
        return false;
      }
      return (
        material.title.toLowerCase().includes(q) ||
        material.summary.toLowerCase().includes(q)
      );
    })
    .map((material) => ({
      id: `material-${material.id}`,
      label: material.title,
      meta: `资料 · ${material.file_size}`,
      category: "material",
      action: { type: "board", board: "materials" },
    }));

  const announcementItems: CommandSearchItem[] = overview.announcements
    .filter((announcement) => {
      if (!q) {
        return false;
      }
      return (
        announcement.title.toLowerCase().includes(q) ||
        announcement.body.toLowerCase().includes(q)
      );
    })
    .map((announcement) => ({
      id: `announcement-${announcement.id}`,
      label: announcement.title,
      meta: announcement.level === "important" ? "重要公告" : "会务公告",
      category: "announcement",
      action: { type: "board", board: "materials" },
    }));

  const combined = [
    ...matchedActions,
    ...registrationItems,
    ...sessionItems,
    ...materialItems,
    ...announcementItems,
  ];

  return combined.slice(0, 8);
}

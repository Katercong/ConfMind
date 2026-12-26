import type {
  AnnouncementLevel,
  CheckinMethod,
  MaterialCategory,
  RegistrationItem,
  RegistrationStatus,
} from "../types";

export interface RoleDistributionItem {
  role: string;
  count: number;
  pct: number;
}

export function formatRoleDistribution(
  registrations: Pick<RegistrationItem, "role" | "status">[],
): RoleDistributionItem[] {
  const counts = new Map<string, number>();
  let total = 0;

  for (const item of registrations) {
    if (item.status === "cancelled") {
      continue;
    }
    const roleName = (item.role || "").trim() || "参会代表";
    counts.set(roleName, (counts.get(roleName) ?? 0) + 1);
    total += 1;
  }

  if (total === 0) {
    return [];
  }

  const sorted = Array.from(counts.entries())
    .map(([role, count]) => ({
      role,
      count,
      exact: (count / total) * 100,
    }))
    .sort((a, b) => b.count - a.count || a.role.localeCompare(b.role));

  const floors = sorted.map((entry) => ({
    role: entry.role,
    count: entry.count,
    pct: Math.floor(entry.exact),
    remainder: entry.exact - Math.floor(entry.exact),
  }));

  let remaining = 100 - floors.reduce((sum, item) => sum + item.pct, 0);
  if (remaining > 0) {
    const byRemainder = floors
      .map((item, idx) => ({ idx, remainder: item.remainder, count: item.count }))
      .sort((a, b) => b.remainder - a.remainder || b.count - a.count);
    for (let i = 0; i < byRemainder.length && remaining > 0; i += 1) {
      floors[byRemainder[i].idx].pct += 1;
      remaining -= 1;
    }
  }

  return floors.map(({ role, count, pct }) => ({ role, count, pct }));
}

export function formatRegistrationStatusLabel(status: RegistrationStatus): string {
  switch (status) {
    case "registered":
      return "已报名";
    case "checked_in":
      return "已签到";
    case "cancelled":
      return "已取消";
    default:
      return String(status);
  }
}

export function formatCheckinMethodLabel(method: CheckinMethod): string {
  switch (method) {
    case "qr":
      return "二维码核销";
    case "code":
      return "签到码核销";
    case "manual":
      return "人工核销";
    default:
      return String(method);
  }
}

export function formatMaterialCategoryLabel(cat: MaterialCategory): string {
  switch (cat) {
    case "slides":
      return "汇报幻灯片";
    case "handbook":
      return "会务手册";
    case "poster":
      return "墙报海报";
    case "paper":
      return "论文集";
    default:
      return String(cat);
  }
}

export function formatAnnouncementLevelLabel(level: AnnouncementLevel): string {
  switch (level) {
    case "important":
      return "重要公告";
    case "info":
      return "常规通知";
    default:
      return String(level);
  }
}

export function normalizeCheckinInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return "";
  }
  const compact = trimmed.replace(/\s+/g, "");
  const upper = compact.toUpperCase();
  if (upper.startsWith("CONFMIND:")) {
    return upper;
  }
  if (upper.startsWith("CF-")) {
    return upper;
  }
  return trimmed;
}

export function isSafeMaterialUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) {
    return false;
  }
  if (/[\r\n\t\\]/.test(trimmed)) {
    return false;
  }
  if (trimmed.startsWith("/")) {
    return !trimmed.startsWith("//");
  }
  return /^https?:\/\//i.test(trimmed);
}

function parseSessionDateTime(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const match = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/,
  );
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const hour = match[4] ? Number(match[4]) : 0;
    const minute = match[5] ? Number(match[5]) : 0;
    const second = match[6] ? Number(match[6]) : 0;
    const ms = Date.UTC(year, month - 1, day, hour, minute, second);
    const check = new Date(ms);
    if (
      check.getUTCFullYear() === year &&
      check.getUTCMonth() === month - 1 &&
      check.getUTCDate() === day &&
      check.getUTCHours() === hour &&
      check.getUTCMinutes() === minute &&
      check.getUTCSeconds() === second
    ) {
      return ms;
    }
    return null;
  }

  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? null : parsed;
}

export function validateSessionTimes(start: string, end: string): string | null {
  const startMs = parseSessionDateTime(start);
  const endMs = parseSessionDateTime(end);
  if (startMs === null || endMs === null) {
    return null;
  }
  if (endMs <= startMs) {
    return "结束时间必须晚于开始时间";
  }
  return null;
}

export function formatDateTimeShort(raw: string | null | undefined): string {
  if (!raw) {
    return "—";
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return "—";
  }
  const direct = trimmed.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
  if (direct) {
    return `${direct[1]} ${direct[2]}`;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return trimmed;
  }
  const yyyy = parsed.getFullYear();
  const mm = String(parsed.getMonth() + 1).padStart(2, "0");
  const dd = String(parsed.getDate()).padStart(2, "0");
  const hh = String(parsed.getHours()).padStart(2, "0");
  const min = String(parsed.getMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return;
  }
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } finally {
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
  }
}

export function playCheckinChime(
  type: "first" | "dup" | "error",
  enabled: boolean,
): void {
  if (!enabled || typeof window === "undefined") {
    return;
  }
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      return;
    }
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (type === "first") {
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.setValueAtTime(880, now + 0.08);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.start(now);
      osc.stop(now + 0.22);
    } else if (type === "dup") {
      osc.frequency.setValueAtTime(520, now);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.start(now);
      osc.stop(now + 0.16);
    } else {
      osc.frequency.setValueAtTime(240, now);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.start(now);
      osc.stop(now + 0.24);
    }

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 400);
  } catch {
    // Ignore audio errors when autoplay or Web Audio is unavailable.
  }
}

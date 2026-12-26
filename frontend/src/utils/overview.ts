import type { ConferenceOverview } from "../types";
import { formatDateTimeShort } from "./format.ts";

export interface BentoMetrics {
  agenda: {
    count: number;
    nextLabel: string;
  };
  registrations: {
    total: number;
    pendingCount: number;
    checkinRate: number;
  };
  checkin: {
    checkedIn: number;
    total: number;
    rate: number;
  };
  materials: {
    materialCount: number;
    announcementCount: number;
    latestTitle: string;
  };
}

function clampRate(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(100, value));
}

export function buildBentoMetrics(overview: ConferenceOverview): BentoMetrics {
  const { conference, sessions, registrations, materials, announcements } = overview;
  const { stats } = conference;

  const firstSession = sessions[0];
  const nextLabel = firstSession
    ? `${formatDateTimeShort(firstSession.start_time)} · ${firstSession.title || "未命名议程"}`
    : "暂无议程";

  const pendingCount = registrations.filter((r) => r.status === "registered").length;
  const safeRate = clampRate(stats.checkin_rate);

  const latestTitle =
    announcements[0]?.title?.trim() ||
    materials[0]?.title?.trim() ||
    "暂无资料与公告";

  return {
    agenda: {
      count: stats.session_count ?? sessions.length,
      nextLabel,
    },
    registrations: {
      total: stats.registration_count ?? registrations.length,
      pendingCount,
      checkinRate: safeRate,
    },
    checkin: {
      checkedIn: stats.checked_in_count ?? 0,
      total: stats.registration_count ?? registrations.length,
      rate: safeRate,
    },
    materials: {
      materialCount: stats.material_count ?? materials.length,
      announcementCount: stats.announcement_count ?? announcements.length,
      latestTitle,
    },
  };
}

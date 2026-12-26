export type RegistrationStatus = "registered" | "checked_in" | "cancelled";
export type CheckinMethod = "qr" | "code" | "manual";
export type MaterialCategory = "slides" | "handbook" | "poster" | "paper";
export type AnnouncementLevel = "info" | "important";
export type ConferenceStatus = "upcoming" | "ongoing" | "ended";

export interface HealthResponse {
  status: "ok";
  service: string;
  version: string;
}

export interface ConferenceStats {
  registration_count: number;
  checked_in_count: number;
  session_count: number;
  material_count: number;
  announcement_count: number;
  checkin_rate: number;
}

export interface ConferenceSummary {
  id: number;
  code: string;
  title: string;
  subtitle: string;
  venue: string;
  start_date: string;
  end_date: string;
  organizer: string;
  status: ConferenceStatus | string;
  is_demo: boolean;
  stats: ConferenceStats;
}

export interface ConferenceCreate {
  code: string;
  title: string;
  subtitle?: string;
  venue: string;
  organizer: string;
  start_date: string;
  end_date: string;
  status?: ConferenceStatus;
  is_demo?: boolean;
}

export interface SessionItem {
  id: number;
  conference_code: string;
  title: string;
  speaker: string;
  affiliation: string;
  track: string;
  room: string;
  start_time: string;
  end_time: string;
  abstract: string;
  sort_order: number;
}

export interface SessionCreate {
  title: string;
  speaker: string;
  affiliation?: string;
  track?: string;
  room: string;
  start_time: string;
  end_time: string;
  abstract?: string;
  sort_order?: number;
}

export type SessionUpdate = SessionCreate;

export interface DeleteResponse {
  deleted: true;
  id: number;
}

export interface RegistrationCreate {
  name: string;
  organization?: string;
  role?: string;
  contact: string;
}

export interface PublicRegistrationItem {
  id: number;
  conference_code: string;
  name: string;
  organization: string;
  role: string;
  checkin_code: string;
  status: RegistrationStatus;
  created_at: string;
  checked_in_at: string | null;
}

export interface RegistrationItem extends PublicRegistrationItem {
  contact: string;
}

export interface RegistrationStatusUpdate {
  status: "registered" | "cancelled";
  reason?: string;
  operator?: string;
}

export interface RegistrationStatusResult {
  status: "registered" | "cancelled";
  reason: string;
  operator: string;
  registration: RegistrationItem;
  previous_status: RegistrationStatus;
  changed: boolean;
  updated_at: string;
}

export interface CheckinRequest {
  checkin_code: string;
  method?: CheckinMethod;
  operator?: string;
}

export interface CheckinResult {
  already_checked_in: boolean;
  message: string;
  registration: PublicRegistrationItem;
  method: CheckinMethod;
  operator: string;
  checked_in_at: string;
  checked_in_count: number;
  registration_count: number;
}

export interface MaterialItem {
  id: number;
  conference_code: string;
  session_id: number | null;
  title: string;
  category: MaterialCategory;
  file_url: string;
  file_size: string;
  summary: string;
  download_count: number;
  published_at: string;
}

export interface MaterialCreate {
  title: string;
  category: MaterialCategory;
  file_url: string;
  file_size?: string;
  summary?: string;
  session_id?: number | null;
}

export interface AnnouncementItem {
  id: number;
  conference_code: string;
  title: string;
  body: string;
  level: AnnouncementLevel;
  published_at: string;
}

export interface AnnouncementCreate {
  title: string;
  body: string;
  level?: AnnouncementLevel;
}

export interface ConferenceOverview {
  conference: ConferenceSummary;
  sessions: SessionItem[];
  registrations: PublicRegistrationItem[];
  materials: MaterialItem[];
  announcements: AnnouncementItem[];
}

export interface AiAskRequest {
  question: string;
}

export interface AiSourceCard {
  kind: "conference" | "session" | "registration_stats" | "material" | "announcement";
  title: string;
  detail: string;
  ref_id: number | null;
}

export interface AiAskResponse {
  answer: string;
  sources: string[];
  mode: "offline_grounded" | "llm_augmented";
  source_cards: AiSourceCard[];
  fallback_reason: string | null;
}

export interface OrganizerVerifyResponse {
  authorized: true;
  role: "organizer";
}

export type NavTabId = "overview" | "agenda" | "registrations" | "checkin" | "materials";

export type ToastTone = "ok" | "warn" | "bad" | "info";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: string;
  tone: ToastTone;
  title: string;
  detail?: string;
  durationMs?: number;
  action?: ToastAction;
}

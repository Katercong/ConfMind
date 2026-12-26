export type MpTheme = 'scholar' | 'midnight'
export type RegistrationStatus = 'registered' | 'checked_in' | 'cancelled'
export type CheckinMethod = 'qr' | 'code' | 'manual'
export type MaterialCategory = 'slides' | 'handbook' | 'poster' | 'paper'
export type AnnouncementLevel = 'info' | 'important'
export type ConferenceStatus = 'upcoming' | 'ongoing' | 'ended'

export interface ConferenceStats {
  registration_count: number
  checked_in_count: number
  session_count: number
  material_count: number
  announcement_count?: number
  checkin_rate: number
}

export interface ConferenceSummary {
  id: number
  code: string
  title: string
  subtitle: string
  venue: string
  start_date: string
  end_date: string
  organizer: string
  status: ConferenceStatus | string
  is_demo: boolean
  stats: ConferenceStats
}

export interface SessionItem {
  id: number
  conference_code: string
  title: string
  speaker: string
  affiliation: string
  track: string
  room: string
  start_time: string
  end_time: string
  abstract: string
  sort_order: number
}

export interface RegistrationItem {
  id: number
  conference_code: string
  name: string
  organization: string
  role: string
  contact?: string
  checkin_code: string
  status: RegistrationStatus
  created_at: string
  checked_in_at: string | null
}

/** 参会端脱敏名录（严禁包含 contact PII） */
export interface PublicAttendee {
  id: number
  conference_code: string
  name: string
  organization: string
  role: string
  checkin_code: string
  status: RegistrationStatus
  created_at: string
  checked_in_at: string | null
}

export interface RegistrationCreate {
  name: string
  organization: string
  role: string
  contact: string
}

export interface CheckinRequest {
  checkin_code: string
  method?: CheckinMethod
  operator?: string
}

export interface CheckinResponse {
  already_checked_in: boolean
  message: string
  registration: RegistrationItem
  method: CheckinMethod
  operator: string
  checked_in_at: string
  checked_in_count: number
  registration_count: number
}

export interface MaterialItem {
  id: number
  conference_code: string
  session_id: number | null
  title: string
  category: MaterialCategory | string
  file_url: string
  file_size: string
  summary: string
  download_count: number
  published_at: string
}

export interface AnnouncementItem {
  id: number
  conference_code: string
  title: string
  body: string
  level: AnnouncementLevel | string
  published_at: string
}

export interface AiSourceCard {
  kind: 'conference' | 'session' | 'registration_stats' | 'material' | 'announcement' | string
  title: string
  detail: string
  ref_id: number | null
}

export interface AiAskResponse {
  answer: string
  sources: string[]
  mode: 'offline_grounded' | 'llm_augmented' | string
  source_cards: AiSourceCard[]
  fallback_reason: string | null
}

export interface ConferenceOverview {
  conference: ConferenceSummary
  sessions: SessionItem[]
  registrations: RegistrationItem[]
  materials: MaterialItem[]
  announcements: AnnouncementItem[]
}

export interface SessionConflict {
  aId: number
  bId: number
  aTitle: string
  bTitle: string
  message: string
}

export interface AttendeeStatusMeta {
  label: string
  tone: 'celadon' | 'accent' | 'muted'
}

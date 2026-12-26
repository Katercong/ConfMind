import type {
  AttendeeStatusMeta,
  PublicAttendee,
  RegistrationCreate,
  RegistrationItem,
  SessionConflict,
  SessionItem,
} from '../types'

export function normalizeCheckinCode(raw: string | null | undefined): string
export function buildQrPayload(conferenceCode: string, checkinCode: string): string
export function parseScannedQrResult(
  rawText: string | null | undefined,
  activeConferenceCode?: string
):
  | { ok: true; payload: string; checkinCode: string; method: 'qr' | 'code' }
  | { ok: false; error: string }
export function filterSessionsByTrack(sessions: SessionItem[], track: string): SessionItem[]
export function filterSessions(
  sessions: SessionItem[],
  options?: {
    track?: string
    query?: string
    onlyBookmarked?: boolean
    bookmarkIds?: number[]
  }
): SessionItem[]
export function toggleBookmarkId(ids: number[], sessionId: number): number[]
export function detectSessionConflicts(
  sessions: SessionItem[],
  bookmarkIds: number[]
): SessionConflict[]
export function formatAttendeeStatus(status: string): string
export function getAttendeeStatusMeta(status: string): AttendeeStatusMeta
export function formatMaterialCategory(category: string): string
export function isSafeMaterialUrl(url: string): boolean
export function validateRegistrationForm(form: Partial<RegistrationCreate>): {
  ok: boolean
  error: string
  payload: RegistrationCreate | null
}
export function sanitizePublicAttendee(reg: RegistrationItem | null | undefined): PublicAttendee | null
export function formatShortTimeRange(startTime: string, endTime: string): string
export function formatAiModeLabel(mode: string): string

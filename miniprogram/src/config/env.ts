export const DEFAULT_CONFERENCE_CODE = 'PTU-2026'
export const THEME_STORAGE_KEY = 'confmind_mp_theme_v1'
export const ACTIVE_CONF_STORAGE_KEY = 'confmind_mp_conf_v1'
export const CHECKIN_CODE_STORAGE_KEY = 'confmind_mp_checkin_code_v1'
export const BOOKMARKS_STORAGE_KEY = 'confmind_mp_bookmarks_v1'

export function getApiBaseUrl(): string {
  const configured = String(import.meta.env.VITE_API_BASE_URL || '').trim()
  if (configured) {
    return configured.replace(/\/+$/, '')
  }
  return 'http://127.0.0.1:8000'
}

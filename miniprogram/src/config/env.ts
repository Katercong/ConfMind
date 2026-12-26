export const DEFAULT_CONFERENCE_CODE = 'PTU-2026'
export const THEME_STORAGE_KEY = 'confmind_mp_theme_v1'

export function getApiBaseUrl(): string {
  const configured = String(import.meta.env.VITE_API_BASE_URL || '').trim()
  if (configured) {
    return configured.replace(/\/+$/, '')
  }
  return 'http://127.0.0.1:8000'
}

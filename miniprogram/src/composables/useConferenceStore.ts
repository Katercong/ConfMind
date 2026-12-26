import { computed, ref } from 'vue'
import {
  ACTIVE_CONF_STORAGE_KEY,
  BOOKMARKS_STORAGE_KEY,
  CHECKIN_CODE_STORAGE_KEY,
  DEFAULT_CONFERENCE_CODE,
} from '../config/env'
import {
  createRegistration,
  fetchConferences,
  fetchOverview,
  performCheckin,
  recordMaterialDownload,
  type ApiErrorInfo,
} from '../services/api'
import type {
  CheckinMethod,
  CheckinResponse,
  ConferenceOverview,
  ConferenceSummary,
  MaterialItem,
  PublicAttendee,
  RegistrationCreate,
} from '../types'
import {
  detectSessionConflicts,
  normalizeCheckinCode,
  sanitizePublicAttendee,
  toggleBookmarkId,
} from '../utils/logic'

type StringRecord = Record<string, string>
type BookmarksRecord = Record<string, number[]>

function readStorageJson<T>(key: string, fallback: T): T {
  try {
    const raw = uni.getStorageSync(key)
    if (!raw) return fallback
    if (typeof raw === 'string') {
      return JSON.parse(raw) as T
    }
    return raw as T
  } catch {
    return fallback
  }
}

function writeStorageJson(key: string, value: unknown) {
  try {
    uni.setStorageSync(key, JSON.stringify(value))
  } catch {
    // 忽略存储写入异常
  }
}

const conferencesRef = ref<ConferenceSummary[]>([])
const activeConferenceCodeRef = ref<string>(
  (() => {
    try {
      const saved = String(uni.getStorageSync(ACTIVE_CONF_STORAGE_KEY) || '').trim()
      return saved || DEFAULT_CONFERENCE_CODE
    } catch {
      return DEFAULT_CONFERENCE_CODE
    }
  })()
)
const overviewRef = ref<ConferenceOverview | null>(null)
let overviewSeq = 0
const loadingRef = ref(false)
const errorMsgRef = ref('')
const lastSyncedAtRef = ref('')
const selectedCodeMapRef = ref<StringRecord>(readStorageJson<StringRecord>(CHECKIN_CODE_STORAGE_KEY, {}))
const bookmarksMapRef = ref<BookmarksRecord>(readStorageJson<BookmarksRecord>(BOOKMARKS_STORAGE_KEY, {}))
const previousStatusMap = new Map<string, string>()
const stampBurstCodeRef = ref('')
let stampTimer: ReturnType<typeof setTimeout> | null = null

function triggerStampBurst(checkinCode: string) {
  stampBurstCodeRef.value = checkinCode
  if (stampTimer) {
    clearTimeout(stampTimer)
  }
  stampTimer = setTimeout(() => {
    stampBurstCodeRef.value = ''
    stampTimer = null
  }, 1600)
}

function recordStatuses(code: string, attendees: PublicAttendee[], detectTransition: boolean) {
  for (const item of attendees) {
    const key = `${code}:${item.checkin_code}`
    const prev = previousStatusMap.get(key)
    if (detectTransition && prev && prev !== 'checked_in' && item.status === 'checked_in') {
      triggerStampBurst(item.checkin_code)
    }
    previousStatusMap.set(key, item.status)
  }
}

const publicAttendees = computed<PublicAttendee[]>(() => {
  const raw = overviewRef.value?.registrations || []
  return raw
    .map((item) => sanitizePublicAttendee(item))
    .filter((item): item is PublicAttendee => item !== null)
})

const activeCheckinCode = computed<string>(() => {
  const list = publicAttendees.value
  const stored = selectedCodeMapRef.value[activeConferenceCodeRef.value] || ''
  if (stored && list.some((item) => item.checkin_code === stored)) {
    return stored
  }
  return list[0]?.checkin_code || stored
})

const activeAttendee = computed<PublicAttendee | null>(() => {
  const target = activeCheckinCode.value
  if (!target) return null
  return publicAttendees.value.find((item) => item.checkin_code === target) || null
})

const activeBookmarkIds = computed<number[]>(
  () => bookmarksMapRef.value[activeConferenceCodeRef.value] || []
)

const bookmarkedConflicts = computed(() =>
  detectSessionConflicts(overviewRef.value?.sessions || [], activeBookmarkIds.value)
)

function formatNowShort(): string {
  const now = new Date()
  const hh = String(now.getHours()).padStart(2, '0')
  const mm = String(now.getMinutes()).padStart(2, '0')
  const ss = String(now.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

export async function loadConferences() {
  const originCode = activeConferenceCodeRef.value
  try {
    const list = await fetchConferences()
    if (originCode !== activeConferenceCodeRef.value) return
    conferencesRef.value = list
    if (list.length > 0 && !list.some((item) => item.code === originCode)) {
      await switchConference(list[0].code)
    }
  } catch {
    // 保留默认会议码，由 overview 请求统一展示错误提示
  }
}

export async function loadOverview(options: { silent?: boolean } = {}) {
  const seq = ++overviewSeq
  if (!options.silent) {
    loadingRef.value = true
  }
  errorMsgRef.value = ''
  const code = activeConferenceCodeRef.value
  const hadData = overviewRef.value?.conference.code === code

  try {
    const data = await fetchOverview(code)
    if (seq !== overviewSeq || code !== activeConferenceCodeRef.value) return
    overviewRef.value = data
    const bookmarks = activeBookmarkIds.value
    if (bookmarks.length && Array.isArray(data.sessions)) {
      const validIds = new Set(data.sessions.map((session) => session.id))
      const retained = bookmarks.filter((id) => validIds.has(id))
      if (retained.length !== bookmarks.length) saveBookmarks(code, retained)
    }
    const sanitized = (data.registrations || [])
      .map((item) => sanitizePublicAttendee(item))
      .filter((item): item is PublicAttendee => item !== null)
    recordStatuses(code, sanitized, hadData)
    lastSyncedAtRef.value = formatNowShort()
  } catch (err) {
    if (seq !== overviewSeq || code !== activeConferenceCodeRef.value) return
    const info = err as ApiErrorInfo
    errorMsgRef.value = info?.message || '暂未连接到会务后端服务'
  } finally {
    if (seq === overviewSeq) loadingRef.value = false
  }
}

export function setActiveCheckinCode(rawCode: string, originCode = activeConferenceCodeRef.value) {
  const normalized = normalizeCheckinCode(rawCode)
  if (!normalized) return
  const next: StringRecord = {
    ...selectedCodeMapRef.value,
    [originCode]: normalized,
  }
  selectedCodeMapRef.value = next
  writeStorageJson(CHECKIN_CODE_STORAGE_KEY, next)
}

export async function switchConference(code: string) {
  const normalized = String(code || '').trim().toUpperCase()
  if (!normalized || normalized === activeConferenceCodeRef.value) return
  overviewRef.value = null
  lastSyncedAtRef.value = ''
  stampBurstCodeRef.value = ''
  activeConferenceCodeRef.value = normalized
  try {
    uni.setStorageSync(ACTIVE_CONF_STORAGE_KEY, normalized)
  } catch {
    // 忽略存储写入异常
  }
  await loadOverview()
}

function saveBookmarks(code: string, ids: number[]) {
  const next = { ...bookmarksMapRef.value, [code]: ids }
  bookmarksMapRef.value = next
  writeStorageJson(BOOKMARKS_STORAGE_KEY, next)
}

export function toggleBookmark(sessionId: number) {
  saveBookmarks(activeConferenceCodeRef.value, toggleBookmarkId(activeBookmarkIds.value, sessionId))
}

export async function registerAttendee(payload: RegistrationCreate): Promise<PublicAttendee> {
  const originCode = activeConferenceCodeRef.value
  const created = await createRegistration(originCode, payload)
  const safe = sanitizePublicAttendee(created)
  if (!safe) {
    throw { statusCode: 500, message: '报名响应异常', isConflict: false, isNotFound: false, isNetworkError: false }
  }
  setActiveCheckinCode(safe.checkin_code, originCode)
  if (originCode === activeConferenceCodeRef.value) await loadOverview({ silent: true })
  return safe
}

export async function checkinAttendeeCode(
  rawCode: string,
  method: CheckinMethod = 'code'
): Promise<CheckinResponse> {
  const originCode = activeConferenceCodeRef.value
  const cleaned = String(rawCode || '').trim()
  const res = await performCheckin(originCode, {
    checkin_code: cleaned,
    method,
    operator: '小程序随身签到端',
  })
  const safe = sanitizePublicAttendee(res.registration)
  if (safe) {
    setActiveCheckinCode(safe.checkin_code, originCode)
    if (originCode === activeConferenceCodeRef.value && !res.already_checked_in) {
      triggerStampBurst(safe.checkin_code)
    }
  }
  if (originCode === activeConferenceCodeRef.value) await loadOverview({ silent: true })
  return res
}

export async function downloadMaterial(materialId: number): Promise<MaterialItem> {
  const code = activeConferenceCodeRef.value
  const updated = await recordMaterialDownload(code, materialId)
  if (overviewRef.value && overviewRef.value.conference.code === code) {
    overviewRef.value = {
      ...overviewRef.value,
      materials: overviewRef.value.materials.map((item) =>
        item.id === updated.id ? updated : item
      ),
    }
  }
  return updated
}

export function useConferenceStore() {
  return {
    conferences: conferencesRef,
    activeConferenceCode: activeConferenceCodeRef,
    overview: overviewRef,
    loading: loadingRef,
    errorMsg: errorMsgRef,
    lastSyncedAt: lastSyncedAtRef,
    publicAttendees,
    activeCheckinCode,
    activeAttendee,
    activeBookmarkIds,
    bookmarkedConflicts,
    stampBurstCode: stampBurstCodeRef,
    loadConferences,
    loadOverview,
    switchConference,
    setActiveCheckinCode,
    toggleBookmark,
    registerAttendee,
    checkinAttendeeCode,
    downloadMaterial,
  }
}

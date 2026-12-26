export function normalizeCheckinCode(raw) {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
  if (!cleaned) {
    return ''
  }
  const parts = cleaned.split(':')
  if (parts[0] === 'CONFMIND' && parts.length >= 3 && parts[2]) {
    return parts[2]
  }
  return cleaned
}

export function buildQrPayload(conferenceCode, checkinCode) {
  const code = String(conferenceCode || '')
    .trim()
    .toUpperCase()
  const normalized = normalizeCheckinCode(checkinCode)
  if (!code || !normalized) {
    return ''
  }
  return `CONFMIND:${code}:${normalized}`
}

export function parseScannedQrResult(rawText, activeConferenceCode) {
  const cleaned = String(rawText || '').trim()
  if (!cleaned) {
    return { ok: false, error: '未识别到有效的签到二维码，请重试' }
  }
  const expected = String(activeConferenceCode || '').trim().toUpperCase()
  if (cleaned.toUpperCase().startsWith('CONFMIND:')) {
    const parts = cleaned.split(':').map((part) => part.trim())
    if (parts.length < 3 || !parts[1] || !parts[2]) {
      return { ok: false, error: '二维码内容格式不完整，请重新对准电子参会证' }
    }
    const confCode = parts[1].toUpperCase()
    if (expected && confCode !== expected) {
      return {
        ok: false,
        error: `该二维码属于会议 ${confCode}，请先切换至对应会议`,
      }
    }
    const checkinCode = normalizeCheckinCode(parts[2])
    if (!checkinCode || checkinCode.length < 4) {
      return { ok: false, error: '二维码中的签到码无效，请重试' }
    }
    const targetConf = expected || confCode
    return {
      ok: true,
      payload: `CONFMIND:${targetConf}:${checkinCode}`,
      checkinCode,
      method: 'qr',
    }
  }
  const checkinCode = normalizeCheckinCode(cleaned)
  if (!checkinCode || checkinCode.length < 4) {
    return { ok: false, error: '未识别到有效的签到码，请重试' }
  }
  return {
    ok: true,
    payload: checkinCode,
    checkinCode,
    method: 'code',
  }
}

export function filterSessionsByTrack(sessions, track) {
  const list = Array.isArray(sessions) ? sessions : []
  const target = String(track || '').trim()
  if (!target || target === '全部') {
    return list
  }
  return list.filter((item) => item && item.track === target)
}

export function filterSessions(sessions, options = {}) {
  const list = Array.isArray(sessions) ? sessions : []
  const { track = '全部', query = '', onlyBookmarked = false, bookmarkIds = [] } = options
  const bookmarkSet = new Set(Array.isArray(bookmarkIds) ? bookmarkIds : [])
  const byTrack = filterSessionsByTrack(list, track)
  const q = String(query || '')
    .trim()
    .toLowerCase()

  return byTrack.filter((item) => {
    if (!item) return false
    if (onlyBookmarked && !bookmarkSet.has(item.id)) {
      return false
    }
    if (!q) {
      return true
    }
    const haystack = [item.title, item.speaker, item.affiliation, item.room, item.abstract, item.track]
      .map((field) => String(field || '').toLowerCase())
      .join(' ')
    return haystack.includes(q)
  })
}

export function toggleBookmarkId(ids, sessionId) {
  const current = Array.isArray(ids) ? ids.filter((id) => Number.isInteger(id)) : []
  const unique = Array.from(new Set(current))
  if (unique.includes(sessionId)) {
    return unique.filter((id) => id !== sessionId)
  }
  return [...unique, sessionId]
}

export function detectSessionConflicts(sessions, bookmarkIds) {
  const list = Array.isArray(sessions) ? sessions : []
  const bookmarkSet = new Set(Array.isArray(bookmarkIds) ? bookmarkIds : [])
  const timestamp = (raw) => Date.parse(String(raw).trim().replace(' ', 'T'))
  const selected = list
    .filter((item) => item && bookmarkSet.has(item.id) && item.start_time && item.end_time)
    .map((item) => ({ ...item, start: timestamp(item.start_time), end: timestamp(item.end_time) }))
    .filter((item) => item.end > item.start)
    .sort((a, b) => a.start - b.start)

  const conflicts = []
  for (let i = 0; i < selected.length; i += 1) {
    for (let j = i + 1; j < selected.length; j += 1) {
      const a = selected[i]
      const b = selected[j]
      if (a.start < b.end && b.start < a.end) {
        const shortA = String(a.title || '').slice(0, 10)
        const shortB = String(b.title || '').slice(0, 10)
        conflicts.push({
          aId: a.id,
          bId: b.id,
          aTitle: a.title,
          bTitle: b.title,
          message: `「${shortA}${String(a.title || '').length > 10 ? '…' : ''}」与「${shortB}${String(b.title || '').length > 10 ? '…' : ''}」时间重叠`,
        })
      }
    }
  }
  return conflicts
}

export function formatAttendeeStatus(status) {
  switch (status) {
    case 'checked_in':
      return '已签到'
    case 'cancelled':
      return '已取消'
    case 'registered':
      return '待签到'
    default:
      return '未知状态'
  }
}

export function getAttendeeStatusMeta(status) {
  switch (status) {
    case 'checked_in':
      return { label: '已签到', tone: 'celadon' }
    case 'registered':
      return { label: '待签到', tone: 'accent' }
    case 'cancelled':
      return { label: '已取消', tone: 'muted' }
    default:
      return { label: '未知状态', tone: 'muted' }
  }
}

export function formatMaterialCategory(category) {
  switch (category) {
    case 'slides':
      return '演讲课件'
    case 'handbook':
      return '会议手册'
    case 'poster':
      return '学术海报'
    case 'paper':
      return '论文集'
    default:
      return '会议资料'
  }
}

export function isSafeMaterialUrl(url) {
  const value = String(url || '')
  if (!value || /[\s\\\x00-\x1f\x7f-\x9f]/.test(value)) {
    return false
  }
  if (value.startsWith('/')) {
    return !value.startsWith('//')
  }
  return /^https?:\/\/[^/?#:@]+(?::\d+)?(?:[/?#]|$)/i.test(value)
}

export function validateRegistrationForm(form = {}) {
  const name = String(form.name || '').trim()
  const organization = String(form.organization || '').trim()
  const role = String(form.role || '').trim() || '参会嘉宾'
  const contact = String(form.contact || '').trim()

  if (name.length < 2 || name.length > 60) {
    return { ok: false, error: '请填写 2–60 个字的姓名（可使用虚构姓名演示）', payload: null }
  }
  if (organization.length < 2 || organization.length > 100) {
    return { ok: false, error: '请填写 2–100 个字的单位或院系', payload: null }
  }
  if (contact.length < 3 || contact.length > 100) {
    return { ok: false, error: '请填写 3–100 个字符的虚构邮箱或联系方式', payload: null }
  }

  return {
    ok: true,
    error: '',
    payload: {
      name,
      organization,
      role,
      contact,
    },
  }
}

export function sanitizePublicAttendee(reg) {
  if (!reg || typeof reg !== 'object') {
    return null
  }
  return {
    id: reg.id,
    conference_code: reg.conference_code,
    name: reg.name,
    organization: reg.organization,
    role: reg.role,
    checkin_code: reg.checkin_code,
    status: reg.status,
    created_at: reg.created_at,
    checked_in_at: reg.checked_in_at ?? null,
  }
}

export function formatShortTimeRange(startTime, endTime) {
  const extract = (value) => {
    const raw = String(value || '').trim()
    if (!raw) return '--:--'
    const normalized = raw.replace('T', ' ')
    if (normalized.length >= 16) {
      return normalized.slice(11, 16)
    }
    return normalized
  }
  return `${extract(startTime)}–${extract(endTime)}`
}

export function formatAiModeLabel(mode) {
  switch (mode) {
    case 'llm_augmented':
      return '云端增强'
    case 'offline_grounded':
      return '离线有据'
    default:
      return '会务问答'
  }
}

export function normalizeCheckinCode(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
}

export function filterSessionsByTrack(sessions, track) {
  const list = Array.isArray(sessions) ? sessions : []
  const target = String(track || '').trim()
  if (!target || target === '全部') {
    return list
  }
  return list.filter((item) => item && item.track === target)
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

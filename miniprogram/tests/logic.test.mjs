import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildQrPayload,
  detectSessionConflicts,
  filterSessions,
  filterSessionsByTrack,
  formatAiModeLabel,
  formatAttendeeStatus,
  formatMaterialCategory,
  formatShortTimeRange,
  getAttendeeStatusMeta,
  isSafeMaterialUrl,
  normalizeCheckinCode,
  sanitizePublicAttendee,
  toggleBookmarkId,
  validateRegistrationForm,
} from '../src/utils/logic.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SRC_DIR = path.resolve(__dirname, '../src')
const BANNED_NAME = ['莆', '田', '学', '院'].join('')

function collectSourceFiles(dir) {
  const results = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name !== 'static') {
        results.push(...collectSourceFiles(full))
      }
    } else if (/\.(vue|ts|js|css|json)$/.test(entry.name)) {
      results.push(full)
    }
  }
  return results
}

test('normalizeCheckinCode trims, uppercases, strips spaces and unwraps CONFMIND QR payloads', () => {
  assert.equal(normalizeCheckinCode('  cf-100 002 '), 'CF-100002')
  assert.equal(normalizeCheckinCode('CONFMIND:ptu-2026:cf-999888'), 'CF-999888')
  assert.equal(normalizeCheckinCode(''), '')
})

test('buildQrPayload formats canonical CONFMIND payload', () => {
  assert.equal(buildQrPayload('ptu-2026', ' cf-100 002 '), 'CONFMIND:PTU-2026:CF-100002')
  assert.equal(buildQrPayload('', 'CF-100002'), '')
  assert.equal(buildQrPayload('PTU-2026', ''), '')
})

test('filterSessionsByTrack returns all or matching track sessions', () => {
  const sessions = [
    { id: 1, track: '主会场', title: '开幕式' },
    { id: 2, track: '软件架构', title: '双端实践' },
    { id: 3, track: '主会场', title: '主旨报告' },
  ]
  assert.equal(filterSessionsByTrack(sessions, '全部').length, 3)
  assert.equal(filterSessionsByTrack(sessions, '').length, 3)
  assert.equal(filterSessionsByTrack(sessions, '主会场').length, 2)
  assert.deepEqual(
    filterSessionsByTrack(sessions, '软件架构').map((s) => s.id),
    [2]
  )
})

test('filterSessions combines track, keyword query, and bookmark filtering', () => {
  const sessions = [
    { id: 1, track: '主会场', title: '开幕式', speaker: '陈教授', room: '报告厅A', abstract: '欢迎词' },
    { id: 2, track: '分论坛 A', title: '大模型测试实践', speaker: '林博士', room: 'B201', abstract: '自动化验证' },
    { id: 3, track: '分论坛 B', title: '青年学者海报交流', speaker: '周老师', room: '大厅', abstract: '海报展示' },
  ]
  assert.deepEqual(
    filterSessions(sessions, { query: 'b201' }).map((s) => s.id),
    [2]
  )
  assert.deepEqual(
    filterSessions(sessions, { onlyBookmarked: true, bookmarkIds: [1, 3] }).map((s) => s.id),
    [1, 3]
  )
  assert.deepEqual(
    filterSessions(sessions, { track: '分论坛 A', onlyBookmarked: true, bookmarkIds: [1, 2] }).map((s) => s.id),
    [2]
  )
})

test('toggleBookmarkId adds and removes unique session IDs', () => {
  assert.deepEqual(toggleBookmarkId([1, 1], 2), [1, 2])
  assert.deepEqual(toggleBookmarkId([1, 2], 1), [2])
})

test('detectSessionConflicts flags overlapping bookmarked sessions and ignores touching boundaries', () => {
  const sessions = [
    { id: 1, title: '主旨报告', start_time: '2026-06-18 09:00', end_time: '2026-06-18 10:00' },
    { id: 2, title: '分论坛A：软件工程前沿探索', start_time: '2026-06-18 10:00', end_time: '2026-06-18 11:30' },
    { id: 3, title: '青年学者海报交流', start_time: '2026-06-18 11:00', end_time: '2026-06-18 12:00' },
  ]
  assert.equal(detectSessionConflicts(sessions, [1, 2]).length, 0)
  const conflicts = detectSessionConflicts(sessions, [1, 2, 3])
  assert.equal(conflicts.length, 1)
  assert.equal(conflicts[0].aId, 2)
  assert.equal(conflicts[0].bId, 3)
  assert.match(conflicts[0].message, /时间重叠/)
})

test('formatAttendeeStatus and getAttendeeStatusMeta map conference registration states', () => {
  assert.equal(formatAttendeeStatus('checked_in'), '已签到')
  assert.equal(formatAttendeeStatus('registered'), '待签到')
  assert.equal(formatAttendeeStatus('cancelled'), '已取消')
  assert.equal(formatAttendeeStatus('other'), '未知状态')

  assert.deepEqual(getAttendeeStatusMeta('checked_in'), { label: '已签到', tone: 'celadon' })
  assert.deepEqual(getAttendeeStatusMeta('registered'), { label: '待签到', tone: 'accent' })
  assert.deepEqual(getAttendeeStatusMeta('cancelled'), { label: '已取消', tone: 'muted' })
})

test('formatMaterialCategory, formatAiModeLabel, and formatShortTimeRange work cleanly', () => {
  assert.equal(formatMaterialCategory('slides'), '演讲课件')
  assert.equal(formatMaterialCategory('handbook'), '会议手册')
  assert.equal(formatMaterialCategory('poster'), '学术海报')
  assert.equal(formatMaterialCategory('paper'), '论文集')
  assert.equal(formatMaterialCategory('other'), '会议资料')

  assert.equal(formatAiModeLabel('llm_augmented'), '云端增强')
  assert.equal(formatAiModeLabel('offline_grounded'), '离线有据')

  assert.equal(formatShortTimeRange('2026-06-18 09:00', '2026-06-18 10:30'), '09:00–10:30')
  assert.equal(formatShortTimeRange('', ''), '--:--–--:--')
})

test('isSafeMaterialUrl accepts only safe relative or http(s) URLs', () => {
  assert.equal(isSafeMaterialUrl('https://example.com/slides.pdf'), true)
  assert.equal(isSafeMaterialUrl('http://127.0.0.1:8000/files/a.pdf'), true)
  assert.equal(isSafeMaterialUrl('/static/handbook.pdf'), true)
  assert.equal(isSafeMaterialUrl('//evil.example/a.js'), false)
  assert.equal(isSafeMaterialUrl('javascript:alert(1)'), false)
  assert.equal(isSafeMaterialUrl('data:text/html,hi'), false)
  assert.equal(isSafeMaterialUrl(''), false)
})

test('validateRegistrationForm validates lengths and defaults role', () => {
  assert.equal(validateRegistrationForm({ name: 'A', organization: 'PTU', contact: 'a@b.c' }).ok, false)
  assert.equal(validateRegistrationForm({ name: '林晓晨', organization: 'X', contact: 'a@b.c' }).ok, false)
  assert.equal(validateRegistrationForm({ name: '林晓晨', organization: 'PTU 计算机', contact: 'x' }).ok, false)

  const ok = validateRegistrationForm({
    name: '  林晓晨 ',
    organization: ' PTU 计算机学院 ',
    contact: ' demo@ptu-demo.example ',
  })
  assert.equal(ok.ok, true)
  assert.deepEqual(ok.payload, {
    name: '林晓晨',
    organization: 'PTU 计算机学院',
    role: '参会嘉宾',
    contact: 'demo@ptu-demo.example',
  })
})

test('sanitizePublicAttendee strips contact PII', () => {
  const safe = sanitizePublicAttendee({
    id: 7,
    conference_code: 'PTU-2026',
    name: '张演示',
    organization: 'PTU 软件学院',
    role: '参会嘉宾',
    contact: 'secret@ptu-demo.example',
    checkin_code: 'CF-100007',
    status: 'registered',
    created_at: '2026-06-01 10:00:00',
    checked_in_at: null,
  })
  assert.equal('contact' in safe, false)
  assert.equal(safe.checkin_code, 'CF-100007')
  assert.equal(sanitizePublicAttendee(null), null)
})

test('static compliance: zero transition:all, reduced-motion present, and zero banned school name', () => {
  const css = fs.readFileSync(path.join(SRC_DIR, 'app.css'), 'utf8')
  assert.equal(/transition\s*:\s*all\b/i.test(css), false, 'app.css must not use transition: all')
  assert.equal(/prefers-reduced-motion\s*:\s*reduce/i.test(css), true, 'app.css must support reduced motion')

  for (const file of collectSourceFiles(SRC_DIR)) {
    const content = fs.readFileSync(file, 'utf8')
    assert.equal(
      content.includes(BANNED_NAME),
      false,
      `Forbidden school name found in ${path.relative(SRC_DIR, file)}`
    )
    assert.equal(
      /transition\s*:\s*all\b/i.test(content),
      false,
      `transition: all found in ${path.relative(SRC_DIR, file)}`
    )
  }

  const useThemeSource = fs.readFileSync(path.join(SRC_DIR, 'composables', 'useTheme.ts'), 'utf8')
  assert.match(useThemeSource, /resolveTabBarIconPath/)
  assert.match(useThemeSource, /#ifdef H5/)
})


import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import * as vue from 'vue'
import { compileScript, parse } from 'vue/compiler-sfc'
import * as env from '../src/config/env.ts'
import * as logic from '../src/utils/logic.js'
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
  parseScannedQrResult,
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

// Run the real store and Vue setup functions with isolated uni storage and controllable requests.
function fixture(api = {}) {
  const storage = new Map([[env.ACTIVE_CONF_STORAGE_KEY, 'A']])
  const uni = {
    getStorageSync: (key) => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
    showToast() {},
    setClipboardData() {},
  }
  const modules = {
    vue: { ...vue, nextTick() {}, onUnmounted() {} },
    '@dcloudio/uni-app': { onShow() {}, onPullDownRefresh() {} },
    qrcode: {},
    '../config/env': env,
    '../services/api': api,
    '../../services/api': api,
    '../utils/logic': logic,
    '../../utils/logic': logic,
    '../../composables/useTheme': { useTheme: () => ({ themeClass: vue.ref('') }) },
  }
  function load(filename) {
    let source = fs.readFileSync(path.join(SRC_DIR, filename), 'utf8')
    if (filename.endsWith('.vue')) {
      source = compileScript(parse(source).descriptor, { id: filename }).content
    }
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    })
    const exports = {}
    new Function('require', 'exports', 'uni', outputText)((id) => modules[id], exports, uni)
    return exports
  }
  const store = load('composables/useConferenceStore.ts')
  modules['../../composables/useConferenceStore'] = store
  return {
    ...store.useConferenceStore(),
    uni,
    saved: (key) => JSON.parse(storage.get(key)),
    page: (name) => load('pages/' + name + '/index.vue').default.setup({}, { expose() {} }),
  }
}

const attendee = (checkin_code, status = 'registered') => ({ checkin_code, status })
const overview = (code, registrations = []) => ({ conference: { code }, registrations, sessions: [] })

test('only the newest overview can replace state, including repeat loads for the same code', async () => {
  const first = Promise.withResolvers()
  const second = Promise.withResolvers()
  const responses = [first.promise, second.promise]
  const store = fixture({ fetchOverview: () => responses.shift() })
  const old = store.loadOverview()
  const current = store.loadOverview()
  second.resolve(overview('A', [attendee('CF-100002')]))
  await current
  first.resolve(overview('A', [attendee('CF-100001')]))
  await old
  assert.equal(store.activeCheckinCode.value, 'CF-100002')
})

test('switching clears the old overview and stale errors cannot end a newer load', async () => {
  const old = Promise.withResolvers()
  const current = Promise.withResolvers()
  const store = fixture({ fetchOverview: (code) => code === 'A' ? old.promise : current.promise })
  store.overview.value = overview('A')
  const stale = store.loadOverview()
  const latest = store.switchConference('B')
  old.reject(new Error('late A'))
  await stale
  assert.equal(store.errorMsg.value, '')
  assert.equal(store.loading.value, true)
  current.reject(new Error('failed B'))
  await latest
  assert.equal(store.errorMsg.value, 'failed B')
  assert.equal(store.overview.value, null)
})

test('fallback conference selection loads its own overview when saved code no longer exists', async () => {
  const store = fixture({ fetchConferences: async () => [{ code: 'B' }], fetchOverview: (code) => overview(code) })
  await Promise.all([store.loadConferences(), store.loadOverview()])
  assert.equal(store.activeConferenceCode.value, 'B')
  assert.equal(store.overview.value?.conference.code, 'B')
})

test('an old conference list and overview cannot undo a user selection', async () => {
  const list = Promise.withResolvers()
  const old = Promise.withResolvers()
  const store = fixture({
    fetchConferences: () => list.promise,
    fetchOverview: (code) => code === 'A' ? old.promise : overview(code),
  })
  const ready = Promise.all([store.loadConferences(), store.loadOverview()])
  await store.switchConference('B')
  list.resolve([{ code: 'A' }])
  old.resolve(overview('A'))
  await ready
  assert.equal(store.activeConferenceCode.value, 'B')
  assert.equal(store.overview.value.conference.code, 'B')
})

for (const action of ['registerAttendee', 'checkinAttendeeCode']) {
  test(action + ' stores a late result only under the originating conference', async () => {
    const pending = Promise.withResolvers()
    const loads = []
    const store = fixture({
      createRegistration: () => pending.promise,
      performCheckin: () => pending.promise,
      fetchOverview: (code) => {
        loads.push(code)
        return overview(code)
      },
    })
    const operation = store[action]('CF-100001')
    await store.switchConference('B')
    store.setActiveCheckinCode('CF-100002')
    const registration = attendee('CF-100001')
    pending.resolve(action === 'registerAttendee' ? registration : { registration })
    await operation
    assert.deepEqual(store.saved(env.CHECKIN_CODE_STORAGE_KEY), { A: 'CF-100001', B: 'CF-100002' })
    assert.equal(store.activeCheckinCode.value, 'CF-100002')
    assert.equal(store.stampBurstCode.value, '')
    assert.deepEqual(loads, ['B'])
  })
}

test('only a successful complete overview prunes bookmarks for its own conference', async () => {
  let response
  const store = fixture({ fetchOverview: () => response })
  store.toggleBookmark(5)
  response = overview('B')
  await store.switchConference('B')
  store.toggleBookmark(1)
  store.toggleBookmark(2)
  response = Promise.reject(new Error('offline'))
  await store.loadOverview()
  assert.deepEqual(store.activeBookmarkIds.value, [1, 2])
  response = { conference: { code: 'B' } }
  await store.loadOverview()
  assert.deepEqual(store.activeBookmarkIds.value, [1, 2])
  response = { ...overview('B'), sessions: [{ id: 2 }] }
  await store.loadOverview()
  assert.deepEqual(store.activeBookmarkIds.value, [2])
  assert.deepEqual(store.saved(env.BOOKMARKS_STORAGE_KEY), { A: [5], B: [2] })
  response = overview('B')
  await store.loadOverview()
  assert.deepEqual(store.saved(env.BOOKMARKS_STORAGE_KEY), { A: [5], B: [] })
})

test('checkin input tracks the last default while preserving an explicit manual code', async () => {
  const store = fixture()
  const page = store.page('checkin')
  store.overview.value = overview('A', [attendee('CF-100001'), attendee('CF-100002')])
  await vue.nextTick()
  assert.equal(page.codeInput.value, 'CF-100001')
  store.setActiveCheckinCode('CF-100002')
  await vue.nextTick()
  assert.equal(page.codeInput.value, 'CF-100002')
  page.codeInput.value = 'CF-123456'
  store.setActiveCheckinCode('CF-100001')
  await vue.nextTick()
  assert.equal(page.codeInput.value, 'CF-123456')
})

test('late page results cannot display another conference’s registration or checkin', async () => {
  const store = fixture({
    fetchOverview: (code) => overview(code, [attendee('CF-100002')]),
    createRegistration: async () => attendee('CF-100001'),
    performCheckin: async () => ({ registration: attendee('CF-100001'), message: 'ok' }),
  })
  const home = store.page('home')
  const page = store.page('checkin')
  Object.assign(home.regForm, { name: '测试', organization: 'PTU', contact: 'demo@example.org' })
  await Promise.all([home.handleRegister(), page.submitCheckin('CF-100001'), store.switchConference('B')])
  assert.equal(home.regFeedback.value, null)
  assert.equal(page.resultFeedback.value, null)
  assert.equal(page.codeInput.value, 'CF-100002')
})

test('switching clears old registration and checkin feedback, including a manual code', async () => {
  const store = fixture({ fetchOverview: (code) => overview(code, [attendee('CF-100002')]) })
  const home = store.page('home')
  const page = store.page('checkin')
  home.regFeedback.value = { ok: true, msg: 'CF-100001' }
  page.resultFeedback.value = { ok: true, msg: 'CF-100001' }
  page.codeInput.value = 'CF-123456'
  await store.switchConference('B')
  assert.equal(home.regFeedback.value, null)
  assert.equal(page.resultFeedback.value, null)
  assert.equal(page.codeInput.value, 'CF-100002')
})

test('cancelled tickets have no QR and cannot be checked in via a typed code or QR payload', async () => {
  const calls = []
  const store = fixture({ performCheckin: (code, payload) => calls.push(payload.checkin_code) })
  store.overview.value = overview('A', [attendee('CF-100001', 'cancelled'), attendee('CF-100002')])
  const page = store.page('checkin')
  assert.equal(page.qrPayload.value, '')
  await page.submitCheckin()
  await page.submitCheckin('CONFMIND:A:CF-100001')
  page.selectAttendee('CF-100002')
  assert.equal(page.qrPayload.value, 'CONFMIND:A:CF-100002')
  page.codeInput.value = ' cf-100001 '
  await page.submitCheckin()
  assert.deepEqual(calls, [])
  await page.submitCheckin('CF-100002')
  assert.deepEqual(calls, ['CF-100002'])
})

test('material download never copies an unsafe replacement URL', async () => {
  let file_url = '//example.invalid/redirect'
  const store = fixture({ recordMaterialDownload: () => ({ file_url }) })
  const copied = []
  store.uni.setClipboardData = ({ data }) => copied.push(data)
  const { handleMaterialOpen } = store.page('materials')
  const item = { id: 1, file_url: '/slides' }
  await handleMaterialOpen(item)
  file_url = 'HTTPS://example.invalid/slides'
  await handleMaterialOpen(item)
  assert.deepEqual(copied, [file_url])
})

test('interleaved material opens lock each ID independently and release after failure', async () => {
  const calls = []
  const first = Promise.withResolvers()
  const store = fixture({
    recordMaterialDownload: (code, id) => {
      calls.push(id)
      return id === 1 ? first.promise : { file_url: '/b' }
    },
  })
  const { handleMaterialOpen } = store.page('materials')
  const open = (id) => handleMaterialOpen({ id, file_url: '/slides' })
  const a = open(1)
  const b = open(2)
  const duplicate = open(1)
  await b
  assert.deepEqual(calls, [1, 2])
  first.reject(new Error('offline'))
  await Promise.all([a, duplicate])
  await open(1)
  assert.deepEqual(calls, [1, 2, 1])
})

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

test('parseScannedQrResult parses valid QR, rejects cross-conference, accepts plain code, and rejects invalid text', () => {
  assert.deepEqual(parseScannedQrResult('CONFMIND:PTU-2026:CF-123456', 'PTU-2026'), {
    ok: true,
    payload: 'CONFMIND:PTU-2026:CF-123456',
    checkinCode: 'CF-123456',
    method: 'qr',
  })
  assert.deepEqual(parseScannedQrResult(' confmind:ptu-2026:cf-123 456 ', 'ptu-2026'), {
    ok: true,
    payload: 'CONFMIND:PTU-2026:CF-123456',
    checkinCode: 'CF-123456',
    method: 'qr',
  })

  const cross = parseScannedQrResult('CONFMIND:OTHER-2026:CF-123456', 'PTU-2026')
  assert.equal(cross.ok, false)
  assert.match(cross.error, /OTHER-2026/)

  const incomplete = parseScannedQrResult('CONFMIND:PTU-2026:', 'PTU-2026')
  assert.equal(incomplete.ok, false)

  assert.deepEqual(parseScannedQrResult('cf-123456', 'PTU-2026'), {
    ok: true,
    payload: 'CF-123456',
    checkinCode: 'CF-123456',
    method: 'code',
  })

  assert.equal(parseScannedQrResult('', 'PTU-2026').ok, false)
  assert.equal(parseScannedQrResult('   ', 'PTU-2026').ok, false)
  assert.equal(parseScannedQrResult('AB', 'PTU-2026').ok, false)
  assert.equal(parseScannedQrResult('CONFMIND:PTU-2026:AB', 'PTU-2026').ok, false)
})

test('checkin handleScanCheckin verifies valid QR with method qr and blocks wrong-conference QR', async () => {
  const calls = []
  const store = fixture({
    fetchOverview: (code) => overview(code, [attendee('CF-123456')]),
    performCheckin: async (code, payload) => {
      calls.push({ code, payload })
      return { registration: attendee('CF-123456', 'checked_in'), message: '签到成功' }
    },
  })
  store.overview.value = overview('A', [attendee('CF-123456')])
  const page = store.page('checkin')

  let onSuccess
  store.uni.scanCode = ({ success }) => {
    onSuccess = success
  }

  await page.handleScanCheckin()
  await onSuccess({ result: 'CONFMIND:A:CF-123456' })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].code, 'A')
  assert.equal(calls[0].payload.checkin_code, 'CONFMIND:A:CF-123456')
  assert.equal(calls[0].payload.method, 'qr')
  assert.equal(page.resultFeedback.value?.ok, true)

  await page.handleScanCheckin()
  await onSuccess({ result: 'CONFMIND:B:CF-123456' })
  assert.equal(calls.length, 1)
  assert.equal(page.resultFeedback.value?.ok, false)
  assert.match(page.resultFeedback.value?.msg || '', /会议 B/)
})

test('checkin handleScanCheckin queues next scan when continuousScan is enabled', async () => {
  const origSetTimeout = globalThis.setTimeout
  const origClearTimeout = globalThis.clearTimeout
  const scheduled = []
  let nextTimerId = 1

  globalThis.setTimeout = (fn, delay) => {
    const id = nextTimerId++
    scheduled.push({ id, fn, delay })
    return id
  }
  globalThis.clearTimeout = (id) => {
    const idx = scheduled.findIndex((item) => item.id === id)
    if (idx >= 0) scheduled.splice(idx, 1)
  }

  try {
    const store = fixture({
      fetchOverview: (code) => overview(code, [attendee('CF-123456')]),
      performCheckin: async () => ({ registration: attendee('CF-123456', 'checked_in'), message: '签到成功' }),
    })
    store.overview.value = overview('A', [attendee('CF-123456')])
    const page = store.page('checkin')
    page.continuousScan.value = true

    let scanCount = 0
    let pendingSuccess = null
    store.uni.scanCode = ({ success }) => {
      scanCount += 1
      pendingSuccess = success
    }

    await page.handleScanCheckin()
    assert.equal(scanCount, 1)
    await pendingSuccess({ result: 'CONFMIND:A:CF-123456' })
    assert.equal(page.resultFeedback.value?.ok, true)

    const queued = scheduled.find((item) => item.delay === 900)
    assert.ok(queued, 'expected a 900ms delayed scan to be scheduled')
    queued.fn()
    assert.equal(scanCount, 2)
  } finally {
    globalThis.setTimeout = origSetTimeout
    globalThis.clearTimeout = origClearTimeout
  }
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

test('session conflicts use actual timestamps for mixed separators and offsets', () => {
  const count = (start_time, end_time) => detectSessionConflicts([
    { id: 1, start_time: '2026-06-18 09:00+08:00', end_time: '2026-06-18 10:00+08:00' },
    { id: 2, start_time, end_time },
  ], [1, 2]).length
  assert.equal(count('2026-06-18T09:30+08:00', '2026-06-18T10:30+08:00'), 1)
  assert.equal(count('2026-06-18T01:30Z', '2026-06-18T02:30Z'), 1)
  assert.equal(count('2026-06-18 09:30Z', '2026-06-18 10:30Z'), 0)
  assert.equal(count('2026-06-18T02:00Z', '2026-06-18T03:00Z'), 0)
  assert.equal(count('2026-06-18 09:30+08:00', '2026-06-18 09:20+08:00'), 0)
  assert.equal(count('上午场', '下午场'), 0)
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
  assert.equal(isSafeMaterialUrl('HtTPs://example.org:8080/file?q=x'), true)
  for (const url of [
    'https://', 'https:///docs', 'http://?q=x', 'https://:80', 'https://user@/',
    ' https://example.org', 'http://example.org ', '/a b', '/a\\b', '/\x01', '/\x80',
    'http://example.org\\file', 'https://example.org\n',
  ]) assert.equal(isSafeMaterialUrl(url), false, JSON.stringify(url))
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


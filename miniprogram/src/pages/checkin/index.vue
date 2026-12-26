<script setup lang="ts">
import { computed, getCurrentInstance, nextTick, onUnmounted, ref, watch } from 'vue'
import { onPullDownRefresh, onShow } from '@dcloudio/uni-app'
import QRCode from 'qrcode'
import { useConferenceStore } from '../../composables/useConferenceStore'
import { useTheme } from '../../composables/useTheme'
import type { ApiErrorInfo } from '../../services/api'
import {
  buildQrPayload,
  formatAttendeeStatus,
  getAttendeeStatusMeta,
  normalizeCheckinCode,
  parseScannedQrResult,
} from '../../utils/logic'

const QR_SIZE = 180
const instance = getCurrentInstance()

const { themeClass, toggleLabel, toggleTheme, initTheme } = useTheme()
const {
  activeConferenceCode,
  publicAttendees,
  activeCheckinCode,
  activeAttendee,
  stampBurstCode,
  errorMsg,
  lastSyncedAt,
  loadOverview,
  setActiveCheckinCode,
  checkinAttendeeCode,
} = useConferenceStore()

const codeInput = ref('')
const busy = ref(false)
const scanBusy = ref(false)
const continuousScan = ref(false)
const qrError = ref('')
const resultFeedback = ref<{ ok: boolean; msg: string; status?: string } | null>(null)
let nextScanTimer: ReturnType<typeof setTimeout> | null = null

function clearNextScanTimer() {
  if (nextScanTimer !== null) {
    clearTimeout(nextScanTimer)
    nextScanTimer = null
  }
}

onUnmounted(() => {
  clearNextScanTimer()
})

watch(
  [activeConferenceCode, activeCheckinCode],
  ([conference, code], [previousConference, previousCode]) => {
    if (conference !== previousConference) {
      resultFeedback.value = null
      clearNextScanTimer()
    }
    if (conference !== previousConference || !codeInput.value || codeInput.value === previousCode) {
      codeInput.value = code
    }
  },
  { immediate: true }
)

const qrPayload = computed(() =>
  activeAttendee.value && activeAttendee.value.status !== 'cancelled'
    ? buildQrPayload(activeConferenceCode.value, activeAttendee.value.checkin_code)
    : ''
)

function isCancelledCode(raw: string) {
  const code = normalizeCheckinCode(raw)
  return publicAttendees.value.some((item) => item.checkin_code === code && item.status === 'cancelled')
}

const defaultInput = computed(() => codeInput.value || activeAttendee.value?.checkin_code || '')
const inputCancelled = computed(() => isCancelledCode(defaultInput.value))

const statusMeta = computed(() =>
  activeAttendee.value
    ? getAttendeeStatusMeta(activeAttendee.value.status)
    : getAttendeeStatusMeta('')
)

const statusPillClass = computed(() => {
  if (statusMeta.value.tone === 'celadon') return 'cm-pill-celadon'
  if (statusMeta.value.tone === 'accent') return 'cm-pill-accent'
  return 'cm-pill-muted'
})

const isStamped = computed(() => activeAttendee.value?.status === 'checked_in')
const isStampAnimating = computed(
  () => Boolean(activeAttendee.value && stampBurstCode.value === activeAttendee.value.checkin_code)
)

const pickerLabels = computed(() =>
  publicAttendees.value.map(
    (item) => `${item.name}（${item.checkin_code} · ${formatAttendeeStatus(item.status)}）`
  )
)

const activePickerIndex = computed(() => {
  const idx = publicAttendees.value.findIndex(
    (item) => item.checkin_code === activeCheckinCode.value
  )
  return idx >= 0 ? idx : 0
})

function drawPassQr() {
  const payload = qrPayload.value
  qrError.value = ''
  if (!payload) return

  try {
    const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' })
    const moduleCount = qr.modules.size
    const quietZone = 2
    const total = moduleCount + quietZone * 2
    const cell = QR_SIZE / total

    const ctx = uni.createCanvasContext('passQrCanvas', instance?.proxy)
    ctx.setFillStyle('#ffffff')
    ctx.fillRect(0, 0, QR_SIZE, QR_SIZE)

    ctx.setFillStyle('#1d2024')
    for (let row = 0; row < moduleCount; row += 1) {
      for (let col = 0; col < moduleCount; col += 1) {
        if (qr.modules.get(row, col)) {
          const x = Math.floor((col + quietZone) * cell)
          const y = Math.floor((row + quietZone) * cell)
          const w = Math.ceil(cell)
          ctx.fillRect(x, y, w, w)
        }
      }
    }
    ctx.draw()
  } catch {
    qrError.value = '二维码绘制失败，请使用下方签到码核销'
  }
}

watch(
  [qrPayload, themeClass],
  () => {
    void nextTick(() => {
      setTimeout(drawPassQr, 40)
    })
  },
  { immediate: true }
)

function handlePickerChange(e: { detail?: { value?: string | number } }) {
  const idx = Number(e.detail?.value ?? 0)
  const target = publicAttendees.value[idx]
  if (target) {
    setActiveCheckinCode(target.checkin_code)
    codeInput.value = target.checkin_code
  }
}

function selectAttendee(code: string) {
  setActiveCheckinCode(code)
  codeInput.value = code
}

function copyCheckinCode() {
  const code = activeAttendee.value?.checkin_code
  if (!code) return
  uni.setClipboardData({
    data: code,
    success: () => {
      uni.showToast({ title: '已复制签到码', icon: 'success' })
    },
  })
}

async function syncStatus() {
  await loadOverview()
  void nextTick(() => {
    setTimeout(drawPassQr, 40)
  })
}

async function handleScanCheckin() {
  if (busy.value || scanBusy.value) return
  clearNextScanTimer()

  // #ifdef H5
  if (typeof window !== 'undefined' || typeof uni.scanCode !== 'function') {
    resultFeedback.value = {
      ok: false,
      msg: '当前为网页预览模式，请在微信真机使用原生扫一扫，或使用电脑核销台摄像头/识图核销。',
    }
    uni.showToast?.({ title: '请在微信真机扫码', icon: 'none' })
    return
  }
  // #endif

  if (typeof uni.scanCode !== 'function') {
    resultFeedback.value = {
      ok: false,
      msg: '当前环境不支持调用扫一扫，请使用下方签到码核销或电脑核销台。',
    }
    return
  }

  const originCode = activeConferenceCode.value
  scanBusy.value = true
  uni.scanCode({
    onlyFromCamera: false,
    scanType: ['qrCode'],
    success: async (res) => {
      scanBusy.value = false
      if (originCode !== activeConferenceCode.value) return
      const parsed = parseScannedQrResult(res?.result || '', originCode)
      if (!parsed.ok) {
        resultFeedback.value = { ok: false, msg: parsed.error }
        return
      }
      codeInput.value = parsed.payload
      await submitCheckin(parsed.payload)
      if (continuousScan.value && resultFeedback.value?.ok && originCode === activeConferenceCode.value) {
        nextScanTimer = setTimeout(() => {
          nextScanTimer = null
          void handleScanCheckin()
        }, 900)
      }
    },
    fail: () => {
      scanBusy.value = false
    },
  })
}

async function submitCheckin(explicitCode?: string) {
  const raw = explicitCode ?? defaultInput.value
  if (busy.value || !normalizeCheckinCode(raw) || isCancelledCode(raw)) return
  busy.value = true
  resultFeedback.value = null
  const originCode = activeConferenceCode.value

  try {
    const res = await checkinAttendeeCode(
      String(raw).trim(),
      String(raw).toUpperCase().startsWith('CONFMIND:') ? 'qr' : 'code'
    )
    if (originCode !== activeConferenceCode.value) return
    resultFeedback.value = {
      ok: true,
      msg: res.already_checked_in
        ? `${res.message}（防重复计数生效）`
        : res.message.endsWith('。')
          ? `${res.message}电子证已落印核销。`
          : `${res.message}，电子证已落印核销`,
      status: formatAttendeeStatus(res.registration.status),
    }
    codeInput.value = res.registration.checkin_code
    void nextTick(() => {
      setTimeout(drawPassQr, 40)
    })
  } catch (err) {
    if (originCode !== activeConferenceCode.value) return
    const info = err as ApiErrorInfo
    resultFeedback.value = {
      ok: false,
      msg: info?.message || '核销失败，请确认签到码正确且后端已启动',
    }
  } finally {
    busy.value = false
  }
}

onShow(() => {
  initTheme()
  void syncStatus()
})

onPullDownRefresh(async () => {
  await syncStatus()
  uni.stopPullDownRefresh()
})
</script>

<template>
  <view class="cm-page" :class="themeClass">
    <view class="cm-topbar">
      <view class="cm-topbar-left">
        <text class="cm-pill-accent">电子参会证 · {{ activeConferenceCode }}</text>
        <text v-if="lastSyncedAt" class="cm-num cm-pill-muted">{{ lastSyncedAt }}</text>
      </view>
      <view class="flex items-center gap-2">
        <view class="cm-btn-ghost" @click="syncStatus">同步</view>
        <view class="cm-btn-ghost" @click="toggleTheme">{{ toggleLabel }}</view>
      </view>
    </view>

    <view v-if="errorMsg" class="cm-banner-warn mb-3">
      {{ errorMsg }}
    </view>

    <view v-if="activeAttendee" class="cm-ticket">
      <view class="cm-ticket-top">
        <view class="flex items-center justify-between gap-2">
          <text class="text-xs font-semibold" style="color: var(--cm-muted)">
            电子参会证 · 虚构模拟数据
          </text>
          <text :class="statusPillClass">{{ statusMeta.label }}</text>
        </view>
        <view class="mt-2 text-lg font-bold">{{ activeAttendee.name }}</view>
        <view class="mt-0.5 text-xs" style="color: var(--cm-ink-2)">
          {{ activeAttendee.organization }} · {{ activeAttendee.role }}
        </view>
      </view>

      <view class="cm-ticket-cut" />

      <view v-if="qrPayload" class="cm-ticket-body">
        <view class="cm-qr-frame">
          <canvas
            canvas-id="passQrCanvas"
            id="passQrCanvas"
            :style="{ width: QR_SIZE + 'px', height: QR_SIZE + 'px' }"
          />
        </view>
        <view v-if="qrError" class="text-xs" style="color: var(--cm-warn)">
          {{ qrError }}
        </view>
        <view class="cm-num mt-1 text-lg font-bold tracking-wider">
          {{ activeAttendee.checkin_code }}
        </view>
        <view class="mt-1 text-xs" style="color: var(--cm-muted)">
          {{ activeAttendee.checked_in_at ? `签到时间：${activeAttendee.checked_in_at}` : '凭此二维码或签到码到会务台核销' }}
        </view>
        <view class="mt-3 flex items-center justify-center gap-2">
          <text class="cm-btn-ghost cm-btn-sm" @click="copyCheckinCode">复制签到码</text>
          <text
            v-if="activeAttendee.status === 'registered'"
            class="cm-pill-accent"
            @click="submitCheckin(activeAttendee.checkin_code)"
          >
            本机演示核销
          </text>
        </view>
      </view>

      <view v-if="isStamped" class="cm-stamp" :class="isStampAnimating ? 'cm-stamp-slam' : ''">
        已核销
      </view>
    </view>

    <view v-else class="cm-card text-center text-xs" style="color: var(--cm-muted)">
      暂无参会证记录，请先在「首页」完成演示报名或下拉同步。
    </view>

    <view v-if="publicAttendees.length" class="cm-card mt-3">
      <view class="flex items-center justify-between">
        <text class="text-xs font-bold">切换查看演示参会人（已脱敏，不含联系方式）</text>
        <picker
          mode="selector"
          :range="pickerLabels"
          :value="activePickerIndex"
          @change="handlePickerChange"
        >
          <text class="cm-pill-accent">列表选择 ▾</text>
        </picker>
      </view>
      <view class="mt-2 flex flex-wrap gap-2">
        <text
          v-for="item in publicAttendees.slice(0, 6)"
          :key="item.id"
          class="cm-chip cm-num"
          :class="item.checkin_code === activeCheckinCode ? 'cm-chip-active' : ''"
          @click="selectAttendee(item.checkin_code)"
        >
          {{ item.name }} · {{ item.checkin_code }}
        </text>
      </view>
    </view>

    <view class="cm-card mt-3">
      <view class="flex items-center justify-between gap-2">
        <view class="text-sm font-bold">现场扫码与快捷核销</view>
        <text
          class="cm-chip"
          :class="continuousScan ? 'cm-chip-active' : ''"
          @click="continuousScan = !continuousScan"
        >
          {{ continuousScan ? '连续扫码：开' : '连续扫码' }}
        </text>
      </view>
      <view class="mt-1 text-xs" style="color: var(--cm-muted)">
        工作人员可直扫参会者二维码一秒核销；也可输入签到码，重复提交不会重算人数。
      </view>
      <button
        class="cm-btn-primary mt-3 w-full"
        data-testid="mp-scan-checkin-btn"
        :disabled="busy || scanBusy"
        @click="handleScanCheckin"
      >
        {{ scanBusy ? '正在唤起相机…' : '扫一扫核销（工作人员）' }}
      </button>
      <input
        v-model="codeInput"
        class="cm-input cm-num mt-3"
        placeholder="输入签到码或二维码载荷"
        :disabled="busy"
      />
      <button class="cm-btn-ghost mt-2 w-full" :disabled="busy || inputCancelled" @click="submitCheckin()">
        {{ busy ? '核销中…' : '按签到码立即核销' }}
      </button>

      <view
        v-if="resultFeedback"
        class="mt-3"
        :class="resultFeedback.ok ? 'cm-banner-ok' : 'cm-banner-warn'"
      >
        <view v-if="resultFeedback.status" class="font-semibold">
          当前状态：{{ resultFeedback.status }}
        </view>
        <view class="mt-0.5">{{ resultFeedback.msg }}</view>
      </view>
    </view>
  </view>
</template>

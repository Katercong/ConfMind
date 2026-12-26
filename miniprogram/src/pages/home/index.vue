<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { onPullDownRefresh, onShow } from '@dcloudio/uni-app'
import { useConferenceStore } from '../../composables/useConferenceStore'
import { useTheme } from '../../composables/useTheme'
import type { ApiErrorInfo } from '../../services/api'
import { validateRegistrationForm } from '../../utils/logic'

const ROLE_OPTIONS = ['参会嘉宾', '在校师生', '特邀讲者', '会务志愿者'] as const

const { themeClass, toggleLabel, toggleTheme, initTheme } = useTheme()
const {
  conferences,
  activeConferenceCode,
  overview,
  loading,
  errorMsg,
  lastSyncedAt,
  loadConferences,
  loadOverview,
  switchConference,
  registerAttendee,
} = useConferenceStore()

const regForm = reactive({
  name: '',
  organization: '',
  role: '参会嘉宾',
  contact: '',
})
const submitting = ref(false)
const regFeedback = ref<{ ok: boolean; msg: string; code?: string } | null>(null)
watch(activeConferenceCode, () => { regFeedback.value = null })

const conferencePickerLabels = computed(() =>
  conferences.value.map((item) => `${item.code} · ${item.title.slice(0, 12)}`)
)
const activeConfIndex = computed(() => {
  const idx = conferences.value.findIndex((item) => item.code === activeConferenceCode.value)
  return idx >= 0 ? idx : 0
})

const stats = computed(() => overview.value?.conference.stats || null)
const checkinRateText = computed(() =>
  stats.value ? `${Number(stats.value.checkin_rate || 0).toFixed(1)}%` : '--'
)

async function refreshAll() {
  await Promise.all([loadConferences(), loadOverview()])
}

function handleConferencePick(e: { detail?: { value?: string | number } }) {
  const idx = Number(e.detail?.value ?? 0)
  const target = conferences.value[idx]
  if (target) {
    void switchConference(target.code)
  }
}

function goToCheckinPass() {
  uni.switchTab({ url: '/pages/checkin/index' })
}

async function handleRegister() {
  if (submitting.value) return
  regFeedback.value = null
  const check = validateRegistrationForm(regForm)
  if (!check.ok || !check.payload) {
    regFeedback.value = { ok: false, msg: check.error }
    return
  }

  submitting.value = true
  const originCode = activeConferenceCode.value
  try {
    const created = await registerAttendee(check.payload)
    if (originCode !== activeConferenceCode.value) return
    regFeedback.value = {
      ok: true,
      msg: `报名成功！已为您生成电子参会证签到码 ${created.checkin_code}`,
      code: created.checkin_code,
    }
    regForm.name = ''
    regForm.organization = ''
    regForm.contact = ''
    uni.showToast({ title: '报名成功', icon: 'success' })
  } catch (err) {
    if (originCode !== activeConferenceCode.value) return
    const info = err as ApiErrorInfo
    regFeedback.value = {
      ok: false,
      msg: info?.isConflict
        ? info.message || '该联系方式已报名，请勿重复提交'
        : info?.message || '报名失败，请稍后重试',
    }
  } finally {
    submitting.value = false
  }
}

onShow(() => {
  initTheme()
  void refreshAll()
})

onPullDownRefresh(async () => {
  await refreshAll()
  uni.stopPullDownRefresh()
})
</script>

<template>
  <view class="cm-page" :class="themeClass">
    <view class="cm-topbar">
      <view class="cm-topbar-left">
        <picker
          v-if="conferences.length > 1"
          mode="selector"
          :range="conferencePickerLabels"
          :value="activeConfIndex"
          @change="handleConferencePick"
        >
          <text class="cm-pill-accent">PTU · {{ activeConferenceCode }} ▾</text>
        </picker>
        <text v-else class="cm-pill-accent">PTU · {{ activeConferenceCode }}</text>
        <text class="cm-pill-celadon">虚构模拟数据</text>
      </view>
      <view class="cm-btn-ghost" @click="toggleTheme">{{ toggleLabel }}</view>
    </view>

    <view class="cm-hero">
      <view class="flex items-start justify-between gap-3">
        <view class="min-w-0 flex-1">
          <view class="text-base font-bold leading-snug">
            {{ overview?.conference.title || '2026 PTU 人工智能与软件工程学术研讨会' }}
          </view>
          <view v-if="overview?.conference.subtitle" class="mt-1 text-xs opacity-90">
            {{ overview.conference.subtitle }}
          </view>
          <view class="mt-2 text-xs opacity-90">
            {{ overview?.conference.venue || 'PTU 紫霄学术报告厅' }}
          </view>
          <view v-if="overview" class="cm-num mt-0.5 text-xs opacity-90">
            {{ overview.conference.start_date }} 至 {{ overview.conference.end_date }}
          </view>
        </view>
        <image class="cm-mascot" src="/static/zixiao-mascot.jpg" mode="aspectFill" />
      </view>

      <view class="cm-hero-stats">
        <view class="cm-hero-stat">
          <view class="text-xs opacity-85">报名 / 已签到</view>
          <view class="cm-num mt-0.5 text-base font-bold">
            {{ stats ? `${stats.registration_count} / ${stats.checked_in_count}` : '--' }}
          </view>
        </view>
        <view class="cm-hero-stat">
          <view class="text-xs opacity-85">签到率 · 议程 / 资料</view>
          <view class="cm-num mt-0.5 text-base font-bold">
            {{ stats ? `${checkinRateText} · ${stats.session_count}/${stats.material_count}` : '--' }}
          </view>
        </view>
      </view>

      <view class="mt-3 flex items-center justify-between text-xs opacity-90">
        <text>{{ lastSyncedAt ? `已同步 ${lastSyncedAt}` : '点击刷新同步最新会务数据' }}</text>
        <text class="font-semibold underline" @click="refreshAll">
          {{ loading ? '同步中…' : '刷新概览' }}
        </text>
      </view>
    </view>

    <view v-if="errorMsg" class="cm-banner-warn mt-3">
      {{ errorMsg }}
    </view>

    <view class="cm-card mt-3">
      <view class="flex items-center justify-between">
        <text class="text-sm font-bold">实时会议公告</text>
        <text class="cm-num text-xs" style="color: var(--cm-muted)">
          共 {{ overview?.announcements?.length || 0 }} 条
        </text>
      </view>
      <view
        v-for="item in (overview?.announcements || []).slice(0, 3)"
        :key="item.id"
        class="cm-card-soft mt-2"
      >
        <view class="flex items-center justify-between gap-2">
          <text class="text-xs font-semibold">{{ item.title }}</text>
          <text :class="item.level === 'important' ? 'cm-pill-accent' : 'cm-pill-muted'">
            {{ item.level === 'important' ? '重要' : '通知' }}
          </text>
        </view>
        <view class="mt-1 text-xs leading-relaxed" style="color: var(--cm-ink-2)">
          {{ item.body }}
        </view>
      </view>
      <view
        v-if="!overview?.announcements?.length"
        class="mt-2 text-xs"
        style="color: var(--cm-muted)"
      >
        连接后端后自动展示会议公告与签到须知。
      </view>
    </view>

    <view class="cm-card mt-3">
      <view class="flex items-center justify-between">
        <text class="text-sm font-bold">在线报名（与 Web 端实时联动）</text>
        <text class="cm-pill-muted">防重校验</text>
      </view>
      <view class="mt-1 text-xs" style="color: var(--cm-muted)">
        请使用虚构信息进行演示报名；相同联系方式重复提交将自动拦截（HTTP 409）。
      </view>

      <view class="mt-3 flex flex-col gap-2">
        <input
          v-model="regForm.name"
          class="cm-input"
          placeholder="姓名（如：林晓晨）"
          :disabled="submitting"
        />
        <input
          v-model="regForm.organization"
          class="cm-input"
          placeholder="院系 / 单位（如：PTU 计算机学院）"
          :disabled="submitting"
        />
        <view class="flex flex-wrap gap-2 py-1">
          <text
            v-for="role in ROLE_OPTIONS"
            :key="role"
            class="cm-chip"
            :class="regForm.role === role ? 'cm-chip-active' : ''"
            @click="regForm.role = role"
          >
            {{ role }}
          </text>
        </view>
        <input
          v-model="regForm.contact"
          class="cm-input"
          placeholder="虚构联系方式/邮箱（如：demo@ptu-demo.example）"
          :disabled="submitting"
        />
        <button class="cm-btn-primary mt-1 w-full" :disabled="submitting" @click="handleRegister">
          {{ submitting ? '正在提交报名…' : '提交报名并生成电子参会证' }}
        </button>
      </view>

      <view
        v-if="regFeedback"
        class="mt-3"
        :class="regFeedback.ok ? 'cm-banner-ok' : 'cm-banner-warn'"
      >
        <view>{{ regFeedback.msg }}</view>
        <view v-if="regFeedback.ok && regFeedback.code" class="mt-2">
          <text class="cm-pill-celadon font-semibold" @click="goToCheckinPass">
            前往查看电子参会证（{{ regFeedback.code }}）→
          </text>
        </view>
      </view>
    </view>
  </view>
</template>

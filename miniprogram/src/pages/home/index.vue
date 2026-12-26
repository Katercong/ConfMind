<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { DEFAULT_CONFERENCE_CODE, getApiBaseUrl } from '../../config/env'

interface OverviewData {
  conference: {
    code: string
    title: string
    venue: string
    start_date: string
    end_date: string
    is_demo: boolean
    stats: {
      registration_count: number
      checked_in_count: number
      session_count: number
      material_count: number
      checkin_rate: number
    }
  }
  announcements: Array<{ id: number; title: string; body: string; level: string }>
}

const overview = ref<OverviewData | null>(null)
const errorMsg = ref('')

function loadOverview() {
  errorMsg.value = ''
  uni.request({
    url: `${getApiBaseUrl()}/api/v1/conferences/${DEFAULT_CONFERENCE_CODE}/overview`,
    method: 'GET',
    success: (res) => {
      if (res.statusCode === 200) {
        overview.value = res.data as OverviewData
      } else {
        errorMsg.value = `服务响应异常（${res.statusCode}）`
      }
    },
    fail: () => {
      errorMsg.value = '暂未连接到本地会务后端（127.0.0.1:8000）'
    },
  })
}

onMounted(() => {
  loadOverview()
})
</script>

<template>
  <view class="cm-page">
    <view class="cm-card">
      <view class="flex items-center justify-between">
        <text class="cm-pill-accent">PTU · {{ DEFAULT_CONFERENCE_CODE }}</text>
        <text class="cm-pill-celadon">模拟演示数据</text>
      </view>
      <view class="mt-3 text-lg font-bold">
        {{ overview?.conference.title || '2026 PTU 人工智能与软件工程学术研讨会' }}
      </view>
      <view class="mt-1 text-xs" style="color: var(--cm-muted)">
        {{ overview?.conference.venue || 'PTU 紫霄学术报告厅' }}
      </view>
      <view v-if="overview" class="mt-1 text-xs" style="color: var(--cm-muted)">
        {{ overview.conference.start_date }} 至 {{ overview.conference.end_date }}
      </view>

      <view class="mt-4 grid grid-cols-2 gap-2">
        <view class="cm-card-soft">
          <view class="text-xs" style="color: var(--cm-muted)">报名 / 已签到</view>
          <view class="mt-1 text-base font-bold">
            {{ overview ? `${overview.conference.stats.registration_count} / ${overview.conference.stats.checked_in_count}` : '--' }}
          </view>
        </view>
        <view class="cm-card-soft">
          <view class="text-xs" style="color: var(--cm-muted)">议程 / 资料</view>
          <view class="mt-1 text-base font-bold">
            {{ overview ? `${overview.conference.stats.session_count} 场 / ${overview.conference.stats.material_count} 份` : '--' }}
          </view>
        </view>
      </view>

      <button class="cm-btn-primary mt-4 w-full" @click="loadOverview">
        刷新会议概览
      </button>
      <view v-if="errorMsg" class="mt-2 text-xs" style="color: var(--cm-warn)">
        {{ errorMsg }}
      </view>
    </view>

    <view class="cm-card mt-3">
      <view class="text-sm font-semibold">最新会议公告</view>
      <view
        v-for="item in overview?.announcements || []"
        :key="item.id"
        class="cm-card-soft mt-2"
      >
        <view class="text-xs font-semibold">{{ item.title }}</view>
        <view class="mt-1 text-xs" style="color: var(--cm-ink-2)">{{ item.body }}</view>
      </view>
      <view v-if="!overview?.announcements?.length" class="mt-2 text-xs" style="color: var(--cm-muted)">
        连接后端后自动展示会议公告与签到须知。
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { DEFAULT_CONFERENCE_CODE, getApiBaseUrl } from '../../config/env'
import { filterSessionsByTrack } from '../../utils/logic'

interface SessionItem {
  id: number
  title: string
  speaker: string
  track: string
  room: string
  start_time: string
  end_time: string
}

const sessions = ref<SessionItem[]>([])
const activeTrack = ref('全部')

const tracks = computed(() => {
  const unique = Array.from(new Set(sessions.value.map((s) => s.track)))
  return ['全部', ...unique]
})

const filtered = computed(() => filterSessionsByTrack(sessions.value, activeTrack.value))

function loadSessions() {
  uni.request({
    url: `${getApiBaseUrl()}/api/v1/conferences/${DEFAULT_CONFERENCE_CODE}/overview`,
    method: 'GET',
    success: (res) => {
      if (res.statusCode === 200) {
        sessions.value = ((res.data as { sessions?: SessionItem[] }).sessions) || []
      }
    },
  })
}

onMounted(() => {
  loadSessions()
})
</script>

<template>
  <view class="cm-page">
    <view class="cm-card">
      <view class="text-base font-bold">大会议程</view>
      <view class="mt-2 flex flex-wrap gap-2">
        <text
          v-for="track in tracks"
          :key="track"
          :class="activeTrack === track ? 'cm-pill-accent' : 'cm-pill-celadon'"
          @click="activeTrack = track"
        >
          {{ track }}
        </text>
      </view>
    </view>

    <view v-for="item in filtered" :key="item.id" class="cm-card mt-3">
      <view class="flex items-center justify-between">
        <text class="cm-pill-accent">{{ item.track }}</text>
        <text class="text-xs" style="color: var(--cm-muted)">
          {{ item.start_time.slice(11) }}–{{ item.end_time.slice(11) }}
        </text>
      </view>
      <view class="mt-2 text-sm font-semibold">{{ item.title }}</view>
      <view class="mt-1 text-xs" style="color: var(--cm-ink-2)">
        {{ item.speaker }} · {{ item.room }}
      </view>
    </view>

    <view v-if="!filtered.length" class="cm-card mt-3 text-xs" style="color: var(--cm-muted)">
      暂无匹配议程，请确认后端已启动。
    </view>
  </view>
</template>

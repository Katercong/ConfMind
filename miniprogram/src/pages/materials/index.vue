<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { DEFAULT_CONFERENCE_CODE, getApiBaseUrl } from '../../config/env'

interface MaterialItem {
  id: number
  title: string
  category: string
  file_size: string
  summary: string
  download_count: number
}

const materials = ref<MaterialItem[]>([])
const question = ref('会议手册和签到地点在哪里？')
const answer = ref('')
const busy = ref(false)

function loadMaterials() {
  uni.request({
    url: `${getApiBaseUrl()}/api/v1/conferences/${DEFAULT_CONFERENCE_CODE}/materials`,
    method: 'GET',
    success: (res) => {
      if (res.statusCode === 200) {
        materials.value = (res.data as MaterialItem[]) || []
      }
    },
  })
}

function askAi() {
  const q = question.value.trim()
  if (!q || busy.value) return
  busy.value = true
  uni.request({
    url: `${getApiBaseUrl()}/api/v1/conferences/${DEFAULT_CONFERENCE_CODE}/ai/ask`,
    method: 'POST',
    header: { 'Content-Type': 'application/json' },
    data: { question: q },
    success: (res) => {
      if (res.statusCode === 200) {
        answer.value = (res.data as { answer: string }).answer
      } else {
        answer.value = `问答失败（${res.statusCode}）`
      }
    },
    fail: () => {
      answer.value = '暂未连接后端服务，请启动 confmind.cli 后重试。'
    },
    complete: () => {
      busy.value = false
    },
  })
}

onMounted(() => {
  loadMaterials()
})
</script>

<template>
  <view class="cm-page">
    <view class="cm-card">
      <view class="text-base font-bold">AI 会务问答（离线有据）</view>
      <input
        v-model="question"
        class="cm-input mt-3"
        placeholder="问议程、签到或会议资料…"
      />
      <button class="cm-btn-primary mt-3 w-full" :disabled="busy" @click="askAi">
        {{ busy ? '查询中…' : '向会务助手提问' }}
      </button>
      <view v-if="answer" class="cm-card-soft mt-3 text-xs whitespace-pre-line">
        {{ answer }}
      </view>
    </view>

    <view class="cm-card mt-3">
      <view class="text-sm font-semibold">会议资料列表</view>
      <view v-for="item in materials" :key="item.id" class="cm-card-soft mt-2">
        <view class="flex items-center justify-between">
          <text class="cm-pill-accent">{{ item.category }}</text>
          <text class="text-xs" style="color: var(--cm-muted)">
            {{ item.file_size }} · {{ item.download_count }} 次查阅
          </text>
        </view>
        <view class="mt-1 text-xs font-semibold">{{ item.title }}</view>
        <view class="mt-1 text-xs" style="color: var(--cm-ink-2)">{{ item.summary }}</view>
      </view>
      <view v-if="!materials.length" class="mt-2 text-xs" style="color: var(--cm-muted)">
        连接后端后自动展示可获取的会议资料。
      </view>
    </view>
  </view>
</template>

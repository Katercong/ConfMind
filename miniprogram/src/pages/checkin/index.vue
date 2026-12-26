<script setup lang="ts">
import { ref } from 'vue'
import { DEFAULT_CONFERENCE_CODE, getApiBaseUrl } from '../../config/env'
import { formatAttendeeStatus, normalizeCheckinCode } from '../../utils/logic'

const codeInput = ref('CF-100002')
const busy = ref(false)
const resultText = ref('')
const resultStatus = ref('')

function submitCheckin() {
  const normalized = normalizeCheckinCode(codeInput.value)
  if (!normalized || busy.value) return
  busy.value = true
  resultText.value = ''
  resultStatus.value = ''

  uni.request({
    url: `${getApiBaseUrl()}/api/v1/conferences/${DEFAULT_CONFERENCE_CODE}/checkins`,
    method: 'POST',
    header: { 'Content-Type': 'application/json' },
    data: {
      checkin_code: normalized,
      method: 'code',
      operator: '小程序随身签到端',
    },
    success: (res) => {
      if (res.statusCode === 200) {
        const data = res.data as {
          message: string
          registration: { status: string }
        }
        resultText.value = data.message
        resultStatus.value = formatAttendeeStatus(data.registration.status)
      } else {
        const data = res.data as { detail?: string }
        resultText.value = data.detail || `签到失败（${res.statusCode}）`
      }
    },
    fail: () => {
      resultText.value = '网络异常，请确认本地后端服务已启动。'
    },
    complete: () => {
      busy.value = false
    },
  })
}
</script>

<template>
  <view class="cm-page">
    <view class="cm-card">
      <view class="text-base font-bold">电子签到与核销</view>
      <view class="mt-1 text-xs" style="color: var(--cm-muted)">
        演示待签码：CF-100002 / CF-100003（支持重复核销防误计数）
      </view>
      <input
        v-model="codeInput"
        class="cm-input mt-3"
        placeholder="请输入签到码（如 CF-100002）"
      />
      <button class="cm-btn-primary mt-3 w-full" :disabled="busy" @click="submitCheckin">
        {{ busy ? '核销中…' : '立即签到核销' }}
      </button>

      <view v-if="resultText" class="cm-card-soft mt-3">
        <view v-if="resultStatus" class="cm-pill-celadon inline-block">
          当前状态：{{ resultStatus }}
        </view>
        <view class="mt-2 text-xs">{{ resultText }}</view>
      </view>
    </view>
  </view>
</template>

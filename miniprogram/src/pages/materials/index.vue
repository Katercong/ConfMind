<script setup lang="ts">
import { computed, ref } from 'vue'
import { onPullDownRefresh, onShow } from '@dcloudio/uni-app'
import { useConferenceStore } from '../../composables/useConferenceStore'
import { useTheme } from '../../composables/useTheme'
import { askAi, type ApiErrorInfo } from '../../services/api'
import type { AiAskResponse, MaterialItem } from '../../types'
import {
  formatAiModeLabel,
  formatMaterialCategory,
  isSafeMaterialUrl,
} from '../../utils/logic'

const QUICK_QUESTIONS = [
  '签到地点与流程是什么？',
  '主会场有哪些报告？',
  '有哪些会议资料可以查阅？',
] as const

const { themeClass, toggleLabel, toggleTheme, initTheme } = useTheme()
const {
  activeConferenceCode,
  overview,
  errorMsg,
  loadOverview,
  downloadMaterial,
} = useConferenceStore()

const activeCategory = ref('全部')
const question = ref(QUICK_QUESTIONS[0])
const aiBusy = ref(false)
const aiError = ref('')
const aiResult = ref<AiAskResponse | null>(null)
const downloadingIds = ref(new Set<number>())

const materials = computed(() => overview.value?.materials || [])
const categories = computed(() => {
  const unique = Array.from(new Set(materials.value.map((m) => m.category).filter(Boolean)))
  return ['全部', ...unique]
})

const filteredMaterials = computed(() => {
  if (activeCategory.value === '全部') return materials.value
  return materials.value.filter((item) => item.category === activeCategory.value)
})

async function submitQuestion(preset?: string) {
  const q = String(preset ?? question.value).trim()
  if (!q || aiBusy.value) return
  question.value = q
  aiBusy.value = true
  aiError.value = ''

  try {
    aiResult.value = await askAi(activeConferenceCode.value, q)
  } catch (err) {
    const info = err as ApiErrorInfo
    aiError.value = info?.message || '问答请求失败，请确认后端已启动'
  } finally {
    aiBusy.value = false
  }
}

async function handleMaterialOpen(item: MaterialItem) {
  if (downloadingIds.value.has(item.id)) return
  if (!isSafeMaterialUrl(item.file_url)) {
    uni.showToast({ title: '资料链接格式不受信任', icon: 'none' })
    return
  }

  downloadingIds.value.add(item.id)
  try {
    const updated = await downloadMaterial(item.id)
    const targetUrl = updated.file_url || item.file_url
    if (!isSafeMaterialUrl(targetUrl)) {
      uni.showToast({ title: '资料链接格式不受信任', icon: 'none' })
      return
    }
    uni.setClipboardData({
      data: targetUrl,
      success: () => {
        uni.showToast({ title: '已计次并复制链接', icon: 'success' })
      },
      fail: () => {
        uni.showToast({ title: '查阅次数已更新', icon: 'success' })
      },
    })
  } catch (err) {
    const info = err as ApiErrorInfo
    uni.showToast({ title: info?.message || '记录查阅失败', icon: 'none' })
  } finally {
    downloadingIds.value.delete(item.id)
  }
}

onShow(() => {
  initTheme()
  void loadOverview()
})

onPullDownRefresh(async () => {
  await loadOverview()
  uni.stopPullDownRefresh()
})
</script>

<template>
  <view class="cm-page" :class="themeClass">
    <view class="cm-topbar">
      <view class="cm-topbar-left">
        <text class="cm-pill-accent">资料与问答 · {{ activeConferenceCode }}</text>
        <text class="cm-pill-muted">隐私已过滤</text>
      </view>
      <view class="cm-btn-ghost" @click="toggleTheme">{{ toggleLabel }}</view>
    </view>

    <view v-if="errorMsg" class="cm-banner-warn mb-3">
      {{ errorMsg }}
    </view>

    <view class="cm-card">
      <view class="flex items-center justify-between gap-2">
        <view class="flex items-center gap-2">
          <image
            src="/static/zixiao-mascot.jpg"
            mode="aspectFill"
            style="width: 32px; height: 32px; border-radius: 10px"
          />
          <view>
            <view class="text-sm font-bold">AI 会务问答</view>
            <view class="text-xs" style="color: var(--cm-muted)">
              基于当前会议实时数据回答，不泄露个人联系方式
            </view>
          </view>
        </view>
        <text class="cm-pill-celadon">
          {{ aiResult ? formatAiModeLabel(aiResult.mode) : '离线有据' }}
        </text>
      </view>

      <view class="mt-3 flex flex-wrap gap-2">
        <text
          v-for="preset in QUICK_QUESTIONS"
          :key="preset"
          class="cm-chip"
          @click="submitQuestion(preset)"
        >
          {{ preset }}
        </text>
      </view>

      <input
        v-model="question"
        class="cm-input mt-3"
        placeholder="问议程、签到、会场或会议资料…"
        :disabled="aiBusy"
      />
      <button class="cm-btn-primary mt-2 w-full" :disabled="aiBusy" @click="submitQuestion()">
        {{ aiBusy ? '检索会务数据中…' : '向会务助手提问' }}
      </button>

      <view v-if="aiError" class="cm-banner-warn mt-3">
        {{ aiError }}
      </view>

      <view v-if="aiResult" class="cm-card-soft mt-3">
        <view v-if="aiResult.fallback_reason" class="mb-2 text-xs" style="color: var(--cm-warn)">
          已自动回退至离线有据模式：{{ aiResult.fallback_reason }}
        </view>
        <view class="whitespace-pre-line text-xs leading-relaxed">
          {{ aiResult.answer }}
        </view>

        <view v-if="aiResult.source_cards?.length" class="mt-3">
          <view class="text-xs font-semibold" style="color: var(--cm-muted)">
            参考依据（{{ aiResult.source_cards.length }}）
          </view>
          <view
            v-for="(card, idx) in aiResult.source_cards"
            :key="idx"
            class="cm-source-card"
          >
            <view class="text-xs font-semibold">{{ card.title }}</view>
            <view v-if="card.detail" class="mt-0.5 text-xs" style="color: var(--cm-muted)">
              {{ card.detail }}
            </view>
          </view>
        </view>
      </view>
    </view>

    <view class="cm-card mt-3">
      <view class="flex items-center justify-between">
        <text class="text-sm font-bold">会议资料列表</text>
        <text class="cm-num text-xs" style="color: var(--cm-muted)">
          共 {{ materials.length }} 份
        </text>
      </view>

      <view class="mt-2 flex flex-wrap gap-2">
        <text
          v-for="cat in categories"
          :key="cat"
          class="cm-chip"
          :class="activeCategory === cat ? 'cm-chip-active' : ''"
          @click="activeCategory = cat"
        >
          {{ cat === '全部' ? '全部' : formatMaterialCategory(cat) }}
        </text>
      </view>

      <view v-for="item in filteredMaterials" :key="item.id" class="cm-card-soft mt-2">
        <view class="flex items-center justify-between gap-2">
          <text class="cm-pill-accent">{{ formatMaterialCategory(item.category) }}</text>
          <text class="cm-num text-xs" style="color: var(--cm-muted)">
            {{ item.file_size || '在线资料' }} · {{ item.download_count }} 次查阅
          </text>
        </view>
        <view class="mt-1.5 text-xs font-bold">{{ item.title }}</view>
        <view v-if="item.summary" class="mt-1 text-xs leading-relaxed" style="color: var(--cm-ink-2)">
          {{ item.summary }}
        </view>
        <view class="mt-2 flex items-center justify-end">
          <text
            class="cm-btn-ghost cm-btn-sm"
            @click="handleMaterialOpen(item)"
          >
            {{ downloadingIds.has(item.id) ? '记录中…' : '查阅 / 复制链接' }}
          </text>
        </view>
      </view>

      <view
        v-if="!filteredMaterials.length"
        class="mt-3 text-center text-xs"
        style="color: var(--cm-muted)"
      >
        暂无符合条件的会议资料。
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { onPullDownRefresh, onShow } from '@dcloudio/uni-app'
import { useConferenceStore } from '../../composables/useConferenceStore'
import { useTheme } from '../../composables/useTheme'
import { filterSessions, formatShortTimeRange } from '../../utils/logic'

const { themeClass, toggleLabel, toggleTheme, initTheme } = useTheme()
const {
  activeConferenceCode,
  overview,
  loading,
  errorMsg,
  activeBookmarkIds,
  bookmarkedConflicts,
  loadOverview,
  toggleBookmark,
} = useConferenceStore()

const activeTrack = ref('全部')
const searchQuery = ref('')
const viewMode = ref<'all' | 'saved'>('all')
const expandedId = ref<number | null>(null)

const sessions = computed(() => overview.value?.sessions || [])
const tracks = computed(() => {
  const unique = Array.from(new Set(sessions.value.map((s) => s.track).filter(Boolean)))
  return ['全部', ...unique]
})

const filtered = computed(() =>
  filterSessions(sessions.value, {
    track: activeTrack.value,
    query: searchQuery.value,
    onlyBookmarked: viewMode.value === 'saved',
    bookmarkIds: activeBookmarkIds.value,
  })
)

const bookmarkSet = computed(() => new Set(activeBookmarkIds.value))

function resetFilters() {
  activeTrack.value = '全部'
  searchQuery.value = ''
  viewMode.value = 'all'
}

function toggleExpand(id: number) {
  expandedId.value = expandedId.value === id ? null : id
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
        <text class="cm-pill-accent">议程 · {{ activeConferenceCode }}</text>
        <text class="cm-pill-muted">收藏 {{ activeBookmarkIds.length }} 场</text>
      </view>
      <view class="cm-btn-ghost" @click="toggleTheme">{{ toggleLabel }}</view>
    </view>

    <view class="cm-card">
      <view class="cm-seg">
        <view
          class="cm-seg-item"
          :class="viewMode === 'all' ? 'cm-seg-item-active' : ''"
          @click="viewMode = 'all'"
        >
          全部议程（{{ sessions.length }}）
        </view>
        <view
          class="cm-seg-item"
          :class="viewMode === 'saved' ? 'cm-seg-item-active' : ''"
          @click="viewMode = 'saved'"
        >
          我的收藏（{{ activeBookmarkIds.length }}）
        </view>
      </view>

      <input
        v-model="searchQuery"
        class="cm-input mt-3"
        placeholder="搜索题目、讲者、单位或会场…"
      />

      <view class="mt-3 flex flex-wrap gap-2">
        <text
          v-for="track in tracks"
          :key="track"
          class="cm-chip"
          :class="activeTrack === track ? 'cm-chip-active' : ''"
          @click="activeTrack = track"
        >
          {{ track }}
        </text>
      </view>
    </view>

    <view v-if="bookmarkedConflicts.length" class="cm-banner-warn mt-3">
      <view class="font-bold">时间冲突提醒（已收藏议程存在重叠）</view>
      <view v-for="(conflict, idx) in bookmarkedConflicts" :key="idx" class="mt-1">
        • {{ conflict.message }}
      </view>
    </view>

    <view v-if="errorMsg" class="cm-banner-warn mt-3">
      {{ errorMsg }}
    </view>

    <view v-for="item in filtered" :key="item.id" class="cm-card mt-3">
      <view class="flex items-center justify-between gap-2">
        <view class="flex items-center gap-2">
          <text class="cm-pill-accent">{{ item.track }}</text>
          <text class="cm-num text-xs" style="color: var(--cm-muted)">
            {{ formatShortTimeRange(item.start_time, item.end_time) }}
          </text>
        </view>
        <view
          class="cm-chip"
          :class="bookmarkSet.has(item.id) ? 'cm-chip-active' : ''"
          @click="toggleBookmark(item.id)"
        >
          {{ bookmarkSet.has(item.id) ? '已收藏' : '收藏' }}
        </view>
      </view>

      <view class="mt-2 text-sm font-bold leading-snug" @click="toggleExpand(item.id)">
        {{ item.title }}
      </view>
      <view class="mt-1 text-xs" style="color: var(--cm-ink-2)">
        {{ item.speaker }}<text v-if="item.affiliation"> · {{ item.affiliation }}</text>
      </view>
      <view class="mt-1 flex items-center justify-between text-xs" style="color: var(--cm-muted)">
        <text>会场：{{ item.room }}</text>
        <text v-if="item.abstract" @click="toggleExpand(item.id)">
          {{ expandedId === item.id ? '收起摘要 ▲' : '查看摘要 ▼' }}
        </text>
      </view>
      <view
        v-if="item.abstract && expandedId === item.id"
        class="cm-card-soft mt-2 text-xs leading-relaxed"
        style="color: var(--cm-ink-2)"
      >
        {{ item.abstract }}
      </view>
    </view>

    <view v-if="!filtered.length" class="cm-card mt-3 text-center">
      <view class="text-xs" style="color: var(--cm-muted)">
        {{ loading ? '正在加载议程…' : viewMode === 'saved' ? '尚未收藏符合条件的议程' : '暂无匹配议程' }}
      </view>
      <view v-if="!loading && (searchQuery || activeTrack !== '全部' || viewMode === 'saved')" class="mt-2">
        <text class="cm-pill-accent" @click="resetFilters">重置筛选</text>
      </view>
    </view>
  </view>
</template>

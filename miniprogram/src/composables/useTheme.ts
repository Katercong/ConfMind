import { computed, ref } from 'vue'
import { THEME_STORAGE_KEY } from '../config/env'
import type { MpTheme } from '../types'

const themeRef = ref<MpTheme>('scholar')
let initialized = false

const TAB_BAR_ITEMS = [
  {
    index: 0,
    light: { iconPath: 'static/tabbar/today.png', selectedIconPath: 'static/tabbar/today-active.png' },
    dark: { iconPath: 'static/tabbar/today-dark.png', selectedIconPath: 'static/tabbar/today-dark-active.png' },
  },
  {
    index: 1,
    light: { iconPath: 'static/tabbar/schedule.png', selectedIconPath: 'static/tabbar/schedule-active.png' },
    dark: { iconPath: 'static/tabbar/schedule-dark.png', selectedIconPath: 'static/tabbar/schedule-dark-active.png' },
  },
  {
    index: 2,
    light: { iconPath: 'static/tabbar/todo.png', selectedIconPath: 'static/tabbar/todo-active.png' },
    dark: { iconPath: 'static/tabbar/todo-dark.png', selectedIconPath: 'static/tabbar/todo-dark-active.png' },
  },
  {
    index: 3,
    light: { iconPath: 'static/tabbar/services.png', selectedIconPath: 'static/tabbar/services-active.png' },
    dark: { iconPath: 'static/tabbar/services-dark.png', selectedIconPath: 'static/tabbar/services-dark-active.png' },
  },
] as const

function resolveTabBarIconPath(relativePath: string): string {
  // #ifdef H5
  return relativePath.startsWith('/') ? relativePath : `/${relativePath}`
  // #endif
  // #ifndef H5
  return relativePath.replace(/^\/+/, '')
  // #endif
}

function syncNativeChrome(next: MpTheme) {
  const dark = next === 'midnight'
  try {
    if (typeof uni.setNavigationBarColor === 'function') {
      uni.setNavigationBarColor({
        frontColor: dark ? '#ffffff' : '#000000',
        backgroundColor: dark ? '#121110' : '#f5f1e8',
        fail: () => {},
      })
    }
  } catch {
    // 忽略非原生端不支持的导航栏着色调用
  }

  try {
    if (typeof uni.setTabBarStyle === 'function') {
      uni.setTabBarStyle({
        color: dark ? '#9b8f7e' : '#68645c',
        selectedColor: dark ? '#dca35e' : '#a93226',
        backgroundColor: dark ? '#1e1b18' : '#fffdf8',
        borderStyle: dark ? 'white' : 'black',
        fail: () => {},
      })
    }
  } catch {
    // 忽略非原生端不支持的 tabBar 样式调用
  }

  for (const item of TAB_BAR_ITEMS) {
    try {
      if (typeof uni.setTabBarItem === 'function') {
        const icons = dark ? item.dark : item.light
        uni.setTabBarItem({
          index: item.index,
          iconPath: resolveTabBarIconPath(icons.iconPath),
          selectedIconPath: resolveTabBarIconPath(icons.selectedIconPath),
          fail: () => {},
        })
      }
    } catch {
      // 忽略单页调试时 tabBar 未挂载异常
    }
  }
}

export function initTheme() {
  if (!initialized) {
    initialized = true
    try {
      const saved = String(uni.getStorageSync(THEME_STORAGE_KEY) || '').trim()
      if (saved === 'midnight' || saved === 'scholar') {
        themeRef.value = saved
      }
    } catch {
      // 忽略存储读取失败
    }
  }
  syncNativeChrome(themeRef.value)
}

export function setTheme(next: MpTheme) {
  themeRef.value = next
  try {
    uni.setStorageSync(THEME_STORAGE_KEY, next)
  } catch {
    // 忽略存储写入失败
  }
  syncNativeChrome(next)
}

export function toggleTheme() {
  setTheme(themeRef.value === 'scholar' ? 'midnight' : 'scholar')
}

export function useTheme() {
  const themeClass = computed(() =>
    themeRef.value === 'midnight' ? 'theme-midnight' : 'theme-scholar'
  )
  const isDark = computed(() => themeRef.value === 'midnight')
  const toggleLabel = computed(() => (themeRef.value === 'midnight' ? '宣纸' : '夜灯'))

  return {
    theme: themeRef,
    themeClass,
    isDark,
    toggleLabel,
    initTheme,
    setTheme,
    toggleTheme,
  }
}

<script setup lang="ts">
import { onLaunch, onShow } from '@dcloudio/uni-app'
import { initTheme } from './composables/useTheme'

onLaunch(() => {
  initTheme()
})

onShow(() => {
  initTheme()
})
</script>

<style>
page {
  background-color: var(--cm-canvas);
  color: var(--cm-ink);
  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB',
    'Microsoft YaHei', sans-serif;
  font-size: 14px;
}
</style>

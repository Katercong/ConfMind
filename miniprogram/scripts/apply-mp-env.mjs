import fs from 'node:fs'
import path from 'node:path'

const appId = String(process.env.VITE_WECHAT_APPID || '').trim()
const configPath = path.resolve(process.cwd(), 'dist/build/mp-weixin/project.config.json')

if (!appId) {
  console.log('[apply-mp-env] VITE_WECHAT_APPID not set; keeping built appid unchanged.')
  process.exit(0)
}

if (!/^(touristappid|wx[a-f0-9]{16})$/.test(appId)) {
  console.error(`[apply-mp-env] Invalid VITE_WECHAT_APPID format: ${appId}`)
  process.exit(1)
}

if (!fs.existsSync(configPath)) {
  console.error(`[apply-mp-env] Missing build output: ${configPath}`)
  process.exit(1)
}

const config = JSON.parse(fs.readFileSync(configPath, 'utf8'))
config.appid = appId
fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8')
console.log(`[apply-mp-env] Applied build-time appid to ${configPath}`)

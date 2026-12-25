export { registerLlmProxyIpc } from '../../electron/llm-proxy'
export { setProxySettings } from '../../electron/lib/proxy-settings'
export { registerAnalyticsIpc } from '../../electron/lib/analytics/ipc'
export { flushAnalytics, registerAnalyticsWindow, startAnalytics } from '../../electron/lib/analytics/service'

import axios from 'axios'

export function captureAnalyticsBatches() {
  const adapter = axios.defaults.adapter
  const events: unknown[] = []
  axios.defaults.adapter = async (config) => {
    if (config.url !== 'https://stat.yils.blog/api/batch') throw new Error('Unexpected analytics URL')
    events.push(...JSON.parse(config.data))
    return { status: 200, statusText: 'OK', headers: {}, config, data: { errors: 0 } }
  }
  return { events, restore: () => { axios.defaults.adapter = adapter } }
}

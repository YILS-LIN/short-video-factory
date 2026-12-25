import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { AnalyticsContextParams, AnalyticsTrackParams } from '../../analytics-types'
import {
  isTrustedAnalyticsSender,
  markAnalyticsActive,
  setAnalyticsContext,
  trackAnalyticsEvent,
} from './service'

export function isTrustedMainWindow(event: IpcMainInvokeEvent) {
  const frame = event.senderFrame
  return Boolean(
    frame && isTrustedAnalyticsSender(event.sender.id, frame === event.sender.mainFrame, frame.url),
  )
}

export function registerAnalyticsIpc() {
  // frameId is a renderer-assigned routing ID; it is not a main-frame flag.
  ipcMain.handle('analytics-track', (event, params: AnalyticsTrackParams) => {
    if (isTrustedMainWindow(event)) return trackAnalyticsEvent(params)
  })
  ipcMain.handle('analytics-set-context', (event, params: AnalyticsContextParams) => {
    if (isTrustedMainWindow(event)) return setAnalyticsContext(params)
  })
  ipcMain.handle('analytics-mark-active', (event, durationMs: unknown) => {
    if (isTrustedMainWindow(event)) return markAnalyticsActive(durationMs)
  })
}

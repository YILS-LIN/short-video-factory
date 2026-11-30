import { ipcRenderer, contextBridge } from 'electron'
import {
  QueryParams,
  InsertParams,
  UpdateParams,
  DeleteParams,
  BulkInsertOrUpdateParams,
} from './sqlite/types'
import { ListFilesFromFolderParams, OpenExternalParams, SelectFolderParams } from './types'
import type { AnalyticsContextParams, AnalyticsTrackParams } from './analytics-types'
import { EdgeTtsSynthesizeCommonParams, EdgeTtsSynthesizeToFileParams } from './tts/types'
import { RenderVideoParams } from './ffmpeg/types'
import type { AppLogLevel } from './logger'

// --------- 向界面渲染进程暴露某些API ---------

contextBridge.exposeInMainWorld('ipcRenderer', {
  on(...args: Parameters<typeof ipcRenderer.on>) {
    return ipcRenderer.on(...args)
  },
  once(...args: Parameters<typeof ipcRenderer.once>) {
    return ipcRenderer.once(...args)
  },
  off(...args: Parameters<typeof ipcRenderer.off>) {
    const [channel, ...omit] = args
    return ipcRenderer.off(channel, ...omit)
  },
  send(...args: Parameters<typeof ipcRenderer.send>) {
    const [channel, ...omit] = args
    return ipcRenderer.send(channel, ...omit)
  },
  invoke(...args: Parameters<typeof ipcRenderer.invoke>) {
    const [channel, ...omit] = args
    return ipcRenderer.invoke(channel, ...omit)
  },
})

contextBridge.exposeInMainWorld('i18n', {
  getLocalesPath: () => ipcRenderer.invoke('i18n-getLocalesPath'),
  getLanguage: () => ipcRenderer.invoke('i18n-getLanguage'),
  changeLanguage: (lng: string) => ipcRenderer.invoke('i18n-changeLanguage', lng),
})

contextBridge.exposeInMainWorld('electron', {
  platform: process.platform,
  isWinMaxed: () => ipcRenderer.invoke('is-win-maxed'),
  winMin: () => ipcRenderer.send('win-min'),
  winMax: () => ipcRenderer.send('win-max'),
  winClose: () => ipcRenderer.send('win-close'),
  toggleWindowMaximize: () => ipcRenderer.send('toggle-window-maximize'),
  prepareWindowDrag: () => ipcRenderer.invoke('prepare-window-drag'),
  getWindowBounds: () => ipcRenderer.invoke('get-window-bounds'),
  setWindowPosition: (x: number, y: number) => ipcRenderer.send('set-window-position', x, y),
  setZoomFactor: (factor: number) => ipcRenderer.send('set-zoom-factor', factor),
  openExternal: (params: OpenExternalParams) => ipcRenderer.invoke('open-external', params),
  selectFolder: (params: SelectFolderParams) => ipcRenderer.invoke('select-folder', params),
  selectAudioFile: (params: SelectFolderParams) => ipcRenderer.invoke('select-audio-file', params),
  validateAudioFile: (filePath: string) => ipcRenderer.invoke('validate-audio-file', filePath),
  openDirectory: (folderPath: string) => ipcRenderer.invoke('open-directory', folderPath),
  listFilesFromFolder: (params: ListFilesFromFolderParams) =>
    ipcRenderer.invoke('list-files-from-folder', params),
  llmRequest: (request: import('./llm-proxy-types').LlmProxyRequest) =>
    ipcRenderer.invoke('llm-network-start', request),
  llmRead: (id: string) => ipcRenderer.invoke('llm-network-read', id),
  llmCancel: (id: string) => ipcRenderer.invoke('llm-network-cancel', id),
  getProxySettings: () => ipcRenderer.invoke('proxy-get-settings'),
  setProxySettings: (input: import('./proxy-types').ProxySettingsInput) =>
    ipcRenderer.invoke('proxy-set-settings', input),
  testProxySettings: (input: import('./proxy-types').ProxySettingsInput) =>
    ipcRenderer.invoke('proxy-test-settings', input),
  edgeTtsGetVoiceList: () => ipcRenderer.invoke('edge-tts-get-voice-list'),
  edgeTtsSynthesizeToBase64: (params: EdgeTtsSynthesizeCommonParams) =>
    ipcRenderer.invoke('edge-tts-synthesize-to-base64', params),
  edgeTtsSynthesizeToFile: (params: EdgeTtsSynthesizeToFileParams) =>
    ipcRenderer.invoke('edge-tts-synthesize-to-file', params),
  selectCoverSource: () => ipcRenderer.invoke('cover-select-source'),
  exportCover: (input: import('./cover-types').CoverExportInput) =>
    ipcRenderer.invoke('cover-export', input),
  renderVideo: (params: RenderVideoParams) => ipcRenderer.invoke('render-video', params),
  analyticsTrack: (params: AnalyticsTrackParams) => ipcRenderer.invoke('analytics-track', params),
  analyticsSetContext: (params: AnalyticsContextParams) =>
    ipcRenderer.invoke('analytics-set-context', params),
  analyticsMarkActive: (durationMs: number) =>
    ipcRenderer.invoke('analytics-mark-active', durationMs),
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  getMetadataState: () => ipcRenderer.invoke('metadata-get-state'),
  getProviderMetadata: (waitForRefresh = false) => ipcRenderer.invoke('provider-metadata-get', waitForRefresh),
  getProviderIcon: (sha256: string) => ipcRenderer.invoke('provider-metadata-icon', sha256),
  onMetadataStateChanged: (listener: (state: import('./metadata/types').MetadataState) => void) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      state: import('./metadata/types').MetadataState,
    ) => listener(state)
    ipcRenderer.on('metadata-state-changed', handler)
    return () => ipcRenderer.off('metadata-state-changed', handler)
  },
  exportDiagnostics: () => ipcRenderer.invoke('export-diagnostics'),
  log: (level: AppLogLevel, ...args: unknown[]) => ipcRenderer.send('app-log', { level, args }),
})

contextBridge.exposeInMainWorld('sqlite', {
  query: (params: QueryParams) => ipcRenderer.invoke('sqlite-query', params),
  insert: (params: InsertParams) => ipcRenderer.invoke('sqlite-insert', params),
  update: (params: UpdateParams) => ipcRenderer.invoke('sqlite-update', params),
  delete: (params: DeleteParams) => ipcRenderer.invoke('sqlite-delete', params),
  bulkInsertOrUpdate: (params: BulkInsertOrUpdateParams) =>
    ipcRenderer.invoke('sqlite-bulk-insert-or-update', params),
})

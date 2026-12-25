const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('llmElectronHarness', {
  electronVersion: process.versions.electron,
  report: (result) => ipcRenderer.send('llm-harness-result', result),
  trackProviderPicker: () => ipcRenderer.invoke('analytics-track', { event: 'provider_picker_opened' }),
  setAnalyticsContext: () => ipcRenderer.invoke('analytics-set-context', { title: 'Test', locale: 'zh-CN' }),
  markAnalyticsActive: () => ipcRenderer.invoke('analytics-mark-active', 1000),
})

contextBridge.exposeInMainWorld('electron', {
  llmRequest: (request) => ipcRenderer.invoke('llm-network-start', request),
  llmRead: (id) => ipcRenderer.invoke('llm-network-read', id),
  llmCancel: (id) => ipcRenderer.invoke('llm-network-cancel', id),
})

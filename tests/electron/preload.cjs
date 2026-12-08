const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('llmElectronHarness', {
  electronVersion: process.versions.electron,
  report: (result) => ipcRenderer.send('llm-harness-result', result),
})

contextBridge.exposeInMainWorld('electron', {
  llmRequest: (request) => ipcRenderer.invoke('llm-network-start', request),
  llmRead: (id) => ipcRenderer.invoke('llm-network-read', id),
  llmCancel: (id) => ipcRenderer.invoke('llm-network-cancel', id),
})

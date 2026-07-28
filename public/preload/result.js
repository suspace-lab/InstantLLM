const { clipboard, ipcRenderer } = require('electron')

const requestId = new URL(window.location.href).searchParams.get('requestId') || ''

window.resultWindow = {
  onResult(callback) { ipcRenderer.on('instant-llm:result', (_event, result) => callback(result)) },
  onChunk(callback) { ipcRenderer.on('instant-llm:chunk', (_event, content) => callback(content)) },
  onThinking(callback) { ipcRenderer.on('instant-llm:thinking', (_event, content) => callback(content)) },
  onThinkingDuration(callback) { ipcRenderer.on('instant-llm:thinking-duration', (_event, milliseconds) => callback(milliseconds)) },
  onError(callback) { ipcRenderer.on('instant-llm:error', (_event, message) => callback(message)) },
  onStatus(callback) { ipcRenderer.on('instant-llm:status', (_event, status) => callback(status)) },
  onReset(callback) { ipcRenderer.on('instant-llm:reset', () => callback()) },
  onFollowUp(callback) { ipcRenderer.on('instant-llm:follow-up', (_event, content) => callback(content)) },
  copyText(text) { clipboard.writeText(String(text || '')) },
  action(type, data = {}) { window.utools?.sendToParent?.('instant-llm:result-action', { requestId, type, ...data }) }
}

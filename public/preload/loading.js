const { ipcRenderer } = require('electron')

let latestCount = 0

function renderTokenState() {
  const capsule = document.getElementById('thinking-count')
  if (!capsule) return
  if (latestCount <= 0) {
    capsule.textContent = 'Thinking'
    capsule.setAttribute('aria-label', '正在等待模型返回')
    return
  }
  capsule.textContent = latestCount + ' tokens'
  capsule.setAttribute('aria-label', '模型已生成约 ' + latestCount + ' tokens')
}

ipcRenderer.on('instant-llm:token-count', (_event, count) => {
  latestCount = Math.max(0, Math.round(Number(count) || 0))
  renderTokenState()
})

window.addEventListener('DOMContentLoaded', renderTokenState)

const { ipcRenderer } = require('electron')

let latestCount = 0
const requestedTheme = new URLSearchParams(location.search).get('theme')
const theme = requestedTheme === 'light' || requestedTheme === 'system' ? requestedTheme : 'dark'
const colorScheme = window.matchMedia('(prefers-color-scheme: light)')

function applyLoaderTheme() {
  const light = theme === 'light' || (theme === 'system' && colorScheme.matches)
  const loader = document.querySelector('math-orbit-loader')
  if (!loader) return
  loader.setAttribute('background', light ? '#fbfbfa' : '#000000')
  loader.setAttribute('foreground', light ? '#6f6d69' : '#ffffff')
}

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

window.addEventListener('DOMContentLoaded', () => {
  renderTokenState()
  applyLoaderTheme()
})

if (theme === 'system') {
  colorScheme.addEventListener?.('change', applyLoaderTheme)
}

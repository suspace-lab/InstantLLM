const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.css'), 'utf8')
const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'App.vue'), 'utf8')
const appSelect = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'AppSelect.vue'), 'utf8')

function tokenBlock(selector) {
  const match = css.match(selector)
  assert.ok(match, 'missing token block')
  return match[1]
}

function token(block, name) {
  const match = block.match(new RegExp(name + ':\\s*(#[0-9a-fA-F]{6})'))
  assert.ok(match, 'missing token ' + name)
  return match[1]
}

function luminance(hex) {
  const channels = [0, 2, 4].map(offset => parseInt(hex.slice(1 + offset, 3 + offset), 16) / 255)
  const linear = channels.map(value => value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4))
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722
}

function contrast(left, right) {
  const [bright, dark] = [luminance(left), luminance(right)].sort((a, b) => b - a)
  return (bright + 0.05) / (dark + 0.05)
}

test('light and dark text tokens meet normal-text contrast on their surface', () => {
  const dark = tokenBlock(/:root\s*\{([\s\S]*?)\n\}/)
  const light = tokenBlock(/:root\[data-theme="light"\]\s*\{([\s\S]*?)\n\}/)
  for (const [theme, block] of [['light', light], ['dark', dark]]) {
    const surface = token(block, '--surface')
    for (const name of ['--text', '--text-secondary', '--text-muted']) {
      assert.ok(contrast(token(block, name), surface) >= 4.5, theme + ' ' + name + ' is below 4.5:1')
    }
  }
})

test('small-window rules remove the old body width floor and stack dense controls', () => {
  const body = css.match(/body\s*\{([^}]*)\}/)
  assert.ok(body)
  assert.match(body[1], /min-width:\s*0/)
  const smallWindow = css.match(/@media \(max-width: 640px\)\s*\{([\s\S]*?)\n\}/)
  assert.ok(smallWindow, 'missing 640px responsive breakpoint')
  assert.match(smallWindow[1], /\.trial-panel,[^{}]*\.field-row, \.filter-controls \{ grid-template-columns: 1fr;/)
})

test('main workspace reuses the floating-window colors without drawing a host-window frame', () => {
  const root = tokenBlock(/:root\s*\{([\s\S]*?)\n\}/)
  assert.equal(token(root, '--surface'), '#191919')
  assert.equal(token(root, '--border-strong'), '#515151')
  assert.equal(token(root, '--accent'), '#4b9cff')
  const appShell = css.match(/\.app-shell\s*\{([^}]*)\}/)
  assert.ok(appShell, 'missing app shell')
  assert.match(appShell[1], /width:\s*100%/)
  assert.match(appShell[1], /min-height:\s*100vh/)
  assert.doesNotMatch(appShell[1], /border(?:-radius)?:/)
  assert.match(css, /\.app-header\s*\{[\s\S]*?border-bottom:\s*1px solid var\(--border\)/)
  assert.match(css, /\.tab-bar\s*\{[\s\S]*?border-bottom:\s*1px solid var\(--border\)/)
})

test('main workspace supports explicit light mode and system light preference', () => {
  const light = tokenBlock(/:root\[data-theme="light"\]\s*\{([\s\S]*?)\n\}/)
  assert.equal(token(light, '--surface'), '#fbfbfa')
  assert.equal(token(light, '--border-strong'), '#c9c8c6')
  assert.equal(token(light, '--accent'), '#2383df')
  assert.match(css, /@media \(prefers-color-scheme: light\)\s*\{[\s\S]*?:root\[data-theme="system"\]/)
  assert.match(css, /background:\s*var\(--control-bg\)/)
  assert.match(css, /background:\s*var\(--card-bg\)/)
  assert.match(css, /background:\s*var\(--modal-backdrop\)/)
})

test('every dropdown uses the custom below-only scrollable listbox', () => {
  assert.doesNotMatch(app, /<select\b/, 'native selects can reposition their popup above the control')
  assert.equal((app.match(/<AppSelect\b/g) || []).length, 11)
  assert.match(appSelect, /<Teleport to="body">/)
  assert.match(appSelect, /role="combobox"/)
  assert.match(appSelect, /role="listbox"/)
  assert.match(appSelect, /top:\s*`\$\{Math\.round\(rect\.bottom \+ gap\)\}px`/)
  assert.match(appSelect, /'--app-select-scroll-height':/)
  assert.match(appSelect, /\.app-select-menu\s*\{[\s\S]*?overflow:\s*hidden/)
  assert.match(appSelect, /\.app-select-scroll\s*\{[\s\S]*?max-height:\s*var\(--app-select-scroll-height\)/)
  assert.match(appSelect, /overflow-y:\s*auto/)
  assert.match(appSelect, /\.app-select-scroll::\-webkit-scrollbar-thumb\s*\{[\s\S]*?background-clip:\s*padding-box/)
  assert.doesNotMatch(appSelect, /availableAbove|placement|flip/)
})

test('history retention is the only control for saving conversations', () => {
  assert.doesNotMatch(app, /preferences\.enabled/)
  assert.doesNotMatch(app, /class="switch-label"/)
  assert.match(app, /value:\s*'off',\s*label:\s*'不保留'/)
  assert.match(app, /if \(retention === 'off'\) return \[\]/)
  assert.match(app, /value\.enabled === false \? 'off' : retention/)
  assert.match(app, /class="history-settings-label">保留策略<\/span>/)
  assert.match(css, /\.history-settings-label\s*\{[^}]*font-size:\s*14px;[^}]*white-space:\s*nowrap;/)
})

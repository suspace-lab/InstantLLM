const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'result.html'), 'utf8')

test('floating result window uses the dark framed surface from the visual reference', () => {
  assert.match(html, /--window-bg:\s*#191919/)
  assert.match(html, /--window-border:\s*#515151/)
  assert.match(html, /\.window\s*\{[\s\S]*?border:\s*1px solid var\(--window-border\)[\s\S]*?border-radius:\s*20px/)
  assert.match(html, /body\s*\{[\s\S]*?clip-path:\s*inset\(0 round 20px\)/)
  assert.match(html, /\.window\s*\{[\s\S]*?clip-path:\s*inset\(0 round 20px\)/)
  assert.doesNotMatch(html, /\.window\s*\{[\s\S]*?box-shadow:/)
})

test('floating result actions live in a full-width divided bottom bar', () => {
  assert.match(html, /\.toolbar\s*\{[\s\S]*?right:\s*0;[\s\S]*?bottom:\s*0;[\s\S]*?left:\s*0;[\s\S]*?border-top:\s*1px solid var\(--divider\)/)
  assert.match(html, /class="toolbar-primary"/)
  assert.match(html, /class="toolbar-secondary"/)
  assert.match(html, /id="settings" class="settings"/)
})

test('floating result exposes a drag region and a resize affordance', () => {
  assert.match(html, /id="drag-handle" class="header"/)
  assert.match(html, /\.header\s*\{[\s\S]*?cursor:\s*default;[\s\S]*?-webkit-app-region:\s*no-drag/)
  assert.match(html, /dragHandle\.addEventListener\('pointerdown'/)
  assert.match(html, /window\.resultWindow\.action\('drag-move'/)
  assert.match(html, /class="resize-grip"/)
  assert.match(html, /\.resize-grip\s*\{[\s\S]*?right:\s*4px;[\s\S]*?bottom:\s*4px/)
})

test('thinking expands until the first answer chunk and does not show an answer placeholder', () => {
  assert.doesNotMatch(html, /正在准备回答/)
  assert.match(html, /const firstThinkingChunk = !thinkingText/)
  assert.match(html, /if \(firstThinkingChunk && !hasAnswerStarted\) thinking\.open = true/)
  assert.match(html, /if \(!hasAnswerStarted\) \{ hasAnswerStarted = true; finishThinking\(\); thinking\.open = false \}/)
  assert.match(html, /hasAnswerStarted = false; thinkingStartedAt = 0; thinkingDurationMs = 0; thinkingLabel\.textContent = '思考中'; thinking\.hidden = true; thinking\.open = false/)
})

test('thinking label reports active and elapsed states while copy has no shortcut hint', () => {
  assert.match(html, /id="thinking-label">思考中</)
  assert.match(html, /thinkingLabel\.textContent = '思考了 ' \+ formatThinkingDuration/)
  assert.match(html, /window\.resultWindow\.onThinkingDuration/)
  assert.match(html, /minutes \+ 'm ' \+ remainder \+ 's'/)
  assert.doesNotMatch(html, /⌘C/)
  assert.doesNotMatch(html, /addEventListener\(['"]key(?:down|press|up)/)
})

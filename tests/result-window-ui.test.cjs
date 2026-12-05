const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'result.html'), 'utf8')
const loadingHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'loading.html'), 'utf8')
const loadingPreload = fs.readFileSync(path.join(__dirname, '..', 'public', 'preload', 'loading.js'), 'utf8')
const orbitLoader = fs.readFileSync(path.join(__dirname, '..', 'public', 'math-orbit-loader.js'), 'utf8')
const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'App.vue'), 'utf8')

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

test('floating result toolbar can become an inline composer for continuing the conversation', () => {
  assert.match(html, /id="continue-chat" class="tool continue-chat"/)
  assert.match(html, /class="tool-icon"[\s\S]*?<path d="M20 15/)
  assert.match(html, /id="chat-composer" class="chat-composer"/)
  assert.match(html, /id="chat-input"[^>]*placeholder="继续当前对话…"/)
  assert.match(html, /id="chat-cancel" class="chat-cancel"[^>]*aria-label="取消对话"/)
  assert.match(html, /id="chat-send" class="chat-send"[^>]*aria-label="发送" disabled/)
  assert.doesNotMatch(html, /class="chat-(?:cancel|send)"[^>]*>取消|class="chat-(?:cancel|send)"[^>]*>发送/)
  assert.match(html, /\.chat-composer\s*\{[\s\S]*?border-radius:\s*21px;[\s\S]*?background:\s*var\(--surface-hover\)/)
  assert.match(html, /\.chat-send\s*\{[\s\S]*?border-radius:\s*50%[\s\S]*?background:\s*var\(--text\)/)
  assert.match(html, /\.chat-send:disabled\s*\{[\s\S]*?background:\s*var\(--text-muted\)[\s\S]*?cursor:\s*default/)
  assert.match(html, /function syncChatSendState\(\) \{ chatSend\.disabled = !chatInput\.value\.trim\(\) \}/)
  assert.match(html, /chatInput\.addEventListener\('input', syncChatSendState\)/)
  assert.match(html, /\.toolbar-actions\s*\{[\s\S]*?opacity:\s*1;[\s\S]*?transform:\s*translateY\(0\) scale\(1\)[\s\S]*?240ms cubic-bezier/)
  assert.match(html, /\.chat-composer\s*\{[\s\S]*?opacity:\s*0;[\s\S]*?transform:\s*translateY\(7px\) scale\(\.975\)/)
  assert.match(html, /\.toolbar\[data-mode="chat"\] \.toolbar-actions\s*\{[\s\S]*?opacity:\s*0;[\s\S]*?translateY\(-7px\) scale\(\.975\)/)
  assert.match(html, /\.toolbar\[data-mode="chat"\] \.chat-composer\s*\{[\s\S]*?opacity:\s*1;[\s\S]*?translateY\(0\) scale\(1\)/)
  assert.match(html, /@media \(prefers-reduced-motion: reduce\) \{ \* \{ transition: none !important; \} \}/)
  assert.match(html, /window\.resultWindow\.action\('continue', \{ content: content \}\)/)
  assert.match(html, /window\.resultWindow\.onFollowUp\(appendFollowUp\)/)
})

test('floating windows support explicit light mode and system color preference', () => {
  assert.match(html, /:root\[data-theme="light"\][\s\S]*?--window-bg:\s*#fbfbfa[\s\S]*?--window-border:\s*#c9c8c6/)
  assert.match(html, /@media \(prefers-color-scheme: light\)[\s\S]*?:root\[data-theme="system"\]/)
  assert.match(loadingHtml, /:root\[data-theme="light"\][\s\S]*?--loader-bg:\s*#fbfbfa[\s\S]*?--loader-border:\s*#c9c8c6/)
  assert.match(loadingHtml, /@media \(prefers-color-scheme: light\)[\s\S]*?:root\[data-theme="system"\]/)
  assert.match(loadingPreload, /theme === 'system' && colorScheme\.matches/)
  assert.match(orbitLoader, /foreground:\s*'#ffffff'/)
  assert.match(orbitLoader, /this\.options\.foreground/)
})

test('loader token capsule shadow stays inside the transparent loading window', () => {
  assert.match(loadingHtml, /#thinking-count\s*\{[\s\S]*?top:\s*48px;[\s\S]*?height:\s*22px;[\s\S]*?0 2px 4px var\(--loader-shadow\)/)
  assert.doesNotMatch(loadingHtml, /#thinking-count\s*\{[\s\S]*?0 4px 10px var\(--loader-shadow\)/)
})

test('orbit loader stays sharp across high-DPI displays', () => {
  assert.match(orbitLoader, /const renderScale = clamp\(deviceDpr \* 2, 2, 8\)/)
  assert.match(orbitLoader, /window\.addEventListener\('resize', this\.onDisplayMetricsChange\)/)
  assert.match(orbitLoader, /matchMedia\?\.\(`\(resolution: \$\{dpr\}dppx\)`\)/)
  assert.doesNotMatch(loadingHtml, /transform:\s*translateZ\(0\)/)
})

test('app exposes persisted dark, light, and system floating-window appearance settings with dark default', () => {
  assert.match(app, /STORAGE_FLOATING_THEME = 'instant-llm\/floating-theme'/)
  assert.match(app, /readFloatingThemePreference\(\)/)
  assert.match(app, /getFloatingThemePreference\?\.\(\)/)
  assert.match(app, /setFloatingThemePreference\?\.\(floatingTheme\.value\)/)
  assert.match(app, /document\.documentElement\.dataset\.theme = theme/)
  assert.match(app, /applyAppTheme\(floatingTheme\.value\)/)
  assert.match(app, /class="appearance-switch"[\s\S]*?role="group" aria-label="界面外观"/)
  assert.match(app, /aria-label="浅色"[\s\S]*?selectFloatingTheme\('light'\)/)
  assert.match(app, /aria-label="深色"[\s\S]*?selectFloatingTheme\('dark'\)/)
  assert.match(app, /aria-label="跟随系统"[\s\S]*?selectFloatingTheme\('system'\)/)
  assert.match(app, /class="appearance-indicator"/)
  assert.match(app, /streamToFloating\?\.\(api, template\.systemPrompt, text, template\.name, template\.inference, floatingTheme\.value\)/)
})

test('hiding the uTools main window keeps floating requests alive', () => {
  assert.match(app, /onPluginOut\(\(isKill: boolean\) => \{[\s\S]*?if \(isKill\) window\.services\?\.cancelActiveRequest\?\.\(\)/)
  assert.doesNotMatch(app, /onPluginOut\(\(\) => \{[\s\S]*?cancelActiveRequest/)
})

test('floating result window starts on its surface instead of the close button', () => {
  assert.match(html, /id="window-surface" class="window" tabindex="-1"/)
  assert.match(html, /windowSurface\.focus\(\{ preventScroll: true \}\)/)
  assert.doesNotMatch(html, /id="close"[^>]*tabindex="-1"/)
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
  assert.match(html, /function reset\(\) \{[\s\S]*?hasAnswerStarted = false; thinkingStartedAt = 0; thinkingDurationMs = 0;[\s\S]*?thinkingLabel\.textContent = '思考中'; thinking\.hidden = true; thinking\.open = false/)
})

test('thinking label reports active and elapsed states while copy has no shortcut hint', () => {
  assert.match(html, /id="thinking-label">思考中</)
  assert.match(html, /thinkingLabel\.textContent = '思考了 ' \+ formatThinkingDuration/)
  assert.match(html, /window\.resultWindow\.onThinkingDuration/)
  assert.match(html, /minutes \+ 'm ' \+ remainder \+ 's'/)
  assert.doesNotMatch(html, /⌘C/)
  assert.doesNotMatch(html, /(?:document|window)\.addEventListener\(['"]key(?:down|press|up)/)
})

test('each follow-up keeps the completed thinking box and creates a new one', () => {
  assert.match(html, /function createAssistantTurn\(parent\)/)
  assert.match(html, /if \(thinkingText\) thinkingHistory\.push\(thinkingText\)/)
  assert.match(html, /conversation\.appendChild\(followUp\)[\s\S]*?createAssistantTurn\(followUp\)/)
  assert.match(html, /thinking = nextThinking[\s\S]*?thinkingContent = nextThinkingContent/)
  assert.match(html, /nextThinking\.hidden = true[\s\S]*?nextThinking\.open = true/)
  assert.match(html, /nextThinkingContent\.setAttribute\('aria-live', 'polite'\)/)
  const appendFollowUp = html.match(/function appendFollowUp\(userText\) \{([\s\S]*?)\n      \}\n      function reset/)?.[1] || ''
  assert.doesNotMatch(appendFollowUp, /thinkingContent\.textContent = ''/)
  assert.doesNotMatch(appendFollowUp, /thinking\.hidden = true/)
  assert.match(html, /thinkingHistory\.concat\(thinkingText \? \[thinkingText\] : \[\]\)/)
})

test('a follow-up thinking box appears only after a reasoning chunk arrives', () => {
  assert.match(html, /nextThinking\.hidden = true/)
  assert.match(html, /window\.resultWindow\.onThinking\(function \(chunk\)[\s\S]*?thinkingText \+= chunk; thinking\.hidden = false/)
  assert.doesNotMatch(html, /createAssistantTurn\(followUp,\s*true\)/)
})

test('follow-up layout is visually distinct without changing the initial turn structure', () => {
  assert.match(html, /id="conversation"><section id="initial-turn" class="assistant-turn"><details id="thinking"/)
  assert.match(html, /\.follow-up\s*\{[\s\S]*?margin-top:\s*22px;[\s\S]*?border-top:\s*1px solid var\(--rule\)/)
  assert.match(html, /\.follow-up-question\s*\{[\s\S]*?border-radius:\s*12px;[\s\S]*?background:\s*var\(--surface-hover\)/)
  assert.match(html, /userLabel\.textContent = '你'/)
  assert.match(html, /assistantLabel\.textContent = 'Instant LLM'/)
  assert.match(html, /questionText\.textContent = userText/)
})

test('floating result uses a sanitized open-source GFM renderer with responsive tables', async () => {
  assert.match(html, /<script src="\.\/vendor\/marked\.umd\.js"><\/script>/)
  assert.match(html, /<script src="\.\/vendor\/purify\.min\.js"><\/script>/)
  assert.doesNotMatch(html, /<script type="module"/)
  assert.match(html, /if \(!window\.marked\?\.parse \|\| !window\.DOMPurify\?\.sanitize\) return '<p>' \+ escapeHtml/)
  assert.match(html, /marked\.parse\(String\(value \|\| ''\), \{ async: false, breaks: true, gfm: true \}\)/)
  assert.match(html, /DOMPurify\.sanitize\(parsed, \{[\s\S]*?USE_PROFILES: \{ html: true \}[\s\S]*?FORBID_TAGS: \['style'\][\s\S]*?FORBID_ATTR: \['style'\]/)
  assert.match(html, /DOMPurify\.addHook\('afterSanitizeAttributes'[\s\S]*?target', '_blank'[\s\S]*?rel', 'noopener noreferrer'/)
  assert.match(html, /\.answer table \{[^}]*max-width:\s*100%;[^}]*overflow-x:\s*auto/)

  const { marked } = await import('marked')
  const rendered = marked.parse('| Name | Status |\n| :--- | ---: |\n| API | Ready |', { gfm: true })
  assert.match(rendered, /<table>[\s\S]*?<th align="left">Name<\/th>[\s\S]*?<th align="right">Status<\/th>[\s\S]*?<td align="left">API<\/td>/)
})

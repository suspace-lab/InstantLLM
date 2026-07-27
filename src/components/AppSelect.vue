<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useAttrs, useId, watch } from 'vue'

type SelectOption = {
  value: string
  label: string
  disabled?: boolean
}

defineOptions({ inheritAttrs: false })

const props = defineProps<{
  modelValue: string
  options: SelectOption[]
  disabled?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const attrs = useAttrs()
const root = ref<HTMLElement | null>(null)
const trigger = ref<HTMLButtonElement | null>(null)
const menu = ref<HTMLElement | null>(null)
const open = ref(false)
const activeIndex = ref(-1)
const menuStyle = ref<Record<string, string>>({})
const instanceId = useId().replace(/[^a-zA-Z0-9_-]/g, '')
const listboxId = `app-select-${instanceId}`

const selectedIndex = computed(() => props.options.findIndex(option => option.value === props.modelValue))
const selectedLabel = computed(() => props.options[selectedIndex.value]?.label || '')
const invalid = computed(() => attrs['aria-invalid'] === true || attrs['aria-invalid'] === 'true')

function optionId(index: number) {
  return `${listboxId}-option-${index}`
}

function firstEnabledIndex() {
  return props.options.findIndex(option => !option.disabled)
}

function lastEnabledIndex() {
  for (let index = props.options.length - 1; index >= 0; index -= 1) {
    if (!props.options[index].disabled) return index
  }
  return -1
}

function moveActive(step: 1 | -1) {
  if (!props.options.length) return
  let index = activeIndex.value
  for (let attempts = 0; attempts < props.options.length; attempts += 1) {
    index = (index + step + props.options.length) % props.options.length
    if (!props.options[index].disabled) {
      activeIndex.value = index
      nextTick(() => document.getElementById(optionId(index))?.scrollIntoView({ block: 'nearest' }))
      return
    }
  }
}

function updatePosition() {
  if (!open.value || !trigger.value) return
  const rect = trigger.value.getBoundingClientRect()
  const gap = 6
  const viewportGutter = 12
  const availableBelow = Math.max(0, window.innerHeight - rect.bottom - gap - viewportGutter)
  const width = Math.min(rect.width, window.innerWidth - viewportGutter * 2)
  const left = Math.min(Math.max(viewportGutter, rect.left), window.innerWidth - viewportGutter - width)
  const menuHeight = Math.min(280, availableBelow)

  menuStyle.value = {
    top: `${Math.round(rect.bottom + gap)}px`,
    left: `${Math.round(left)}px`,
    width: `${Math.round(width)}px`,
    '--app-select-scroll-height': `${Math.max(0, Math.floor(menuHeight - 2))}px`
  }
}

async function openMenu() {
  if (props.disabled || open.value) return
  const rect = trigger.value?.getBoundingClientRect()
  if (rect && window.innerHeight - rect.bottom < 120) {
    trigger.value?.scrollIntoView({ block: 'center', inline: 'nearest' })
  }

  activeIndex.value = selectedIndex.value >= 0 ? selectedIndex.value : firstEnabledIndex()
  open.value = true
  await nextTick()
  updatePosition()
  window.addEventListener('resize', updatePosition)
  window.addEventListener('scroll', updatePosition, true)
  document.addEventListener('pointerdown', handleOutsidePointerDown)
}

function closeMenu() {
  if (!open.value) return
  open.value = false
  window.removeEventListener('resize', updatePosition)
  window.removeEventListener('scroll', updatePosition, true)
  document.removeEventListener('pointerdown', handleOutsidePointerDown)
}

function toggleMenu() {
  if (open.value) closeMenu()
  else openMenu()
}

function selectOption(index: number) {
  const option = props.options[index]
  if (!option || option.disabled) return
  if (option.value !== props.modelValue) {
    emit('update:modelValue', option.value)
    nextTick(() => trigger.value?.dispatchEvent(new Event('change', { bubbles: true })))
  }
  closeMenu()
  trigger.value?.focus()
}

function handleOutsidePointerDown(event: PointerEvent) {
  const target = event.target as Node
  if (!root.value?.contains(target) && !menu.value?.contains(target)) closeMenu()
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    event.stopPropagation()
    if (!open.value) openMenu()
    else moveActive(event.key === 'ArrowDown' ? 1 : -1)
    return
  }

  if (event.key === 'Home' || event.key === 'End') {
    if (!open.value) return
    event.preventDefault()
    event.stopPropagation()
    activeIndex.value = event.key === 'Home' ? firstEnabledIndex() : lastEnabledIndex()
    nextTick(() => document.getElementById(optionId(activeIndex.value))?.scrollIntoView({ block: 'nearest' }))
    return
  }

  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    event.stopPropagation()
    if (!open.value) openMenu()
    else if (activeIndex.value >= 0) selectOption(activeIndex.value)
    return
  }

  if (event.key === 'Escape' && open.value) {
    event.preventDefault()
    event.stopPropagation()
    closeMenu()
    return
  }

  if (event.key === 'Tab') closeMenu()
}

watch(() => props.disabled, disabled => {
  if (disabled) closeMenu()
})

watch(() => props.options, () => {
  if (!open.value) return
  activeIndex.value = selectedIndex.value >= 0 ? selectedIndex.value : firstEnabledIndex()
  nextTick(updatePosition)
})

onBeforeUnmount(closeMenu)
</script>

<template>
  <span ref="root" class="app-select" :class="{ open, disabled, invalid }">
    <button
      v-bind="$attrs"
      ref="trigger"
      class="app-select-trigger"
      type="button"
      role="combobox"
      aria-haspopup="listbox"
      :aria-expanded="open"
      :aria-controls="open ? listboxId : undefined"
      :aria-activedescendant="open && activeIndex >= 0 ? optionId(activeIndex) : undefined"
      :disabled="disabled"
      @click="toggleMenu"
      @keydown="handleKeydown"
    >
      <span class="app-select-value">{{ selectedLabel }}</span>
      <span class="app-select-divider" aria-hidden="true"></span>
      <svg class="app-select-chevron" aria-hidden="true" viewBox="0 0 14 14">
        <path d="m3.25 5.25 3.75 3.5 3.75-3.5" />
      </svg>
    </button>

    <Teleport to="body">
      <div
        v-if="open"
        :id="listboxId"
        ref="menu"
        class="app-select-menu"
        role="listbox"
        :aria-label="String($attrs['aria-label'] || '')"
        :style="menuStyle"
      >
        <div class="app-select-scroll">
          <div
            v-for="(option, index) in options"
            :id="optionId(index)"
            :key="option.value"
            class="app-select-option"
            :class="{ active: index === activeIndex, selected: option.value === modelValue, disabled: option.disabled }"
            role="option"
            :aria-selected="option.value === modelValue"
            :aria-disabled="option.disabled || undefined"
            @pointerenter="!option.disabled && (activeIndex = index)"
            @pointerdown.prevent
            @click="selectOption(index)"
          >
            <span>{{ option.label }}</span>
            <svg v-if="option.value === modelValue" aria-hidden="true" viewBox="0 0 16 16">
              <path d="m3.5 8.2 2.8 2.8 6.2-6.1" />
            </svg>
          </div>
        </div>
      </div>
    </Teleport>
  </span>
</template>

<style scoped>
.app-select {
  position: relative;
  display: block;
  width: 100%;
  margin-top: 7px;
}

.app-select-trigger {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 1px 14px;
  width: 100%;
  min-height: 42px;
  align-items: center;
  gap: 12px;
  padding: 9px 13px 9px 11px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  color: var(--text);
  background: var(--control-bg);
  box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow) 16%, transparent);
  line-height: 1.4;
  text-align: left;
  transition: border-color .12s ease, background-color .12s ease, box-shadow .12s ease;
}

.app-select-trigger:hover {
  border-color: var(--control-hover-border);
  color: var(--text);
  background: var(--surface-raised);
  box-shadow: 0 2px 8px color-mix(in srgb, var(--shadow) 20%, transparent);
}

.app-select.open .app-select-trigger,
.app-select-trigger:focus {
  border-color: var(--accent);
  background: var(--control-focus-bg);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 16%, transparent);
}

.app-select.invalid .app-select-trigger {
  border-color: var(--danger);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--danger) 14%, transparent);
}

.app-select.disabled .app-select-trigger {
  color: var(--text-muted);
  background: var(--surface-hover);
  box-shadow: none;
  cursor: not-allowed;
  opacity: .62;
}

.app-select-value {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.app-select-divider {
  width: 1px;
  height: 22px;
  background: var(--border);
}

.app-select-chevron {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: var(--text-muted);
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.6;
  transition: transform .14s ease, stroke .12s ease;
}

.app-select.open .app-select-chevron {
  transform: rotate(180deg);
  stroke: var(--accent-strong);
}

.app-select-menu {
  position: fixed;
  z-index: 20;
  overflow: hidden;
  border: 1px solid var(--border-strong);
  border-radius: 12px;
  color: var(--text);
  background: var(--popover-bg);
  box-shadow: 0 14px 40px var(--popover-shadow);
  animation: app-select-enter .14s cubic-bezier(.2, .8, .2, 1);
}

.app-select-scroll {
  max-height: var(--app-select-scroll-height);
  overflow-x: hidden;
  overflow-y: auto;
  padding: 6px;
  overscroll-behavior: contain;
  scrollbar-color: color-mix(in srgb, var(--scrollbar) 78%, transparent) transparent;
  scrollbar-width: thin;
}

.app-select-scroll::-webkit-scrollbar {
  width: 10px;
}

.app-select-scroll::-webkit-scrollbar-track,
.app-select-scroll::-webkit-scrollbar-corner {
  background: transparent;
}

.app-select-scroll::-webkit-scrollbar-thumb {
  border: 3px solid transparent;
  border-radius: 999px;
  background: color-mix(in srgb, var(--scrollbar) 82%, transparent);
  background-clip: padding-box;
}

.app-select-scroll::-webkit-scrollbar-thumb:hover {
  background: var(--scrollbar);
  background-clip: padding-box;
}

.app-select-option {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 16px;
  min-height: 36px;
  align-items: center;
  gap: 10px;
  padding: 8px 9px;
  border-radius: 7px;
  color: var(--text-secondary);
  cursor: pointer;
}

.app-select-option + .app-select-option {
  margin-top: 1px;
}

.app-select-option.active {
  color: var(--hover-text);
  background: var(--surface-hover);
}

.app-select-option.selected {
  color: var(--accent-strong);
}

.app-select-option.disabled {
  color: var(--text-muted);
  cursor: not-allowed;
  opacity: .55;
}

.app-select-option svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.8;
}

@keyframes app-select-enter {
  from { opacity: 0; transform: translateY(-4px) scale(.99); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

@media (prefers-reduced-motion: reduce) {
  .app-select-menu, .app-select-chevron { animation: none; transition: none; }
}
</style>

<template>
  <v-dialog
    :model-value="Boolean(source)"
    :max-width="stage === 'text' ? 1040 : stage === 'pick' ? 700 : 560"
    scrollable
    :aria-label="t(stage === 'preview' ? 'cover.completed' : 'cover.editor')"
    @update:model-value="
      (value) => {
        if (!value && !saving) emit('close')
      }
    "
  >
    <v-card v-if="source" :title="t(stage === 'preview' ? 'cover.completed' : 'cover.editor')">
      <v-card-text class="cover-body">
        <div class="file-name" data-testid="cover-source-name">{{ source.name }}</div>
        <div v-if="stage === 'preview'">
          <div v-if="videoInfo" class="video-info">
            {{ videoInfo.width }} × {{ videoInfo.height }} · {{ videoInfo.ratio }}
            <template v-if="videoInfo.time"> · {{ videoInfo.time }}</template>
          </div>
          <media-i18n :lang="i18next.resolvedLanguage">
            <video-player class="result-player" data-testid="cover-result-player">
              <video-skin v-preview-skin :style="{ '--preview-ratio': videoInfo?.aspect }">
                <video
                  ref="video"
                  :src="source.url"
                  playsinline
                  preload="auto"
                  data-testid="cover-video"
                  @loadedmetadata="readVideoInfo"
                  @durationchange="readVideoInfo"
                  @error="mediaError = true"
                />
              </video-skin>
            </video-player>
          </media-i18n>
          <v-alert v-if="mediaError" class="mt-2" type="warning" density="compact" variant="tonal">
            {{ t('cover.unsupported') }}
          </v-alert>
        </div>
        <VideoFramePicker
          v-else-if="stage === 'pick'"
          :key="source.id"
          ref="picker"
          :src="source.url"
          :initial-time="selectionTime"
          @ready="frameReady = $event"
          @position="selectionTime = $event"
        />
        <v-alert
          v-if="captureFailed && stage === 'pick'"
          type="warning"
          density="compact"
          class="mt-2"
        >
          {{ t('cover.captureFailed') }}
        </v-alert>
        <div v-if="stage === 'text'" class="edit-grid">
          <div class="preview-column">
            <div class="cover-preview">
              <img
                v-if="previewUrl"
                :src="previewUrl"
                :alt="t('cover.preview')"
                data-testid="cover-preview"
              />
            </div>
            <section class="export-options" :aria-label="t('cover.exportSettings')">
              <h3>{{ t('cover.exportSettings') }}</h3>
              <v-text-field
                v-model="suggestedName"
                :disabled="saving"
                :label="t('cover.fileName')"
                suffix=".jpg"
                maxlength="100"
                density="compact"
                hide-details
              />
              <v-checkbox
                v-model="includeIntro"
                :disabled="saving"
                :label="t('cover.includeIntro')"
                density="compact"
                hide-details
                data-testid="cover-intro"
              />
              <p v-if="includeIntro" class="text-caption text-medium-emphasis">
                {{ t('cover.introHelp') }}
              </p>
            </section>
          </div>
          <section class="edit-panel" :aria-label="t('cover.layers')">
            <div class="layer-header">
              <strong>{{ t('cover.layers') }}</strong>
              <div class="layer-header-actions">
                <v-btn
                  :disabled="saving || isDefaultDesign"
                  variant="text"
                  prepend-icon="mdi-restore"
                  data-testid="cover-reset-design"
                  @click="resetDialog = true"
                  >{{ t('cover.resetDesign') }}</v-btn
                >
                <v-btn
                  :disabled="saving || layers.length >= MAX_COVER_LAYERS"
                  variant="text"
                  color="primary"
                  prepend-icon="mdi-plus"
                  data-testid="cover-add-text"
                  @click="addLayer()"
                  >{{ t('cover.addText') }}</v-btn
                >
              </div>
            </div>
            <p v-if="designRestored" class="design-restored" role="status">
              {{ t('cover.designRestored') }}
            </p>
            <div
              ref="layerList"
              class="layer-list"
              data-testid="cover-layer-list"
              @dragover="trackLayerDrag"
              @dragleave="leaveLayerList"
              @drop="dropLayer"
            >
              <div
                v-for="(layer, i) in layers"
                :key="layer.id"
                class="layer"
                :class="{
                  'layer-dragging': draggedId === layer.id,
                  'layer-drop-before': dropHint?.id === layer.id && dropHint.side === 'before',
                  'layer-drop-after': dropHint?.id === layer.id && dropHint.side === 'after',
                }"
                :data-layer="layer.id"
              >
                <div class="layer-heading">
                  <button
                    v-if="layers.length > 1"
                    type="button"
                    class="layer-drag-handle"
                    :draggable="!saving"
                    :disabled="saving"
                    :aria-label="t('cover.reorderLayer')"
                    :title="t('cover.reorderLayer')"
                    data-testid="cover-drag-handle"
                    @dragstart="startLayerDrag($event, layer.id)"
                    @dragend="clearLayerDrag"
                    @keydown.up.prevent="moveLayerByKey(layer.id, -1)"
                    @keydown.down.prevent="moveLayerByKey(layer.id, 1)"
                  >
                    <v-icon icon="mdi-drag-vertical" size="20" />
                  </button>
                  <button
                    type="button"
                    class="layer-toggle"
                    :id="'cover-heading-' + layer.id"
                    :aria-controls="'cover-layer-' + layer.id"
                    :aria-expanded="Boolean(expanded[layer.id])"
                    @click="expanded[layer.id] = !expanded[layer.id]"
                  >
                    <v-icon
                      :icon="expanded[layer.id] ? 'mdi-chevron-down' : 'mdi-chevron-right'"
                      size="small"
                    />
                    <span>{{ layer.text.trim() || t('cover.layer', { number: i + 1 }) }}</span>
                  </button>
                  <v-btn
                    :disabled="saving"
                    icon="mdi-delete-outline"
                    size="small"
                    variant="text"
                    :aria-label="t('cover.removeText')"
                    @click="removeLayer(i)"
                  />
                </div>
                <div
                  v-show="expanded[layer.id]"
                  :id="'cover-layer-' + layer.id"
                  class="layer-fields"
                  role="group"
                  :aria-labelledby="'cover-heading-' + layer.id"
                >
                  <v-text-field
                    v-model="layer.text"
                    :disabled="saving"
                    :label="t('cover.text')"
                    :maxlength="160"
                    density="compact"
                    hide-details
                    :data-testid="`cover-text-${i}`"
                  />
                  <div class="layer-controls mt-2">
                    <v-select
                      v-model="layer.position"
                      :items="positions"
                      :label="t('cover.position')"
                      :disabled="saving"
                      density="compact"
                      hide-details
                    />
                    <v-text-field
                      v-model.number="layer.fontSize"
                      type="number"
                      min="16"
                      max="220"
                      :disabled="saving"
                      :label="t('cover.fontSize')"
                      density="compact"
                      hide-details
                    />
                    <v-text-field
                      v-model.number="layer.strokeWidth"
                      type="number"
                      min="0"
                      max="12"
                      :disabled="saving"
                      :label="t('cover.strokeWidth')"
                      density="compact"
                      hide-details
                    />
                  </div>
                  <div class="layer-controls layer-colors mt-2">
                    <label
                      >{{ t('cover.color') }}
                      <input v-model="layer.color" :disabled="saving" type="color"
                    /></label>
                    <label
                      >{{ t('cover.strokeColor') }}
                      <input v-model="layer.strokeColor" :disabled="saving" type="color"
                    /></label>
                  </div>
                  <div class="layer-controls mt-2">
                    <v-text-field
                      v-model.number="layer.offsetX"
                      type="number"
                      min="-1200"
                      max="1200"
                      :disabled="saving"
                      :label="t('cover.offsetX')"
                      density="compact"
                      hide-details
                    />
                    <v-text-field
                      v-model.number="layer.offsetY"
                      type="number"
                      min="-1200"
                      max="1200"
                      :disabled="saving"
                      :label="t('cover.offsetY')"
                      density="compact"
                      hide-details
                    />
                  </div>
                </div>
              </div>
            </div>
            <v-alert v-if="clipped" type="warning" density="compact" variant="tonal">
              {{ t('cover.clipped') }}
            </v-alert>
          </section>
        </div>
      </v-card-text>
      <v-divider />
      <v-card-actions class="cover-actions">
        <v-btn
          v-if="stage === 'preview'"
          color="primary"
          variant="text"
          :disabled="mediaError"
          data-testid="cover-expand"
          @click="startPicking"
        >
          {{ t('cover.make') }}
        </v-btn>
        <v-btn
          v-else-if="stage === 'text' || (stage === 'pick' && !startEditing)"
          :disabled="saving"
          variant="text"
          @click="back"
        >
          {{ t('cover.back') }}
        </v-btn>
        <div v-if="stage === 'text'" class="export-status" data-testid="cover-export-status">
          <div class="export-status-content" role="status">
            <template v-if="saving">
              <span>{{ t(includeIntro ? 'cover.savingVideo' : 'cover.savingImage') }}</span>
              <v-progress-linear
                v-if="includeIntro"
                class="mt-1"
                color="primary"
                height="3"
                rounded
                indeterminate
                :aria-label="t('cover.savingVideo')"
                data-testid="cover-export-progress"
              />
            </template>
            <span v-else-if="feedback" :class="'text-' + feedback.type">
              {{ feedback.message }}
            </span>
          </div>
          <v-btn
            v-if="!saving && exportedFolder"
            variant="text"
            size="small"
            prepend-icon="mdi-folder-open-outline"
            data-testid="cover-open-output"
            @click="openExportFolder"
          >
            {{ t('cover.openFolder') }}
          </v-btn>
        </div>
        <v-spacer v-else />
        <div class="cover-action-buttons">
          <v-btn v-if="stage === 'preview'" color="primary" variant="tonal" @click="emit('close')">
            {{ t('cover.close') }}
          </v-btn>
          <template v-else>
            <v-btn v-if="!exported" variant="plain" :disabled="saving" @click="emit('close')">
              {{ t('common.buttons.cancel') }}
            </v-btn>
            <v-btn
              v-if="stage === 'pick'"
              color="primary"
              variant="tonal"
              :disabled="!frameReady"
              data-testid="cover-capture"
              @click="capture"
            >
              {{ t('cover.capture') }}
            </v-btn>
            <template v-else>
              <v-btn
                :color="exported ? undefined : 'primary'"
                :variant="exported ? 'text' : 'tonal'"
                :disabled="!canExport"
                data-testid="cover-export"
                @click="save"
              >
                {{
                  t(
                    exported
                      ? 'cover.exportAgain'
                      : includeIntro
                        ? 'cover.exportBoth'
                        : 'cover.exportImage',
                  )
                }}
              </v-btn>
              <v-btn
                v-if="exported"
                color="primary"
                variant="tonal"
                :disabled="saving"
                data-testid="cover-done"
                @click="emit('close')"
              >
                {{ t('cover.close') }}
              </v-btn>
            </template>
          </template>
        </div>
      </v-card-actions>
    </v-card>
    <v-dialog v-model="resetDialog" max-width="400" :aria-label="t('cover.resetTitle')">
      <v-card :title="t('cover.resetTitle')">
        <v-card-text>{{ t('cover.resetDescription') }}</v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="resetDialog = false">{{
            t('common.buttons.cancel')
          }}</v-btn>
          <v-btn
            color="primary"
            variant="text"
            data-testid="cover-confirm-reset"
            @click="resetDesign"
          >
            {{ t('cover.resetDesign') }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import '@videojs/html/i18n'
import '@videojs/html/i18n/locales/zh-CN/register'
import '@videojs/html/video/player'
import '@videojs/html/video/skin'
import previewSkinCss from './result-player.scss?inline'
import { formatTime } from './cover-frames'
import VideoFramePicker from './VideoFramePicker.vue'
import { useTranslation } from 'i18next-vue'
import { startCoverAnalytics } from '@/lib/cover-analytics'
import {
  MAX_COVER_LAYERS,
  moveCoverLayer,
  readCoverDesign,
  rememberCoverDesign,
} from '@/lib/cover-design-memory'
import type { CoverSource } from '~/electron/cover-types'
import {
  composeCover,
  newCoverTextLayer,
  type CoverTextLayer,
} from '@/effect-engine/renderer/cover-preview'

const props = defineProps<{ source: CoverSource | null; startEditing: boolean }>()
const emit = defineEmits<{ (e: 'close'): void }>()
const { t, i18next } = useTranslation()
const stage = ref<'preview' | 'pick' | 'text'>('preview')
const video = ref<HTMLVideoElement>()
const videoInfo = ref<{
  width: number
  height: number
  aspect: number
  ratio: string
  time: string
}>()
function readVideoInfo() {
  if (!video.value) return
  const { videoWidth: width, videoHeight: height, duration } = video.value
  if (!width || !height) return
  let a = width
  let b = height
  while (b) [a, b] = [b, a % b]
  videoInfo.value = {
    width,
    height,
    aspect: width / height,
    ratio: `${width / a}:${height / a}`,
    time: Number.isFinite(duration) ? formatTime(duration, false) : '',
  }
}

// Video.js 的画面插槽和控制栏位于同一个 Shadow Root，仅调整当前导出预览。
const vPreviewSkin = {
  mounted(skin: HTMLElement) {
    const root = skin.shadowRoot
    if (!root) return
    const duration = root.querySelector('media-time[type="remaining"]')
    duration?.removeAttribute('toggle')
    duration?.setAttribute('type', 'duration')
    duration?.classList.replace('media-time-toggle', 'media-time-value')
    const style = document.createElement('style')
    style.textContent = previewSkinCss
    root.append(style)
  },
}
const picker = ref<InstanceType<typeof VideoFramePicker>>()
const frameReady = ref(false)
const captureFailed = ref(false)
const selectionTime = ref(0)
const mediaError = ref(false)
const frame = shallowRef<HTMLCanvasElement>()
const output = shallowRef<HTMLCanvasElement>()
const layers = ref<(CoverTextLayer & { id: number })[]>([])
const expanded = ref<Record<number, boolean>>({})
const layerList = ref<HTMLDivElement>()
const includeIntro = ref(false)
const suggestedName = ref('')
const previewUrl = ref('')
const saving = ref(false)
const composing = ref(false)
const clipped = ref(false)
const feedback = ref<{ type: 'error' | 'success' | 'warning'; message: string }>()
const exported = ref(false)
const exportedFolder = ref('')
const resetDialog = ref(false)
const designRestored = ref(false)
const draggedId = ref<number>()
const dropHint = ref<{ id: number; side: 'before' | 'after' }>()
let designLoaded = false
let restoreTimer: ReturnType<typeof setTimeout> | undefined
let dragAnimation: number | undefined
let pointerY: number | undefined
const isDefaultDesign = computed(() => {
  const layer = layers.value[0]
  const defaults = newCoverTextLayer(0)
  return (
    !includeIntro.value &&
    layers.value.length === 1 &&
    layer &&
    (Object.keys(defaults) as (keyof CoverTextLayer)[]).every((key) => layer[key] === defaults[key])
  )
})
const canExport = computed(() =>
  Boolean(
    output.value &&
      !composing.value &&
      !clipped.value &&
      !mediaError.value &&
      !saving.value &&
      suggestedName.value.trim(),
  ),
)
let coverAnalytics: ReturnType<typeof startCoverAnalytics> | undefined
let layerId = 0
let revision = 0
let composingNow = false
let composeTimer: ReturnType<typeof setTimeout> | undefined

const positions = computed(() =>
  (['top', 'middle', 'bottom'] as const).map((value) => ({
    title: t(`cover.positions.${value}`),
    value,
  })),
)

async function addLayer(scroll = true) {
  if (saving.value || layers.value.length >= MAX_COVER_LAYERS) return
  const id = ++layerId
  layers.value.push({ ...newCoverTextLayer(layers.value.length), id })
  expanded.value[id] = true
  if (!scroll) return
  await nextTick()
  const list = layerList.value
  const block = list?.querySelector<HTMLElement>(`[data-layer="${id}"]`)
  if (list && block) {
    list.scrollTop += block.getBoundingClientRect().top - list.getBoundingClientRect().top
    block.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true })
  }
}

function replaceDesign(design: CoverTextLayer[], withIntro: boolean) {
  const next = design.map((layer) => ({ ...layer, id: ++layerId }))
  expanded.value = next[0] ? { [next[0].id]: true } : {}
  layers.value = next
  includeIntro.value = withIntro
}

function clearRestoredTip() {
  clearTimeout(restoreTimer)
  designRestored.value = false
}

function restoreDesignOnce() {
  if (designLoaded) return
  designLoaded = true
  const design = readCoverDesign()
  if (!design) return
  replaceDesign(design.layers, design.includeIntro)
  designRestored.value = true
  restoreTimer = setTimeout(clearRestoredTip, 3000)
}

function resetDesign() {
  resetDialog.value = false
  if (saving.value) return
  clearLayerDrag()
  clearRestoredTip()
  replaceDesign([newCoverTextLayer(0)], false)
  if (layerList.value) layerList.value.scrollTop = 0
}

function clearLayerDrag() {
  if (dragAnimation !== undefined) cancelAnimationFrame(dragAnimation)
  dragAnimation = undefined
  pointerY = undefined
  draggedId.value = undefined
  dropHint.value = undefined
}

function startLayerDrag(event: DragEvent, id: number) {
  if (saving.value || layers.value.length < 2 || !event.dataTransfer) {
    event.preventDefault()
    return
  }
  clearLayerDrag()
  draggedId.value = id
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('text/plain', String(id))
  const layer = (event.currentTarget as HTMLElement).closest<HTMLElement>('[data-layer]')
  if (layer) {
    const rect = layer.getBoundingClientRect()
    event.dataTransfer.setDragImage(layer, event.clientX - rect.left, event.clientY - rect.top)
  }
}

function findDropHint(y: number) {
  const rows = layerList.value?.querySelectorAll<HTMLElement>('[data-layer]')
  if (!rows?.length) return undefined
  for (const row of rows) {
    const bounds = row.getBoundingClientRect()
    if (y < bounds.top + bounds.height / 2) {
      return { id: Number(row.dataset.layer), side: 'before' as const }
    }
    if (y <= bounds.bottom) return { id: Number(row.dataset.layer), side: 'after' as const }
  }
  return { id: Number(rows[rows.length - 1].dataset.layer), side: 'after' as const }
}

function scrollDuringLayerDrag() {
  dragAnimation = undefined
  const list = layerList.value
  if (draggedId.value === undefined || pointerY === undefined || !list || saving.value) return
  const { top, bottom } = list.getBoundingClientRect()
  const edge = Math.min(36, (bottom - top) / 3)
  const step = pointerY < top + edge ? -9 : pointerY > bottom - edge ? 9 : 0
  if (step) list.scrollTop += step
  dropHint.value = findDropHint(pointerY)
  if (step && list.scrollHeight > list.clientHeight) {
    dragAnimation = requestAnimationFrame(scrollDuringLayerDrag)
  }
}

function trackLayerDrag(event: DragEvent) {
  if (draggedId.value === undefined || saving.value) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  pointerY = event.clientY
  dropHint.value = findDropHint(pointerY)
  if (dragAnimation === undefined) dragAnimation = requestAnimationFrame(scrollDuringLayerDrag)
}

function leaveLayerList(event: DragEvent) {
  const list = layerList.value
  if (!list) return
  if (event.relatedTarget instanceof Node && list.contains(event.relatedTarget)) return
  if (dragAnimation !== undefined) cancelAnimationFrame(dragAnimation)
  dragAnimation = undefined
  pointerY = undefined
  dropHint.value = undefined
}

function dropLayer(event: DragEvent) {
  if (draggedId.value === undefined || saving.value) return
  event.preventDefault()
  const target = findDropHint(event.clientY)
  if (target) layers.value = moveCoverLayer(layers.value, draggedId.value, target.id, target.side)
  clearLayerDrag()
}

function moveLayerByKey(id: number, direction: -1 | 1) {
  if (saving.value || draggedId.value !== undefined) return
  const index = layers.value.findIndex((layer) => layer.id === id)
  const target = layers.value[index + direction]
  if (index < 0 || !target) return
  layers.value = moveCoverLayer(layers.value, id, target.id, direction < 0 ? 'before' : 'after')
  void nextTick(() => {
    layerList.value?.querySelector<HTMLElement>(`[data-layer="${id}"] .layer-drag-handle`)?.focus()
  })
}

function removeLayer(index: number) {
  const [removed] = layers.value.splice(index, 1)
  if (removed) delete expanded.value[removed.id]
}

function revokePreview() {
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value)
  previewUrl.value = ''
}

function closeCoverAnalytics() {
  coverAnalytics?.close(stage.value === 'text' ? 'text_editing' : 'frame_selection')
  coverAnalytics = undefined
}

watch(
  () => props.source,
  (source) => {
    closeCoverAnalytics()
    clearLayerDrag()
    clearRestoredTip()
    designLoaded = false
    resetDialog.value = false
    revision++
    clearTimeout(composeTimer)
    revokePreview()
    frame.value = undefined
    output.value = undefined
    mediaError.value = false
    videoInfo.value = undefined
    frameReady.value = false
    captureFailed.value = false
    selectionTime.value = 0
    includeIntro.value = false
    clipped.value = false
    composing.value = false
    feedback.value = undefined
    exported.value = false
    exportedFolder.value = ''
    suggestedName.value = source ? source.name.replace(/\.mp4$/i, '').slice(0, 90) + '.cover' : ''
    stage.value = source && props.startEditing ? 'pick' : 'preview'
    if (source && props.startEditing) coverAnalytics = startCoverAnalytics('local_video')
    layers.value = []
    expanded.value = {}
    if (source) void addLayer(false)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  clearLayerDrag()
  clearRestoredTip()
  closeCoverAnalytics()
  revision++
  clearTimeout(composeTimer)
  revokePreview()
})

function startPicking() {
  selectionTime.value = video.value?.currentTime ?? 0
  video.value?.pause()
  frameReady.value = false
  stage.value = 'pick'
  coverAnalytics ??= startCoverAnalytics('render_result')
}

function back() {
  frameReady.value = false
  captureFailed.value = false
  if (stage.value === 'text') {
    stage.value = 'pick'
    feedback.value = undefined
    exported.value = false
    exportedFolder.value = ''
  } else {
    closeCoverAnalytics()
    stage.value = 'preview'
  }
}

function capture() {
  try {
    const still = picker.value?.capture()
    if (!still) throw new Error('Frame not ready')
    restoreDesignOnce()
    revokePreview()
    frame.value = still
    stage.value = 'text'
    coverAnalytics?.frameSelected(still.width, still.height)
  } catch {
    captureFailed.value = true
  }
}

function asJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('JPEG encoding failed'))),
      'image/jpeg',
      0.92,
    )
  })
}

function queueCompose() {
  revision++
  output.value = undefined
  if (!frame.value || !props.source) return
  composing.value = true
  clearTimeout(composeTimer)
  composeTimer = setTimeout(() => void refreshPreview(), 120)
}

async function refreshPreview() {
  if (composingNow || !frame.value || !props.source) return
  composingNow = true
  const current = revision
  try {
    const result = await composeCover(
      frame.value,
      layers.value.map((layer) => ({ ...layer })),
    )
    const blob = await asJpeg(result.canvas)
    if (current !== revision) return
    revokePreview()
    previewUrl.value = URL.createObjectURL(blob)
    output.value = result.canvas
    clipped.value = result.clipped
  } catch {
    if (current === revision) feedback.value = { type: 'error', message: t('cover.previewFailed') }
  } finally {
    composingNow = false
    if (current === revision) composing.value = false
    else if (composing.value) {
      clearTimeout(composeTimer)
      composeTimer = setTimeout(() => void refreshPreview(), 120)
    }
  }
}
watch([frame, layers], queueCompose, { deep: true, flush: 'sync' })

async function openExportFolder() {
  if (!exportedFolder.value) return
  try {
    await window.electron.openDirectory(exportedFolder.value)
  } catch {
    feedback.value = {
      type: 'error',
      message: t('features.render.errors.openOutputDirectoryFailed'),
    }
  }
}

async function save() {
  if (!props.source || !canExport.value || !output.value) return
  const canvas = output.value
  const previousFeedback = feedback.value
  const exportWithIntro = includeIntro.value
  const exportedDesign = {
    includeIntro: exportWithIntro,
    layers: layers.value.map((layer) => ({ ...layer })),
  }
  clearLayerDrag()
  const report = coverAnalytics?.startExport(
    exportWithIntro,
    layers.value.some(({ text }) => Boolean(text.trim())),
  )
  saving.value = true
  try {
    const result = await window.electron.exportCover({
      sourceId: props.source.id,
      width: canvas.width,
      height: canvas.height,
      jpeg: await (await asJpeg(canvas)).arrayBuffer(),
      includeIntro: exportWithIntro,
      suggestedName: suggestedName.value,
    })
    if (result.status === 'failed') {
      const failure = {
        'source-missing': 'source_missing',
        'invalid-image': 'invalid_image',
        'save-failed': 'save_failed',
      } as const
      report?.('failed', failure[result.reason])
      feedback.value = {
        type: 'error',
        message: t(
          result.reason === 'source-missing' ? 'cover.sourceMissing' : 'cover.exportFailed',
        ),
      }
    } else if (result.status === 'saved') {
      rememberCoverDesign(result, exportedDesign)
      if (result.introFailed) report?.('partial', 'intro_failed')
      else report?.('success')
      exported.value ||= !result.introFailed
      exportedFolder.value = result.imagePath.match(/^.*[\/\\]/u)?.[0] ?? ''
      feedback.value = {
        type: result.introFailed ? 'warning' : 'success',
        message: t(
          result.introFailed
            ? 'cover.introFailed'
            : result.videoPath
              ? 'cover.savedBoth'
              : 'cover.savedImage',
        ),
      }
    } else {
      report?.('cancelled')
      feedback.value = previousFeedback
    }
  } catch {
    report?.('failed', 'unknown')
    feedback.value = { type: 'error', message: t('cover.exportFailed') }
  } finally {
    saving.value = false
  }
}
</script>

<style scoped lang="scss">
@use '../../../assets/preview-frame';

.cover-actions {
  gap: 8px;
}
.cover-action-buttons {
  display: flex;
  flex: 0 0 auto;
  gap: 6px;
  margin-inline-start: auto;
}
.export-status {
  display: flex;
  align-items: center;
  flex: 1 1 auto;
  justify-content: center;
  gap: 8px;
  min-width: 0;
  min-height: 36px;
}
.export-status-content {
  font-size: 13px;
  line-height: 1.3;
  min-width: 0;
  overflow-wrap: anywhere;
}
.export-status-content:has(.v-progress-linear) {
  width: min(100%, 320px);
}
.file-name {
  overflow-wrap: anywhere;
  margin-bottom: 8px;
  color: rgba(var(--v-theme-on-surface), 0.8);
}
.edit-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
  gap: 24px;
  height: min(620px, 66vh);
}
.video-info {
  margin: -4px 0 12px;
  color: rgba(var(--v-theme-on-surface), 0.65);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.layer-header,
.layer-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.preview-column {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
}
.cover-preview {
  @include preview-frame.frame;
  flex: 1 0 145px;
}
.cover-preview img {
  @include preview-frame.artwork;
  max-width: 100%;
  max-height: 100%;
  width: auto;
  height: auto;
  object-fit: contain;
}
.edit-panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  gap: 8px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
  padding: 4px 12px 8px;
}
.edit-panel > .layer-header,
.edit-panel > .v-alert {
  flex: 0 0 auto;
}
.layer-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
  padding: 2px 4px 8px 1px;
}
.layer {
  margin-bottom: 8px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
}
.layer:last-child {
  margin-bottom: 0;
}
.layer-heading {
  padding: 2px 4px;
}
.layer-header-actions {
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
}
.design-restored {
  font-size: 12px;
  color: rgba(var(--v-theme-on-surface), 0.65);
}
.layer {
  position: relative;
}
.layer-dragging {
  opacity: 0.55;
}
.layer-drop-before::before,
.layer-drop-after::after {
  content: '';
  position: absolute;
  inset-inline: 0;
  height: 2px;
  background: rgb(var(--v-theme-primary));
  pointer-events: none;
}
.layer-drop-before::before {
  top: -3px;
}
.layer-drop-after::after {
  bottom: -3px;
}
.layer-drag-handle {
  flex: 0 0 24px;
  height: 32px;
  color: rgba(var(--v-theme-on-surface), 0.6);
  cursor: grab;
}
.layer-drag-handle:hover {
  color: rgb(var(--v-theme-on-surface));
}
.layer-drag-handle:active {
  cursor: grabbing;
}
.layer-drag-handle:disabled {
  opacity: 0.5;
  cursor: default;
}
.layer-toggle {
  min-width: 0;
  display: flex;
  flex: 1;
  align-items: center;
  gap: 5px;
  padding: 8px 4px;
  text-align: left;
}
.layer-toggle span {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.layer-fields {
  padding: 4px 10px 10px;
}
.export-options {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  gap: 8px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
  padding: 12px;
}
.export-options h3 {
  font-size: 14px;
  font-weight: 600;
}
.export-options :deep(.v-checkbox) {
  margin-block: -4px;
}
.layer-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.layer-controls > .v-input {
  flex: 1 1 104px;
  min-width: 0;
}
.layer-controls label {
  font-size: 12px;
  display: flex;
  align-items: center;
  gap: 4px;
}
.layer-colors label {
  flex: 1 1 135px;
  justify-content: space-between;
}
.layer-colors input {
  width: 56px;
  height: 26px;
  cursor: pointer;
}
@media (max-width: 650px) {
  .edit-grid {
    grid-template-columns: 1fr;
    height: auto;
    gap: 12px;
  }
  .cover-preview {
    flex: none;
    height: min(37vh, 320px);
  }
  .edit-panel {
    height: 48vh;
    min-height: 210px;
  }
}
</style>

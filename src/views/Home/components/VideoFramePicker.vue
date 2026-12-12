<template>
  <div class="frame-picker">
    <div class="frame-preview">
      <video
        ref="video"
        :src="src"
        playsinline
        preload="auto"
        disablepictureinpicture
        class="frame-video"
        :style="{ '--preview-ratio': videoAspect }"
        data-testid="cover-video"
        @loadeddata="mediaReady"
        @seeked="settle"
        @error="failed = true"
      />
    </div>
    <v-alert v-if="failed" class="mt-2" type="warning" density="compact" variant="tonal">
      {{ t('cover.unsupported') }}
    </v-alert>
    <template v-else>
      <div class="frame-heading">
        <strong>{{ t('cover.pickFrame') }}</strong>
        <span>{{ formatTime(playhead) }} / {{ formatTime(duration) }}</span>
      </div>
      <div ref="track" class="frame-timeline">
        <div class="frame-ticks" aria-hidden="true">
          <span v-for="mark in 5" :key="mark">{{
            formatTime(((mark - 1) * duration) / 4, false)
          }}</span>
        </div>
        <div
          class="frame-strip"
          @pointerdown="startDrag"
          @pointermove="moveDrag"
          @pointerup="endDrag"
          @pointercancel="cancelDrag"
          @lostpointercapture="cancelDrag"
        >
          <div v-for="i in count" :key="i" class="frame-tile" aria-hidden="true">
            <img v-if="thumbnails[i - 1]" :src="thumbnails[i - 1]" alt="" draggable="false" />
          </div>
          <span class="frame-cursor" :style="{ left: cursorPosition }" aria-hidden="true" />
          <input
            ref="slider"
            :value="playhead"
            :aria-label="t('cover.seek')"
            :aria-valuetext="formatTime(playhead)"
            type="range"
            min="0"
            :max="lastTime"
            step="0.001"
            :disabled="!ready"
            data-testid="cover-seek"
            @input="seekTo(Number(($event.target as HTMLInputElement).value))"
            @keydown.left.prevent="seekTo(playhead - 1 / 30)"
            @keydown.right.prevent="seekTo(playhead + 1 / 30)"
          />
        </div>
      </div>
      <div class="frame-actions">
        <small>{{ t('cover.seekHint') }}</small>
        <v-btn :disabled="!ready" variant="text" size="small" @click="seekTo(0)">
          {{ t('cover.firstFrame') }}
        </v-btn>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useTranslation } from 'i18next-vue'
import { captureVideoFrame, collectFrameThumbnails, formatTime } from './cover-frames'

const props = defineProps<{ src: string; initialTime?: number }>()
const emit = defineEmits<{ ready: [boolean]; position: [number] }>()
const { t } = useTranslation()
const video = ref<HTMLVideoElement>()
const track = ref<HTMLDivElement>()
const slider = ref<HTMLInputElement>()
const ready = ref(false)
const pending = ref(false)
const failed = ref(false)
const duration = ref(0)
const videoAspect = ref<number>()
const playhead = ref(0)
const count = ref(10)
const thumbnails = ref<string[]>([])
const lastTime = computed(() => Math.max(0, Math.floor(duration.value * 1000 - 1) / 1000))
const cursorPosition = computed(() => {
  const percent = lastTime.value ? (100 * playhead.value) / lastTime.value : 0
  return `clamp(6px, ${percent}%, calc(100% - 6px))`
})
let pointer: number | undefined
let activeTarget = 0
let queuedSeek = 0
let sampling: AbortController | undefined

watch(
  () => ready.value && !pending.value && !failed.value,
  (value) => emit('ready', value),
  {
    immediate: true,
  },
)

watch(playhead, (value) => emit('position', value))

function mediaReady() {
  const el = video.value
  if (!el || ready.value) return
  if (el.videoWidth && el.videoHeight) videoAspect.value = el.videoWidth / el.videoHeight
  duration.value = Number.isFinite(el.duration) ? el.duration : 0
  ready.value = true
  if (props.initialTime) seekTo(props.initialTime)
  count.value = Math.min(16, Math.max(6, Math.floor((track.value?.clientWidth ?? 560) / 62)))
  sampling = new AbortController()
  void collectFrameThumbnails(
    props.src,
    duration.value,
    count.value,
    sampling.signal,
    (index, url) => {
      thumbnails.value[index] = url
    },
  )
}

function startDrag(event: PointerEvent) {
  if (!ready.value || pointer !== undefined || event.button !== 0) return
  event.preventDefault()
  slider.value?.focus({ preventScroll: true })
  pointer = event.pointerId
  ;(event.currentTarget as HTMLElement).setPointerCapture(pointer)
  moveDrag(event)
}

function moveDrag(event: PointerEvent) {
  if (pointer !== event.pointerId) return
  const { left, width } = (event.currentTarget as HTMLElement).getBoundingClientRect()
  if (width) seekTo(((event.clientX - left) / width) * lastTime.value)
}

function endDrag(event: PointerEvent) {
  moveDrag(event)
  cancelDrag(event)
}

function cancelDrag(event: PointerEvent) {
  if (pointer === event.pointerId) pointer = undefined
}

function seekTo(target: number) {
  if (!video.value || !ready.value) return
  playhead.value = Math.min(lastTime.value, Math.max(0, Math.round(target * 1000) / 1000))
  pending.value = true
  if (!queuedSeek)
    queuedSeek = requestAnimationFrame(() => {
      queuedSeek = 0
      if (!video.value?.seeking) applySeek()
    })
}

function applySeek() {
  const el = video.value
  if (!el) return
  activeTarget = playhead.value
  if (Math.abs(el.currentTime - activeTarget) > 0.0004) el.currentTime = activeTarget
  if (!el.seeking) pending.value = false
}

function settle() {
  if (!pending.value) return
  if (activeTarget !== playhead.value) applySeek()
  else pending.value = false
}

function capture() {
  return !pending.value && video.value ? captureVideoFrame(video.value) : undefined
}
defineExpose({ capture })

onBeforeUnmount(() => {
  sampling?.abort()
  if (queuedSeek) cancelAnimationFrame(queuedSeek)
})
</script>

<style scoped lang="scss">
@use '../../../assets/preview-frame';

.frame-preview {
  @include preview-frame.frame;
}
.frame-video {
  @include preview-frame.video(49vh);
  display: block;
}
.frame-heading,
.frame-actions,
.frame-ticks {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}
.frame-heading {
  margin-top: 14px;
}
.frame-heading span,
.frame-ticks {
  font-variant-numeric: tabular-nums;
}
.frame-heading span,
.frame-actions small,
.frame-ticks {
  font-size: 12px;
  color: rgba(var(--v-theme-on-surface), 0.68);
}
.frame-ticks {
  padding: 5px 0;
}
.frame-strip {
  position: relative;
  display: flex;
  overflow: hidden;
  height: 58px;
  touch-action: pan-y;
  background: #24232a;
  border-radius: 5px;
}
.frame-tile {
  flex: 1;
  min-width: 0;
  overflow: hidden;
}
.frame-tile + .frame-tile {
  border-left: 1px solid #ffffff40;
}
.frame-tile img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.frame-strip input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: ew-resize;
}
.frame-strip:focus-within {
  outline: 2px solid rgb(var(--v-theme-primary));
  outline-offset: 3px;
}
.frame-cursor {
  position: absolute;
  inset-block: 0;
  width: 12px;
  transform: translateX(-50%);
  border: 2px solid #fff;
  border-radius: 3px;
  box-shadow:
    0 0 0 1px #0008,
    0 0 6px #0008;
  background: linear-gradient(90deg, transparent 42%, #fff 42% 58%, transparent 58%);
  pointer-events: none;
}
</style>

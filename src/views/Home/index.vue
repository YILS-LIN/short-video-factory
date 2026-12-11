<template>
  <div class="w-full h-full flex flex-col">
    <div
      class="w-full h-[40px] relative border-b"
      :class="isMac ? 'title-bar' : 'window-drag'"
      @mousedown="handleTitleBarMouseDown"
      @dblclick="handleTitleBarDoubleClick"
    >
      <div class="window-control-bar-no-drag-mask" @mousedown.stop @dblclick.stop></div>
    </div>

    <div class="w-full box-border pt-2 px-3">
      <TopBar class="window-control-bar-no-drag" />
    </div>

    <div class="w-full h-0 flex-1 flex box-border gap-2 pt-1 pb-3 px-3">
      <div class="w-1/3 h-full">
        <TextGenerate
          ref="TextGenerateInstance"
          :disabled="appStore.renderStatus === RenderStatus.GenerateText"
        />
      </div>
      <div class="w-1/3 h-full">
        <VideoManage
          ref="VideoManageInstance"
          :disabled="appStore.renderStatus === RenderStatus.SegmentVideo"
        />
      </div>
      <div class="w-1/3 h-full min-w-0 min-h-0 flex flex-col gap-3">
        <div class="h-0 flex-1 min-h-0">
          <TtsControl
            ref="TtsControlInstance"
            :disabled="appStore.renderStatus === RenderStatus.SynthesizedSpeech"
          />
        </div>
        <GenerationOptions class="shrink-0" />
        <VideoRender
          class="shrink-0"
          @render-video="handleRenderVideo"
          @cancel-render="handleCancelRender"
          @select-cover="selectCover"
        />
      </div>
    </div>
    <VideoCoverDialog
      :source="coverSource"
      :start-editing="coverStartsEditing"
      @close="coverSource = null"
    />
  </div>
</template>

<script lang="ts" setup>
import TextGenerate from './components/TextGenerate.vue'
import VideoManage from './components/VideoManage.vue'
import TtsControl from './components/TtsControl.vue'
import VideoRender from './components/VideoRender.vue'
import VideoCoverDialog from './components/VideoCoverDialog.vue'
import type { CoverSource } from '~/electron/cover-types'
import GenerationOptions from './components/GenerationOptions.vue'
import TopBar from './components/TopBar.vue'

import { h, onBeforeUnmount, ref } from 'vue'
import { RenderStatus, useAppStore } from '@/store'
import { useTranslation } from 'i18next-vue'
import { useToast } from 'vue-toastification'
import type { ListFilesFromFolderRecord } from '~/electron/types'
import type { GenerationUsageSummary } from '~/electron/analytics-types'
import ActionToastEmbed from '@/components/ActionToastEmbed.vue'
import random from 'random'
import { formatErrorForCopy } from '@/lib/error-copy'
import { createAnalyticsOperationId, trackAnalytics } from '@/lib/analytics'
import { runBatch, type BatchRunState } from '@/lib/batch'
import { logGeneration } from '@/lib/generation-diagnostics'
import { isAudioFile, normalizeVideoFillMode } from '@/lib/render-config'
import { resolveSegmentSettings, type SegmentSettings } from '@/lib/video-segments'

const toast = useToast()
const appStore = useAppStore()
const { t } = useTranslation()
const isMac = window.electron.platform === 'darwin'
const coverSource = ref<CoverSource | null>(null)
const coverStartsEditing = ref(false)
async function selectCover() {
  try {
    const source = await window.electron.selectCoverSource()
    if (source) {
      coverStartsEditing.value = true
      coverSource.value = source
    }
  } catch {
    toast.error(t('cover.sourceMissing'))
  }
}

let dragState: {
  startMouseX: number
  startMouseY: number
  startClientX: number
  startWindowX: number
  startWindowY: number
  dragging: boolean
  preparing: boolean
} | null = null

const clearTitleBarDragListeners = () => {
  window.removeEventListener('mousemove', handleTitleBarMouseMove)
  window.removeEventListener('mouseup', handleTitleBarMouseUp)
}

const handleTitleBarMouseMove = async (event: MouseEvent) => {
  if (!isMac || !dragState) return

  const deltaX = event.screenX - dragState.startMouseX
  const deltaY = event.screenY - dragState.startMouseY
  if (!dragState.dragging && Math.hypot(deltaX, deltaY) < 2) return

  if (!dragState.dragging) {
    if (dragState.preparing) return
    dragState.preparing = true

    const dragInfo = await window.electron.prepareWindowDrag()
    if (!dragState || !dragInfo) return

    let initialX = dragInfo.bounds.x
    let initialY = dragInfo.bounds.y
    if (dragInfo.wasMaximized) {
      const pointerRatio = dragState.startClientX / window.innerWidth
      initialX = event.screenX - dragInfo.bounds.width * pointerRatio
      initialY = Math.max(0, event.screenY - 20)
      window.electron.setWindowPosition(initialX, initialY)
    }

    dragState.startMouseX = event.screenX
    dragState.startMouseY = event.screenY
    dragState.startWindowX = initialX
    dragState.startWindowY = initialY
  }

  dragState.dragging = true
  window.electron.setWindowPosition(
    dragState.startWindowX + event.screenX - dragState.startMouseX,
    dragState.startWindowY + event.screenY - dragState.startMouseY,
  )
}

const handleTitleBarMouseUp = () => {
  dragState = null
  clearTitleBarDragListeners()
}

const handleTitleBarMouseDown = async (event: MouseEvent) => {
  if (!isMac) return
  if (event.button !== 0 || event.detail > 1) return

  const bounds = await window.electron.getWindowBounds()
  if (!bounds) return

  dragState = {
    startMouseX: event.screenX,
    startMouseY: event.screenY,
    startClientX: event.clientX,
    startWindowX: bounds.x,
    startWindowY: bounds.y,
    dragging: false,
    preparing: false,
  }
  clearTitleBarDragListeners()
  window.addEventListener('mousemove', handleTitleBarMouseMove)
  window.addEventListener('mouseup', handleTitleBarMouseUp)
}

const handleTitleBarDoubleClick = () => {
  if (!isMac) return
  dragState = null
  clearTitleBarDragListeners()
  window.electron.toggleWindowMaximize()
}

onBeforeUnmount(() => {
  clearTitleBarDragListeners()
})

// 渲染合成视频
const TextGenerateInstance = ref<InstanceType<typeof TextGenerate> | null>()
const VideoManageInstance = ref<InstanceType<typeof VideoManage> | null>()
const TtsControlInstance = ref<InstanceType<typeof TtsControl> | null>()
let activeTtsSynthesisController: AbortController | null = null
type GenerationStage = 'text' | 'tts' | 'media' | 'export'
type GenerationOutcome = 'succeeded' | 'failed' | 'cancelled'

type BatchContext = BatchRunState

interface GenerationTask {
  id: string
  trigger: 'manual' | 'batch'
  batch: BatchContext | null
  startedAt: number
  stageStartedAt: number
  stage: GenerationStage
  finished: boolean
  metrics: Record<string, string | number | boolean>
  usage?: GenerationUsageSummary
  segmentController?: AbortController
  finish?: (outcome: GenerationOutcome, error?: unknown) => void
}

let activeGeneration: GenerationTask | null = null
const recentlyBlockedAt = new Map<string, number>()

const getResolutionBucket = (width: number, height: number) => {
  const maxDimension = Math.max(width, height)
  if (maxDimension >= 2160) return '4k'
  if (maxDimension >= 1080) return '1080p'
  if (maxDimension >= 720) return '720p'
  return 'custom'
}

const getAspectRatio = (width: number, height: number) => {
  const ratio = width / height
  if (Math.abs(ratio - 1) < 0.05) return 'square'
  if (ratio > 1) return ratio > 2 ? 'custom' : 'landscape'
  return ratio < 0.4 ? 'custom' : 'portrait'
}

const classifyError = (error: unknown): string => {
  const value = error as { name?: string; message?: string; code?: string }
  const text = `${value?.name ?? ''} ${value?.code ?? ''} ${value?.message ?? ''}`.toLowerCase()
  if (value?.name === 'AbortError') return 'unknown'
  if (/timed out|timeout|etimedout/.test(text)) return 'network_timeout'
  if (/enotfound|econnrefused|networkerror|failed to fetch/.test(text)) return 'network_unreachable'
  if (/401|403|unauthorized|forbidden/.test(text)) return 'authentication_failed'
  if (/429|rate.?limit/.test(text)) return 'rate_limited'
  if (/permission|eacces|eperm/.test(text)) return 'permission_denied'
  if (/enospc|disk.?full/.test(text)) return 'disk_full'
  if (/ffmpeg|exited with code/.test(text)) return 'ffmpeg_failed'
  if (/invalid.*audio|audio.*invalid/.test(text)) return 'tts_invalid_audio'
  return 'unknown'
}

const finalizeBatch = (batch: BatchContext, stopReason: string) => {
  if (batch.finished) return
  batch.finished = true
  batch.running = false
  batch.stopReason = stopReason
  logGeneration(
    'batch_finished',
    { batchId: batch.id, item: batch.current, total: batch.total },
    {
      completed: batch.completedCount,
      failed: batch.failedCount,
      cancelled: batch.cancelledCount,
      warnings: batch.warningCount,
      stopReason,
      durationMs: Math.round(performance.now() - batch.startedAt),
    },
  )
  trackAnalytics('batch_finished', {
    batch_id: batch.id,
    completed_count: batch.completedCount,
    failed_count: batch.failedCount,
    cancelled_count: batch.cancelledCount,
    duration_ms: Math.max(0, Math.floor(performance.now() - batch.startedAt)),
    stop_reason: stopReason,
  })
}

let generationRunning = false
const handleRenderVideo = async () => {
  if (generationRunning) return
  const count = Number(appStore.batchConfig?.count ?? 10)
  if (appStore.autoBatch && (!Number.isInteger(count) || count < 1 || count > 999)) {
    toast.warning(t('features.render.batch.invalidCount'))
    return
  }
  generationRunning = true
  try {
    const { segmentMode, segmentOrder, videoFillMode } = appStore.renderConfig
    const editing = {
      segments: resolveSegmentSettings(segmentMode, segmentOrder),
      fill: normalizeVideoFillMode(videoFillMode),
    }
    if (!appStore.autoBatch) {
      appStore.batchProgress = null
      await renderSingleVideo(editing)
      return
    }
    appStore.batchProgress = {
      id: createAnalyticsOperationId(),
      startedAt: performance.now(),
      total: count,
      current: 0,
      completedCount: 0,
      failedCount: 0,
      cancelledCount: 0,
      warningCount: 0,
      consecutiveFailures: 0,
      onError: appStore.batchConfig?.onError === 'continue' ? 'continue' : 'stop',
      running: true,
      stopRequested: false,
      stopReason: '',
      finished: false,
    }
    const batch = appStore.batchProgress
    logGeneration(
      'batch_started',
      { batchId: batch.id, total: batch.total },
      { onError: batch.onError },
    )
    trackAnalytics('batch_started', { batch_id: batch.id })
    try {
      const reason = await runBatch(
        batch,
        () => renderSingleVideo(editing, batch),
        () => {
          TextGenerateInstance.value?.clearOutputText?.()
        },
      )
      finalizeBatch(batch, reason)
      if (reason !== 'user_cancelled')
        toast.info(
          t('features.render.batch.summary', {
            success: batch.completedCount,
            failed: batch.failedCount,
            warnings: batch.warningCount,
          }),
        )
    } catch (error) {
      logGeneration(
        'batch_exception',
        { batchId: batch.id, item: batch.current, total: batch.total },
        {},
        error,
        'error',
      )
      throw error
    } finally {
      if (!batch.finished) finalizeBatch(batch, 'generation_failed')
    }
  } finally {
    generationRunning = false
  }
}

const renderSingleVideo = async (
  editing: { segments: SegmentSettings; fill: ReturnType<typeof normalizeVideoFillMode> },
  batchContext?: BatchContext,
) => {
  const segmentSettings = editing.segments
  const subtitlesEnabled = appStore.renderConfig.subtitlesEnabled !== false
  const exportSubtitles = appStore.renderConfig.exportSubtitles === true
  const bgmMode =
    appStore.renderConfig.bgmMode ?? (appStore.renderConfig.bgmPath ? 'random' : 'none')
  const operationId = createAnalyticsOperationId()
  const trigger = batchContext ? 'batch' : appStore.autoBatch ? 'batch' : 'manual'
  const logContext = {
    operationId,
    ...(batchContext
      ? { batchId: batchContext.id, item: batchContext.current, total: batchContext.total }
      : {}),
  }
  logGeneration('task_started', logContext, {
    trigger,
    outputWidth: appStore.renderConfig.outputSize?.width,
    outputHeight: appStore.renderConfig.outputSize?.height,
    subtitlesEnabled,
    exportSubtitles,
    bgmEnabled: bgmMode !== 'none',
    segmentMode: segmentSettings.mode,
  })
  const blocked = (reason: string) => {
    logGeneration('task_blocked', logContext, { reason, stage: 'preflight' }, undefined, 'warn')
    const now = Date.now()
    if (now - (recentlyBlockedAt.get(reason) ?? 0) >= 30_000) {
      recentlyBlockedAt.set(reason, now)
      trackAnalytics('video_generation_blocked', {
        operation_id: operationId,
        trigger,
        blocked_reason: reason,
        ...(batchContext ? { batch_id: batchContext.id } : {}),
      })
    }
    if (batchContext) {
      batchContext.failedCount += 1
      batchContext.stopReason = reason
      batchContext.stopRequested = true
      finalizeBatch(batchContext, 'generation_failed')
    }
  }

  if (!appStore.renderConfig.outputFileName) {
    blocked('output_name_missing')
    toast.warning(t('features.render.errors.outputFileNameRequired'))
    return
  }
  if (!appStore.renderConfig.outputPath) {
    blocked('output_path_missing')
    toast.warning(t('features.render.errors.outputPathRequired'))
    return
  }
  if (!appStore.renderConfig.outputSize?.width || !appStore.renderConfig.outputSize?.height) {
    blocked('output_size_invalid')
    toast.warning(t('features.render.errors.outputSizeRequired'))
    return
  }
  if (
    typeof appStore.copywritingStatus === 'string' &&
    !['completed', 'edited'].includes(appStore.copywritingStatus) &&
    typeof appStore.prompt === 'string' &&
    !appStore.prompt.trim()
  ) {
    blocked('text_missing')
    toast.warning(t('features.llm.errors.promptRequired'))
    return
  }

  let randomBgm: ListFilesFromFolderRecord | undefined = undefined
  if (bgmMode !== 'none') {
    try {
      if (bgmMode === 'fixed') {
        const filePath = appStore.renderConfig.bgmFile
        if (!(await window.electron.validateAudioFile(filePath)))
          throw new Error(t('renderSettings.audioUnavailable'))
        randomBgm = { path: filePath, name: filePath.split(/[\\/]/).pop() ?? filePath }
      } else {
        const bgmList = (
          await window.electron.listFilesFromFolder({
            folderPath: appStore.renderConfig.bgmPath.replace(/\\/g, '/'),
          })
        ).filter((asset) => isAudioFile(asset.name))
        if (!bgmList.length) throw new Error(t('renderSettings.audioUnavailable'))
        if (bgmList.length > 0) {
          randomBgm = random.choice(bgmList)
        }
        console.debug('背景音乐素材读取完成', {
          audioCount: bgmList.length,
          selected: randomBgm?.name,
        })
      }
    } catch (error: any) {
      blocked('bgm_unavailable')
      logGeneration('preflight_failed', logContext, { reason: 'bgm_unavailable' }, error, 'error')
      const errorMessage = error?.error?.message || error?.message || error
      toast.error({
        component: {
          // 使用vnode方式创建自定义错误弹窗实例，以获得良好的类型提示
          render: () =>
            h(ActionToastEmbed, {
              message: t('features.render.errors.bgmListFailed'),
              detail: String(errorMessage),
              actionText: t('common.buttons.copyErrorDetail'),
              onActionTirgger: () => {
                navigator.clipboard.writeText(
                  formatErrorForCopy(
                    t('features.render.errors.bgmListFailed'),
                    String(errorMessage),
                  ),
                )
                toast.success(t('common.messages.success.copySuccess'))
              },
            }),
        },
      })
      return
    }
  }

  const batch = batchContext ?? null
  if (batch?.stopRequested) {
    logGeneration('task_cancelled', logContext, { stage: 'preflight', reason: batch.stopReason })
    return
  }

  const task: GenerationTask = {
    id: operationId,
    trigger: batch ? 'batch' : 'manual',
    batch,
    startedAt: performance.now(),
    stageStartedAt: performance.now(),
    stage: 'text',
    finished: false,
    metrics: {
      text_entered: false,
      tts_entered: false,
      media_entered: false,
      export_entered: false,
      has_bgm: Boolean(randomBgm),
      has_subtitles: subtitlesEnabled,
      resolution_bucket: getResolutionBucket(
        appStore.renderConfig.outputSize.width,
        appStore.renderConfig.outputSize.height,
      ),
      aspect_ratio: getAspectRatio(
        appStore.renderConfig.outputSize.width,
        appStore.renderConfig.outputSize.height,
      ),
      has_effects: false,
    },
  }

  const closeStage = () => {
    const duration = Math.max(0, Math.floor(performance.now() - task.stageStartedAt))
    const key = `${task.stage}_duration_ms`
    task.metrics[key] = Number(task.metrics[key] ?? 0) + duration
    logGeneration('stage_finished', logContext, { stage: task.stage, durationMs: duration })
  }
  const enterStage = (stage: GenerationStage) => {
    closeStage()
    task.stage = stage
    task.stageStartedAt = performance.now()
    task.metrics[`${stage}_entered`] = true
    logGeneration('stage_started', logContext, { stage })
  }
  const finishTask = (outcome: GenerationOutcome, error?: unknown) => {
    if (task.finished) return
    closeStage()
    task.finished = true
    const eventName = `video_generation_${outcome}` as const
    const data: Record<string, string | number | boolean> = {
      operation_id: task.id,
      trigger: task.trigger,
      ...(task.batch ? { batch_id: task.batch.id } : {}),
      duration_ms: Math.max(0, Math.floor(performance.now() - task.startedAt)),
      ...task.metrics,
    }
    if (outcome === 'failed' || outcome === 'cancelled') {
      data.failed_stage = task.stage
    }
    if (outcome === 'failed') data.error_code = classifyError(error)
    logGeneration(
      'task_finished',
      logContext,
      {
        outcome,
        stage: task.stage,
        durationMs: data.duration_ms as number,
        errorCode: outcome === 'failed' ? classifyError(error) : undefined,
      },
      error,
      outcome === 'failed' ? 'error' : 'info',
    )
    if (task.usage) {
      data.text_source = task.usage.source
      data.llm_call_count = task.usage.callCount
      data.llm_usage_complete = task.usage.usageComplete
      data.provider_category = task.usage.providerCategory
      if (task.usage.protocol) data.protocol = task.usage.protocol
      if (task.usage.inputTokens !== undefined) data.input_tokens = task.usage.inputTokens
      if (task.usage.outputTokens !== undefined) data.output_tokens = task.usage.outputTokens
    }

    trackAnalytics(eventName, data)
    if (task.batch) {
      if (outcome === 'succeeded') task.batch.completedCount += 1
      else if (outcome === 'failed') task.batch.failedCount += 1
      else task.batch.cancelledCount += 1
    }
    if (activeGeneration === task) activeGeneration = null
  }
  task.finish = finishTask

  try {
    trackAnalytics('video_generation_started', {
      operation_id: task.id,
      trigger: task.trigger,
      ...(batch ? { batch_id: batch.id } : {}),
      has_bgm: Boolean(randomBgm),
      has_subtitles: subtitlesEnabled,
      resolution_bucket: task.metrics.resolution_bucket as string,
      aspect_ratio: task.metrics.aspect_ratio as string,
    })
    activeGeneration = task

    // 获取文案
    appStore.updateRenderStatus(RenderStatus.GenerateText)
    task.metrics.text_entered = true
    logGeneration('stage_started', logContext, { stage: 'text' })
    const text = await TextGenerateInstance.value?.getTextForSynthesis()
    if (task.finished || appStore.renderStatus !== RenderStatus.GenerateText) return
    if (!text) throw new Error('Generated text was empty')
    task.usage = TextGenerateInstance.value?.getGenerationAnalytics?.()
    task.metrics.text_source = task.usage?.source ?? 'unknown'
    task.metrics.llm_call_count = task.usage?.callCount ?? 0
    task.metrics.llm_usage_complete = task.usage?.usageComplete ?? false
    if (task.usage?.inputTokens !== undefined) task.metrics.input_tokens = task.usage.inputTokens
    if (task.usage?.outputTokens !== undefined) task.metrics.output_tokens = task.usage.outputTokens

    // TTS合成语音
    // @ts-ignore
    if (appStore.renderStatus !== RenderStatus.GenerateText) {
      return
    }
    appStore.updateRenderStatus(RenderStatus.SynthesizedSpeech)
    enterStage('tts')
    task.metrics.tts_characters = text.length
    const ttsController = new AbortController()
    activeTtsSynthesisController = ttsController
    let ttsResult
    try {
      ttsResult = await TtsControlInstance.value?.synthesizedSpeechToFile({
        text,
        withCaption: true,
        abortSignal: ttsController.signal,
      })
    } finally {
      if (activeTtsSynthesisController === ttsController) activeTtsSynthesisController = null
    }
    if (ttsResult?.duration === undefined) {
      throw new Error(t('features.tts.errors.fileCorrupt'))
    }
    if (ttsResult?.duration === 0) {
      throw new Error(t('features.tts.errors.zeroDuration'))
    }
    task.metrics.audio_duration_ms = Math.floor(ttsResult.duration * 1000)
    task.metrics.has_subtitles = subtitlesEnabled && Boolean(ttsResult.srtText)

    // 获取视频片段
    // @ts-ignore
    if (appStore.renderStatus !== RenderStatus.SynthesizedSpeech) {
      return
    }
    appStore.updateRenderStatus(RenderStatus.SegmentVideo)
    enterStage('media')
    task.segmentController = new AbortController()
    const videoSegments = await VideoManageInstance.value?.getVideoSegments({
      duration: ttsResult.duration,
      settings: segmentSettings,
      signal: task.segmentController.signal,
    })!

    // 合成视频
    // @ts-ignore
    if (task.finished || appStore.renderStatus !== RenderStatus.SegmentVideo) {
      return
    }
    appStore.updateRenderStatus(RenderStatus.Rendering)
    enterStage('export')
    const renderResult = await window.electron.renderVideo({
      diagnosticContext: logContext,
      offerCover: !batch,
      ...videoSegments,
      videoFillMode: editing.fill,
      audioFiles: {
        bgm: randomBgm?.path,
      },
      subtitleText: ttsResult.srtText,
      subtitleStyle: { ...appStore.renderConfig.subtitleStyle },
      subtitlesEnabled,
      exportSubtitles,
      outputSize: {
        width: appStore.renderConfig.outputSize.width,
        height: appStore.renderConfig.outputSize.height,
      },
      outputDuration: String(ttsResult.duration),
      outputPath:
        appStore.renderConfig.outputPath.replace(/\\/g, '/') +
        '/' +
        appStore.renderConfig.outputFileName +
        appStore.renderConfig.outputFileExt,
    })

    // 取消会让主进程返回 code 255；不能将它当作完成并继续自动批处理。
    if (task.finished || appStore.renderStatus !== RenderStatus.Rendering) return
    if (renderResult.code !== 0) {
      throw new Error(renderResult.stderr || `FFmpeg exited with code ${renderResult.code}`)
    }

    if (renderResult.subtitleExportError) {
      logGeneration(
        'subtitle_export_warning',
        logContext,
        { stage: 'export', videoSucceeded: true },
        renderResult.subtitleExportError,
        'warn',
      )
      if (batch) batch.warningCount += 1
      const message = t('features.render.errors.subtitleExportFailed')
      const detail = `${renderResult.outputPath ?? ''}\n${renderResult.subtitleExportError}`
      toast.error({
        component: {
          render: () =>
            h(ActionToastEmbed, {
              message,
              detail,
              actionText: t('common.buttons.copyErrorDetail'),
              onActionTirgger: () => {
                navigator.clipboard.writeText(formatErrorForCopy(message, detail))
                toast.success(t('common.messages.success.copySuccess'))
              },
            }),
        },
      })
    } else {
      toast.success(t('features.render.success.succeeded'))
    }
    finishTask('succeeded')
    appStore.updateRenderStatus(RenderStatus.Completed)
    if (!batch && renderResult.coverSource) {
      coverStartsEditing.value = false
      coverSource.value = renderResult.coverSource
    }
  } catch (error: any) {
    if (task.finished) return
    finishTask('failed', error)
    if (
      batch &&
      (['permission_denied', 'disk_full', 'authentication_failed'].includes(classifyError(error)) ||
        String(error).includes('输出路径不存在'))
    ) {
      batch.stopRequested = true
      batch.stopReason = 'unrecoverable_error'
      logGeneration(
        'batch_stop_requested',
        logContext,
        { reason: batch.stopReason, errorCode: classifyError(error) },
        undefined,
        'warn',
      )
    }
    const errorMessage = error?.error?.message || error?.message || error
    toast.error({
      component: {
        // 使用vnode方式创建自定义错误弹窗实例，以获得良好的类型提示
        render: () =>
          h(ActionToastEmbed, {
            message: t('features.render.errors.failed'),
            detail: String(errorMessage),
            actionText: t('common.buttons.copyErrorDetail'),
            onActionTirgger: () => {
              navigator.clipboard.writeText(
                formatErrorForCopy(t('features.render.errors.failed'), String(errorMessage)),
              )
              toast.success(t('common.messages.success.copySuccess'))
            },
          }),
      },
    })
    appStore.updateRenderStatus(RenderStatus.Failed)
  } finally {
    if (!task.finished) {
      logGeneration(
        'task_interrupted',
        logContext,
        {
          stage: task.stage,
          renderStatus: appStore.renderStatus,
          reason: 'returned_without_outcome',
        },
        undefined,
        'warn',
      )
    }
  }
}
const handleCancelRender = () => {
  if (appStore.batchProgress?.running) {
    appStore.batchProgress.stopRequested = true
    appStore.batchProgress.stopReason = 'user_cancelled'
  }
  logGeneration(
    'cancel_requested',
    {
      operationId: activeGeneration?.id,
      batchId: appStore.batchProgress?.id,
      item: appStore.batchProgress?.current,
    },
    { stage: activeGeneration?.stage ?? 'preflight' },
  )
  const task = activeGeneration
  switch (appStore.renderStatus) {
    case RenderStatus.GenerateText:
      TextGenerateInstance.value?.handleStopGenerate()
      break

    case RenderStatus.SynthesizedSpeech:
      activeTtsSynthesisController?.abort()
      break

    case RenderStatus.SegmentVideo:
      task?.segmentController?.abort()
      break

    case RenderStatus.Rendering:
      window.ipcRenderer.send('cancel-render-video')
      break

    default:
      break
  }
  if (task) {
    task.finish?.('cancelled')
  }
  appStore.updateRenderStatus(RenderStatus.None)
  toast.info(t('features.render.info.canceled'))
}
</script>

<style lang="scss" scoped>
.title-bar {
  user-select: none;
}
</style>

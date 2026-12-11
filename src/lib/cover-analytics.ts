import { createAnalyticsOperationId, trackAnalytics } from './analytics'

type CoverEntry = 'render_result' | 'local_video'
type CoverStage = 'frame_selection' | 'text_editing'
type CoverExportOutcome = 'success' | 'partial' | 'failed' | 'cancelled'
type CoverFailure = 'source_missing' | 'invalid_image' | 'save_failed' | 'intro_failed' | 'unknown'

export function startCoverAnalytics(entry: CoverEntry) {
  const context = { cover_session_id: createAnalyticsOperationId(), cover_entry: entry }
  let closed = false
  let savedAtLeastOne = false
  trackAnalytics('cover_editor_opened', context)
  return {
    frameSelected(width: number, height: number) {
      if (closed) return
      trackAnalytics('cover_frame_selected', {
        ...context,
        aspect_ratio: width > height ? 'landscape' : width < height ? 'portrait' : 'square',
      })
    },
    startExport(includeIntro: boolean, hasText: boolean) {
      const startedAt = performance.now()
      const attempt = {
        ...context,
        operation_id: createAnalyticsOperationId(),
        cover_output: includeIntro ? 'image_and_video' : 'image_only',
        cover_has_text: hasText,
      }
      const active = !closed
      if (active) trackAnalytics('cover_export_started', attempt)
      let finished = false
      return (outcome: CoverExportOutcome, failure?: CoverFailure) => {
        if (!active || finished) return
        finished = true
        if (outcome === 'success' || outcome === 'partial') savedAtLeastOne = true
        trackAnalytics('cover_export_finished', {
          ...attempt,
          cover_export_outcome: outcome,
          duration_ms: Math.max(0, Math.round(performance.now() - startedAt)),
          ...(failure ? { cover_failure: failure } : {}),
        })
      }
    },
    close(stage: CoverStage) {
      if (closed) return
      closed = true
      trackAnalytics('cover_editor_closed', {
        ...context,
        cover_stage: stage,
        cover_has_saved: savedAtLeastOne,
      })
    },
  }
}

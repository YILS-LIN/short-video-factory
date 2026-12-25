export type AnalyticsEventName =
  | 'installation_first_seen'
  | 'app_started'
  | 'app_ready'
  | 'app_active'
  | 'activation_completed'
  | 'repeat_generation_completed'
  | 'video_generation_blocked'
  | 'video_generation_started'
  | 'video_generation_succeeded'
  | 'video_generation_failed'
  | 'video_generation_cancelled'
  | 'text_generation_finished'
  | 'tts_preview_finished'
  | 'tts_generation_finished'
  | 'batch_started'
  | 'batch_finished'
  | 'provider_picker_opened'
  | 'provider_impression'
  | 'provider_selected'
  | 'provider_link_clicked'
  | 'provider_link_opened'
  | 'provider_config_saved'
  | 'provider_test_finished'
  | 'update_check_finished'
  | 'media_import_finished'
  | 'cover_editor_opened'
  | 'cover_frame_selected'
  | 'cover_export_started'
  | 'cover_export_finished'
  | 'cover_editor_closed'

export type AnalyticsScalar = string | number | boolean

export type ProviderLinkType = 'registration' | 'api_key' | 'model_docs'

export interface AnalyticsTrackParams {
  event: AnalyticsEventName
  data?: Record<string, AnalyticsScalar>
}

export interface AnalyticsContextParams {
  title: string
  locale: string
}

export interface GenerationUsageSummary {
  source: 'generated' | 'edited' | 'reused' | 'unknown'
  protocol?: 'openai-compatible' | 'openai-responses' | 'anthropic-messages'
  providerCategory: 'openai' | 'anthropic' | 'compatible' | 'custom' | 'unknown'
  callCount: number
  inputTokens?: number
  outputTokens?: number
  usageComplete: boolean
}

import type { SubtitleAsset, SubtitleStyleConfig } from '../../src/effect-engine/shared/types'

export interface AudioVolumeConfig {
  voiceVolume?: string // voice音量，如 "1.5"（倍数）或 "-3dB"（分贝）
  bgmVolume?: string // bgm音量，如 "0.5"（倍数）或 "-6dB"（分贝）
  targetLoudness?: string // 目标响度（LUFS），如 "-16"（YouTube推荐）或 "-14"（Spotify推荐）
}

export type VideoFillMode = 'contain' | 'cover'

export interface RenderVideoParams {
  offerCover?: boolean
  diagnosticContext?: import('../../src/lib/generation-diagnostics').GenerationLogContext
  videoFiles: string[]
  timeRanges: [string, string][]
  audioFiles?: { voice?: string; bgm?: string }
  subtitleFile?: string
  subtitleText?: string
  subtitleAsset?: SubtitleAsset
  subtitleStyle?: Partial<SubtitleStyleConfig>
  subtitlesEnabled?: boolean
  exportSubtitles?: boolean
  outputSize: { width: number; height: number }
  videoFillMode?: VideoFillMode
  outputPath: string
  outputDuration?: string
  audioVolume?: AudioVolumeConfig
}

export interface ExecuteFFmpegResult {
  stdout: string
  stderr: string
  code: number
  subtitleExportError?: string
  outputPath?: string
  coverSource?: import('../cover-types').CoverSource
}

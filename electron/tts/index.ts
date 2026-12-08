import fs from 'node:fs'
import path from 'node:path'
import { EdgeTTS, hasMp3FrameHeader } from '../lib/edge-tts'
import { parseBuffer } from 'music-metadata'
import {
  EdgeTtsSynthesizeCommonParams,
  EdgeTtsSynthesizeToFileParams,
  EdgeTtsSynthesizeToFileResult,
} from './types'
import { getAppTempPath } from '../lib/tools'
import { app } from 'electron'
import {
  classifyProxyError,
  createProxyTestResolver,
  getRequestProxyAgent,
} from '../lib/proxy-settings'
import type { ProxyActionResult } from '../proxy-types'

const edgeTts = new EdgeTTS(getRequestProxyAgent)
let proxyTestRunning = false

export async function testProxySettings(input: unknown): Promise<ProxyActionResult> {
  if (proxyTestRunning) return { ok: false, error: 'busy' }
  proxyTestRunning = true
  try {
    const edge = new EdgeTTS(createProxyTestResolver(input))
    const voices = await edge.getVoices(AbortSignal.timeout(12000))
    if (!voices.length) return { ok: false, error: 'upstream-error' }
    return { ok: true }
  } catch (error) {
    return { ok: false, error: classifyProxyError(error) }
  } finally {
    proxyTestRunning = false
  }
}
const setupTime = new Date().getTime()
const EDGE_TTS_CBR_BITS_PER_SECOND = 48_000

const createAbortError = () => {
  const error = new Error('EdgeTTS synthesis cancelled')
  error.name = 'AbortError'
  return error
}

function getCbrDuration(buffer: Buffer): number | undefined {
  if (buffer.length === 0 || !hasMp3FrameHeader(buffer)) return undefined

  const duration = (buffer.length * 8) / EDGE_TTS_CBR_BITS_PER_SECOND
  return Number.isFinite(duration) && duration > 0 ? duration : undefined
}

export function getTempTtsVoiceFilePath() {
  return path.join(getAppTempPath(), `temp-tts-voice-${setupTime}.mp3`).replace(/\\/g, '/')
}

export function clearCurrentTtsFiles() {
  const voicePath = getTempTtsVoiceFilePath()
  if (fs.existsSync(voicePath)) {
    fs.unlinkSync(voicePath)
  }
  const srtPath = path.join(path.dirname(voicePath), path.basename(voicePath, '.mp3') + '.srt')
  if (fs.existsSync(srtPath)) {
    fs.unlinkSync(srtPath)
  }
}

app.on('before-quit', () => {
  clearCurrentTtsFiles()
})

export async function edgeTtsGetVoiceList() {
  try {
    return await edgeTts.getVoices()
  } catch (error) {
    // Axios errors can contain the full agent/config; never serialize that through IPC.
    throw new Error(`Edge TTS voice list: ${classifyProxyError(error)}`)
  }
}

export async function edgeTtsSynthesizeToBase64(params: EdgeTtsSynthesizeCommonParams) {
  const { text, voice, options } = params
  const result = await edgeTts.synthesize(text, voice, options)
  return result.toBase64()
}

export async function edgeTtsSynthesizeToFile(
  params: EdgeTtsSynthesizeToFileParams & { abortSignal?: AbortSignal },
): Promise<EdgeTtsSynthesizeToFileResult> {
  const { text, voice, options, withCaption } = params
  if (params.abortSignal?.aborted) throw createAbortError()

  const result = await edgeTts.synthesize(text, voice, options, params.abortSignal)
  if (params.abortSignal?.aborted) throw createAbortError()
  const audioBuffer = result.getBuffer()

  if (audioBuffer.length === 0) {
    throw new Error(`EdgeTTS 未收到 audio 数据：voice=${voice}, textLength=${text.length}`)
  }
  if (!hasMp3FrameHeader(audioBuffer)) {
    throw new Error(
      `EdgeTTS 收到 audio 但 Buffer 不包含有效 MP3 帧：voice=${voice}, textLength=${text.length}, audioBytes=${audioBuffer.length}`,
    )
  }

  // EdgeTTS 固定返回 48 kbps CBR MP3; metadata parser failures should not discard valid audio.
  let duration = 0
  let metadataError: string | undefined
  try {
    const metadata = await parseBuffer(audioBuffer, { mimeType: 'audio/mpeg' })
    duration = metadata.format?.duration ?? 0
  } catch (error) {
    metadataError = error instanceof Error ? error.message : String(error)
  }

  if (!Number.isFinite(duration) || duration <= 0) {
    const fallbackDuration = getCbrDuration(audioBuffer)
    if (fallbackDuration) {
      duration = fallbackDuration
      console.warn('[EdgeTTS] duration-cbr-fallback-used', {
        voice,
        textLength: text.length,
        audioBytes: audioBuffer.length,
        duration,
        metadataError: metadataError ?? 'metadata duration was non-positive',
      })
    } else {
      throw new Error(
        `EdgeTTS MP3 元数据解析失败且 CBR fallback 失败：voice=${voice}, textLength=${text.length}, audioBytes=${audioBuffer.length}, metadataError=${metadataError ?? 'metadata duration was non-positive'}`,
      )
    }
  }

  if (params.abortSignal?.aborted) throw createAbortError()

  const outputPath = params.outputPath ?? getTempTtsVoiceFilePath()
  const outputAudioPath = outputPath.endsWith('.mp3') ? outputPath : `${outputPath}.mp3`
  const srtPath = path.join(path.dirname(outputPath), path.basename(outputPath, '.mp3') + '.srt')
  for (const previousOutputPath of [outputAudioPath, srtPath]) {
    if (fs.existsSync(previousOutputPath)) fs.unlinkSync(previousOutputPath)
  }
  if (!fs.existsSync(path.dirname(outputPath))) {
    fs.mkdirSync(path.dirname(outputPath), { recursive: true })
  }

  try {
    await result.toFile(outputPath)
    if (params.abortSignal?.aborted) throw createAbortError()

    const srtText = withCaption ? result.getCaptionSrtString() : undefined
    if (srtText) {
      fs.writeFileSync(srtPath, srtText)
    }

    return {
      duration,
      srtText,
    }
  } catch (error) {
    for (const partialOutputPath of [outputAudioPath, srtPath]) {
      try {
        if (fs.existsSync(partialOutputPath)) fs.unlinkSync(partialOutputPath)
      } catch (cleanupError) {
        console.warn('清理语音合成部分输出失败:', partialOutputPath, cleanupError)
      }
    }
    throw error
  }
}

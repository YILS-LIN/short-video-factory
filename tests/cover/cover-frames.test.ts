// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { captureVideoFrame, formatTime } from '../../src/views/Home/components/cover-frames'

describe('cover frame capture', () => {
  function video(properties: Record<string, number | boolean> = {}) {
    const element = document.createElement('video')
    const state = {
      readyState: 2,
      seeking: false,
      videoWidth: 720,
      videoHeight: 1280,
      ...properties,
    }
    for (const [key, value] of Object.entries(state)) {
      Object.defineProperty(element, key, { value })
    }
    return element
  }

  it('does not capture an undecoded or in-flight frame', () => {
    expect(captureVideoFrame(video({ seeking: true }))).toBeUndefined()
    expect(captureVideoFrame(video({ readyState: 1 }))).toBeUndefined()
  })

  it('draws a decoded portrait frame at its source resolution', () => {
    const drawImage = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage,
    } as unknown as ReturnType<HTMLCanvasElement['getContext']>)
    const source = video()
    const canvas = captureVideoFrame(source)
    expect([canvas?.width, canvas?.height]).toEqual([720, 1280])
    expect(drawImage).toHaveBeenCalledWith(source, 0, 0, 720, 1280)
  })

  it('sets a clock that rolls over cleanly at the minute boundary', () => {
    expect(formatTime(59.999)).toBe('01:00.00')
    expect(formatTime(4.03)).toBe('00:04.03')
    expect(formatTime(5.43, false)).toBe('00:05')
  })
})

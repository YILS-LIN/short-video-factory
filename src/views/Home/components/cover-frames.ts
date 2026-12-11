export function formatTime(seconds: number, precise = true): string {
  const value = Math.max(0, Math.round(seconds * 100))
  const minutes = String(Math.floor(value / 6000)).padStart(2, '0')
  const whole = String(Math.floor(value / 100) % 60).padStart(2, '0')
  return `${minutes}:${whole}${precise ? '.' + String(value % 100).padStart(2, '0') : ''}`
}

export function captureVideoFrame(video: HTMLVideoElement): HTMLCanvasElement | undefined {
  if (video.readyState < 2 || video.seeking || !video.videoWidth || !video.videoHeight) return
  // Match the cover encoder's even-dimension and maximum-size limits.
  const scale = Math.min(1, 4096 / Math.max(video.videoWidth, video.videoHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(2, Math.floor((video.videoWidth * scale) / 2) * 2)
  canvas.height = Math.max(2, Math.floor((video.videoHeight * scale) / 2) * 2)
  const context = canvas.getContext('2d')
  if (!context) return
  context.drawImage(video, 0, 0, canvas.width, canvas.height)
  return canvas
}

function waitForMedia(
  video: HTMLVideoElement,
  event: string,
  signal: AbortSignal,
  start: () => void,
) {
  return new Promise<boolean>((resolve) => {
    const cancel = () => finish(false)
    const complete = () => finish(true)
    const timer = setTimeout(cancel, 3500)
    function finish(success: boolean) {
      clearTimeout(timer)
      video.removeEventListener(event, complete)
      video.removeEventListener('error', cancel)
      signal.removeEventListener('abort', cancel)
      resolve(success)
    }
    if (signal.aborted) return cancel()
    video.addEventListener(event, complete, { once: true })
    video.addEventListener('error', cancel, { once: true })
    signal.addEventListener('abort', cancel, { once: true })
    try {
      start()
    } catch {
      cancel()
    }
  })
}

export async function collectFrameThumbnails(
  src: string,
  duration: number,
  count: number,
  signal: AbortSignal,
  onThumbnail: (index: number, url: string) => void,
) {
  if (!duration || signal.aborted) return
  const video = document.createElement('video')
  video.muted = true
  video.preload = 'auto'
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) return
  try {
    if (
      !(await waitForMedia(video, 'loadeddata', signal, () => {
        video.src = src
      }))
    )
      return
    const scale = 132 / Math.max(video.videoWidth, video.videoHeight)
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
    for (let i = 0; i < count && !signal.aborted; i++) {
      const time = Math.max(0, Math.min(duration - 0.001, ((i + 0.5) * duration) / count))
      if (
        Math.abs(video.currentTime - time) > 0.0004 &&
        !(await waitForMedia(video, 'seeked', signal, () => {
          video.currentTime = time
        }))
      )
        break
      if (signal.aborted) break
      context.drawImage(video, 0, 0, canvas.width, canvas.height)
      onThumbnail(i, canvas.toDataURL('image/jpeg', 0.72))
    }
  } catch {
    // The track stays usable if this optional second decoder cannot create thumbnails.
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}

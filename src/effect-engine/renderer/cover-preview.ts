import { Container } from 'pixi.js'
import { resolveSubtitleStyle } from '../shared/style'
import type { SubtitleStyleConfig } from '../shared/types'
import { createPixiApp } from './pixi-stage-factory'
import { renderSubtitleFrame } from './subtitle-render-runtime'
import { layoutCoverText } from '../shared/line-break'

export interface CoverTextLayer {
  text: string
  position: SubtitleStyleConfig['position']
  fontSize: number
  color: string
  strokeColor: string
  strokeWidth: number
  offsetX: number
  offsetY: number
}

export function newCoverTextLayer(index: number): CoverTextLayer {
  return {
    text: '',
    position: (['middle', 'bottom', 'top'] as const)[index % 3],
    fontSize: 72,
    color: '#ffffff',
    strokeColor: '#101010',
    strokeWidth: 6,
    offsetX: 0,
    offsetY: 0,
  }
}

export async function composeCover(frame: HTMLCanvasElement, layers: CoverTextLayer[]) {
  const size = { width: frame.width, height: frame.height }
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, size.width, size.height)
  ctx.drawImage(frame, 0, 0)

  const populated = layers.filter((layer) => layer.text.trim())
  if (!populated.length) return { canvas, clipped: false }

  const stage = await createPixiApp(size)
  let clipped = false
  try {
    for (const layer of populated) {
      const style = resolveSubtitleStyle(
        { ...layer, safeAreaBottomRatio: 0.08, minFontSize: 24, maxWidthRatio: 0.88 },
        size.width,
      )
      const font = (pixels: number) => `${style.fontWeight} ${pixels}px ${style.fontFamily}`
      await document.fonts.load(font(style.fontSize), layer.text)
      const group = new Container()
      stage.root.addChild(group)
      const layout = layoutCoverText({
        text: layer.text,
        style,
        videoWidth: size.width,
        measure: (line, px) => {
          ctx.font = font(px)
          return ctx.measureText(line).width
        },
      })
      const cues = [
        {
          id: 'cover',
          text: layer.text,
          startMs: 0,
          endMs: 1,
          lines: layout.lines,
          fontSize: layout.fontSize,
        },
      ]
      renderSubtitleFrame({ root: group, style, cues, timeMs: 0, ...size })
      if (layout.overflow) clipped = true
      const bounds = group.getLocalBounds()
      if (
        bounds.x < 0 ||
        bounds.y < 0 ||
        bounds.x + bounds.width > size.width ||
        bounds.y + bounds.height > size.height
      ) {
        clipped = true
      }
    }
    stage.app.render()
    ctx.drawImage(stage.app.canvas as HTMLCanvasElement, 0, 0)
    return { canvas, clipped }
  } finally {
    stage.app.destroy(true, { children: true })
  }
}

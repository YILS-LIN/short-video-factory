import { resolveSubtitleStyle } from '@/effect-engine/shared/style'
import type { CoverTextLayer } from '@/effect-engine/renderer/cover-preview'

export const COVER_DESIGN_KEY = 'short-video-factory:cover-design'
export const MAX_COVER_LAYERS = 6
const VERSION = 1

export interface CoverDesign {
  layers: CoverTextLayer[]
  includeIntro: boolean
}

type StorageAccess = Pick<Storage, 'getItem' | 'setItem'>
const browserStorage = () => window.localStorage
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isHex = (value: unknown): value is string =>
  typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)
const inRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max

function validateLayer(value: unknown): CoverTextLayer | null {
  if (!isRecord(value)) return null
  const { text, position, fontSize, color, strokeColor, strokeWidth, offsetX, offsetY } = value
  if (
    typeof text !== 'string' ||
    text.length > 160 ||
    (position !== 'top' && position !== 'middle' && position !== 'bottom') ||
    !inRange(fontSize, 16, 220) ||
    !isHex(color) ||
    !isHex(strokeColor) ||
    !inRange(strokeWidth, 0, 12) ||
    !inRange(offsetX, -1200, 1200) ||
    !inRange(offsetY, -1200, 1200)
  )
    return null
  return { text, position, fontSize, color, strokeColor, strokeWidth, offsetX, offsetY }
}

function decode(value: unknown): CoverDesign | null {
  if (!isRecord(value) || value.version !== VERSION || typeof value.includeIntro !== 'boolean') {
    return null
  }
  if (!Array.isArray(value.layers) || value.layers.length > MAX_COVER_LAYERS) return null
  const layers: CoverTextLayer[] = []
  for (const entry of value.layers) {
    const layer = validateLayer(entry)
    if (!layer) return null
    layers.push(layer)
  }
  return { layers, includeIntro: value.includeIntro }
}

export function readCoverDesign(storage: () => StorageAccess = browserStorage): CoverDesign | null {
  try {
    const value = storage().getItem(COVER_DESIGN_KEY)
    return value ? decode(JSON.parse(value)) : null
  } catch {
    return null
  }
}

export function rememberCoverDesign(
  result: { status: string },
  design: CoverDesign,
  storage: () => StorageAccess = browserStorage,
): void {
  // "saved" means a JPG was written, including if the optional intro MP4 failed.
  if (result.status !== 'saved') return
  try {
    const layers = design.layers.map((layer) => {
      // Use the same reference-width values as preview/export, even if a numeric input
      // was left blank or typed outside its advertised range.
      const { position, fontSize, strokeWidth, offsetX, offsetY } = resolveSubtitleStyle(layer)
      return { ...layer, position, fontSize, strokeWidth, offsetX, offsetY }
    })
    const snapshot = decode({ version: VERSION, includeIntro: design.includeIntro, layers })
    if (snapshot)
      storage().setItem(COVER_DESIGN_KEY, JSON.stringify({ version: VERSION, ...snapshot }))
  } catch {
    // Storage is optional; it must not affect a completed export.
  }
}

export function moveCoverLayer<T extends { id: number }>(
  layers: T[],
  draggedId: number,
  targetId: number,
  side: 'before' | 'after',
): T[] {
  if (draggedId === targetId) return layers
  const source = layers.findIndex(({ id }) => id === draggedId)
  const target = layers.findIndex(({ id }) => id === targetId)
  if (source < 0 || target < 0) return layers
  const index = target + (side === 'after' ? 1 : 0) - (source < target ? 1 : 0)
  if (index === source) return layers
  const next = layers.slice()
  const [layer] = next.splice(source, 1)
  next.splice(index, 0, layer)
  return next
}

import { describe, expect, it } from 'vitest'
import {
  COVER_DESIGN_KEY,
  moveCoverLayer,
  readCoverDesign,
  rememberCoverDesign,
} from '../../src/lib/cover-design-memory'
import type { CoverTextLayer } from '../../src/effect-engine/renderer/cover-preview'

const base: CoverTextLayer = {
  text: '早安',
  position: 'middle',
  fontSize: 52,
  color: '#ffffff',
  strokeColor: '#123abc',
  strokeWidth: 4,
  offsetX: 10,
  offsetY: -36,
}
const storageFixture = () => {
  const entries = new Map<string, string>()
  const storage = () => ({
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => {
      entries.set(key, value)
    },
  })
  return { storage, entries }
}

describe('global cover design memory', () => {
  it('preserves ordered text, empty blocks, style and intro, but not runtime or video fields', () => {
    const { storage, entries } = storageFixture()
    const layers = [
      { ...base, id: 12 },
      { ...base, id: 16, text: '', color: '#ad3322' },
    ]
    const design = { layers, includeIntro: true, source: 'old.mp4', time: 2 }
    rememberCoverDesign({ status: 'saved' }, design, storage)
    expect(JSON.parse(entries.get(COVER_DESIGN_KEY)!)).toEqual({
      version: 1,
      includeIntro: true,
      layers: [base, { ...base, text: '', color: '#ad3322' }],
    })
    const recovered = readCoverDesign(storage)!
    recovered.layers[0].text = 'Unsaved draft'
    expect(readCoverDesign(storage)?.layers[0].text).toBe(base.text)
  })

  it('uses one snapshot and overwrites it only on successful image saves, including partial saves', () => {
    const { storage } = storageFixture()
    expect(readCoverDesign(storage)).toBeNull()
    rememberCoverDesign({ status: 'saved' }, { layers: [base], includeIntro: false }, storage)
    const next = { layers: [{ ...base, text: '横屏设计' }], includeIntro: true }
    rememberCoverDesign({ status: 'failed' }, next, storage)
    rememberCoverDesign({ status: 'cancelled' }, next, storage)
    expect(readCoverDesign(storage)?.layers[0].text).toBe(base.text)
    const partial = { status: 'saved', introFailed: true }
    rememberCoverDesign(partial, next, storage)
    expect(readCoverDesign(storage)).toEqual(next)
    rememberCoverDesign({ status: 'saved' }, { layers: [], includeIntro: false }, storage)
    expect(readCoverDesign(storage)).toEqual({ layers: [], includeIntro: false })
  })

  it('remembers the same clamped values as the rendered cover', () => {
    const { storage } = storageFixture()
    rememberCoverDesign(
      { status: 'saved' },
      {
        layers: [{ ...base, fontSize: 300, strokeWidth: 20, offsetX: -2000 }],
        includeIntro: false,
      },
      storage,
    )
    expect(readCoverDesign(storage)?.layers[0]).toMatchObject({
      fontSize: 220,
      strokeWidth: 12,
      offsetX: -1200,
    })
  })

  it('falls back on an invalid version, malformed JSON or invalid layer', () => {
    const { storage, entries } = storageFixture()
    for (const invalid of [
      'not JSON',
      JSON.stringify({ version: 2, layers: [], includeIntro: false }),
      JSON.stringify({ version: 1, layers: [{ ...base, fontSize: 800 }], includeIntro: false }),
      JSON.stringify({ version: 1, layers: Array(7).fill(base), includeIntro: false }),
      JSON.stringify({ version: 1, layers: [base], includeIntro: 'false' }),
    ]) {
      entries.set(COVER_DESIGN_KEY, invalid)
      expect(readCoverDesign(storage)).toBeNull()
    }
  })

  it('does not surface browser storage errors to the editor or exporter', () => {
    const unavailable = () => {
      throw Error('storage unavailable')
    }
    expect(readCoverDesign(unavailable)).toBeNull()
    expect(() =>
      rememberCoverDesign({ status: 'saved' }, { layers: [base], includeIntro: true }, unavailable),
    ).not.toThrow()
    expect(() =>
      rememberCoverDesign({ status: 'saved' }, { layers: [base], includeIntro: true }, () => ({
        getItem: () => null,
        setItem: () => {
          throw Error('quota exceeded')
        },
      })),
    ).not.toThrow()
  })
})

describe('cover text reorder', () => {
  const layers = [
    { ...base, id: 1 },
    { ...base, id: 2 },
    { ...base, id: 3 },
  ]
  it('moves either way at the requested edge without mutating blocks or source order', () => {
    expect(moveCoverLayer(layers, 1, 3, 'after')).toEqual([layers[1], layers[2], layers[0]])
    const next = moveCoverLayer(layers, 3, 1, 'before')
    expect(next.map(({ id }) => id)).toEqual([3, 1, 2])
    expect(next[0]).toBe(layers[2])
    expect(layers.map(({ id }) => id)).toEqual([1, 2, 3])
  })
  it('leaves no-op, self and stale targets unchanged', () => {
    expect(moveCoverLayer(layers, 1, 2, 'before')).toBe(layers)
    expect(moveCoverLayer(layers, 2, 2, 'after')).toBe(layers)
    expect(moveCoverLayer(layers, 99, 1, 'after')).toBe(layers)
  })
})

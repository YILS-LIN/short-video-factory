import { expect, it } from 'vitest'
import { layoutCoverText } from '../../src/effect-engine/shared/line-break'
import { resolveSubtitleStyle } from '../../src/effect-engine/shared/style'

const layout = (text: string, width: number) =>
  layoutCoverText({
    text,
    videoWidth: width,
    style: { ...resolveSubtitleStyle({}, 1080), fontSize: 10, minFontSize: 10 },
    measure: (line, px) => Array.from(line).length * px,
  })

it('preserves punctuation and spacing in the title', () => {
  expect(layout('短视频工厂 / MINE-116', 400).lines).toEqual([{ text: '短视频工厂 / MINE-116' }])
})
it('wraps CJK text without discarding glyphs or adding spaces', () => {
  const result = layout('山林救援站', 40)
  expect(result.lines.map((line) => line.text)).toEqual(['山林救', '援站'])
  expect(result.overflow).toBe(false)
})
it('marks unbreakable and excessive text for user correction', () => {
  expect(layout('verylongword', 40).overflow).toBe(true)
  expect(layout('山林救援站向前八百米', 40).overflow).toBe(true)
})

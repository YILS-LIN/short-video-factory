import { expect, it } from 'vitest'
import { defaultSubtitleStyle } from '../../src/effect-engine/default-style'
import { autoLineBreak } from '../../src/effect-engine/shared/line-break'

function layout(text: string, fontSize = 20, minFontSize = 16) {
  return autoLineBreak({
    text,
    style: { ...defaultSubtitleStyle, fontSize, minFontSize, maxWidthRatio: 1 },
    videoWidth: 160,
    measure: (value, size) => value.length * size,
  })
}

it('shrinks a long word even when it fits the line count', () => {
  expect(layout('storyboard').fontSize).toBe(16)
})

it('tries the exact scaled minimum before falling back', () => {
  expect(layout('storyboard', 17.5, 16).fontSize).toBe(16)
})

it('never moves later words back to a previous line at minimum size', () => {
  const result = layout('start animation is ready', 16)
  expect(result.lines.map((line) => line.text)).toEqual(['start', 'animation is ready'])
})

it('keeps the preferred size and punctuation when the text fits', () => {
  expect(layout('Hi, all!')).toEqual({ fontSize: 20, lines: [{ text: 'Hi, all!' }] })
})

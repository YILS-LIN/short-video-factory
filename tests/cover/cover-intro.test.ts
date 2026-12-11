// @vitest-environment node
import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { buildCoverIntroArgs } from '../../electron/ffmpeg/cover-intro'

const require = createRequire(import.meta.url)
const executable = require('ffmpeg-static') as string
const run = promisify(execFile)
async function ff(args: string[]) {
  const result = await run(executable, ['-v', 'error', '-nostdin', ...args], {
    encoding: 'buffer',
    maxBuffer: 4 * 1024 * 1024,
  })
  return result.stdout
}

describe('cover intro delivery', () => {
  it('inserts exactly three 30 fps frames and delays audio by 100ms', () => {
    const args = buildCoverIntroArgs('/a/中文 成片.mp4', '/b/still.jpg', '/b/output.mp4', 720, 1280)
    expect(args).toContain('/a/中文 成片.mp4')
    expect(args).toContain('/b/still.jpg')
    expect(args).toContain('-n')
    expect(args).toContain('adelay=100:all=1')
    expect(args).toContain('0:a:0?')
    expect(args[args.indexOf('-filter_complex') + 1]).toContain('[0:V:0]fps=30')
    expect(args[args.indexOf('-filter_complex') + 1]).toContain('tpad=start=3:start_mode=clone')
    expect(args[args.indexOf('-filter_complex') + 1]).toContain("enable='lt(t,0.1)'")
  })

  it.each([
    [0, 1280],
    [719, 1280],
    [720, 5000],
    [NaN, 1280],
  ])('rejects invalid dimensions %s × %s', (width, height) =>
    expect(() => buildCoverIntroArgs('a', 'b', 'c', width, height)).toThrow(),
  )
})

describe('cover intro encoding with bundled FFmpeg', () => {
  it.each([false, true])(
    'preserves the original and adds three frames (audio: %s)',
    async (audio) => {
      const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'svf-intro-'))
      try {
        const source = path.join(folder, '短视频 原片.mp4')
        const image = path.join(folder, '封面.jpg')
        const output = path.join(folder, '短视频 带片头.mp4')
        await ff([
          '-f',
          'lavfi',
          '-i',
          'color=black:size=64x64:rate=30:duration=0.5',
          ...(audio
            ? ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.5:sample_rate=48000']
            : []),
          '-c:v',
          'libx264',
          '-threads',
          '1',
          ...(audio ? ['-c:a', 'aac'] : []),
          source,
        ])
        await ff([
          '-f',
          'lavfi',
          '-i',
          'color=white:size=64x64:rate=30',
          '-frames:v',
          '1',
          '-threads',
          '1',
          image,
        ])
        const original = await fs.readFile(source)
        await ff(buildCoverIntroArgs(source, image, output, 64, 64))
        expect(await fs.readFile(source)).toEqual(original)
        const pictures = await ff(['-i', output, '-an', '-pix_fmt', 'gray', '-f', 'rawvideo', '-'])
        expect(pictures.length / 4096).toBe(18)
        expect([0, 1, 2, 3].map((frame) => pictures[frame * 4096 + 200])).toEqual([
          255, 255, 255, 0,
        ])
        if (audio) {
          const pcm = await ff([
            '-i',
            output,
            '-vn',
            '-ac',
            '1',
            '-ar',
            '48000',
            '-f',
            's16le',
            '-',
          ])
          const peak = (start: number, end: number) =>
            Math.max(
              ...Array.from({ length: (end - start) * 48 }, (_, i) =>
                Math.abs(pcm.readInt16LE((start * 48 + i) * 2)),
              ),
            )
          expect(peak(10, 70)).toBeLessThan(50)
          expect(peak(140, 200)).toBeGreaterThan(1000)
        } else {
          await expect(ff(['-i', output, '-map', '0:a:0', '-f', 'null', '-'])).rejects.toThrow()
        }
      } finally {
        await fs.rm(folder, { recursive: true, force: true })
      }
    },
    30000,
  )
})

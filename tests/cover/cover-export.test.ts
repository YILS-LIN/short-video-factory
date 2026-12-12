import { EventEmitter } from 'node:events'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { WebContents } from 'electron'
import { expect, it, vi } from 'vitest'
import { grantCoverSource, registerCoverIpc } from '../../electron/cover-ipc'

const handle = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({
  ipcMain: { handle },
  BrowserWindow: { fromWebContents: () => ({}) },
  dialog: {},
  nativeImage: {
    createFromBuffer: () => ({ isEmpty: () => false, getSize: () => ({ width: 2, height: 2 }) }),
  },
}))
vi.mock('../../electron/ffmpeg', () => ({
  executeFFmpeg: (args: string[]) => fs.writeFile(args[args.length - 1], 'intro'),
}))

it('exports beside the source without a dialog and preserves earlier files on repeat', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'svf-cover-export-'))
  try {
    const source = path.join(dir, '视频.mp4')
    await fs.writeFile(source, 'original')
    const sender = new EventEmitter() as WebContents
    registerCoverIpc(() => true)
    const save = handle.mock.calls.find(([channel]) => channel === 'cover-export')![1]
    const input = {
      sourceId: grantCoverSource(sender, source)!.id,
      suggestedName: '视频.cover',
      jpeg: Uint8Array.of(255, 216, 255, 1).buffer,
      width: 2,
      height: 2,
      includeIntro: false,
    }
    const imagePath = path.join(dir, '视频.cover.jpg')
    expect(await save({ sender }, input)).toEqual({ status: 'saved', imagePath })
    const videoPath = path.join(dir, '视频.cover(1)-intro.mp4')
    expect(await save({ sender }, { ...input, includeIntro: true })).toEqual({
      status: 'saved',
      imagePath: path.join(dir, '视频.cover(1).jpg'),
      videoPath,
    })
    expect(await fs.readFile(imagePath)).toEqual(Buffer.from(input.jpeg))
    expect(await fs.readFile(source, 'utf8')).toBe('original')
    expect(await fs.readFile(videoPath, 'utf8')).toBe('intro')
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

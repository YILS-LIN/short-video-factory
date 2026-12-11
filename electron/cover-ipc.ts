import {
  BrowserWindow,
  dialog,
  ipcMain,
  nativeImage,
  type IpcMainInvokeEvent,
  type WebContents,
} from 'electron'
import { constants, promises as fs } from 'node:fs'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { executeFFmpeg } from './ffmpeg'
import { buildCoverIntroArgs } from './ffmpeg/cover-intro'
import { generateUniqueFileName } from './lib/tools'
import type { CoverExportInput, CoverExportResult, CoverSource } from './cover-types'

const grants = new WeakMap<WebContents, Map<string, string>>()
const busy = new WeakSet<WebContents>()

export function grantCoverSource(sender: WebContents, videoPath: string): CoverSource | undefined {
  if (!path.isAbsolute(videoPath) || path.extname(videoPath).toLowerCase() !== '.mp4') return
  let entries = grants.get(sender)
  if (!entries) {
    entries = new Map()
    grants.set(sender, entries)
  }
  if (entries.size >= 16) entries.delete(entries.keys().next().value!)
  const id = randomUUID()
  entries.set(id, videoPath)
  return { id, name: path.basename(videoPath), url: pathToFileURL(videoPath).href }
}

function sanitizedName(value: unknown, fallback: string) {
  if (typeof value !== 'string') return fallback
  const name = Array.from(
    value
      .trim()
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .replace(/[. ]+$/, ''),
  )
    .slice(0, 100)
    .join('')
  return name && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) ? name : fallback
}

function validateJpeg(input: CoverExportInput) {
  if (
    !(input.jpeg instanceof ArrayBuffer) ||
    input.jpeg.byteLength < 4 ||
    input.jpeg.byteLength > 16 * 1024 * 1024
  )
    return
  const { width, height } = input
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 2 ||
    height < 2 ||
    width > 4096 ||
    height > 4096 ||
    width % 2 !== 0 ||
    height % 2 !== 0
  )
    return
  const bytes = Buffer.from(input.jpeg)
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return
  const decoded = nativeImage.createFromBuffer(bytes)
  if (decoded.isEmpty()) return
  const size = decoded.getSize()
  return size.width === width && size.height === height ? bytes : undefined
}

async function publishVideo(tempFile: string, imagePath: string) {
  const stem = imagePath.replace(/\.jpe?g$/i, '')
  for (let i = 0; i < 100; i++) {
    const target = `${stem}-intro${i ? `-${i + 1}` : ''}.mp4`
    try {
      await fs.copyFile(tempFile, target, constants.COPYFILE_EXCL)
      return target
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  throw new Error('No available output name')
}

export function registerCoverIpc(trusted: (event: IpcMainInvokeEvent) => boolean) {
  ipcMain.handle('cover-select-source', async (event): Promise<CoverSource | null> => {
    if (!trusted(event)) throw new Error('Untrusted cover IPC sender.')
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return null
    const result = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [{ name: 'MP4', extensions: ['mp4'] }],
    })
    if (result.canceled || !result.filePaths[0]) return null
    return grantCoverSource(event.sender, result.filePaths[0]) ?? null
  })

  ipcMain.handle(
    'cover-export',
    async (event, input: CoverExportInput): Promise<CoverExportResult> => {
      if (!trusted(event)) throw new Error('Untrusted cover IPC sender.')
      const sender = event.sender
      const source = grants.get(sender)?.get(input?.sourceId)
      const win = BrowserWindow.fromWebContents(sender)
      if (!win || !source || !(await fs.stat(source).catch(() => null))?.isFile())
        return { status: 'failed', reason: 'source-missing' }
      if (busy.has(sender)) return { status: 'failed', reason: 'save-failed' }
      const bytes = validateJpeg(input)
      if (!bytes) return { status: 'failed', reason: 'invalid-image' }
      busy.add(sender)
      let tempDir: string | undefined
      const abort = new AbortController()
      const cancel = () => abort.abort()
      sender.once('destroyed', cancel)
      try {
        const stem = sanitizedName(
          typeof input.suggestedName === 'string'
            ? input.suggestedName.replace(/\.jpe?g$/i, '')
            : undefined,
          'cover',
        )
        const result = await dialog.showSaveDialog(win, {
          defaultPath: generateUniqueFileName(path.join(path.dirname(source), `${stem}.jpg`)),
          filters: [{ name: 'JPEG', extensions: ['jpg', 'jpeg'] }],
          properties: ['createDirectory'],
        })
        if (result.canceled || !result.filePath || abort.signal.aborted)
          return { status: 'cancelled' }
        const imagePath = /\.jpe?g$/i.test(result.filePath)
          ? result.filePath
          : `${result.filePath}.jpg`
        tempDir = await fs.mkdtemp(path.join(path.dirname(imagePath), '.svf-cover-'))
        const tempImage = path.join(tempDir, 'cover.jpg')
        await fs.writeFile(tempImage, bytes)
        await fs.copyFile(tempImage, imagePath, constants.COPYFILE_EXCL)
        if (input.includeIntro !== true) return { status: 'saved', imagePath }
        try {
          const tempVideo = path.join(tempDir, 'video.mp4')
          await executeFFmpeg(
            buildCoverIntroArgs(source, tempImage, tempVideo, input.width, input.height),
            { abortSignal: abort.signal },
          )
          if (abort.signal.aborted) return { status: 'saved', imagePath, introFailed: true }
          return { status: 'saved', imagePath, videoPath: await publishVideo(tempVideo, imagePath) }
        } catch {
          return { status: 'saved', imagePath, introFailed: true }
        }
      } catch {
        return { status: 'failed', reason: 'save-failed' }
      } finally {
        sender.removeListener('destroyed', cancel)
        busy.delete(sender)
        if (tempDir) await fs.rm(tempDir, { force: true, recursive: true }).catch(() => {})
      }
    },
  )
}

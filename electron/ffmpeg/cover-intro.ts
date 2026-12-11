// The output is intentionally normalized to the application's 30 fps delivery format.
// Three frames at 30 fps give an exact 100 ms lead-in.
export const coverIntroFps = 30
export const coverIntroMs = 100

export function buildCoverIntroArgs(
  source: string,
  image: string,
  output: string,
  width: number,
  height: number,
): string[] {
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
    throw new Error('Invalid cover dimensions')

  const coverFrames = (coverIntroFps * coverIntroMs) / 1000
  const base = `scale=${width}:${height},setsar=1,format=yuv420p`
  const filter = [
    `[0:V:0]fps=${coverIntroFps},${base},tpad=start=${coverFrames}:start_mode=clone[main]`,
    `[1:v:0]${base}[cover]`,
    `[main][cover]overlay=enable='lt(t,${coverIntroMs / 1000})':eof_action=repeat[out]`,
  ].join(';')
  return [
    '-nostdin',
    '-hide_banner',
    '-loglevel',
    'error',
    '-n',
    '-filter_complex_threads',
    '1',
    '-protocol_whitelist',
    'file',
    '-f',
    'mov',
    '-i',
    source,
    '-protocol_whitelist',
    'file',
    '-i',
    image,
    '-filter_complex',
    filter,
    '-map',
    '[out]',
    '-map',
    '0:a:0?',
    '-af',
    `adelay=${coverIntroMs}:all=1`,
    '-map_metadata',
    '-1',
    '-c:v',
    'libx264',
    '-preset',
    'fast',
    '-crf',
    '19',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-movflags',
    '+faststart',
    output,
  ]
}

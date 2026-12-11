export interface CoverSource {
  id: string
  name: string
  url: string
}

export interface CoverExportInput {
  sourceId: string
  jpeg: ArrayBuffer
  width: number
  height: number
  includeIntro: boolean
  suggestedName: string
}

export type CoverExportResult =
  | { status: 'cancelled' }
  | { status: 'saved'; imagePath: string; videoPath?: string; introFailed?: boolean }
  | { status: 'failed'; reason: 'source-missing' | 'invalid-image' | 'save-failed' }

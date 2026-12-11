import { beforeEach, describe, expect, it, vi } from 'vitest'
import { startCoverAnalytics } from '../../src/lib/cover-analytics'
import { trackAnalytics } from '../../src/lib/analytics'

vi.mock('../../src/lib/analytics', () => ({
  createAnalyticsOperationId: vi
    .fn()
    .mockReturnValueOnce('6854a4ce-b513-4886-9270-f2449c8e2e3e')
    .mockReturnValueOnce('5046fff8-e195-4bba-af6a-a8725e8ee9ca')
    .mockReturnValue('051f88b0-0f2f-4898-be77-13d0d8278cd9'),
  trackAnalytics: vi.fn(),
}))

describe('cover workflow analytics', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('links the editing session with explicit attempts, including re-export and partial success', () => {
    const session = startCoverAnalytics('render_result')
    session.frameSelected(1080, 1920)
    const first = session.startExport(true, true)
    first('partial', 'intro_failed')
    first('success')
    const second = session.startExport(false, false)
    second('cancelled')
    session.close('text_editing')
    session.close('frame_selection')

    const calls = vi.mocked(trackAnalytics).mock.calls
    expect(calls.map(([name]) => name)).toEqual([
      'cover_editor_opened',
      'cover_frame_selected',
      'cover_export_started',
      'cover_export_finished',
      'cover_export_started',
      'cover_export_finished',
      'cover_editor_closed',
    ])
    expect(
      calls.every(([, data]) => data?.cover_session_id === calls[0][1]?.cover_session_id),
    ).toBe(true)
    expect(calls[1][1]).toMatchObject({ aspect_ratio: 'portrait', cover_entry: 'render_result' })
    expect(calls[3][1]).toMatchObject({
      operation_id: calls[2][1]?.operation_id,
      cover_output: 'image_and_video',
      cover_has_text: true,
      cover_export_outcome: 'partial',
      cover_failure: 'intro_failed',
      duration_ms: expect.any(Number),
    })
    expect(calls[5][1]?.operation_id).not.toBe(calls[3][1]?.operation_id)
    expect(calls[6][1]).toMatchObject({ cover_has_saved: true, cover_stage: 'text_editing' })
  })

  it('counts leaving the standalone picker without an export only once', () => {
    const session = startCoverAnalytics('local_video')
    session.close('frame_selection')
    session.frameSelected(1080, 1920)
    expect(trackAnalytics).toHaveBeenCalledTimes(2)
    expect(trackAnalytics).toHaveBeenLastCalledWith('cover_editor_closed', {
      cover_session_id: expect.any(String),
      cover_entry: 'local_video',
      cover_stage: 'frame_selection',
      cover_has_saved: false,
    })
  })
})

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { aggregateEvents } from '../scripts/analytics/aggregate.mjs'

const sessionA = '6854a4ce-b513-4886-9270-f2449c8e2e3e'
const sessionB = '37cac164-3b8e-414f-b1e9-6a14791e8a63'
const sessionC = '91ac2ea2-0c16-455e-bb38-83b991c1ff51'
const id = 'e7e77fc2-44d6-4914-ba86-666b8c53ab76'
function row(name, session, data = {}) {
  return {
    installationId: id,
    name,
    timestamp: '2026-12-11T08:00:00Z',
    data: { cover_session_id: session, ...data },
  }
}

describe('cover usage report', () => {
  it('counts sessions separately from export attempts, including failure and cancellation', () => {
    const video = {
      operation_id: '5046fff8-e195-4bba-af6a-a8725e8ee9ca',
      cover_output: 'image_and_video',
    }
    const retry = {
      operation_id: '9cc7e21f-2f0d-43d1-8b85-3a3379abfea0',
      cover_output: 'image_and_video',
    }
    const image = {
      operation_id: '051f88b0-0f2f-4898-be77-13d0d8278cd9',
      cover_output: 'image_only',
    }
    const rows = [
      row('cover_editor_opened', sessionA, { cover_entry: 'render_result' }),
      row('cover_editor_opened', sessionA, { cover_entry: 'render_result' }),
      row('cover_frame_selected', sessionA),
      row('cover_frame_selected', sessionA),
      row('cover_export_started', sessionA, video),
      row('cover_export_finished', sessionA, { ...video, cover_export_outcome: 'failed' }),
      row('cover_export_started', sessionA, retry),
      row('cover_export_finished', sessionA, {
        ...retry,
        cover_export_outcome: 'success',
        duration_ms: 724,
      }),
      row('cover_export_finished', sessionA, {
        ...retry,
        cover_export_outcome: 'success',
        duration_ms: 800,
      }),
      row('cover_editor_closed', sessionA, { cover_has_saved: true }),
      row('cover_editor_opened', sessionB, { cover_entry: 'local_video' }),
      row('cover_export_finished', sessionB, { ...image, cover_export_outcome: 'cancelled' }),
      row('cover_editor_closed', sessionB, { cover_has_saved: false }),
      row('cover_editor_opened', sessionC, { cover_entry: 'local_video' }),
    ]
    const { summary } = aggregateEvents(rows)
    const usage = summary.coverUsage
    const { opened, frameSelected, exported, closedWithoutSaving, exportRate } = usage
    assert.deepEqual(
      { opened, frameSelected, exported, closedWithoutSaving, exportRate },
      {
        opened: 3,
        frameSelected: 1,
        exported: 1,
        closedWithoutSaving: 1,
        exportRate: 1 / 3,
      },
    )
    assert.deepEqual(usage.exports, {
      attempts: 3,
      success: 1,
      partial: 0,
      failed: 1,
      cancelled: 1,
    })
    assert.deepEqual(usage.byEntry, {
      render_result: { opened: 1, frameSelected: 1, exported: 1, closedWithoutSaving: 0 },
      local_video: { opened: 2, frameSelected: 0, exported: 0, closedWithoutSaving: 1 },
    })
    assert.deepEqual(usage.byOutput.image_only, {
      attempts: 1,
      success: 0,
      partial: 0,
      failed: 0,
      cancelled: 1,
      durationMs: { p50: null, p90: null },
    })
    assert.deepEqual(usage.byOutput.image_and_video, {
      attempts: 2,
      success: 1,
      partial: 0,
      failed: 1,
      cancelled: 0,
      durationMs: { p50: 724, p90: 724 },
    })
    assert.equal(summary.totalSuccessfulVideos, 0)
  })

  it('uses a null conversion rate if there are no sessions', () => {
    assert.equal(aggregateEvents([row('app_started')]).summary.coverUsage.exportRate, null)
  })
})

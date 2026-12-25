import { describe, expect, it } from 'vitest'
import { isAnalyticsEventName, sanitizeAnalyticsData } from '../../electron/lib/analytics/schema'
import {
  createAnalyticsState,
  getAnalyticsDate,
  parseAnalyticsState,
} from '../../electron/lib/analytics/state'

describe('analytics event schema', () => {
  it('accepts a remote provider ID only when allowlisted and drops private configuration', () => {
    const data = { provider_id: 'new-partner', provider_group: 'partners', api_key: 'secret' }
    expect(sanitizeAnalyticsData('provider_impression', data, new Set(['new-partner']))).toEqual({
      provider_id: 'new-partner',
      provider_group: 'partners',
    })
    expect(sanitizeAnalyticsData('provider_impression', data, new Set())).toEqual({
      provider_id: 'remote_other',
      provider_group: 'partners',
    })
  })

  it('allows only known event names', () => {
    expect(isAnalyticsEventName('video_generation_succeeded')).toBe(true)
    expect(isAnalyticsEventName('raw-prompt')).toBe(false)
    expect(isAnalyticsEventName({})).toBe(false)
  })

  it('keeps approved event attributes and drops arbitrary or invalid values', () => {
    expect(
      sanitizeAnalyticsData('video_generation_failed', {
        operation_id: 'c2c5b9e6-32fb-4c2b-9495-9a0194630d5d',
        trigger: 'manual',
        failed_stage: 'tts',
        error_code: 'network_timeout',
        duration_ms: 1250,
        prompt: 'private user content',
        api_key: 'private secret',
        text_source: 'unrecognized-value',
        input_tokens: -1,
      }),
    ).toEqual({
      operation_id: 'c2c5b9e6-32fb-4c2b-9495-9a0194630d5d',
      trigger: 'manual',
      failed_stage: 'tts',
      error_code: 'network_timeout',
      duration_ms: 1250,
    })
  })

  it('keeps only cover funnel metadata and excludes file contents and private paths', () => {
    const approved = {
      cover_session_id: '6854a4ce-b513-4886-9270-f2449c8e2e3e',
      operation_id: '5046fff8-e195-4bba-af6a-a8725e8ee9ca',
      cover_entry: 'local_video',
      cover_output: 'image_and_video',
      cover_has_text: true,
      cover_export_outcome: 'partial',
      cover_failure: 'intro_failed',
      duration_ms: 1024,
    }
    expect(isAnalyticsEventName('cover_export_finished')).toBe(true)
    expect(
      sanitizeAnalyticsData('cover_export_finished', {
        ...approved,
        source_id: 'user-specific token',
        text: 'private caption',
        path: '/private/render.mp4',
        jpeg: 'data:image/jpeg',
        error: 'Could not open /private/render.mp4',
      }),
    ).toEqual(approved)
    expect(
      sanitizeAnalyticsData('cover_export_finished', {
        cover_session_id: '/private/render.mp4',
        cover_entry: 'another source',
        cover_failure: 'Error: /some/path',
        cover_output: 'private-file.jpg',
        cover_export_outcome: 'private text',
      }),
    ).toEqual({})
  })

  it('does not accept attributes not defined for that event', () => {
    expect(
      sanitizeAnalyticsData('app_ready', {
        operation_id: 'c2c5b9e6-32fb-4c2b-9495-9a0194630d5d',
        duration_ms: 100,
      }),
    ).toEqual({})
  })

  it('allows only preset IDs and fixed link types in provider events', () => {
    for (const event of ['provider_picker_opened', 'provider_selected', 'provider_link_clicked']) {
      expect(isAnalyticsEventName(event)).toBe(true)
    }
    expect(sanitizeAnalyticsData('provider_selected', { provider_id: 'custom' })).toEqual({
      provider_id: 'custom',
    })
    expect(
      sanitizeAnalyticsData('provider_link_clicked', {
        provider_id: 'shengsuanyun',
        link_type: 'api_key',
        api_key: 'private secret',
        url: 'https://example.com/private',
        query: 'private text',
        profile_name: 'private profile',
      }),
    ).toEqual({ provider_id: 'shengsuanyun', link_type: 'api_key' })
    expect(
      sanitizeAnalyticsData('provider_link_clicked', {
        provider_id: 'https://example.com/private',
        link_type: 'unrecognized',
      }),
    ).toEqual({})
  })
})

describe('analytics local identity state', () => {
  it('creates a random UUID identity and validates persisted state', () => {
    const now = new Date('2026-01-01T00:00:00.000Z')
    const first = createAnalyticsState('1.2.2', now)
    const second = createAnalyticsState('1.2.2', now)

    expect(first.installationId).not.toBe(second.installationId)
    expect(first.firstObservedAt).toBe(now.toISOString())
    expect(parseAnalyticsState(first)).toEqual(first)
    expect(parseAnalyticsState({ ...first, installationId: 'machine-name' })).toBeNull()
  })

  it('uses the documented Shanghai analytics day boundary', () => {
    expect(getAnalyticsDate(new Date('2026-01-01T15:59:59.000Z'))).toBe('2026-01-01')
    expect(getAnalyticsDate(new Date('2026-01-01T16:00:00.000Z'))).toBe('2026-01-02')
  })
})

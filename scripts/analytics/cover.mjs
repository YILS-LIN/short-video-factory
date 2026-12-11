const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const entries = ['render_result', 'local_video']
const outputs = ['image_only', 'image_and_video']
const outcomes = ['success', 'partial', 'failed', 'cancelled']

function funnel() {
  return { opened: 0, frameSelected: 0, exported: 0, closedWithoutSaving: 0 }
}

function counts() {
  return { attempts: 0, success: 0, partial: 0, failed: 0, cancelled: 0 }
}

function percentile(values, percentile) {
  return values[Math.ceil(values.length * percentile) - 1] ?? null
}

export function summarizeCoverUsage(rows) {
  const sessions = new Map()
  const attempts = new Map()

  for (const { eventName, installationId, data } of rows) {
    if (!eventName.startsWith('cover_') || !uuid.test(data.cover_session_id ?? '')) continue
    const sessionKey = `${installationId}:${data.cover_session_id}`
    if (!sessions.has(sessionKey)) sessions.set(sessionKey, {})
    const session = sessions.get(sessionKey)

    switch (eventName) {
      case 'cover_editor_opened':
        if (!session.entry && entries.includes(data.cover_entry)) session.entry = data.cover_entry
        break
      case 'cover_frame_selected':
        session.frameSelected = true
        break
      case 'cover_editor_closed':
        session.closedWithoutSaving ||= data.cover_has_saved === false
        break
      case 'cover_export_started':
      case 'cover_export_finished': {
        if (!uuid.test(data.operation_id ?? '') || !outputs.includes(data.cover_output)) break
        const done = eventName === 'cover_export_finished'
        if (done && !outcomes.includes(data.cover_export_outcome)) break
        const attemptKey = `${installationId}:${data.operation_id}`
        if (!attempts.has(attemptKey)) {
          attempts.set(attemptKey, { sessionKey, output: data.cover_output })
        }
        const attempt = attempts.get(attemptKey)
        if (done && !attempt.outcome && attempt.sessionKey === sessionKey) {
          attempt.outcome = data.cover_export_outcome
          attempt.duration = data.duration_ms
          session.exported ||= attempt.outcome === 'success'
          session.saved ||= attempt.outcome === 'success' || attempt.outcome === 'partial'
        }
        break
      }
    }
  }

  const byEntry = Object.fromEntries(entries.map((key) => [key, funnel()]))
  const total = funnel()
  for (const session of sessions.values()) {
    if (!session.entry) continue
    for (const entry of [total, byEntry[session.entry]]) {
      entry.opened++
      if (session.frameSelected) entry.frameSelected++
      if (session.exported) entry.exported++
      if (session.closedWithoutSaving && !session.saved) entry.closedWithoutSaving++
    }
  }

  const exports = counts()
  const byOutput = Object.fromEntries(outputs.map((output) => [output, counts()]))
  const durations = new Map(outputs.map((output) => [output, []]))
  for (const { outcome, output, duration } of attempts.values()) {
    for (const bucket of [exports, byOutput[output]]) {
      bucket.attempts++
      if (outcome) bucket[outcome]++
    }
    if (outcome === 'success' && Number.isSafeInteger(duration) && duration >= 0) {
      durations.get(output).push(duration)
    }
  }
  for (const output of outputs) {
    const sorted = durations.get(output).sort((a, b) => a - b)
    byOutput[output].durationMs = { p50: percentile(sorted, 0.5), p90: percentile(sorted, 0.9) }
  }

  return {
    ...total,
    exportRate: total.opened ? total.exported / total.opened : null,
    byEntry,
    exports,
    byOutput,
  }
}

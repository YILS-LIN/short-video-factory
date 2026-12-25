const linkTypes = new Set(['registration', 'api_key', 'model_docs'])
const outcomes = new Set(['success', 'failed', 'cancelled'])

function providerStage({ eventName, data }) {
  switch (eventName) {
    case 'provider_impression': return 'impressions'
    case 'provider_selected': return 'selections'
    case 'provider_link_clicked':
      return linkTypes.has(data.link_type) ? `linkClicks.${data.link_type}` : undefined
    case 'provider_link_opened':
      return linkTypes.has(data.link_type) ? `linkOpens.${data.link_type}` : undefined
    case 'provider_config_saved':
      return data.config_action === 'create' ? 'configsCreated' : 'configsEdited'
    case 'provider_test_finished':
      return outcomes.has(data.outcome) ? `tests.${data.outcome}` : undefined
    case 'text_generation_finished':
      return outcomes.has(data.outcome) ? `generations.${data.outcome}` : undefined
  }
}

export function summarizeProviderUsage(rows) {
  const picker = { events: 0, installations: new Set() }
  const providers = new Map()
  const operations = new Set()

  for (const row of rows) {
    const { data, eventName, installationId } = row
    if (eventName === 'provider_picker_opened') {
      picker.events += 1
      picker.installations.add(installationId)
      continue
    }

    const stage = providerStage(row)
    const providerId = data.provider_id
    if (!stage || typeof providerId !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(providerId)) continue

    if (data.operation_id) {
      const key = JSON.stringify([installationId, eventName, data.operation_id])
      if (operations.has(key)) continue
      operations.add(key)
    }

    if (!providers.has(providerId)) providers.set(providerId, new Map())
    const stages = providers.get(providerId)
    if (!stages.has(stage)) {
      stages.set(stage, { events: 0, installations: new Set(), afterImpression: new Set() })
    }
    const counts = stages.get(stage)
    counts.events += 1
    counts.installations.add(installationId)
    if (stage !== 'impressions' && stages.get('impressions')?.installations.has(installationId)) {
      counts.afterImpression.add(installationId)
    }
  }

  const totals = ({ events, installations }) => ({ events, installations: installations.size })
  return {
    pickerOpened: totals(picker),
    providers: Array.from(providers, ([providerId, stages]) => ({
      providerId,
      stages: Object.fromEntries(Array.from(stages, ([stage, counts]) => {
        const exposed = stages.get('impressions')?.installations.size ?? 0
        return [stage, {
          ...totals(counts),
          ...(stage !== 'impressions' && exposed ? {
            installationsAfterImpression: counts.afterImpression.size,
            rateAfterImpression: counts.afterImpression.size / exposed,
          } : {}),
        }]
      })),
    })).sort((a, b) => a.providerId.localeCompare(b.providerId)),
  }
}

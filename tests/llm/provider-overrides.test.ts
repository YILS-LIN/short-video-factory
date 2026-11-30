import { describe, expect, it } from 'vitest'
import { ProviderOverrideSchema } from '../../electron/metadata/provider-schema'
import {
  applyModelChanges,
  getProviderGroups,
  resolveProviderGroups,
} from '../../src/lib/llm/provider-presets'

describe('Provider overrides', () => {
  it('merges provider fields and adds, replaces and removes individual models', () => {
    const config = ProviderOverrideSchema.parse({
      mode: 'override',
      versionRange: '>=1.4.0 <1.5.0',
      changes: [
        {
          op: 'patch',
          id: 'zhipu',
          fields: {
            keysUrl: null,
            modelChanges: [
              { op: 'replace', id: 'glm-4.5-flash', with: 'new-model' },
              { op: 'add', id: 'extra-model' },
              { op: 'remove', id: 'glm-4.7-flash' },
            ],
          },
        },
        { op: 'remove', id: 'shengsuanyun' },
        {
          op: 'add',
          id: 'new-provider',
          fields: {
            group: 'common',
            name: 'New',
            apiUrl: 'https://example.com/v1',
            protocol: 'openai-compatible',
            defaultModel: 'initial',
          },
        },
        {
          op: 'patch',
          id: 'deepseek',
          fields: { modelChanges: [{ op: 'remove', id: 'deepseek-v4-flash' }] },
        },
      ],
    })
    const groups = resolveProviderGroups(config)
    expect(groups.partners).toEqual([])
    expect(groups.common.at(-1)).toMatchObject({ id: 'new-provider', modelName: 'initial' })
    const zhipu = groups.common.find(({ id }) => id === 'zhipu')!
    expect(zhipu.apiUrl).toBe(getProviderGroups().common[0].apiUrl)
    expect(zhipu.keysUrl).toBeUndefined()
    expect(zhipu.modelName).toBe('new-model')
    expect(zhipu.suggestedModels).toEqual(['new-model', 'glm-4-flash-250414', 'extra-model'])
    expect(
      applyModelChanges(['glm-4.5-flash', 'glm-4.7-flash', 'unrelated'], zhipu.modelChanges, false),
    ).toEqual(['new-model', 'unrelated'])
    expect(groups.common.find(({ id }) => id === 'deepseek')?.modelName).toBe('')
    expect(resolveProviderGroups({ mode: 'inherit' })).toEqual(getProviderGroups())
  })
})

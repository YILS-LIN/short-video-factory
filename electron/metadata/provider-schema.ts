import { validRange } from 'semver'
import { z } from 'zod'

const providerId = z
  .string()
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .refine((id) => id !== 'custom')
const text = z.string().trim().min(1).max(300)
const modelId = z.string().min(1).max(200).regex(/^\S+$/)
const https = z
  .string()
  .max(2048)
  .url()
  .refine((value) => {
    try {
      const url = new URL(value)
      return url.protocol === 'https:' && !url.username && !url.password
    } catch {
      return false
    }
  })
const apiUrl = https.refine((value) => {
  try {
    const url = new URL(value)
    return !url.search && !url.hash
  } catch {
    return false
  }
})

export const ProviderIconSchema = z.strictObject({
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  format: z.enum(['png', 'webp', 'jpeg']),
  size: z
    .number()
    .int()
    .min(1)
    .max(256 * 1024),
})

const modelChange = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('add'), id: modelId }),
  z.strictObject({ op: z.literal('remove'), id: modelId }),
  z
    .strictObject({ op: z.literal('replace'), id: modelId, with: modelId })
    .refine((entry) => entry.with !== entry.id),
])

const providerFields = z.strictObject({
  group: z.enum(['partners', 'common']),
  name: text,
  nameZh: text.nullable(),
  aliases: text.nullable(),
  description: z.strictObject({ en: text, zh: text }).nullable(),
  offer: z.strictObject({ en: text, zh: text, detailEn: text, detailZh: text }).nullable(),
  apiUrl,
  protocol: z.enum(['openai-compatible', 'openai-responses', 'anthropic-messages']),
  defaultModel: modelId.nullable(),
  recommendedModels: z.array(modelId).max(100),
  modelChanges: z.array(modelChange).max(100),
  registrationUrl: https.nullable(),
  keysUrl: https.nullable(),
  modelsUrl: https.nullable(),
  icon: ProviderIconSchema.nullable(),
})

const change = z.discriminatedUnion('op', [
  z.strictObject({
    op: z.literal('add'),
    id: providerId,
    fields: providerFields
      .partial()
      .required({ group: true, name: true, apiUrl: true, protocol: true }),
  }),
  z.strictObject({ op: z.literal('patch'), id: providerId, fields: providerFields.partial() }),
  z.strictObject({ op: z.literal('remove'), id: providerId }),
])

export const ProviderOverrideSchema = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('inherit') }),
  z.strictObject({
    mode: z.literal('override'),
    versionRange: z
      .string()
      .trim()
      .min(1)
      .max(256)
      .refine((value) => validRange(value) !== null),
    changes: z
      .array(change)
      .min(1)
      .max(100)
      .refine(
        (changes) => new Set(changes.map((entry) => entry.id)).size === changes.length,
        'Provider IDs must be unique within a channel override',
      ),
  }),
])

export const ProviderPayloadSchema = z.strictObject({
  schemaVersion: z.literal(1),
  kind: z.literal('provider-overrides'),
  appId: z
    .string()
    .max(100)
    .regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/),
  channel: z.enum(['stable', 'beta', 'nightly']),
  revision: z.number().int().positive().safe(),
  config: ProviderOverrideSchema,
})

export type ProviderIcon = z.infer<typeof ProviderIconSchema>
export type ProviderOverride = z.infer<typeof ProviderOverrideSchema>
export type ProviderPayload = z.infer<typeof ProviderPayloadSchema>

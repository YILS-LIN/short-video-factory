<template>
  <div class="network-proxy-control window-no-drag">
    <v-menu v-model="menuOpen" location="bottom right" :close-on-content-click="false">
      <template #activator="{ props }">
        <button
          v-bind="props"
          type="button"
          class="proxy-toolbar-button"
          data-testid="proxy-button"
          :title="buttonLabel"
          :aria-label="buttonLabel"
          :aria-busy="loading || switching"
        >
          <v-icon
            icon="mdi-lan-connect"
            size="small"
            :color="mode === 'direct' ? undefined : 'primary'"
          />
        </button>
      </template>

      <v-list class="p-2 space-y-1" :aria-label="t('networkProxy.title')">
        <v-list-item
          v-for="choice in modes"
          :key="choice"
          :data-testid="`proxy-mode-${choice}`"
          :title="t(`networkProxy.modes.${choice}`)"
          :active="choice === mode"
          :aria-checked="choice === mode"
          role="menuitemradio"
          :disabled="loading || switching"
          density="compact"
          rounded
          color="primary"
          @click="chooseMode(choice)"
        />
        <v-alert
          v-if="menuError"
          type="error"
          variant="tonal"
          density="compact"
          class="mt-2"
          :text="menuError"
        />
      </v-list>
    </v-menu>

    <v-dialog
      v-model="dialogOpen"
      width="460"
      max-width="calc(100vw - 24px)"
      :persistent="busy"
      :aria-label="t('networkProxy.customTitle')"
    >
      <v-card rounded="lg">
        <v-card-title class="pt-5 px-5">{{ t('networkProxy.customTitle') }}</v-card-title>
        <form @submit.prevent="submit('save')">
          <v-card-text class="px-5 pt-3 pb-0">
            <p class="text-body-2 text-medium-emphasis mb-4">{{ t('networkProxy.customHelp') }}</p>
            <v-select
              v-model="draft.protocol"
              :items="protocols"
              :label="t('networkProxy.protocol')"
              hide-details
              :disabled="busy"
              data-testid="proxy-protocol"
              class="mb-3"
            />
            <div class="proxy-address-row">
              <v-text-field
                v-model="draft.host"
                :label="t('networkProxy.host')"
                placeholder="192.168.1.10"
                autocomplete="off"
                spellcheck="false"
                hide-details
                :disabled="busy"
                data-testid="proxy-host"
              />
              <v-text-field
                v-model="draft.port"
                :label="t('networkProxy.port')"
                placeholder="7890"
                inputmode="numeric"
                autocomplete="off"
                hide-details
                :disabled="busy"
                data-testid="proxy-port"
              />
            </div>

            <v-checkbox
              v-model="useAuthentication"
              :label="t('networkProxy.useAuthentication')"
              density="compact"
              hide-details
              :disabled="busy"
              data-testid="proxy-auth"
              class="mt-2"
            />
            <div v-if="useAuthentication" class="d-flex flex-column ga-3 mt-1">
              <v-text-field
                v-model="draft.username"
                :label="t('networkProxy.username')"
                autocomplete="off"
                hide-details
                :disabled="busy"
                data-testid="proxy-username"
              />
              <v-text-field
                v-model="draft.password"
                :label="t('networkProxy.password')"
                :placeholder="preservePassword ? t('networkProxy.savedPassword') : undefined"
                type="password"
                autocomplete="new-password"
                hide-details
                :disabled="busy"
                data-testid="proxy-password"
              />
              <v-checkbox
                v-if="canKeepPassword && !draft.password"
                v-model="forgetPassword"
                :label="t('networkProxy.forgetPassword')"
                density="compact"
                hide-details
                :disabled="busy"
              />
            </div>

            <v-alert
              v-if="feedback"
              :type="feedback.ok ? 'success' : 'error'"
              :text="feedback.message"
              variant="tonal"
              density="compact"
              class="mt-4"
              role="status"
              data-testid="proxy-feedback"
            />
          </v-card-text>

          <v-card-actions class="pa-5 pt-4 flex-wrap ga-1">
            <v-btn
              color="primary"
              variant="tonal"
              :loading="action === 'test'"
              :disabled="action === 'save'"
              data-testid="proxy-test"
              @click="submit('test')"
            >
              {{ t('networkProxy.testConnection') }}
            </v-btn>
            <v-spacer />
            <v-btn :disabled="busy" data-testid="proxy-cancel" @click="dialogOpen = false">
              {{ t('networkProxy.cancel') }}
            </v-btn>
            <v-btn
              type="submit"
              variant="flat"
              color="primary"
              :loading="action === 'save'"
              :disabled="action === 'test'"
              data-testid="proxy-save"
            >
              {{ t('networkProxy.save') }}
            </v-btn>
          </v-card-actions>
        </form>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useTranslation } from 'i18next-vue'

import type {
  CustomProxyEndpoint,
  ProxyErrorCode,
  ProxyMode,
  ProxySettings,
  ProxySettingsInput,
} from '~/electron/proxy-types'

type Protocol = CustomProxyEndpoint['protocol']

const { t } = useTranslation()
const modes: ProxyMode[] = ['direct', 'system', 'custom']
const protocols = [
  { title: 'HTTP', value: 'http' },
  { title: 'HTTPS', value: 'https' },
]
const menuOpen = ref(false)
const dialogOpen = ref(false)
const loading = ref(true)
const switching = ref(false)
const settings = ref<ProxySettings | null>(null)
const mode = computed(() => settings.value?.mode ?? 'direct')
const menuError = ref('')
const action = ref<'test' | 'save' | null>(null)
const busy = computed(() => action.value !== null)
const feedback = ref<{ ok: boolean; message: string } | null>(null)
const useAuthentication = ref(false)
const forgetPassword = ref(false)
const draft = reactive({
  protocol: 'http' as Protocol,
  host: '',
  port: '',
  username: '',
  password: '',
})
const buttonLabel = computed(() =>
  t('networkProxy.currentMode', { mode: t(`networkProxy.modes.${mode.value}`) }),
)
const canKeepPassword = computed(() => {
  const saved = settings.value?.custom
  return (
    saved?.hasPassword === true &&
    saved.protocol === draft.protocol &&
    saved.host.toLowerCase() === draft.host.trim().toLowerCase() &&
    saved.port === Number(draft.port) &&
    (saved.username ?? '') === draft.username.trim()
  )
})
const preservePassword = computed(() => canKeepPassword.value && !forgetPassword.value)

function errorText(code: ProxyErrorCode, fallback: string): string {
  const keys: Record<ProxyErrorCode, string> = {
    'invalid-settings': 'invalidAddress',
    'secure-storage-unavailable': 'credentialStorageUnavailable',
    'settings-save-failed': 'saveFailed',
    'proxy-auth': 'authFailed',
    'proxy-unreachable': 'proxyUnreachable',
    'tls-error': 'certificateFailed',
    'upstream-error': 'upstreamFailed',
    busy: 'busy',
  }
  return t(`networkProxy.${keys[code] || fallback}`)
}

onMounted(async () => {
  try {
    settings.value = await window.electron.getProxySettings()
  } catch {
    menuError.value = t('networkProxy.readFailed')
  } finally {
    loading.value = false
  }
})

function adoptSettings(next: ProxySettings) {
  settings.value = next
  window.dispatchEvent(new Event('proxy-settings-changed'))
}

async function chooseMode(next: ProxyMode) {
  if (switching.value || loading.value) return
  menuError.value = ''
  if (next === 'custom') {
    const saved = settings.value?.custom
    draft.protocol = saved?.protocol ?? 'http'
    draft.host = saved?.host ?? ''
    draft.port = saved ? String(saved.port) : ''
    draft.username = saved?.username ?? ''
    draft.password = ''
    useAuthentication.value = Boolean(saved?.username || saved?.hasPassword)
    forgetPassword.value = false
    feedback.value = null
    menuOpen.value = false
    dialogOpen.value = true
    return
  }
  if (next === mode.value && settings.value) {
    menuOpen.value = false
    return
  }
  switching.value = true
  try {
    const result = await window.electron.setProxySettings({ mode: next })
    if (result.ok) {
      adoptSettings(result.settings ?? { ...settings.value, mode: next })
      menuOpen.value = false
    } else {
      menuError.value = errorText(result.error, 'saveFailed')
    }
  } catch {
    menuError.value = t('networkProxy.saveFailed')
  } finally {
    switching.value = false
  }
}

watch([draft, useAuthentication, forgetPassword], () => {
  feedback.value = null
})
watch(dialogOpen, (open) => {
  if (!open) {
    draft.password = ''
    feedback.value = null
  }
})

async function submit(kind: 'test' | 'save') {
  if (busy.value) return
  feedback.value = null
  const host = draft.host.trim()
  const port = Number(draft.port.trim())
  if (!host || !/^\d+$/.test(draft.port.trim()) || port < 1 || port > 65535) {
    feedback.value = { ok: false, message: t('networkProxy.invalidAddress') }
    return
  }
  const username = useAuthentication.value ? draft.username.trim() : ''
  if (useAuthentication.value && !username) {
    feedback.value = { ok: false, message: t('networkProxy.usernameRequired') }
    return
  }
  const password = useAuthentication.value
    ? draft.password || (preservePassword.value ? undefined : '')
    : ''
  const input: ProxySettingsInput = {
    mode: 'custom',
    custom: { protocol: draft.protocol, host, port, username, password },
  }
  const failureKey = kind === 'save' ? 'saveFailed' : 'testFailed'
  action.value = kind
  try {
    if (kind === 'test') {
      const result = await window.electron.testProxySettings(input)
      feedback.value = result.ok
        ? { ok: true, message: t('networkProxy.testPassed') }
        : { ok: false, message: errorText(result.error, failureKey) }
      return
    }
    const result = await window.electron.setProxySettings(input)
    if (!result.ok) {
      feedback.value = { ok: false, message: errorText(result.error, failureKey) }
      return
    }
    adoptSettings(
      result.settings ?? {
        mode: 'custom',
        custom: {
          protocol: draft.protocol,
          host,
          port,
          username,
          hasPassword: Boolean(password || preservePassword.value),
        },
      },
    )
    dialogOpen.value = false
  } catch {
    feedback.value = { ok: false, message: t(`networkProxy.${failureKey}`) }
  } finally {
    action.value = null
  }
}
</script>

<style scoped>
.proxy-toolbar-button {
  width: 42px;
  height: var(--title-bar-height, 40px);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: inherit;
  transition: background 0.12s ease;
  -webkit-app-region: no-drag;
}

.proxy-toolbar-button:hover {
  @apply bg-gray-200;
}

.proxy-toolbar-button:focus-visible {
  outline: 2px solid rgb(var(--v-theme-primary));
  outline-offset: -3px;
}

.proxy-address-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 100px;
  gap: 12px;
}
</style>

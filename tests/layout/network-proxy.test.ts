// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { afterEach, describe, expect, it, vi } from 'vitest'
import NetworkProxyControl from '../../src/layout/NetworkProxyControl.vue'

vi.mock('i18next-vue', () => ({
  useTranslation: () => ({
    t: (key: string, values?: { mode: string }) => values?.mode ?? key,
  }),
}))

const Host = defineComponent({
  setup: () => () => h(components.VApp, {}, () => h(NetworkProxyControl)),
})

const find = (id: string) =>
  document.querySelector<HTMLElement>(`[data-testid="${id}"]`) ??
  (() => {
    throw new Error(`Missing control ${id}`)
  })()

const click = async (id: string) => {
  find(id).click()
  await flushPromises()
}

const input = async (id: string, value: string) => {
  const element = find(id).querySelector('input')
  if (!element) throw new Error(`Missing input ${id}`)
  element.value = value
  element.dispatchEvent(new Event('input', { bubbles: true }))
  await flushPromises()
}

type Saved = Awaited<ReturnType<Window['electron']['getProxySettings']>>
const pendingCleanup: Array<() => void> = []

const setup = async (settings: Saved = { mode: 'direct' }) => {
  const bridge = {
    getProxySettings: vi.fn(async () => settings),
    setProxySettings: vi.fn(async (next: { mode: Saved['mode'] }) => ({
      ok: true,
      settings: { mode: next.mode },
    })),
    testProxySettings: vi.fn(async (_next: unknown) => ({ ok: true })),
  }
  Object.defineProperty(window, 'electron', { configurable: true, value: bridge })
  const wrapper = mount(Host, {
    attachTo: document.body,
    global: { plugins: [createVuetify({ components, directives })] },
  })
  pendingCleanup.push(() => wrapper.unmount())
  await flushPromises()
  return bridge
}

afterEach(() => {
  for (const cleanup of pendingCleanup.splice(0)) cleanup()
  document.body.innerHTML = ''
  Reflect.deleteProperty(window, 'electron')
})

describe('toolbar network proxy control', () => {
  it('marks direct mode by default and applies system mode only after saving', async () => {
    const bridge = await setup()
    await click('proxy-button')
    expect(find('proxy-mode-direct').getAttribute('aria-checked')).toBe('true')
    const listener = vi.fn()
    window.addEventListener('proxy-settings-changed', listener, { once: true })
    pendingCleanup.push(() => window.removeEventListener('proxy-settings-changed', listener))
    await click('proxy-mode-system')
    expect(bridge.setProxySettings).toHaveBeenCalledExactlyOnceWith({ mode: 'system' })
    expect(find('proxy-button').getAttribute('title')).toBe('networkProxy.modes.system')
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('tests the unsaved custom proxy without applying it and leaves mode intact on cancel', async () => {
    const bridge = await setup({ mode: 'system' })
    await click('proxy-button')
    await click('proxy-mode-custom')
    await input('proxy-host', ' localhost ')
    await input('proxy-port', '8080')
    await click('proxy-test')
    expect(bridge.testProxySettings).toHaveBeenCalledExactlyOnceWith({
      mode: 'custom',
      custom: { protocol: 'http', host: 'localhost', port: 8080, username: '', password: '' },
    })
    expect(find('proxy-feedback').textContent).toContain('networkProxy.testPassed')
    expect(bridge.setProxySettings).not.toHaveBeenCalled()
    await click('proxy-cancel')
    expect(find('proxy-button').getAttribute('title')).toBe('networkProxy.modes.system')
  })

  it('does not display the stored password and keeps it only for the saved proxy', async () => {
    const bridge = await setup({
      mode: 'custom',
      custom: {
        protocol: 'https',
        host: 'localhost',
        port: 8080,
        username: 'user',
        hasPassword: true,
      },
    })
    await click('proxy-button')
    await click('proxy-mode-custom')
    expect(find('proxy-password').querySelector('input')?.value).toBe('')
    await click('proxy-test')
    expect(bridge.testProxySettings).toHaveBeenLastCalledWith({
      mode: 'custom',
      custom: {
        protocol: 'https',
        host: 'localhost',
        port: 8080,
        username: 'user',
        password: undefined,
      },
    })
    await input('proxy-port', '8888')
    await click('proxy-test')
    expect(bridge.testProxySettings).toHaveBeenLastCalledWith({
      mode: 'custom',
      custom: { protocol: 'https', host: 'localhost', port: 8888, username: 'user', password: '' },
    })
  })
})

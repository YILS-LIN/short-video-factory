export type ProxyMode = 'direct' | 'system' | 'custom'

export interface CustomProxyEndpoint {
  protocol: 'http' | 'https'
  host: string
  port: number
  username?: string
}

export interface ProxySettings {
  mode: ProxyMode
  custom?: CustomProxyEndpoint & { hasPassword: boolean }
}

export interface ProxySettingsInput {
  mode: ProxyMode
  custom?: CustomProxyEndpoint & { password?: string }
}

export type ProxyErrorCode =
  | 'invalid-settings'
  | 'secure-storage-unavailable'
  | 'settings-save-failed'
  | 'proxy-auth'
  | 'proxy-unreachable'
  | 'tls-error'
  | 'upstream-error'
  | 'busy'

export type ProxyActionResult =
  | { ok: true; settings?: ProxySettings }
  | { ok: false; error: ProxyErrorCode }

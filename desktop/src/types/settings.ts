import type { BrowserSearchEngineId, DefaultPermissionMode, PermissionMode } from '@protocol'

export type { BrowserSearchEngineId, DefaultPermissionMode, PermissionMode }

export const BROWSER_SEARCH_ENGINE_IDS: readonly BrowserSearchEngineId[] = ['bing', 'google', 'duckduckgo', 'baidu']
export const DEFAULT_BROWSER_SEARCH_ENGINE: BrowserSearchEngineId = 'bing'

export function isBrowserSearchEngineId(value: unknown): value is BrowserSearchEngineId {
  return typeof value === 'string' && (BROWSER_SEARCH_ENGINE_IDS as readonly string[]).includes(value)
}

export const EFFORT_LEVELS = ['low', 'medium', 'high', 'max'] as const
export type EffortLevel = (typeof EFFORT_LEVELS)[number]

export function isEffortLevel(value: unknown): value is EffortLevel {
  return typeof value === 'string' && (EFFORT_LEVELS as readonly string[]).includes(value)
}
export const THEME_MODES = ['white', 'light', 'dark', 'dreamfield', 'amber', 'midnight', 'aurora'] as const
export type ThemeMode = (typeof THEME_MODES)[number]

export function isThemeMode(value: unknown): value is ThemeMode {
  return typeof value === 'string' && (THEME_MODES as readonly string[]).includes(value)
}

export type WebSearchMode = 'auto' | 'anthropic' | 'tavily' | 'brave' | 'disabled'

export type WebSearchSettings = {
  mode?: WebSearchMode
  tavilyApiKey?: string
  braveApiKey?: string
}

export type UpdateProxyMode = 'system' | 'manual'

export type UpdateProxySettings = {
  mode: UpdateProxyMode
  url: string
}

export type NetworkProxyMode = 'system' | 'manual'

export type NetworkProxySettings = {
  mode: NetworkProxyMode
  url: string
}

export type NetworkSettings = {
  aiRequestTimeoutMs: number
  proxy: NetworkProxySettings
}

export type H5AccessSettings = {
  enabled: boolean
  tokenPreview: string | null
  allowedOrigins: string[]
  publicBaseUrl: string | null
}

export type H5HostStaleness = 'ok' | 'unreachable' | 'proxy' | 'unset'

export type H5AccessDiagnostics = {
  storedHostStaleness: H5HostStaleness
  storedPublicBaseUrl: string | null
  effectivePublicBaseUrl: string | null
  suggestedHost: string | null
  localInterfaceHosts: string[]
}

export type DesktopTerminalStartupShell =
  | 'system'
  | 'zsh'
  | 'bash'
  | 'fish'
  | 'pwsh'
  | 'powershell'
  | 'cmd'
  | 'custom'

export type DesktopTerminalSettings = {
  startupShell: DesktopTerminalStartupShell
  customShellPath: string
  bashPath: string | null
}

export type ModelInfo = {
  id: string
  name: string
  description: string
  context: string
}

export type UserSettings = {
  model?: string
  modelContext?: string
  effort?: EffortLevel
  alwaysThinkingEnabled?: boolean
  autoCompactPercent?: number
  permissionMode?: PermissionMode
  theme?: ThemeMode
  skipWebFetchPreflight?: boolean
  desktopNotificationsEnabled?: boolean
  browserSearchEngine?: BrowserSearchEngineId
  /** Sets CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS for sessions started afterwards. */
  agentTeamsEnabled?: boolean
  attribution?: {
    commit?: string
    pr?: string
  }
  includeCoAuthoredBy?: boolean
  webSearch?: WebSearchSettings
  updateProxy?: Partial<UpdateProxySettings>
  network?: {
    aiRequestTimeoutMs?: number
    proxy?: Partial<NetworkProxySettings>
  }
  language?: string
  desktopTerminal?: Partial<DesktopTerminalSettings>
  [key: string]: unknown
}

export type AppMode = 'default' | 'portable'

export type AppModeConfig = {
  mode: AppMode
  portableDir: string | null
  defaultPortableDir: string | null
  activeConfigDir?: string | null
  /** DreamCoder's default data directory, `~/.dreamcoder`. */
  systemConfigDir?: string | null
  configDirSource?: 'system' | 'environment' | 'portable'
}

import type { BrowserHostChannel } from './hostChannel.js'

const TOKEN_PAIR_PATTERN = /^([0-9a-f]{64}) ([0-9a-f]{64})$/
const MAX_LINE_BYTES = 256

export type LaunchTokens = {
  browserHostToken: string | null
  desktopToken: string | null
}

export async function readLaunchTokens(
  stream: ReadableStream<Uint8Array>,
  timeoutMs?: number,
): Promise<LaunchTokens> {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffered = ''
  let timer: ReturnType<typeof setTimeout> | null = null
  const timedOut = new Promise<{ value: undefined; done: true }>((resolve) => {
    if (timeoutMs !== undefined && timeoutMs > 0) {
      timer = setTimeout(() => {
        void reader.cancel().catch(() => undefined)
        resolve({ value: undefined, done: true })
      }, timeoutMs)
    }
  })
  try {
    while (buffered.length <= MAX_LINE_BYTES) {
      const { value, done } = timeoutMs !== undefined && timeoutMs > 0
        ? await Promise.race([reader.read(), timedOut])
        : await reader.read()
      if (done) break
      buffered += decoder.decode(value, { stream: true })
      const newline = buffered.indexOf('\n')
      if (newline !== -1) {
        const line = buffered.slice(0, newline).trim()
        const pairMatch = TOKEN_PAIR_PATTERN.exec(line)
        if (pairMatch) {
          return { browserHostToken: pairMatch[1]!, desktopToken: pairMatch[2]! }
        }
        return { browserHostToken: null, desktopToken: null }
      }
    }
    return { browserHostToken: null, desktopToken: null }
  } finally {
    if (timer) clearTimeout(timer)
    reader.releaseLock()
  }
}

export async function startLaunchTokenReader(
  channel: BrowserHostChannel,
  stream: ReadableStream<Uint8Array> | null,
  onDesktopToken?: (token: string) => void,
  options?: { timeoutMs?: number; requireTokens?: boolean },
): Promise<LaunchTokens> {
  if (!stream) {
    if (options?.requireTokens) {
      throw new Error('Required desktop launch tokens were not provided on stdin.')
    }
    return { browserHostToken: null, desktopToken: null }
  }
  try {
    const tokens = await readLaunchTokens(stream, options?.timeoutMs)
    if (tokens.browserHostToken && tokens.desktopToken) {
      channel.setToken(tokens.browserHostToken)
      onDesktopToken?.(tokens.desktopToken)
      return tokens
    }
    if (options?.requireTokens) {
      throw new Error('Required desktop launch tokens on stdin were missing, malformed, or timed out.')
    }
    return tokens
  } catch (error: unknown) {
    if (options?.requireTokens) {
      throw error
    }
    console.error('[browser-host] could not read the channel token from stdin', error instanceof Error ? error.message : error)
    return { browserHostToken: null, desktopToken: null }
  }
}

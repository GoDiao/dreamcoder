import { useEffect, useState } from 'react'
import { getApiUrl, getAuthHeaders, getAuthToken, getBaseUrl } from '../api/client'

function resolveProtectedFetchUrl(src: string | undefined, token: string | null): string | null {
  if (!src || !token) {
    return null
  }
  if (src.startsWith('data:') || src.startsWith('blob:')) {
    return null
  }
  if (src.startsWith('/api/')) {
    return getApiUrl(src)
  }
  try {
    const parsed = new URL(src)
    const base = new URL(getBaseUrl())
    if (parsed.origin === base.origin && parsed.pathname.startsWith('/api/')) {
      return src
    }
  } catch {
    return null
  }
  return null
}

type ResolvedObjectUrl = {
  src: string | undefined
  failed: boolean
  loading: boolean
}

export function useAuthenticatedObjectUrl(src: string | undefined): ResolvedObjectUrl {
  const token = getAuthToken()
  const fetchUrl = resolveProtectedFetchUrl(src, token)
  const [state, setState] = useState<{
    forKey: string | null
    objectUrl: string | null
    failed: boolean
  }>({
    forKey: null,
    objectUrl: null,
    failed: false,
  })
  const requestKey = fetchUrl && token ? `${fetchUrl}\0${token}` : null

  useEffect(() => {
    if (!fetchUrl || !requestKey) {
      return
    }

    const controller = new AbortController()
    let active = true
    let createdUrl: string | null = null

    void fetch(fetchUrl, {
      headers: getAuthHeaders(),
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`)
        }
        return response.blob()
      })
      .then((blob) => {
        if (!active) {
          return
        }
        createdUrl = URL.createObjectURL(blob)
        setState({ forKey: requestKey, objectUrl: createdUrl, failed: false })
      })
      .catch(() => {
        if (!active || controller.signal.aborted) {
          return
        }
        setState({ forKey: requestKey, objectUrl: null, failed: true })
      })

    return () => {
      active = false
      controller.abort()
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl)
      }
    }
  }, [fetchUrl, requestKey])

  if (!requestKey) {
    return { src, failed: false, loading: false }
  }

  if (state.forKey !== requestKey) {
    return { src: undefined, failed: false, loading: true }
  }

  return {
    src: state.objectUrl ?? undefined,
    failed: state.failed,
    loading: false,
  }
}

import { useEffect, useState } from 'react'
import { ApiError, fetchApiBlob, getAuthToken, resolveProtectedApiUrl } from '../api/client'

type ResolvedObjectUrl = {
  src: string | undefined
  failed: boolean
  loading: boolean
  ref: (node: HTMLElement | null) => void
}

type UseAuthenticatedObjectUrlOptions = {
  lazy?: boolean
}

function safePathname(url: string): string {
  try {
    return new URL(url).pathname
  } catch {
    return url.split('?')[0] ?? url
  }
}

export function useAuthenticatedObjectUrl(
  src: string | undefined,
  options?: UseAuthenticatedObjectUrlOptions,
): ResolvedObjectUrl {
  const token = getAuthToken()
  const fetchUrl = token ? resolveProtectedApiUrl(src) : null
  const requestKey = fetchUrl && token ? `${fetchUrl}\0${token}` : null
  const [node, setNode] = useState<HTMLElement | null>(null)
  const [visibleForKey, setVisibleForKey] = useState<string | null>(null)
  const [state, setState] = useState<{
    forKey: string | null
    objectUrl: string | null
    failed: boolean
  }>({
    forKey: null,
    objectUrl: null,
    failed: false,
  })

  const needsLazy = Boolean(options?.lazy && requestKey && typeof IntersectionObserver !== 'undefined')
  const shouldFetch = Boolean(requestKey && (!needsLazy || visibleForKey === requestKey))

  useEffect(() => {
    if (!needsLazy || !requestKey || visibleForKey === requestKey || !node) {
      return
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleForKey(requestKey)
          observer.disconnect()
        }
      },
      { rootMargin: '200px' },
    )
    observer.observe(node)

    return () => {
      observer.disconnect()
    }
  }, [needsLazy, node, requestKey, visibleForKey])

  useEffect(() => {
    if (!fetchUrl || !requestKey || !shouldFetch) {
      return
    }

    const controller = new AbortController()
    let active = true
    let createdUrl: string | null = null

    void fetchApiBlob(fetchUrl, controller.signal)
      .then((blob) => {
        if (!active) {
          return
        }
        createdUrl = URL.createObjectURL(blob)
        setState({ forKey: requestKey, objectUrl: createdUrl, failed: false })
      })
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted) {
          return
        }
        const status = error instanceof ApiError ? error.status : undefined
        console.warn('[AuthImage] Failed to load protected image', {
          pathname: safePathname(fetchUrl),
          ...(status !== undefined ? { status } : {}),
        })
        setState({ forKey: requestKey, objectUrl: null, failed: true })
      })

    return () => {
      active = false
      controller.abort()
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl)
      }
    }
  }, [fetchUrl, requestKey, shouldFetch])

  if (!requestKey) {
    return { src, failed: false, loading: false, ref: setNode }
  }

  if (state.forKey !== requestKey) {
    return { src: undefined, failed: false, loading: true, ref: setNode }
  }

  return {
    src: state.objectUrl ?? undefined,
    failed: state.failed,
    loading: false,
    ref: setNode,
  }
}

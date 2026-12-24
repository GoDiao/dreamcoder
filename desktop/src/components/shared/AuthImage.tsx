import { useEffect, useRef, type ComponentPropsWithoutRef } from 'react'
import { useAuthenticatedObjectUrl } from '../../hooks/useAuthenticatedObjectUrl'
import { cn } from '../../lib/utils'

type AuthImageProps = Omit<ComponentPropsWithoutRef<'img'>, 'src' | 'onError'> & {
  src: string | undefined
  onError?: () => void
}

export function AuthImage({ src, onError, loading, className, style, ...props }: AuthImageProps) {
  const { src: resolvedSrc, failed, loading: isLoading, ref } = useAuthenticatedObjectUrl(src, {
    lazy: loading === 'lazy',
  })
  const onErrorRef = useRef(onError)
  onErrorRef.current = onError

  useEffect(() => {
    if (failed) {
      onErrorRef.current?.()
    }
  }, [failed])

  if (failed) {
    return null
  }

  if (isLoading || !resolvedSrc) {
    return <span ref={ref} aria-hidden="true" className={cn('inline-block', className)} style={style} />
  }

  return (
    <img
      {...props}
      loading={loading}
      className={className}
      style={style}
      src={resolvedSrc}
      onError={onError}
    />
  )
}

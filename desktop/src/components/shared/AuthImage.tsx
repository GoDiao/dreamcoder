import { useEffect, useRef, type ComponentPropsWithoutRef } from 'react'
import { useAuthenticatedObjectUrl } from '../../hooks/useAuthenticatedObjectUrl'

type AuthImageProps = Omit<ComponentPropsWithoutRef<'img'>, 'src' | 'onError'> & {
  src: string | undefined
  onError?: () => void
}

export function AuthImage({ src, onError, ...props }: AuthImageProps) {
  const { src: resolvedSrc, failed } = useAuthenticatedObjectUrl(src)
  const onErrorRef = useRef(onError)
  onErrorRef.current = onError

  useEffect(() => {
    if (failed) {
      onErrorRef.current?.()
    }
  }, [failed])

  if (failed || !resolvedSrc) {
    return null
  }

  return <img {...props} src={resolvedSrc} onError={onError} />
}

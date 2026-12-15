import { useCallback } from 'react'
import { useSettingsStore } from '../stores/settingsStore'
import { translate, type Locale, type TranslationKey } from './translate'

export { translate }
export type { Locale, TranslationKey }

export function useTranslation() {
  const locale = useSettingsStore((s) => s.locale)
  return useCallback(
    (key: TranslationKey, params?: Record<string, string | number>) =>
      translate(locale, key, params),
    [locale],
  )
}

export function t(key: TranslationKey, params?: Record<string, string | number>): string {
  const locale = useSettingsStore.getState().locale
  return translate(locale, key, params)
}

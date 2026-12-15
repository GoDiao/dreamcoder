import { en, type TranslationKey } from './locales/en'
import { zh } from './locales/zh'

export type Locale = 'en' | 'zh'

const LOCALE_STORAGE_KEY = 'dreamcoder-locale'
const translations: Record<Locale, Record<string, string>> = { en, zh }

export function resolveActiveLocale(): Locale {
  if (typeof window !== 'undefined') {
    try {
      const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY)
      if (stored === 'en' || stored === 'zh') return stored
    } catch {
      return 'en'
    }
    if (typeof navigator !== 'undefined' && typeof navigator.language === 'string' && navigator.language.toLowerCase().startsWith('zh')) {
      return 'zh'
    }
  }
  return 'en'
}

export function translate(
  locale: Locale,
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  let text = translations[locale]?.[key] ?? translations.zh[key] ?? translations.en[key] ?? key
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), () => String(v))
    }
  }
  return text
}

export type { TranslationKey }

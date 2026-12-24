import type { FormEvent } from 'react'
import { useState } from 'react'
import { isH5ConnectionRequiredError, saveAndVerifyH5Connection } from '../../lib/desktopRuntime'
import { useTranslation } from '../../i18n'
import { Button } from '../shared/ui/button'
import { LabeledInput } from '../shared/LabeledInput'

type H5ConnectionViewProps = {
  initialServerUrl?: string | null
  error?: string | null
  onConnected: () => void
}

export function H5ConnectionView({
  initialServerUrl,
  error: initialError,
  onConnected,
}: H5ConnectionViewProps) {
  const [serverUrl, setServerUrl] = useState(initialServerUrl ?? '')
  const [token, setToken] = useState('')
  const [error, setError] = useState(initialError ?? '')
  const [submitting, setSubmitting] = useState(false)
  const t = useTranslation()

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSubmitting(true)
    setError('')

    try {
      await saveAndVerifyH5Connection(serverUrl, token)
      onConnected()
    } catch (submitError) {
      setError(
        isH5ConnectionRequiredError(submitError) && submitError.reason === 'h5-disabled'
          ? t('h5Auth.disabledError')
          : submitError instanceof Error
            ? submitError.message
            : 'Unable to connect to the H5 server.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="h-screen flex items-center justify-center bg-background px-6">
      <section className="w-full max-w-md rounded-lg border border-border bg-card p-6 shadow-md">
        <div className="mb-5">
          <h1 className="text-lg font-semibold text-foreground">
            Connect to H5 Access
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Enter the server URL and H5 access token from the desktop app.
          </p>
        </div>

        <form className="space-y-4" onSubmit={handleSubmit}>
          <LabeledInput
            label="Server URL"
            required
            placeholder="https://chat.example.com"
            value={serverUrl}
            onChange={(event) => setServerUrl(event.target.value)}
            autoComplete="url"
          />
          <LabeledInput
            label="H5 Token"
            required
            type="password"
            placeholder="h5_..."
            value={token}
            onChange={(event) => setToken(event.target.value)}
            autoComplete="current-password"
          />

          {error ? (
            <div className="rounded-lg border border-destructive/30 bg-destructive/8 px-3 py-2 text-sm text-destructive">
              {error}
            </div>
          ) : null}

          <Button type="submit" size="lg" className="w-full" loading={submitting}>
            Connect
          </Button>
        </form>
      </section>
    </div>
  )
}

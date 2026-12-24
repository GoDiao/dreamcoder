#!/usr/bin/env bash

e2e_prepare_h5_url() {
  local server_url="$1"
  local browser_url="$2"

  if [[ -z "${server_url}" || -z "${browser_url}" ]]; then
    echo "Usage: e2e_prepare_h5_url <server_url> <browser_url>" >&2
    return 1
  fi

  SERVER_URL="${server_url}" BROWSER_URL="${browser_url}" bun -e '
    const serverUrl = process.env.SERVER_URL.replace(/\/$/, "")
    const browserUrl = new URL(process.env.BROWSER_URL)
    const browserOrigin = browserUrl.origin

    const enableRes = await fetch(`${serverUrl}/api/h5-access/enable`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    })
    if (!enableRes.ok) {
      throw new Error(`POST /api/h5-access/enable failed (${enableRes.status}): ${await enableRes.text()}`)
    }
    const enableData = await enableRes.json()
    const token = enableData?.token
    if (typeof token !== "string" || token.length === 0) {
      throw new Error("POST /api/h5-access/enable did not return a token")
    }

    const existingOrigins = Array.isArray(enableData?.settings?.allowedOrigins)
      ? enableData.settings.allowedOrigins.filter((entry) => typeof entry === "string" && entry.length > 0)
      : []
    const allowedOrigins = Array.from(new Set([...existingOrigins, browserOrigin]))

    const updateRes = await fetch(`${serverUrl}/api/h5-access`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ allowedOrigins }),
    })
    if (!updateRes.ok) {
      throw new Error(`PUT /api/h5-access failed (${updateRes.status}): ${await updateRes.text()}`)
    }

    browserUrl.searchParams.set("h5Token", token)
    process.stdout.write(browserUrl.toString())
  '
}

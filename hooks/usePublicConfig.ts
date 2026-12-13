"use client"

import { useEffect, useState } from "react"

type PublicConfig = {
  googleAuthEnabled: boolean
  emailDeliveryEnabled: boolean
  billingEnabled: boolean
  pushNotificationsEnabled: boolean
  vapidPublicKey: string | null
}

const defaults: PublicConfig = {
  googleAuthEnabled: false,
  emailDeliveryEnabled: false,
  billingEnabled: false,
  pushNotificationsEnabled: false,
  vapidPublicKey: null,
}

let pending: Promise<PublicConfig> | undefined
let last: { data: PublicConfig; expiresAt: number } | undefined

function readPublicConfig() {
  if (last && last.expiresAt > Date.now()) return Promise.resolve(last.data)
  pending ??= fetch("/api/config")
    .then(async (response) => {
      if (!response.ok) return defaults
      const data: PublicConfig = await response.json()
      last = { data, expiresAt: Date.now() + 60_000 }
      return data
    })
    .catch(() => defaults)
    .finally(() => { pending = undefined })
  return pending
}

export function usePublicConfig() {
  const [config, setConfig] = useState(defaults)

  useEffect(() => {
    let active = true
    readPublicConfig()
      .then((data) => {
        if (active) setConfig(data)
      })
    return () => {
      active = false
    }
  }, [])

  return config
}

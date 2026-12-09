"use client"

import { useEffect, useRef, useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import { useAuth } from "@/hooks/useAuth"
import { usePublicConfig } from "@/hooks/usePublicConfig"
import { postLoginPath } from "@/lib/account-settings"

export function loginCallback() {
  return new URLSearchParams(window.location.search).get("callbackURL")
}

export function usePublicLogin(entry: "home" | "login") {
  const router = useRouter()
  const { login, loginWithGoogle, user, loading: authLoading } = useAuth()
  const { googleAuthEnabled } = usePublicConfig()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submitting = useRef(false)

  useEffect(() => {
    if (user) router.replace(postLoginPath(entry === "login" ? loginCallback() : null))
  }, [entry, router, user])

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current) return
    submitting.current = true
    setError(null)
    setLoading(true)
    try {
      await login(email, password)
      router.replace(postLoginPath(entry === "login" ? loginCallback() : null))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao fazer login")
    } finally {
      submitting.current = false
      setLoading(false)
    }
  }

  return { email, setEmail, password, setPassword, loading, error, setError, authLoading, user, googleAuthEnabled, loginWithGoogle, handleLogin }
}

"use client"

import Link from "next/link"
import { Fragment, Suspense, useCallback, useEffect, useRef, useState, type ChangeEvent, type CSSProperties } from "react"
import { track } from "@vercel/analytics"
import { COMPANY_PRO_FEATURE, PUBLIC_PRODUCT } from "@/lib/public-product"
import { useRouter, useSearchParams } from "next/navigation"
import { authClient } from "@/lib/auth-client"
import { useAuth } from "@/hooks/useAuth"
import { usePublicConfig } from "@/hooks/usePublicConfig"
import { useReadLane } from "@/hooks/useReadLane"
import PageHeader from "@/components/PageHeader"
import LoadingState from "@/components/LoadingState"
import AccountEmailSettings from "@/components/AccountEmailSettings"
import { MobileDisclosure, useMobileViewport } from "@/components/MobileSheet"
import type { SessionDevice } from "@/types/account-security"
import { defaultPreferences, landingPages, type LandingPage, type WeekStart } from "@/lib/account-settings"
import { deviceNotificationKey } from "@/lib/device-notifications"

type BillingStatus = {
  proAccess: boolean
  subscription: { status: string; trialEndsAt: string; currentPeriodEnd?: string | null; cancelAtPeriodEnd: boolean; hasStripeCustomer: boolean } | null
}
type SettingsTab = "general" | "account" | "security" | "notifications" | "billing" | "data"

const stripePaymentLinkUrl = process.env.NEXT_PUBLIC_STRIPE_PAYMENT_LINK_URL

const settingsTabs: Array<{ id: SettingsTab; label: string; description: string }> = [
  { id: "general", label: "Geral", description: "Preferências do app" },
  { id: "account", label: "Conta", description: "Perfil e identidade" },
  { id: "security", label: "Segurança", description: "Senha e sessões" },
  { id: "notifications", label: "Notificações", description: "Alertas do dispositivo" },
  { id: "billing", label: "Plano", description: "Assinatura e recursos Pro" },
  { id: "data", label: "Privacidade e dados", description: "Exportação e exclusão" },
]

function buildStripePaymentLink(baseUrl: string, user: { id: string; email: string }) {
  const url = new URL(baseUrl)
  url.searchParams.set("client_reference_id", user.id)
  url.searchParams.set("locked_prefilled_email", user.email)
  url.searchParams.set("locale", "pt-BR")
  url.searchParams.set("utm_source", "vaqen")
  url.searchParams.set("utm_medium", "app")
  url.searchParams.set("utm_campaign", "pro_checkout")
  return url.toString()
}

export default function SettingsPage() {
  return <Suspense fallback={<LoadingState message="Carregando configurações..." />}><SettingsContent /></Suspense>
}

function SettingsContent() {
  const auth = useAuth()
  return <SettingsAccount key={auth.user?.id ?? "anonymous"} auth={auth} />
}

function SettingsAccount({ auth }: { auth: ReturnType<typeof useAuth> }) {
  const deleteDialog = useRef<HTMLDialogElement>(null)
  const [confirmation, setConfirmation] = useState("")
  const [deleteError, setDeleteError] = useState("")
  const [deleting, setDeleting] = useState(false)
  const [deleteReauth, setDeleteReauth] = useState(false)
  const searchParams = useSearchParams()
  const tab = searchParams.get("tab")
  const billingReturn = searchParams.get("billing")
  const activeTab = isSettingsTab(tab) ? tab : "general"
  const router = useRouter()
  const { user, loading, checkAuth } = auth
  const { googleAuthEnabled, billingEnabled, pushNotificationsEnabled, vapidPublicKey } = usePublicConfig()
  const [name, setName] = useState<string | null>(null)
  const [companyName, setCompanyName] = useState("")
  const [savedCompany, setSavedCompany] = useState<string | null>(null)
  const [currentPassword, setCurrentPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [billing, setBilling] = useState<BillingStatus | null>(null)
  const [sessions, setSessions] = useState<SessionDevice[]>([])
  const [timezone, setTimezone] = useState("America/Sao_Paulo")
  const [savedTimezone, setSavedTimezone] = useState<string | null>(null)
  const [landingPage, setLandingPage] = useState<LandingPage>("today")
  const [weekStart, setWeekStart] = useState<WeekStart>("sunday")
  const [savedNavigation, setSavedNavigation] = useState<{ landingPage: LandingPage; weekStart: WeekStart }>({ landingPage: "today", weekStart: "sunday" })
  const [savingPreferences, setSavingPreferences] = useState(false)
  const [preferencesMessage, setPreferencesMessage] = useState("")
  const [deviceNotifications, setDeviceNotifications] = useState(false)
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | "unsupported">("unsupported")
  const [feedback, setFeedbackBySection] = useState<Record<string, string>>({})
  const [revoking, setRevoking] = useState<string | null>(null)
  const [sessionsLoaded, setSessionsLoaded] = useState(false)
  const [billingFailed, setBillingFailed] = useState(false)
  const [theme, setTheme] = useState<"dark" | "light">("light")
  function setFeedback(section: string, value: string) {
    setFeedbackBySection((previous) => ({ ...previous, [section]: value }))
  }
  const [pending, setPending] = useState<Record<string, boolean>>({})
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null)
  const [avatarBusy, setAvatarBusy] = useState(false)

  const billingRead = useReadLane(activeTab)
  const loadBilling = useCallback(() => {
    const signal = billingRead.start()
    fetch("/api/billing/status", { cache: "no-store", signal }).then((response) => {
      if (!response.ok) throw new Error()
      return response.json()
    }).then((data) => { if (!signal.aborted) { setBilling(data); setBillingFailed(false) } })
      .catch(() => { if (!signal.aborted) setBillingFailed(true) })
  }, [billingRead])
  const offerSeen = useRef(false)
  useEffect(() => {
    if (activeTab === "billing" && billing && !billing.proAccess && billingEnabled && !offerSeen.current) {
      offerSeen.current = true
      track("settings_pro_offer_view")
    }
  }, [activeTab, billing, billingEnabled])
  useEffect(() => {
    if (activeTab === "billing" && user?.id) loadBilling()
  }, [activeTab, loadBilling, user?.id])
  useEffect(() => {
    if (activeTab !== "general" || !user?.id || savedTimezone !== null) return
    const controller = new AbortController()
    fetch("/api/account/preferences", { signal: controller.signal, cache: "no-store" }).then(async (response) => {
      if (!response.ok) throw new Error()
      const data = await response.json()
      if (controller.signal.aborted) return
      const zone = data.timezone ?? "America/Sao_Paulo"
      const start = data.weekStart === "monday" ? "monday" : "sunday"
      const landing = landingPages.find((page) => data.landingPage === page) ?? defaultPreferences.landingPage
      setTimezone(zone)
      setSavedTimezone(zone)
      setLandingPage(landing)
      setWeekStart(start)
      setSavedNavigation({ landingPage: landing, weekStart: start })
    }).catch(() => { if (!controller.signal.aborted) setPreferencesMessage("Não foi possível carregar as preferências.") })
    return () => controller.abort()
  }, [activeTab, savedTimezone, user?.id])
  useEffect(() => {
    const syncTheme = () => setTheme(document.documentElement.classList.contains("dark") ? "dark" : "light")
    const observer = new MutationObserver(syncTheme)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
    queueMicrotask(syncTheme)
    return () => observer.disconnect()
  }, [])

  const notificationUserId = user?.id
  useEffect(() => {
    if (activeTab !== "notifications") return
    const controller = new AbortController()
    const { signal } = controller
    void Promise.resolve().then(async () => {
      if (signal.aborted || !notificationUserId || !("Notification" in window)) return
      setNotificationPermission(Notification.permission)
      const key = deviceNotificationKey(notificationUserId)
      let enabled = false
      if ("serviceWorker" in navigator && "PushManager" in window) {
        const registration = await navigator.serviceWorker.getRegistration("/sw.js")
        const subscription = await registration?.pushManager.getSubscription()
        if (signal.aborted) return
        if (subscription) {
          const response = await fetch("/api/notifications/subscription", {
            method: "POST", signal, headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "status", endpoint: subscription.endpoint }),
          })
          enabled = response.ok ? (await response.json()).active === true : localStorage.getItem(key) === "true"
        }
      }
      if (!signal.aborted) {
        setDeviceNotifications(enabled)
        localStorage.setItem(key, String(enabled))
      }
    }).catch(() => { if (!signal.aborted) setDeviceNotifications(false) })
    return () => controller.abort()
  }, [activeTab, notificationUserId])

  useEffect(() => {
    if (activeTab !== "security" || !user?.id) return
    const controller = new AbortController()
    fetch("/api/account/sessions", { cache: "no-store", signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error()
      const result: { sessions: SessionDevice[] } = await response.json()
      if (!controller.signal.aborted) setSessions(result.sessions)
    }).catch(() => {
      if (!controller.signal.aborted) setFeedbackBySection((previous) => ({ ...previous, security: "Não foi possível carregar as sessões." }))
    }).finally(() => { if (!controller.signal.aborted) setSessionsLoaded(true) })
    return () => controller.abort()
  }, [activeTab, user?.id])

  useEffect(() => {
    if (activeTab !== "account" || !user?.id || savedCompany !== null) return
    const controller = new AbortController()
    fetch("/api/account/profile", { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error()
        const data = await response.json()
        if (controller.signal.aborted) return
        setSavedCompany(data.companyName ?? "")
        setCompanyName(data.companyName ?? "")
      })
      .catch(() => {
        if (!controller.signal.aborted) setFeedbackBySection((previous) => ({ ...previous, account: "Não foi possível carregar o perfil. Atualize a página para tentar novamente." }))
      })
    return () => controller.abort()
  }, [activeTab, user?.id, savedCompany])

  async function updateProfile() {
    if (pending.account || savedCompany === null) return
    setPending((previous) => ({ ...previous, account: true }))
    try {
      const normalizedCompany = companyName.trim()
      const result = await authClient.updateUser({ name: (name ?? user?.name ?? "").trim(), companyName: normalizedCompany || null })
      if (result.error) throw new Error(result.error.message || "Não foi possível atualizar o perfil.")
      setSavedCompany(normalizedCompany)
      setCompanyName(normalizedCompany)
      setName(null)
      setFeedback("account", "Perfil atualizado.")
      await checkAuth()
    } catch (error) {
      setFeedback("account", error instanceof Error ? error.message : "Não foi possível atualizar o perfil.")
    } finally {
      setPending((previous) => ({ ...previous, account: false }))
    }
  }

  async function uploadAvatar(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setFeedback("avatar", "Use uma imagem JPG, PNG ou WebP de até 5 MB.")
      return
    }

    if (file.size > 5 * 1024 * 1024) {
      setFeedback("avatar", "A imagem original deve ter no máximo 5 MB.")
      return
    }

    setAvatarBusy(true)
    setFeedback("avatar", "Otimizando foto...")

    try {
      const optimizedFile = await optimizeAvatarFile(file)
      const formData = new FormData()
      formData.append("image", optimizedFile)
      const response = await fetch("/api/account/avatar", { method: "POST", body: formData })
      const data = await response.json().catch(() => ({}))
      if (!response.ok || !data.image) throw new Error(data.error?.message || "Não foi possível enviar a foto.")
      setAvatarPreview(data.image)
      window.dispatchEvent(new CustomEvent("vaqen:avatar-updated", { detail: { image: data.image } }))
      setFeedback("avatar", "Foto de perfil atualizada.")
      await checkAuth()
    } catch (cause) {
      setAvatarPreview((user as { image?: string | null } | null)?.image ?? null)
      setFeedback("avatar", cause instanceof Error ? cause.message : "Não foi possível enviar a foto.")
    } finally {
      setAvatarBusy(false)
    }
  }

  async function removeAvatar() {
    setAvatarBusy(true)
    setFeedback("avatar", "")
    try {
      const response = await fetch("/api/account/avatar", { method: "DELETE" })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error?.message || "Não foi possível remover a foto.")
      setAvatarPreview(null)
      window.dispatchEvent(new CustomEvent("vaqen:avatar-updated", { detail: { image: null } }))
      setFeedback("avatar", "Foto de perfil removida.")
      await checkAuth()
    } catch (cause) {
      setFeedback("avatar", cause instanceof Error ? cause.message : "Não foi possível remover a foto.")
    } finally {
      setAvatarBusy(false)
    }
  }


  async function optimizeAvatarFile(file: File) {
    const image = await loadImage(file)
    const size = Math.min(512, image.width, image.height)
    const sourceX = Math.max(0, (image.width - size) / 2)
    const sourceY = Math.max(0, (image.height - size) / 2)

    const canvas = document.createElement("canvas")
    canvas.width = 512
    canvas.height = 512
    const context = canvas.getContext("2d")
    if (!context) throw new Error("Não foi possível preparar a foto.")

    context.drawImage(image, sourceX, sourceY, size, size, 0, 0, 512, 512)

    const qualities = [0.86, 0.76, 0.66, 0.56, 0.46]
    let lastBlob: Blob | null = null
    for (const quality of qualities) {
      const blob = await canvasToBlob(canvas, "image/webp", quality)
      lastBlob = blob
      if (blob.size <= 560 * 1024) return new File([blob], "avatar.webp", { type: "image/webp" })
    }

    if (lastBlob && lastBlob.size <= 600 * 1024) return new File([lastBlob], "avatar.webp", { type: "image/webp" })
    throw new Error("A foto ficou grande demais. Tente outra imagem.")
  }

  function loadImage(file: File) {
    return new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new window.Image()
      const url = URL.createObjectURL(file)
      image.onload = () => {
        URL.revokeObjectURL(url)
        resolve(image)
      }
      image.onerror = () => {
        URL.revokeObjectURL(url)
        reject(new Error("Não foi possível ler a imagem."))
      }
      image.src = url
    })
  }

  function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
    return new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Não foi possível otimizar a foto.")), type, quality)
    })
  }

  async function changePassword() {
    setPending((previous) => ({ ...previous, security: true }))
    try {
      const result = await authClient.changePassword({ currentPassword, newPassword, revokeOtherSessions: true })
      if (result.error) throw new Error(result.error.message || "Não foi possível alterar a senha.")
      setCurrentPassword("")
      setNewPassword("")
      setSessions((previous) => previous.filter((session) => session.current))
      setFeedback("security", "Senha alterada e outras sessões encerradas.")
    } catch (error) {
      setFeedback("security", error instanceof Error ? error.message : "Não foi possível alterar a senha.")
    } finally {
      setPending((previous) => ({ ...previous, security: false }))
    }
  }

  async function openBilling(endpoint: "checkout" | "portal") {
    if (endpoint === "checkout") track("settings_pro_checkout_click")
    setPending((previous) => ({ ...previous, billing: true }))
    setFeedback("billing", "")

    try {
      const response = await fetch(`/api/billing/${endpoint}`, { method: "POST" })
      const data = await response.json().catch(() => ({}))

      if (response.ok && data.url) {
        window.location.assign(data.url)
        return
      }

      if (endpoint === "checkout" && stripePaymentLinkUrl && user?.id && user.email) {
        window.location.assign(buildStripePaymentLink(stripePaymentLinkUrl, { id: user.id, email: user.email }))
        return
      }

      setFeedback("billing", data.error?.message || "Cobrança indisponível.")
    } catch {
      if (endpoint === "checkout" && stripePaymentLinkUrl && user?.id && user.email) {
        window.location.assign(buildStripePaymentLink(stripePaymentLinkUrl, { id: user.id, email: user.email }))
        return
      }
      setFeedback("billing", "Cobrança indisponível.")
    } finally {
      setPending((previous) => ({ ...previous, billing: false }))
    }
  }

  async function revokeSession(id: string) {
    if (revoking) return
    setRevoking(id)
    try {
      const response = await fetch(`/api/account/sessions?id=${encodeURIComponent(id)}`, { method: "DELETE" })
      if (!response.ok) throw new Error()
      setSessions((current) => current.filter((session) => session.id !== id))
      setFeedback("security", "Sessão encerrada.")
    } catch {
      setFeedback("security", "Não foi possível encerrar a sessão.")
    } finally {
      setRevoking(null)
    }
  }

  async function savePreferences() {
    setSavingPreferences(true)
    try {
      const response = await fetch("/api/account/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locale: "pt-BR", timezone, landingPage, weekStart }),
      })
      if (!response.ok) throw new Error()
      setSavedTimezone(timezone)
      setSavedNavigation({ landingPage, weekStart })
      setPreferencesMessage("Preferências atualizadas.")
    } catch {
      setPreferencesMessage("Não foi possível atualizar as preferências.")
    } finally {
      setSavingPreferences(false)
    }
  }

  async function toggleDeviceNotifications(enabled: boolean) {
    if (!user) return
    const notificationKey = deviceNotificationKey(user.id)
    if (typeof window === "undefined" || !window.isSecureContext || !("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      setNotificationPermission("unsupported")
      setFeedback("notifications", "Este navegador não suporta notificações Web Push.")
      return
    }

    if (!pushNotificationsEnabled || !vapidPublicKey) {
      setFeedback("notifications", "As notificações Web Push ainda não estão configuradas no servidor.")
      return
    }

    setPending((previous) => ({ ...previous, notifications: true }))
    setFeedback("notifications", "")

    try {
      await navigator.serviceWorker.register("/sw.js")
      const readyRegistration = await navigator.serviceWorker.ready
      const current = await readyRegistration.pushManager.getSubscription()

      if (!enabled) {
        if (current) {
          await fetch("/api/notifications/subscription", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ endpoint: current.endpoint }),
          }).catch(() => null)
          await current.unsubscribe().catch(() => false)
        }

        window.localStorage.setItem(notificationKey, "false")
        setDeviceNotifications(false)
        window.dispatchEvent(new Event("vaqen:notification-settings-changed"))
        setFeedback("notifications", "Notificações no dispositivo desativadas.")
        return
      }

      const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission()
      setNotificationPermission(permission)

      if (permission !== "granted") {
        window.localStorage.setItem(notificationKey, "false")
        setDeviceNotifications(false)
        setFeedback("notifications", "Permissão de notificações negada pelo navegador.")
        return
      }

      const subscribe = () => readyRegistration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      })

      const register = (subscription: PushSubscription) => fetch("/api/notifications/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(subscription.toJSON()),
      })
      let subscription = current ?? await subscribe()
      try {
        let response = await register(subscription)
        if (response.status === 409 && current && await current.unsubscribe()) {
          subscription = await subscribe()
          response = await register(subscription)
        }
        if (!response.ok) throw new Error("Não foi possível salvar a inscrição de notificações.")
      } catch (error) {
        if (subscription !== current) await subscription.unsubscribe().catch(() => false)
        throw error
      }

      window.localStorage.setItem(notificationKey, "true")
      setDeviceNotifications(true)
      window.dispatchEvent(new Event("vaqen:notification-settings-changed"))
      await readyRegistration.showNotification("Notificações ativadas", { body: "O Vaqen pode avisar sobre prazos e alertas importantes.", icon: "/vaqen-brand.png", badge: "/vaqen-favicon.png" }).catch(() => null)
      setFeedback("notifications", "Notificações no dispositivo ativadas.")
    } catch {
      window.localStorage.setItem(notificationKey, "false")
      setDeviceNotifications(false)
      setFeedback("notifications", "Não foi possível ativar as notificações neste dispositivo.")
    } finally {
      setPending((previous) => ({ ...previous, notifications: false }))
    }
  }
  async function deleteAccount() {
    if (deleting || confirmation !== "EXCLUIR MINHA CONTA") return
    setDeleting(true)
    setDeleteError("")
    try {
      const response = await fetch("/api/account", {
        method: "DELETE",
        headers: { "x-account-delete-confirmation": confirmation },
      })
      if (response.ok) {
        router.replace("/")
        return
      }
      const result = await response.json().catch(() => null)
      if (result?.error?.code === "RECENT_AUTH_REQUIRED") {
        setConfirmation("")
        setDeleteReauth(true)
      }
      setDeleteError(result?.error?.message || "Não foi possível excluir a conta.")
    } catch {
      setDeleteError("Não foi possível excluir a conta. Tente novamente.")
    } finally {
      setDeleting(false)
    }
  }

  async function reauthenticateForDeletion() {
    setDeleting(true)
    try {
      const result = await authClient.signOut()
      if (result.error) throw new Error()
      router.replace(`/auth/login?${new URLSearchParams({ callbackURL: "/settings?tab=data" })}`)
    } catch {
      setDeleteError("Não foi possível sair. Tente novamente antes de excluir a conta.")
      setDeleting(false)
    }
  }

  if (loading) return <main className="vq-page"><LoadingState message="Carregando configurações..." /></main>
  if (!user) return null

  const profileImage = avatarPreview ?? (user as { image?: string | null }).image ?? null
  const profileInitial = user.name.trim().charAt(0).toUpperCase() || "U"
  const preferencesDirty = timezone !== savedTimezone || landingPage !== savedNavigation.landingPage || weekStart !== savedNavigation.weekStart
  const profileDirty = (name ?? user.name).trim() !== user.name || companyName.trim() !== savedCompany

  const activeSection = (
    <div className="space-y-6">
          {activeTab === "general" && (
            <>
            <Section title="Aparência">
              <p className="mb-4 text-sm text-[var(--muted)]">Escolha o tema neste dispositivo.</p>
              <label className="block text-sm font-medium">Tema
                <select value={theme} onChange={(event) => {
                  const theme = event.target.value === "dark" ? "dark" : "light"
                  setTheme(theme)
                  localStorage.setItem("vaqen:theme", theme)
                  document.documentElement.classList.toggle("dark", theme === "dark")
                  document.documentElement.style.colorScheme = theme
                  window.dispatchEvent(new Event("vaqen:theme-changed"))
                }} className={inputClass}>
                  <option value="light">Claro</option>
                  <option value="dark">Escuro</option>
                </select>
              </label>
            </Section>
            <Section title="Região">
              <label className="block text-sm font-medium">Fuso horário
              <select value={timezone} disabled={!savedTimezone || savingPreferences} onChange={(event) => { setTimezone(event.target.value); setPreferencesMessage("") }} className={inputClass}>
                <option value="America/Sao_Paulo">Brasília</option>
                <option value="America/Manaus">Manaus</option>
                <option value="America/Recife">Recife</option>
              </select>
              </label>
              <p className="mt-2 text-sm text-[var(--muted)]">Define quando começa um novo dia no seu plano diário em Hoje.</p>
              <label className="mt-4 block text-sm font-medium">Início da semana
                <select value={weekStart} disabled={!savedTimezone || savingPreferences} onChange={(event) => { setWeekStart(event.target.value === "monday" ? "monday" : "sunday"); setPreferencesMessage("") }} className={inputClass}>
                  <option value="sunday">Domingo</option><option value="monday">Segunda-feira</option>
                </select>
              </label>
              <p className="mt-2 text-sm text-[var(--muted)]">Só muda a ordem dos dias no calendário do Dashboard.</p>
            </Section>
            <Section title="Navegação">
              <label className="block text-sm font-medium">Página ao entrar
                <select value={landingPage} disabled={!savedTimezone || savingPreferences} onChange={(event) => {
                  setLandingPage(landingPages.find((page) => page === event.target.value) ?? "today")
                  setPreferencesMessage("")
                }} className={inputClass}>
                  <option value="today">Hoje</option><option value="work">Trabalho</option><option value="dashboard">Dashboard</option>
                </select>
              </label>
              <p className="mt-2 text-sm text-[var(--muted)]">Usada após o login quando você não começou por um link direto.</p>
            </Section>
            <div className="flex flex-wrap items-center gap-3">
              <button disabled={!savedTimezone || !preferencesDirty || savingPreferences} onClick={savePreferences} className="vq-btn-primary">{savingPreferences ? "Salvando…" : "Salvar preferências"}</button>
              {savedTimezone && preferencesDirty && !preferencesMessage && <p className="text-sm text-[var(--muted)]">Alterações não salvas.</p>}
              {preferencesMessage && <p role="status" className="text-sm">{preferencesMessage}</p>}
            </div>
            </>
          )}

          {activeTab === "account" && (
            <>
            <Section title="Perfil">
              <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
                <div className={profileImage ? "flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-3xl border border-slate-200 bg-cover bg-center shadow-sm dark:border-slate-800" : "flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-3xl border border-slate-200 bg-indigo-100 text-3xl font-black text-indigo-700 shadow-sm dark:border-slate-800 dark:bg-indigo-950 dark:text-indigo-200"} style={profileImage ? { backgroundImage: `url(${profileImage})` } : undefined}>
                  {profileImage ? <span className="sr-only">Foto de perfil</span> : profileInitial}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">Foto de perfil</p>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Use uma imagem JPG, PNG ou WebP de até 5 MB. A foto será enviada para storage seguro.</p>
                  <div className="mt-4 flex flex-wrap gap-3">
                    <label className="vq-btn-primary cursor-pointer aria-disabled:pointer-events-none aria-disabled:opacity-60" aria-disabled={avatarBusy}>
                      Enviar foto
                      <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={avatarBusy} onChange={uploadAvatar} />
                    </label>
                    {profileImage && <button type="button" disabled={avatarBusy} onClick={removeAvatar} className="vq-btn-secondary">Remover foto</button>}
                  </div>
                  {feedback.avatar && <p role="status" className="mt-2 text-sm">{feedback.avatar}</p>}
                </div>
              </div>

              <form onSubmit={(event) => { event.preventDefault(); void updateProfile() }} className="mt-6 space-y-4 border-t border-[var(--border)] pt-5">
                <label className="block text-sm font-medium">Nome
                  <input required value={name ?? user.name} onChange={(event) => setName(event.target.value)} className={inputClass} autoComplete="name" disabled={pending.account} />
                </label>
                <label className="block text-sm font-medium">Nome da empresa (opcional)
                  <input value={companyName} onChange={(event) => setCompanyName(event.target.value)} className={inputClass} autoComplete="organization" maxLength={120} disabled={savedCompany === null || pending.account} />
                </label>
                <p className="text-sm text-[var(--muted)]">Fica apenas no seu perfil. Não cria uma organização na área Empresas.</p>
                <button disabled={savedCompany === null || pending.account || !profileDirty || !(name ?? user.name).trim()} className="vq-btn-primary">{pending.account ? "Salvando…" : "Salvar perfil"}</button>
              </form>
            </Section>
            <Section title="Email de acesso">
              <AccountEmailSettings email={user.email} verified={user.emailVerified} stage={searchParams.get("emailChange")} verificationError={searchParams.has("emailChange") && searchParams.has("error")} />
            </Section>
            </>
          )}

          {activeTab === "security" && (
            <Section title="Segurança">
              <div className="grid gap-3 sm:grid-cols-2">
                <input type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} placeholder="Senha atual" className={inputClass} />
                <input type="password" minLength={8} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder="Nova senha (mínimo 8)" className={inputClass} />
              </div>
              <div className="mt-4 flex flex-wrap gap-3">
                <button disabled={pending.security || !currentPassword || newPassword.length < 8} onClick={changePassword} className="vq-btn-primary">Alterar senha</button>
                {googleAuthEnabled && <button disabled={pending.security} onClick={() => authClient.linkSocial({ provider: "google", callbackURL: "/settings" })} className="vq-btn-secondary">Vincular Google</button>}
              </div>

              <h3 className="mt-8 font-semibold">Sessões ativas</h3>
              <div className="mt-3 space-y-2">
                {!sessionsLoaded && <p role="status">Carregando sessões…</p>}
                {sessionsLoaded && sessions.length === 0 && !feedback.security && <p>Nenhuma sessão ativa encontrada.</p>}
                {sessions.map((session) => (
                  <div key={session.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 overflow-hidden rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-950">
                    <span className="block min-w-0 truncate pr-2" title={session.userAgent || "Dispositivo desconhecido"}>
                      {session.userAgent || "Dispositivo desconhecido"} · {new Date(session.createdAt).toLocaleString("pt-BR")}
                    </span>
                    {session.current ? <span className="font-semibold">Sessão atual</span> : <button type="button" disabled={Boolean(revoking)} onClick={() => revokeSession(session.id)} className="vq-btn-danger shrink-0">{revoking === session.id ? "Encerrando…" : "Encerrar"}</button>}
                  </div>
                ))}
              </div>
            </Section>
          )}

          {activeTab === "notifications" && (
            <Section title="Notificações">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-white">Alertas no dispositivo</p>
                  <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-300">Receba avisos do navegador quando tarefas, projetos ou pagamentos exigirem atenção. Com Web Push ativo, os alertas podem chegar mesmo sem o Vaqen aberto, conforme permissões do navegador e do sistema.</p>
                  <p className="mt-2 text-xs font-semibold text-slate-500 dark:text-slate-400">Status do navegador: {notificationPermission === "granted" ? "permitido" : notificationPermission === "denied" ? "bloqueado" : notificationPermission === "default" ? "pendente" : "não suportado"}</p>
                </div>
                <button type="button" disabled={pending.notifications} onClick={() => toggleDeviceNotifications(!deviceNotifications)} className={deviceNotifications ? "inline-flex min-w-28 shrink-0 items-center justify-center rounded-full bg-emerald-600 px-5 py-3 text-center text-sm font-bold leading-none text-white transition hover:bg-emerald-700 disabled:opacity-60" : "inline-flex min-w-28 shrink-0 items-center justify-center rounded-full border border-slate-300 bg-white px-5 py-3 text-center text-sm font-bold leading-none text-slate-700 transition hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"}>
                  {deviceNotifications ? "Desativar" : "Ativar"}
                </button>
              </div>
              <p className="mt-2 text-sm">Alertas neste dispositivo {deviceNotifications ? "ativados" : "desativados"}.</p>
              {notificationPermission === "denied" && <p className="mt-2 text-sm">Abra as permissões do site ao lado do endereço no navegador e permita as notificações do Vaqen.</p>}
              <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                <p className="font-semibold text-slate-900 dark:text-white">Alertas enviados</p>
                <ul className="mt-2 space-y-1">
                  <li>Tarefas atrasadas ou vencendo hoje.</li>
                  <li>Projetos próximos do prazo.</li>
                  <li>Pagamentos atrasados no financeiro.</li>
                  <li>Atualizações relevantes feitas no sistema.</li>
                </ul>
              </div>
            </Section>
          )}

          {activeTab === "billing" && (
            <Section title="Plano e cobrança" className="vq-settings-billing">
              {["confirmed", "pending", "error", "canceled"].includes(billingReturn ?? "") && (
                <div role="status" className="vq-settings-billing-notice vq-surface-subtle mb-4 p-4 text-sm text-[var(--foreground)]">
                  {billingReturn === "canceled" ? "Checkout cancelado. Nenhuma alteração no seu plano foi solicitada."
                    : billingReturn === "error" ? "Não foi possível confirmar este pagamento. Confira se você entrou na conta usada para assinar."
                    : billing?.proAccess ? "Seu plano Pro está ativo."
                    : "Confirmação pendente. Se você acabou de assinar, aguarde alguns instantes e verifique novamente."}
                  {!billing?.proAccess && !billingFailed && billingReturn !== "canceled" && (
                    <button type="button" onClick={loadBilling} className="vq-btn-secondary mt-3 flex">Verificar novamente</button>
                  )}
                </div>
              )}
              <p className="font-semibold">{billing ? (billing.proAccess ? "Pro" : "Gratuito") : billingFailed ? "Não foi possível carregar o plano." : "Carregando plano…"}</p>
              {billing?.subscription && <p className="vq-settings-billing-status mt-2 text-sm">{({ ACTIVE: "Assinatura ativa", TRIALING: "Período de teste", PAST_DUE: "Pagamento pendente", CANCELED: "Assinatura cancelada", UNPAID: "Pagamento não concluído", INCOMPLETE: "Assinatura incompleta", INCOMPLETE_EXPIRED: "Assinatura expirada", PAUSED: "Assinatura pausada" } as Record<string, string>)[billing.subscription.status] ?? "Status indisponível"}</p>}
              {!billing && billingFailed && <button type="button" onClick={loadBilling} className="vq-btn-secondary mt-3">Tentar novamente</button>}
              {billing?.proAccess ? (
                <div className="vq-settings-billing-pro mt-5 space-y-3">
                  <h3 className="text-xl font-semibold">Aproveite seu Pro</h3>
                  <MobileDisclosure title="Recursos do Pro">
                    <p className="text-sm text-[var(--muted)]">Abra o Quadro em Trabalho, acompanhe seus recebimentos ou prepare um relatório de entrega.</p>
                    <p className="text-sm text-[var(--muted)]">{COMPANY_PRO_FEATURE}</p>
                  </MobileDisclosure>
                  <div className="vq-settings-billing-shortcuts flex flex-wrap gap-2">
                    <Link className="vq-btn-secondary" href="/work">Trabalho</Link>
                    <Link className="vq-btn-secondary" href="/reports">Relatórios</Link>
                    <Link className="vq-btn-secondary" href="/finance">Financeiro</Link>
                    <Link className="vq-btn-secondary" href="/companies">Empresas</Link>
                  </div>
                </div>
              ) : billing ? (
                <>
                  <div className="vq-settings-billing-offer mt-5 space-y-4 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4 sm:p-5">
                    <MobileDisclosure title="Ver benefícios do Pro">
                      <ProOfferDetails />
                    </MobileDisclosure>
                    {billingEnabled ? <div className="vq-settings-billing-checkout flex flex-wrap items-center gap-3">
                      <button type="button" disabled={pending.billing} onClick={() => openBilling("checkout")} className="vq-btn-primary">Assinar Pro</button>
                      <span className="text-sm font-semibold">{PUBLIC_PRODUCT.pro.priceLabel}/mês</span>
                    </div> : <p className="text-sm text-[var(--muted)]">A assinatura não está disponível neste momento.</p>}
                  </div>
                  <p className="vq-settings-billing-hint mt-4 text-sm text-[var(--muted)]">No Gratuito, você pode criar clientes, projetos e tarefas sem cota de plano.</p>
                </>
              ) : null}
              <div className="vq-settings-billing-portal mt-4 flex flex-wrap gap-3">
                {billingEnabled && billing?.subscription?.hasStripeCustomer && <button disabled={pending.billing} onClick={() => openBilling("portal")} className="vq-btn-secondary">Gerenciar cobrança</button>}
              </div>
              {billingEnabled && <p className="vq-settings-billing-hint mt-3 text-xs leading-5 text-[var(--muted)]">A cobrança é processada pela Stripe. Dados de cartão não passam pelos servidores do Vaqen.</p>}
            </Section>
          )}

          {activeTab === "data" && (
            <Section title="Privacidade e dados">
              <div className="flex flex-wrap gap-3">
                <a href="/api/account/export" className="vq-btn-secondary">Exportar ZIP</a>
                <button onClick={() => { setConfirmation(""); setDeleteError(""); setDeleteReauth(false); deleteDialog.current?.showModal() }} className="vq-btn-danger">Excluir conta</button>
              </div>
              <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">A exclusão cancela a assinatura antes de remover os dados permanentemente.</p>
            </Section>
          )}
      {feedback[activeTab] && <p role="status" className="vq-surface p-4 text-sm">{feedback[activeTab]}</p>}
    </div>
  )

  return (
    <main className="vq-page vq-mobile-settings min-h-screen max-w-6xl" data-section={isSettingsTab(tab) ? tab : undefined} data-vq-route-ready>
      <PageHeader title="Configurações" description="Gerencie sua conta, segurança, notificações, assinatura e dados." />
      {isSettingsTab(tab) && <Link href="/settings" className="vq-btn-secondary mt-4 md:hidden">Voltar às configurações</Link>}


      <div className="mt-6 grid min-w-0 gap-2 lg:mt-8 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] lg:grid-rows-[repeat(6,max-content)_1fr] lg:gap-x-6" role="group" aria-label="Seções de configurações">
            {settingsTabs.map((tab, index) => {
              const active = activeTab === tab.id
              return (
                <Fragment key={tab.id}>
                  <Link href={`/settings?tab=${tab.id}`} scroll={false} aria-current={active ? "page" : undefined} style={{ "--settings-row": index + 1 } as CSSProperties} className={`vq-mobile-settings-entry vq-surface block w-full px-4 py-3 text-left lg:col-start-1 lg:[grid-row-start:var(--settings-row)] ${active ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--foreground)]" : "text-[var(--muted-strong)] transition hover:bg-[var(--surface-subtle)]"}`}>
                    <span className="block text-sm font-bold">{tab.label}</span>
                    <span className="mt-1 block text-xs text-[var(--muted)]">{tab.description}</span>
                  </Link>
                  {active && <div className="vq-mobile-settings-content min-w-0 border-l-2 border-[var(--border)] pl-2 lg:col-start-2 lg:row-start-1 lg:row-end-8 lg:border-0 lg:pl-0">{activeSection}</div>}
                </Fragment>
              )
            })}
      </div>
      <dialog ref={deleteDialog} aria-labelledby="delete-account-title" onCancel={(event) => { if (deleting) event.preventDefault() }} className="vq-surface m-auto w-[calc(100%_-_2rem)] max-w-md p-6 text-[var(--foreground)] backdrop:bg-black/60">
        <form onSubmit={(event) => { event.preventDefault(); void deleteAccount() }}>
          <h2 id="delete-account-title" className="text-xl font-semibold">Excluir conta definitivamente?</h2>
          <p className="mt-3 text-sm">Sua assinatura será cancelada e seus dados serão excluídos permanentemente. Esta ação é irreversível.</p>
          {!deleteReauth && <label className="mt-4 block text-sm">Digite EXCLUIR MINHA CONTA
            <input className={inputClass} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} disabled={deleting} autoComplete="off" />
          </label>}
          {deleteError && <p role="alert" className="mt-3 text-sm">{deleteError}</p>}
          <div className="mt-5 flex flex-wrap gap-3">
            <button type="button" disabled={deleting} className="vq-btn-secondary" onClick={() => deleteDialog.current?.close()}>Cancelar</button>
            {deleteReauth
              ? <button type="button" onClick={reauthenticateForDeletion} disabled={deleting} className="vq-btn-primary">Entrar novamente</button>
              : <button type="submit" disabled={deleting || confirmation !== "EXCLUIR MINHA CONTA"} className="vq-btn-danger">{deleting ? "Excluindo…" : "Excluir permanentemente"}</button>}
          </div>
        </form>
      </dialog>
    </main>
  )
}

const inputClass = "mt-1 w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-[var(--foreground)] outline-none transition focus:border-[var(--brand)] focus:bg-[var(--surface)] focus:ring-2 focus:ring-[var(--brand-soft)]"

function ProOfferDetails() {
  const mobile = useMobileViewport()
  if (mobile) return (
    <ul className="vq-settings-billing-benefits list-disc space-y-1 pl-4 text-sm leading-snug text-[var(--foreground)]">
      <li>Organize entregas no Quadro.</li>
      <li>Edite tarefas em lote e salve seus filtros.</li>
      <li>Gere relatórios e acompanhe recebimentos.</li>
      <li>Convide até 9 pessoas para a empresa.</li>
    </ul>
  )

  return <>
    <h3 className="text-xl font-semibold">Veja o que está parado. Faça o trabalho avançar.</h3>
    <p className="text-sm text-[var(--muted)]">Quando várias entregas avançam ao mesmo tempo, acompanhe cada etapa pelo Quadro sem abrir uma tarefa por vez.</p>
    <figure>
      <figcaption className="mb-2 text-xs font-medium text-[var(--muted)]">Exemplo de Quadro Pro</figcaption>
      <ul className="grid gap-2 sm:grid-cols-3">
        {[["Pendente", "Preparar proposta"], ["Em andamento", "Revisar a entrega"], ["Concluída", "Confirmar briefing"]].map(([stage, task]) => (
          <li key={stage} className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-sm">
            <strong className="block">{stage}</strong><span className="mt-1 block text-[var(--muted)]">{task}</span>
          </li>
        ))}
      </ul>
    </figure>
    <ul className="list-disc space-y-2 pl-5 text-sm">
      <li><strong>Organize entregas no Quadro.</strong> Veja o andamento e mova tarefas entre etapas.</li>
      <li><strong>Atualize várias tarefas de uma vez.</strong> Mude situação, prioridade ou projeto em lote.</li>
      <li><strong>Salve as visualizações que mais usa.</strong> Volte aos seus filtros favoritos sem montar tudo de novo.</li>
      <li>{COMPANY_PRO_FEATURE}</li>
    </ul>
    <p className="text-sm text-[var(--muted)]">Também inclui relatórios para compartilhar avanços e uma central para acompanhar recebimentos.</p>
  </>
}

function Section({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return <section className={`vq-mobile-compact-card vq-surface p-5 sm:p-6${className ? ` ${className}` : ""}`}><h2 className="mb-4 text-xl font-semibold text-[var(--foreground)]">{title}</h2>{children}</section>
}

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - base64String.length % 4) % 4)
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/")
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; i += 1) outputArray[i] = rawData.charCodeAt(i)
  return outputArray
}

function isSettingsTab(value: string | null): value is SettingsTab {
  return value === "general" || value === "account" || value === "security" || value === "notifications" || value === "billing" || value === "data"
}


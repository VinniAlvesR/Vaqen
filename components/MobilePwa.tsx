"use client"

import { useEffect, useState } from "react"

interface InstallPrompt extends Event {
  prompt(): Promise<{ outcome: "accepted" | "dismissed" }>
}

let installPrompt: InstallPrompt | null = null

export function MobilePwa() {
  const [offline, setOffline] = useState(false)
  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 767px)")
    const viewport = window.visualViewport
    const syncViewport = () => {
      if (!mobile.matches || !viewport) return
      document.documentElement.style.setProperty("--vq-mobile-visual-height", `${viewport.height}px`)
      document.documentElement.style.setProperty("--vq-mobile-visual-top", `${viewport.offsetTop}px`)
    }
    const sync = () => setOffline(mobile.matches && !navigator.onLine)
    function onInstall(event: Event) {
      if (!mobile.matches) return
      event.preventDefault()
      installPrompt = event as InstallPrompt
    }
    const installed = () => { installPrompt = null }
    function register() {
      sync()
      syncViewport()
      if (mobile.matches && "serviceWorker" in navigator) {
        void navigator.serviceWorker.register("/sw.js").catch(() => {})
      }
    }
    register()
    mobile.addEventListener("change", register)
    window.addEventListener("beforeinstallprompt", onInstall)
    window.addEventListener("appinstalled", installed)
    window.addEventListener("online", sync)
    window.addEventListener("offline", sync)
    viewport?.addEventListener("resize", syncViewport)
    viewport?.addEventListener("scroll", syncViewport)
    return () => {
      mobile.removeEventListener("change", register)
      window.removeEventListener("beforeinstallprompt", onInstall)
      window.removeEventListener("appinstalled", installed)
      window.removeEventListener("online", sync)
      window.removeEventListener("offline", sync)
      viewport?.removeEventListener("resize", syncViewport)
      viewport?.removeEventListener("scroll", syncViewport)
    }
  }, [])
  return offline ? (
    <div role="status" className="vq-mobile-offline md:hidden">
      <span>Sem conexão. Conecte-se para carregar ou salvar dados.</span>
      <button type="button" className="vq-btn-secondary" onClick={() => { if (navigator.onLine) window.location.reload() }}>Tentar novamente</button>
    </div>
  ) : null
}

export function InstallVaqen() {
  const [instructions, setInstructions] = useState(false)
  const [installed, setInstalled] = useState(false)
  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)")
    const update = () => setInstalled(standalone.matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone))
    update()
    const onInstalled = () => setInstalled(true)
    standalone.addEventListener("change", update)
    window.addEventListener("appinstalled", onInstalled)
    return () => {
      standalone.removeEventListener("change", update)
      window.removeEventListener("appinstalled", onInstalled)
    }
  }, [])
  if (installed) return null
  return <>
    <button type="button" className="vq-mobile-menu-row" onClick={async () => {
      if (!installPrompt) { setInstructions((value) => !value); return }
      const pending = installPrompt
      installPrompt = null
      try { if ((await pending.prompt()).outcome === "accepted") setInstalled(true) } catch { setInstructions(true) }
    }}>Instalar Vaqen</button>
    {instructions && <p className="vq-muted px-3 pb-3 text-sm">No iPhone, use Compartilhar → Adicionar à Tela de Início. No Android, abra o menu do navegador e procure Instalar app ou Adicionar à tela inicial.</p>}
  </>
}

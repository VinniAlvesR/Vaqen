"use client"

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react"
import { ChevronRight, X } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { beginMobilePanel, dismissMobilePanel, rememberMobilePanelTrigger } from "@/lib/mobile-panel-history"
import { useMobilePanelGestures } from "@/hooks/useMobilePanelGestures"

const query = "(max-width: 767px)"
const protectedChild = 'dialog[open], [role="dialog"][aria-modal="true"]'
function subscribe(notify: () => void) {
  const media = window.matchMedia(query)
  media.addEventListener("change", notify)
  return () => media.removeEventListener("change", notify)
}
export function useMobileViewport() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false)
}

export function MobileSheet({ title, open, close, lazy = false, touchDismiss = false, children }: { title: string; open: boolean; close: (navigated?: boolean) => void; lazy?: boolean; touchDismiss?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const controller = useRef<ReturnType<typeof beginMobilePanel> | null>(null)
  const closeRef = useRef(close)
  const titleId = useId()
  const mobile = useMobileViewport()
  const router = useRouter()
  const dismiss = useCallback(() => {
    if (controller.current && ref.current?.querySelector(protectedChild)) return
    if (controller.current) controller.current.close()
    else closeRef.current()
  }, [])
  useEffect(() => { closeRef.current = close }, [close])
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (!touchDismiss) {
      if (open && !dialog.open) dialog.showModal()
      else if (!open && dialog.open) dialog.close()
      return
    }
    if (!open) {
      if (dialog.open) dialog.close()
      return
    }
    if (!mobile) {
      closeRef.current()
      return
    }
    let live = true
    let own: ReturnType<typeof beginMobilePanel> | null = null
    // An effect replay must not add a second history entry before the first pop.
    queueMicrotask(() => {
      if (!live) return
      own = beginMobilePanel((_depth, navigated) => {
        if (!live) return
        controller.current = null
        if (dialog.open) dialog.close()
        closeRef.current(navigated)
      }, () => Boolean(dialog.querySelector(protectedChild)))
      controller.current = own
      if (!dialog.open) dialog.showModal()
    })
    return () => {
      live = false
      controller.current = null
      own?.close(!window.matchMedia(query).matches ? { after: () => closeRef.current(), returnFocus: false } : undefined)
      if (dialog.open) dialog.close()
    }
  }, [open, mobile, touchDismiss])
  useMobilePanelGestures(ref, open && mobile && touchDismiss, dismiss)

  function followLink(event: MouseEvent<HTMLDialogElement>) {
    if (!controller.current || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const link = event.target instanceof Element ? event.target.closest("a[href]") : null
    if (!(link instanceof HTMLAnchorElement) || link.hasAttribute("download") || (link.target && link.target !== "_self")) return
    if (link.closest(protectedChild) !== event.currentTarget) return
    const url = new URL(link.href)
    if (url.origin !== window.location.origin) return
    event.preventDefault()
    if (link.getAttribute("aria-current") === "location" || url.href === window.location.href) dismiss()
    else controller.current.close({ after: () => router.push(`${url.pathname}${url.search}${url.hash}`, { scroll: !link.hasAttribute("data-vq-preserve-scroll") }) })
  }

  return (
    <dialog ref={ref} onClose={(event) => { if (!touchDismiss && event.target === event.currentTarget) closeRef.current() }}
      onCancel={touchDismiss ? (event) => { if (event.target === event.currentTarget) { event.preventDefault(); dismiss() } } : undefined}
      onClickCapture={touchDismiss ? followLink : undefined}
      data-vq-touch-panel={touchDismiss || undefined} className="vq-mobile-sheet md:hidden" aria-labelledby={titleId}>
      {touchDismiss && <div className="vq-mobile-panel-handle" data-vq-panel-drag aria-hidden="true" />}
      <header className="vq-mobile-menu-heading" data-vq-panel-drag={touchDismiss || undefined}>
        <h2 id={titleId} className="min-w-0 text-lg font-semibold">{title}</h2>
        <button type="button" className="vq-mobile-icon-button" onClick={dismiss} aria-label="Fechar"><X size={20} /></button>
      </header>
      <div className="vq-mobile-sheet-body">{!lazy || open ? children : null}</div>
    </dialog>
  )
}

// Render the same controls in a sheet on phones and inline on desktop.
export function ResponsiveFilters({ title, children, closeOnSubmit = false, onOpen }: { title: string; children: ReactNode; closeOnSubmit?: boolean; onOpen?: () => void }) {
  const mobile = useMobileViewport()
  const [open, setOpen] = useState(false)
  if (!mobile) return children
  return <>
    <button type="button" className="vq-btn-secondary mt-3 w-full" onClick={(event) => { rememberMobilePanelTrigger(event.currentTarget); setOpen(true); onOpen?.() }}>{title}</button>
    <MobileSheet title={title} open={open} close={() => setOpen(false)} touchDismiss>
      {closeOnSubmit ? <div onSubmit={() => dismissMobilePanel(() => setOpen(false))}>{children}</div> : children}
      {!closeOnSubmit && <button type="button" className="vq-btn-primary mt-4 w-full" onClick={() => dismissMobilePanel(() => setOpen(false))}>Ver resultados</button>}
    </MobileSheet>
  </>
}

export function MobileDisclosure({ title, count, defer = false, primary = false, children }: { title: string; count?: number; defer?: boolean; primary?: boolean; children: ReactNode }) {
  const mobile = useMobileViewport()
  const [visited, setVisited] = useState(false)
  if (!mobile) return children
  return <details className="vq-compact-disclosure" data-primary={primary || undefined} onToggle={(event) => { if (event.currentTarget.open) setVisited(true) }}>
    <summary>
      <span>{title}</span>
      {count !== undefined && <span className="vq-muted ml-auto font-normal">{count}</span>}
      <ChevronRight size={16} aria-hidden="true" />
    </summary>
    <div className="min-w-0 px-2 pb-3">{!defer || visited ? children : null}</div>
  </details>
}

export function MobileListTabs({ entries }: {
  entries: Array<{ label: string; current: boolean; href?: string; select?: () => void }>
}) {
  return <nav className="vq-mobile-list-tabs md:hidden" aria-label="Listas de trabalho">
    {entries.map(({ label, current, href, select }) => href
      ? <Link key={label} href={href} aria-current={current ? "page" : undefined}>{label}</Link>
      : <button key={label} type="button" aria-current={current ? "page" : undefined} onClick={select}>{label}</button>)}
  </nav>
}

"use client"

import { usePathname } from "next/navigation"
import { useEffect, useRef, type ReactNode } from "react"
import { createMobileHeaderScroll } from "@/lib/mobile-header-scroll"

function pageScrollY() {
  const scroller = document.scrollingElement
  const max = scroller ? Math.max(0, scroller.scrollHeight - scroller.clientHeight) : Infinity
  return Math.max(0, Math.min(window.scrollY, max))
}

export default function MobileHeader({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const ref = useRef<HTMLElement>(null)

  useEffect(() => {
    const header = ref.current
    if (!header) return

    const root = document.documentElement
    const media = window.matchMedia("(max-width: 767px)")
    const tracker = createMobileHeaderScroll(pageScrollY())
    let frame: number | null = null
    let listening = false

    const clear = () => {
      tracker.reset(pageScrollY())
      delete root.dataset.vqMobileHeader
    }

    const onScroll = () => {
      if (frame !== null) return
      frame = window.requestAnimationFrame(() => {
        frame = null
        const y = pageScrollY()
        if (header.querySelector(':focus-visible, .vq-mobile-workspace-trigger[aria-expanded="true"]')) {
          clear()
          return
        }
        const paused = Boolean(document.querySelector("dialog[open], [role='dialog'][aria-modal='true']"))
        const hidden = tracker.update(y, header.offsetHeight, paused)
        if (hidden) {
          if (root.dataset.vqMobileHeader !== "hidden") root.dataset.vqMobileHeader = "hidden"
        } else if (root.dataset.vqMobileHeader) {
          delete root.dataset.vqMobileHeader
        }
      })
    }

    const stop = () => {
      if (listening) {
        window.removeEventListener("scroll", onScroll)
        header.removeEventListener("focusin", clear)
        listening = false
      }
      if (frame !== null) {
        window.cancelAnimationFrame(frame)
        frame = null
      }
      clear()
    }

    const syncViewport = () => {
      if (!media.matches) {
        stop()
        return
      }
      clear()
      if (!listening) {
        window.addEventListener("scroll", onScroll, { passive: true })
        // The hidden header isn't clickable, but tabbing to it reveals it immediately.
        header.addEventListener("focusin", clear)
        listening = true
      }
    }

    syncViewport()
    media.addEventListener("change", syncViewport)
    return () => {
      media.removeEventListener("change", syncViewport)
      stop()
    }
  }, [pathname])

  return <header ref={ref} className="vq-mobile-header md:hidden">{children}</header>
}

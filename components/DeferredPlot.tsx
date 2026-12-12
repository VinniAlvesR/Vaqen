"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"

export default function DeferredPlot({ height, children }: { height: number; children: ReactNode }) {
  const element = useRef<HTMLDivElement>(null)
  const [nearby, setNearby] = useState(false)
  useEffect(() => {
    if (nearby || !element.current) return
    const show = () => setNearby(true)
    if (typeof IntersectionObserver === "undefined") {
      const timer = window.setTimeout(show, 0)
      return () => window.clearTimeout(timer)
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { observer.disconnect(); show() }
    }, { rootMargin: "160px" })
    observer.observe(element.current)
    return () => observer.disconnect()
  }, [nearby])
  return <div ref={element} className="min-w-0" style={{ height }}>{nearby ? children : null}</div>
}

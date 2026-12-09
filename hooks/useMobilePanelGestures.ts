"use client"

import { useEffect, type RefObject } from "react"
import { bindMobilePanelGestures } from "@/lib/mobile-panel-gestures"

export function useMobilePanelGestures(ref: RefObject<HTMLDialogElement | null>, enabled: boolean, dismiss: () => void) {
  useEffect(() => {
    const dialog = ref.current
    if (enabled && dialog) return bindMobilePanelGestures(dialog, dismiss)
  }, [ref, enabled, dismiss])
}

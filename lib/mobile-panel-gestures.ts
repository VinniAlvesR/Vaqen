import { isMobilePanelSwipe } from "@/lib/mobile-panel-history"

export function bindMobilePanelGestures(dialog: HTMLDialogElement, dismiss: () => void) {
  let start: { id: number; x: number; y: number; backdrop: boolean } | null = null

  function outside(event: PointerEvent) {
    const box = dialog.getBoundingClientRect()
    return event.clientX < box.left || event.clientX >= box.right || event.clientY < box.top || event.clientY >= box.bottom
  }

  function reset() {
    const id = start?.id
    start = null
    dialog.style.removeProperty("--vq-panel-drag")
    delete dialog.dataset.vqPanelDragging
    if (id !== undefined && dialog.hasPointerCapture(id)) dialog.releasePointerCapture(id)
  }

  function down(event: PointerEvent) {
    if (!event.isPrimary) { reset(); return }
    if (event.button !== 0 || !(event.target instanceof Element)) return
    const backdrop = event.target === dialog && outside(event)
    const handle = event.pointerType === "touch" && event.target.closest("[data-vq-panel-drag]") &&
      !event.target.closest("a, button, input, select, textarea, label, [role='button']")
    if (!backdrop && !handle) return
    start = { id: event.pointerId, x: event.clientX, y: event.clientY, backdrop }
    if (!backdrop) dialog.setPointerCapture(event.pointerId)
  }

  function move(event: PointerEvent) {
    if (!start || start.id !== event.pointerId || start.backdrop) return
    const dy = event.clientY - start.y
    const dx = event.clientX - start.x
    dialog.style.setProperty("--vq-panel-drag", `${dy > Math.abs(dx) && dy > 0 ? dy : 0}px`)
    dialog.dataset.vqPanelDragging = "true"
  }

  function up(event: PointerEvent) {
    if (!start || start.id !== event.pointerId) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    const shouldClose = start.backdrop
      ? event.target === dialog && outside(event) && Math.hypot(dx, dy) < 10
      : isMobilePanelSwipe(dx, dy)
    reset()
    if (shouldClose) dismiss()
  }

  dialog.addEventListener("pointerdown", down)
  dialog.addEventListener("pointermove", move)
  dialog.addEventListener("pointerup", up)
  dialog.addEventListener("pointercancel", reset)
  dialog.addEventListener("lostpointercapture", reset)
  return () => {
    reset()
    dialog.removeEventListener("pointerdown", down)
    dialog.removeEventListener("pointermove", move)
    dialog.removeEventListener("pointerup", up)
    dialog.removeEventListener("pointercancel", reset)
    dialog.removeEventListener("lostpointercapture", reset)
  }
}

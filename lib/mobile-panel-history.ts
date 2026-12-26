type Marker = { owner: string; depth: number }
type CloseOptions = { after?: () => void; returnFocus?: boolean }

const stateKey = "vaqenMobilePanel"
let active: { close(options?: CloseOptions): void } | null = null
let trigger: HTMLElement | null = null
let sequence = 0

export function rememberMobilePanelTrigger(element: HTMLElement | null) {
  trigger = element
}

export function afterMobilePanelClose(action: () => void, returnFocus = false) {
  if (active) active.close({ after: action, returnFocus })
  else action()
}

export function dismissMobilePanel(fallback: () => void) {
  if (active) active.close()
  else fallback()
}

export function beginMobilePanel(onDepth: (depth: number, navigated?: boolean) => void, hasProtectedChild?: () => boolean) {
  const opener = trigger?.isConnected ? trigger : document.activeElement instanceof HTMLElement ? document.activeElement : null
  trigger = null
  const owner = `${Date.now()}:${++sequence}`
  const url = window.location.href
  let depth = 0
  let pending: CloseOptions | null = null
  let finished = false

  function marker(state: unknown): Marker | null {
    if (typeof state !== "object" || state === null) return null
    const value = (state as Record<string, unknown>)[stateKey] as Marker | undefined
    return value?.owner === owner ? value : null
  }

  function finish(options?: CloseOptions, navigated = false) {
    if (finished) return
    finished = true
    window.removeEventListener("popstate", onPop)
    if (active === control) active = null
    onDepth(0, navigated)
    options?.after?.()
    if ((options?.returnFocus ?? !options?.after) && opener) {
      window.requestAnimationFrame(() => {
        if (!active && window.location.href === url && opener.isConnected) opener.focus({ preventScroll: true })
      })
    }
  }

  function onPop(event: PopStateEvent) {
    if (window.location.href !== url) {
      finish({ returnFocus: false }, true)
      return
    }
    const entry = marker(event.state)
    if (!entry) {
      if (!pending && hasProtectedChild?.()) {
        depth = 0
        if (push()) return
      }
      finish(pending ?? undefined)
      return
    }
    depth = entry.depth
    if (!pending) onDepth(depth)
  }

  function push() {
    if (finished || pending || window.location.href !== url) return false
    const next = depth + 1
    try {
      // Keep the router's history state and the exact current URL.
      window.history.pushState({ ...window.history.state, [stateKey]: { owner, depth: next } }, "")
      depth = next
      return true
    } catch {
      return false
    }
  }

  function close(options: CloseOptions = {}) {
    if (finished || pending) return
    const entry = window.location.href === url ? marker(window.history.state) : null
    if (!entry) {
      const navigated = window.location.href !== url
      finish(navigated ? { returnFocus: false } : options, navigated)
      return
    }
    pending = options
    window.history.go(-entry.depth)
  }

  const control = {
    push,
    back() {
      if (finished || pending) return
      if (depth < 2 || !marker(window.history.state) || window.location.href !== url) close()
      else window.history.back()
    },
    close,
  }
  active = control
  window.addEventListener("popstate", onPop)
  push()
  return control
}

export function isMobilePanelSwipe(dx: number, dy: number) {
  return dy >= 72 && dy >= Math.abs(dx) * 1.4
}

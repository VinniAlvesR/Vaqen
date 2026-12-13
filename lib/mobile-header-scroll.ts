const nearTop = 8
const hideDistance = 24
const revealDistance = 16

export function createMobileHeaderScroll(initialY: number) {
  let lastY = initialY
  let travel = 0
  let hidden = false

  function reset(y: number) {
    lastY = y
    travel = 0
    hidden = false
  }

  return {
    reset,
    update(y: number, headerHeight: number, paused = false) {
      const previousY = lastY
      lastY = y

      if (y <= nearTop) {
        reset(y)
        return hidden
      }
      if (paused) {
        travel = 0
        return hidden
      }
      if (y === previousY) return hidden

      // Only count a descent after the page has moved past the initial header.
      const movement = hidden ? Math.min(0, y - previousY) : Math.max(0, y - Math.max(previousY, headerHeight))
      travel = movement === 0 ? 0 : travel + movement
      if (hidden ? travel <= -revealDistance : travel >= hideDistance) {
        hidden = !hidden
        travel = 0
      }
      return hidden
    },
  }
}

export function createReadLane() {
  let current: AbortController | undefined
  let active = true

  function cancel() {
    current?.abort()
    current = undefined
  }

  return {
    cancel,
    activate() { active = true },
    dispose() { active = false; cancel() },
    start() {
      if (!active) return AbortSignal.abort()
      cancel()
      current = new AbortController()
      return current.signal
    },
  }
}

// Share only pending reads, and only among callers using the same identity/scope.
export function createInFlightReads<T>() {
  const pending = new Map<string, { controller: AbortController; promise: Promise<T>; readers: number }>()
  return function read(key: string, load: (signal: AbortSignal) => Promise<T>, signal: AbortSignal) {
    if (signal.aborted) return Promise.reject(signal.reason)
    let entry = pending.get(key)
    if (!entry) {
      const controller = new AbortController()
      const promise = Promise.resolve().then(() => { controller.signal.throwIfAborted(); return load(controller.signal) })
      entry = { controller, promise, readers: 0 }
      pending.set(key, entry)
      const created = entry
      const clear = () => { if (pending.get(key) === created) pending.delete(key) }
      void promise.then(clear, clear)
    }
    const shared = entry
    shared.readers++
    return new Promise<T>((resolve, reject) => {
      const release = () => {
        signal.removeEventListener("abort", abort)
        shared.readers--
      }
      const abort = () => {
        release()
        if (shared.readers === 0 && pending.get(key) === shared) {
          pending.delete(key)
          shared.controller.abort()
        }
        reject(signal.reason)
      }
      signal.addEventListener("abort", abort, { once: true })
      shared.promise.then(
        (value) => { if (!signal.aborted) { release(); resolve(value) } },
        (error) => { if (!signal.aborted) { release(); reject(error) } },
      )
    })
  }
}

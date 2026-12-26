"use client"

import { createContext, ReactNode, useContext, useRef, useState } from "react"

type ConfirmOptions = {
  title: string
  description?: string
  confirmLabel?: string
  cancelLabel?: string
  variant?: "danger" | "primary"
  confirmationText?: string
}

type ConfirmContextValue = (options: ConfirmOptions) => Promise<boolean>

const ConfirmContext = createContext<ConfirmContextValue | null>(null)

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<ConfirmOptions | null>(null)
  const [confirmation, setConfirmation] = useState("")
  const resolverRef = useRef<((value: boolean) => void) | null>(null)

  function confirm(nextOptions: ConfirmOptions) {
    setConfirmation("")
    setOptions(nextOptions)
    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve
    })
  }

  function close(result: boolean) {
    resolverRef.current?.(result)
    resolverRef.current = null
    setOptions(null)
    setConfirmation("")
  }

  const isDanger = options?.variant === "danger"

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {options ? (
        <div className="vq-mobile-confirm fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/55 px-4 py-6 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-label={options.title}>
          <div className="vq-surface w-full max-w-md p-6 shadow-[var(--shadow-md)]">
            <div className={`mb-4 flex h-10 w-10 items-center justify-center rounded-xl ${isDanger ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300" : "bg-[var(--brand-soft)] text-[var(--brand)]"}`}>
              {isDanger ? (
                <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 9v4" />
                  <path d="M12 17h.01" />
                  <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
                </svg>
              ) : (
                <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 12l2 2 4-4" />
                  <circle cx="12" cy="12" r="10" />
                </svg>
              )}
            </div>
            <h2 className="text-lg font-semibold tracking-tight text-[var(--foreground)]">{options.title}</h2>
            {options.description ? <p className="vq-muted mt-2 text-sm leading-6">{options.description}</p> : null}
            {options.confirmationText ? (
              <label className="mt-4 block text-sm font-medium text-[var(--foreground)]">
                Digite <strong>{options.confirmationText}</strong> para confirmar
                <input
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                  autoComplete="off"
                  className="mt-2 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2.5 outline-none focus:border-[var(--brand)]"
                />
              </label>
            ) : null}
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => close(false)}
                className="vq-btn-secondary"
              >
                {options.cancelLabel ?? "Cancelar"}
              </button>
              <button
                type="button"
                onClick={() => close(true)}
                disabled={Boolean(options.confirmationText) && confirmation !== options.confirmationText}
                className={isDanger ? "vq-btn-danger" : "vq-btn-primary"}
              >
                {options.confirmLabel ?? "Confirmar"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </ConfirmContext.Provider>
  )
}

export function useConfirm() {
  const context = useContext(ConfirmContext)
  if (!context) throw new Error("useConfirm deve ser usado dentro de ConfirmProvider")
  return context
}

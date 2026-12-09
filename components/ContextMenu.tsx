"use client"

import { ReactNode } from "react"

export default function ContextMenu({ children }: { children: ReactNode }) {
  return (
    <details className="group relative">
      <summary
        className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] shadow-[var(--shadow-sm)] transition hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)] hover:text-[var(--foreground)]"
        aria-label="Abrir menu de ações"
      >
        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="12" cy="5" r="1.75" />
          <circle cx="12" cy="12" r="1.75" />
          <circle cx="12" cy="19" r="1.75" />
        </svg>
      </summary>
      <div className="absolute right-0 z-20 mt-2 flex min-w-48 flex-col gap-1 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-raised)] p-1.5 shadow-[var(--shadow-md)] [&>button]:rounded-lg [&>button]:px-3 [&>button]:py-2 [&>button]:text-left [&>button]:text-sm [&>button]:font-medium [&>button]:text-[var(--muted-strong)] [&>button:hover]:bg-[var(--surface-subtle)] [&>button:hover]:text-[var(--foreground)]">
        {children}
      </div>
    </details>
  )
}

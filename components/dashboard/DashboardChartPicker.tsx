"use client"

import { ChevronRight } from "lucide-react"
import { useId, useState, useSyncExternalStore, type ReactNode } from "react"
import { useMobileViewport } from "@/components/MobileSheet"

const choices = [
  ["deliveries", "Entregas"],
  ["deadlines", "Prazos"],
  ["finance", "Financeiro"],
] as const

export default function DashboardChartPicker({ deliveries, deadlines, finance, mobileFinance }: {
  deliveries: ReactNode
  deadlines: ReactNode
  finance: ReactNode
  mobileFinance?: ReactNode
}) {
  const mobile = useMobileViewport()
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState<(typeof choices)[number][0]>("deliveries")
  const bodyId = useId()
  const viewportReady = useSyncExternalStore(subscribeToHydration, () => true, () => false)
  if (!viewportReady) return null

  if (!mobile) return (
    <section className="mt-6 grid gap-6 xl:grid-cols-2">
      {deliveries}
      {deadlines}
      <div className="xl:col-span-2">{finance}</div>
    </section>
  )

  return <section className="vq-mobile-chart-picker" aria-label="Gráficos do mês">
    <button type="button" className="vq-mobile-chart-toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}>
      Gráficos do mês
      <ChevronRight size={16} className={open ? "rotate-90" : undefined} aria-hidden="true" />
    </button>
    <div id={bodyId} hidden={!open}>
      {open && <>
        <div className="vq-mobile-chart-choices" role="group" aria-label="Selecionar gráfico">
          {choices.map(([id, label]) => <button type="button" key={id} aria-pressed={selected === id} onClick={() => setSelected(id)}>{label}</button>)}
        </div>
        <div role="region" className="min-w-0" aria-label={choices.find(([id]) => id === selected)?.[1]}>
          {selected === "deliveries" ? deliveries : selected === "deadlines" ? deadlines : mobileFinance ?? finance}
        </div>
      </>}
    </div>
  </section>
}

function subscribeToHydration() { return () => {} }

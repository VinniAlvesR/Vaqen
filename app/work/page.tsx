"use client"

import { Suspense } from "react"
import WorkCenter from "@/components/work/WorkCenter"

export default function WorkPage() {
  return <Suspense fallback={<p className="vq-page" role="status">Carregando trabalho…</p>}><WorkCenter /></Suspense>
}

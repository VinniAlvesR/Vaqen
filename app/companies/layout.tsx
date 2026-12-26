import Link from "next/link"
import { CompanyActionsLayout } from "@/components/CompanyActions"
import { companiesEnabled } from "@/lib/companies-mode"

export default function CompaniesLayout({ children }: { children: React.ReactNode }) {
  if (companiesEnabled()) return <CompanyActionsLayout>{children}</CompanyActionsLayout>
  return <section id="pausa" className="vq-page mx-auto max-w-xl py-12">
    <div className="vq-surface space-y-4 p-5 sm:p-8">
      <h1 className="text-xl font-semibold">Estamos aprimorando esta experiência.</h1>
      <p className="text-sm leading-6 text-[var(--muted)]">A área Empresas está temporariamente indisponível. Seu espaço pessoal continua funcionando normalmente.</p>
      <Link href="/today" className="vq-btn-primary">Ir para meu espaço pessoal</Link>
    </div>
  </section>
}

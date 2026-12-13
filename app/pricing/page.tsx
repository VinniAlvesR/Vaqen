import { ArrowRight, Check } from "lucide-react"
import type { ReactNode } from "react"
import PublicPageHeader from "@/components/public/PublicPageHeader"
import PublicTrackedLink from "@/components/public/PublicTrackedLink"
import { PUBLIC_FREE_FEATURES, PUBLIC_PRODUCT, PUBLIC_PRO_FEATURES } from "@/lib/public-product"
import { isCompaniesLab } from "@/lib/companies-mode"

const stripePaymentLinkUrl = process.env.NEXT_PUBLIC_STRIPE_PAYMENT_LINK_URL || "https://buy.stripe.com/bJe8wR9gTcWaclj2i90Ny03"


export default function PricingPage() {
  return (
    <main className="mx-auto min-h-screen max-w-5xl px-4 py-14 sm:px-6 sm:py-20">
      <PublicPageHeader eyebrow="Planos Vaqen" title="Comece grátis. Cresça no seu ritmo." description="Use modelos, traga sua planilha ou comece com uma tarefa. Conheça o Pro quando precisar de menos trabalho manual e mais controle." />
      <div className="mt-8 grid gap-5 md:grid-cols-2" role="group" aria-label="Comparação de planos">
        <Plan title="Gratuito" price="R$ 0" priceNote="Sem cartão para criar sua conta" description="Para colocar seu trabalho em ordem sem cadastrar tudo do zero." items={PUBLIC_FREE_FEATURES}>
          <PublicTrackedLink href="/auth/signup" event="public_signup_click" location="pricing_page" className="public-btn-primary min-h-12 w-full">
            Criar conta grátis <ArrowRight size={17} aria-hidden="true" />
          </PublicTrackedLink>
        </Plan>
        <Plan title="Pro" price={PUBLIC_PRODUCT.pro.priceLabel} priceNote="Por mês após o período gratuito" description="Tudo do Gratuito, com ferramentas para acompanhar entregas e recebimentos." items={PUBLIC_PRO_FEATURES} featured>
          {isCompaniesLab() ? <p>Ambiente local · Pagamentos desativados</p> :
            <a href={stripePaymentLinkUrl} className="public-btn-secondary min-h-12 w-full">Testar {PUBLIC_PRODUCT.pro.trialDays} dias grátis</a>}
        </Plan>
      </div>

      <section aria-labelledby="plan-details" className="mt-8 rounded-2xl border border-[var(--public-border)] bg-[var(--public-surface)] p-5 sm:p-7">
        <h2 id="plan-details" className="scroll-mt-24 text-xl font-semibold text-[var(--public-text)]">Detalhes do plano</h2>
        <p className="mt-2 text-sm leading-6 text-[var(--public-text-muted)]">No Gratuito, crie e restaure clientes, projetos e tarefas no espaço pessoal sem teto de registros ou cota de criação do plano. Limites técnicos por arquivo, lote e requisição continuam valendo.</p>
        <p className="mt-2 text-sm leading-6 text-[var(--public-text-muted)]">Com o Pro, compare meses, acompanhe o fluxo de caixa dos próximos 90 dias e prepare relatórios para seus clientes.</p>
      </section>

      <p className="mx-auto mt-8 max-w-3xl text-center text-sm leading-6 text-[var(--public-text-subtle)]">Os pagamentos são processados pela Stripe. O Vaqen não armazena dados completos de cartão e usa dados de cobrança somente para liberar e gerenciar a assinatura.</p>
    </main>
  )
}

function Plan({ title, price, priceNote, description, items, featured = false, children }: {
  title: string; price: string; priceNote: string; description: string; items: readonly string[]; featured?: boolean; children: ReactNode
}) {
  return (
    <section aria-label={title} className={`vq-pricing-compact vq-mobile-compact-card flex min-w-0 flex-col rounded-3xl border bg-[var(--public-surface)] p-6 sm:p-8 ${featured ? "border-[var(--public-brand-detail)]" : "border-[var(--public-border)]"}`}>
      <p className="public-eyebrow">Plano</p>
      <h2 className="mt-2 text-2xl font-semibold text-[var(--public-text)]">{title}</h2>
      <p className="mt-3 text-sm leading-6 text-[var(--public-text-muted)]">{description}</p>
      <p className="mt-5 text-4xl font-semibold text-[var(--public-text)]">{price}</p>
      <p className="mt-1 text-sm text-[var(--public-text-subtle)]">{priceNote}</p>
      <ul className="mb-7 mt-6 flex-1 space-y-3 text-sm leading-6 text-[var(--public-text-muted)]">
        {items.map((item) => <li key={item} className="flex gap-3"><Check size={17} className="mt-1 shrink-0 text-[var(--public-brand-detail)]" aria-hidden="true" /><span>{item}</span></li>)}
      </ul>
      {children}
    </section>
  )
}

import Link from "next/link"
import { ChevronRight } from "lucide-react"
import PublicPageHeader from "@/components/public/PublicPageHeader"

const topics = [
  { title: "Primeiros passos", text: "Crie clientes, conecte projetos e acompanhe suas tarefas pela Tela Hoje." },
  { title: "Conta e segurança", text: "Gerencie perfil, senha, sessões, exportação e exclusão de dados em Configurações." },
  { title: "Planos e cobrança", text: "Consulte limites do plano, assinatura e acesso ao portal de cobrança." },
  { title: "Suporte", text: "Fale com o suporte pelo email vaqen.suporte@gmail.com." },
]

export default function HelpContent({ internal = false }: { internal?: boolean }) {
  return (
    <div className={`vq-support-compact ${internal ? "mx-auto max-w-5xl py-8" : "mx-auto min-h-screen max-w-5xl px-4 py-14 sm:px-6 sm:py-20"}`}>
      <PublicPageHeader eyebrow="Ajuda" title="Central de ajuda" description="Orientações diretas para organizar seu trabalho e aproveitar o Vaqen." />
      <section className="vq-help-compact mt-12 rounded-3xl border border-[var(--public-border)] bg-[var(--public-surface)] p-6 shadow-[0_24px_80px_rgba(0,0,0,0.28)] sm:p-8">

        <div className="mt-8 hidden gap-4 md:grid md:grid-cols-2">
          {topics.map((topic) => <HelpCard key={topic.title} {...topic} />)}
        </div>
        <div className="md:hidden">
          {topics.map(({ title, text }) => <details key={title} className="vq-compact-disclosure vq-help-topic">
            <summary><span>{title}</span><ChevronRight size={16} aria-hidden="true" /></summary>
            <p className="pb-3 text-sm leading-6 text-[var(--public-text-muted)]">{text}</p>
          </details>)}
        </div>

        {!internal && <div className="vq-help-cta mt-8 flex flex-col gap-3 sm:flex-row">
          <Link href="/auth/login" className="public-btn-primary">Entrar no Vaqen</Link>
        </div>}
      </section>
    </div>
  )
}

function HelpCard({ title, text }: { title: string; text: string }) {
  return (
    <article className="rounded-2xl border border-[var(--public-border)] bg-[var(--public-surface-muted)] p-5">
      <h2 className="font-semibold text-[var(--public-text)]">{title}</h2>
      <p className="mt-2 text-sm leading-6 text-[var(--public-text-muted)]">{text}</p>
    </article>
  )
}

import Link from "next/link"
import VaqenLogo from "@/components/VaqenLogo"
import PublicPageHeader from "@/components/public/PublicPageHeader"

export default function AboutContent({ internal = false }: { internal?: boolean }) {
  return (
    <div className={`vq-support-compact ${internal ? "mx-auto max-w-5xl py-8" : "mx-auto min-h-screen max-w-5xl px-4 py-14 sm:px-6 sm:py-20"}`}>
      <PublicPageHeader eyebrow="Sobre" title="Um lugar claro para organizar o trabalho." description="O Vaqen conecta clientes, projetos e tarefas para ajudar profissionais a decidir o próximo passo." />
      <section className="vq-about-compact mt-12 rounded-3xl border border-[var(--public-border)] bg-[var(--public-surface)] p-6 shadow-[0_24px_80px_rgba(0,0,0,0.28)] sm:p-10">
        <div className="space-y-2">
          <p className="public-eyebrow">Produto</p>
          <h2><VaqenLogo variant={internal ? "auto" : "white"} width={133} /></h2>
        </div>

        <p className="mt-6 max-w-3xl text-lg leading-8 text-[var(--public-text-muted)]">
          O Vaqen é uma plataforma de gestão para organizar clientes, projetos e tarefas com foco em clareza, velocidade e execução diária.
        </p>
        <p className="mt-4 max-w-3xl leading-8 text-[var(--public-text-muted)]">
          Desenvolvido pela Next Devz, o Vaqen foi pensado para profissionais, freelancers, empreendedores e pequenas equipes que precisam decidir rapidamente o próximo passo.
        </p>

        {!internal && <Link href="/auth/signup" className="public-btn-primary mt-8">Criar conta grátis</Link>}
      </section>
    </div>
  )
}

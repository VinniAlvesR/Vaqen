import { Check, ShieldCheck } from "lucide-react"

export default function PublicAuthLayout({ eyebrow, title, description, children, benefits, className = "" }: { eyebrow: string; title: string; description: string; children: React.ReactNode; benefits?: string[]; className?: string }) {
  return (
    <main className={`vq-mobile-auth bg-[var(--public-background)] px-4 py-10 sm:px-6 sm:py-14 ${className}`}>
      <div className="mx-auto grid min-h-[calc(100svh-12rem)] max-w-6xl items-center gap-10 lg:grid-cols-[0.9fr_1.1fr]">
        <section className="hidden lg:block">
          <p className="public-eyebrow">{eyebrow}</p>
          <h2 className="mt-5 max-w-xl text-5xl font-semibold tracking-[-0.04em] text-[var(--public-text)]">{title}</h2>
          <p className="mt-5 max-w-xl text-lg leading-8 text-[var(--public-text-muted)]">{description}</p>
          <div className="mt-8 space-y-3">{(benefits ?? ["Seus dados separados por conta", "Controle sobre seus registros", "Comece sem informar cartão"]).map((item) => <div key={item} className="flex items-center gap-3 text-sm font-medium text-[var(--public-text-muted)]"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--public-brand-soft)] text-[var(--public-brand-detail)]">{item.includes("dados") ? <ShieldCheck size={15} /> : <Check size={15} />}</span>{item}</div>)}</div>
        </section>
        <section className="mx-auto w-full max-w-lg rounded-3xl border border-[var(--public-border)] bg-[var(--public-surface)] p-6 shadow-[0_24px_80px_rgba(0,0,0,0.28)] sm:p-9">{children}</section>
      </div>
    </main>
  )
}

import Link from "next/link"

function slugify(value: string) { return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") }

export default function PublicLegalDocument({ title, version, text, documentCode, internal = false }: { title: string; version: string; text: string; documentCode: string; internal?: boolean }) {
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean)
  const chapters = lines.filter((line) => /^Capítulo \d+/.test(line)).map((line) => ({ label: line, id: slugify(line) }))
  return <div className="vq-legal-compact mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
    <details className="vq-mobile-legal-index mb-5 rounded-xl border border-[var(--public-border)] bg-[var(--public-surface)] px-3 text-[var(--public-text)] md:hidden">
      <summary className="cursor-pointer text-sm font-semibold">Índice do documento</summary>
      <nav aria-label="Capítulos" className="space-y-1 pb-3">
        {chapters.map((chapter) => <a key={chapter.id} href={`#${chapter.id}`} className="flex min-h-11 items-center rounded-md px-2 text-sm">{chapter.label}</a>)}
      </nav>
    </details>
    <div className="grid gap-10 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="hidden lg:block"><div className="sticky top-24"><p className="public-eyebrow">Neste documento</p><nav className="mt-4 space-y-1 text-sm text-[var(--public-text-muted)]">{chapters.map((chapter) => <a key={chapter.id} href={`#${chapter.id}`} className="block rounded-lg px-3 py-2 transition hover:bg-[var(--public-surface)] hover:text-[var(--public-text)]">{chapter.label}</a>)}</nav></div></aside>
      <article className="vq-mobile-compact-card rounded-3xl border border-[var(--public-border)] bg-[var(--public-surface)] p-6 shadow-[0_20px_60px_rgba(0,0,0,0.2)] sm:p-10 lg:p-12">
        {!internal && <Link href="/" className="public-btn-secondary">Voltar para a Home</Link>}
        <header className="mt-8 border-b border-[var(--public-border)] pb-8"><p className="public-eyebrow">{documentCode}</p><h1 className="mt-3 text-3xl font-semibold tracking-tight text-[var(--public-text)] sm:text-4xl">{title}</h1><p className="mt-3 text-sm text-[var(--public-text-muted)]">Versão {version}</p></header>
        <div className="mt-8">{lines.map((line, index) => { const chapter = /^Capítulo \d+/.test(line); const section = /^\d+\.\s/.test(line); const clause = /^\d+\.\d+\./.test(line); const list = /^[a-z]\)/.test(line); return chapter ? <p id={slugify(line)} key={index} className="mt-12 scroll-mt-24 text-xs font-bold uppercase tracking-[0.18em] text-[var(--public-brand-detail)]">{line}</p> : section ? <h2 key={index} className="mt-6 text-2xl font-semibold text-[var(--public-text)]">{line}</h2> : <p key={index} className={`${list ? "ml-4" : ""} ${clause ? "mt-4" : "mt-3"} leading-8 text-[var(--public-text-muted)]`}>{line}</p> })}</div>
      </article>
    </div>
  </div>
}

export default function PublicPageHeader({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  return <header className="mx-auto max-w-3xl text-center"><p className="public-eyebrow">{eyebrow}</p><h1 className="mt-4 text-4xl font-semibold tracking-[-0.035em] text-[var(--public-text)] sm:text-5xl">{title}</h1><p className="mx-auto mt-4 max-w-2xl text-lg leading-8 text-[var(--public-text-muted)]">{description}</p></header>
}

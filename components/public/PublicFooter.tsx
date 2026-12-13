import Image from "next/image"
import Link from "next/link"

export default function PublicFooter() {
  return (
    <footer className="border-t border-[var(--public-border)] bg-[var(--public-surface)]">
      <div className="mx-auto flex max-w-7xl flex-col gap-7 px-4 py-9 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
        <Link href="/" className="flex items-center gap-2.5 font-semibold text-[var(--public-text)]"><Image src="/vaqen-brand.png" alt="" width={30} height={30} className="rounded-lg" /><span>Vaqen</span></Link>
        <nav className="flex flex-wrap gap-x-5 gap-y-3 text-sm text-[var(--public-text-muted)]" aria-label="Links do rodapé">
          <Link className="hover:text-[var(--public-text)]" href="/pricing">Planos</Link><Link className="hover:text-[var(--public-text)]" href="/help">Ajuda</Link><Link className="hover:text-[var(--public-text)]" href="/about">Sobre</Link><Link className="hover:text-[var(--public-text)]" href="/terms">Termos de Uso</Link><Link className="hover:text-[var(--public-text)]" href="/privacy">Privacidade</Link><Link className="hover:text-[var(--public-text)]" href="/auth/login">Login</Link>
        </nav>
      </div>
    </footer>
  )
}

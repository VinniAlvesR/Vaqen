import PublicFooter from "./PublicFooter"
import PublicHeader from "./PublicHeader"

export default function PublicShell({ children, hideFooter = false, mobileEntry = false }: { children: React.ReactNode; hideFooter?: boolean; mobileEntry?: boolean }) {
  return (
    <div className="vq-compact-public vaqen-public-dark min-h-screen bg-[var(--public-background)] text-[var(--public-text)]" data-vq-mobile-entry={mobileEntry || undefined}>
      <PublicHeader />
      <div className="public-dark-surface">{children}</div>
      {hideFooter ? null : <PublicFooter />}
    </div>
  )
}

import { headers } from "next/headers"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { isSupportTopic, supportHref, supportReturnHref } from "@/lib/support-navigation"
import HelpContent from "./HelpContent"
import AboutContent from "./AboutContent"
import TermsContent from "./TermsContent"
import PrivacyContent from "./PrivacyContent"

const content = { help: HelpContent, about: AboutContent, terms: TermsContent, privacy: PrivacyContent }

export async function renderSupportPage(topic: string, from?: string, slug?: string) {
  if (!isSupportTopic(topic)) notFound()
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) redirect(`/auth/login?${new URLSearchParams({ callbackURL: supportHref(topic, slug) })}`)

  if (slug) {
    const member = await prisma.organizationMember.findFirst({
      where: { userId: session.user.id, organization: { slug } },
      select: { organizationId: true },
    })
    if (!member) notFound()
  }

  const Content = content[topic]
  return (
    <div className="vq-page [--public-text:var(--foreground)] [--public-text-muted:var(--muted-strong)] [--public-surface:var(--surface)] [--public-border:var(--border)] [--public-brand-detail:var(--foreground)]">
      <Link href={supportReturnHref(from, slug)} className="vq-btn-secondary">Voltar</Link>
      <Content internal />
    </div>
  )
}

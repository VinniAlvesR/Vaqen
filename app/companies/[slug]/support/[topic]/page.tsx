import { renderSupportPage } from "@/components/support/SupportPage"
import { companiesEnabled } from "@/lib/companies-mode"

export default async function Page({ params, searchParams }: {
  params: Promise<{ slug: string; topic: string }>
  searchParams: Promise<{ from?: string | string[] }>
}) {
  if (!companiesEnabled()) return null
  const [{ slug, topic }, { from }] = await Promise.all([params, searchParams])
  return renderSupportPage(topic, typeof from === "string" ? from : undefined, slug)
}

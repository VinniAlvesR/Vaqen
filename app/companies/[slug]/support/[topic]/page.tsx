import { renderSupportPage } from "@/components/support/SupportPage"

export default async function Page({ params, searchParams }: {
  params: Promise<{ slug: string; topic: string }>
  searchParams: Promise<{ from?: string | string[] }>
}) {
  const [{ slug, topic }, { from }] = await Promise.all([params, searchParams])
  return renderSupportPage(topic, typeof from === "string" ? from : undefined, slug)
}

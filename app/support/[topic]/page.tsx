import { renderSupportPage } from "@/components/support/SupportPage"

export default async function Page({ params, searchParams }: {
  params: Promise<{ topic: string }>
  searchParams: Promise<{ from?: string | string[] }>
}) {
  const [{ topic }, { from }] = await Promise.all([params, searchParams])
  return renderSupportPage(topic, typeof from === "string" ? from : undefined)
}

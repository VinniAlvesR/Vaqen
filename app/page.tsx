import type { Metadata } from "next"
import HomeLanding from "@/components/home/HomeLanding"
import { MobileHomeEntry } from "@/components/public/MobileWelcome"

const title = "Vaqen"
const description = "Use modelos prontos ou importe uma planilha CSV para organizar clientes, projetos e tarefas. Crie sua conta grátis, sem cartão, e planeje a próxima entrega."

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "https://vaqen.work" },
  openGraph: {
    type: "website",
    locale: "pt_BR",
    url: "https://vaqen.work",
    siteName: "Vaqen",
    images: [{ url: "https://vaqen.work/vaqen-social.png", width: 1200, height: 630, alt: "Logo do Vaqen" }],
    title,
    description,
  },
}

export default function Home() {
  return <>
    <div className="vq-public-entry-desktop"><HomeLanding /></div>
    <MobileHomeEntry />
  </>
}

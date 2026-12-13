import type { MetadataRoute } from "next"

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Vaqen",
    short_name: "Vaqen",
    lang: "pt-BR",
    description: "Organize clientes, projetos e tarefas.",
    scope: "/",
    start_url: "/today",
    display: "standalone",
    background_color: "#0d0d15",
    theme_color: "#5c46ff",
    icons: [
      { src: "/vaqen-app-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/vaqen-app-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  }
}

import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import "./globals.css";
import Navbar from "@/components/Navbar";
import QuickCreate from "@/components/QuickCreateFlow";
import NotificationCenter from "@/components/NotificationCenter";
import AppShell from "@/components/AppShell";
import { ConfirmProvider } from "@/components/ConfirmDialog";
import { Analytics } from "@vercel/analytics/next";
import { MobilePwa } from "@/components/MobilePwa";
import { companiesEnabled } from "@/lib/companies-mode";

export const metadata: Metadata = {
  title: "Vaqen",
  description: "Gerenciamento de clientes, projetos e tarefas com foco no trabalho de hoje.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/vaqen-favicon.png", type: "image/png", sizes: "32x32" }],
    apple: [{ url: "/vaqen-apple-touch.png", type: "image/png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = { viewportFit: "cover" };

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <meta name="theme-color" content="#5c46ff" />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                var theme = localStorage.getItem("vaqen:theme");
                if (theme === "dark") {
                  document.documentElement.classList.add("dark");
                  document.documentElement.style.colorScheme = "dark";
                } else {
                  document.documentElement.classList.remove("dark");
                  document.documentElement.style.colorScheme = "light";
                }
              } catch (_) {}
            `,
          }}
        />
      </head>
      <body className="bg-[var(--background)] text-[var(--foreground)] antialiased">
        <ConfirmProvider>
          <Navbar companiesEnabled={companiesEnabled()} />
          <NotificationCenter />
        <QuickCreate />
        <Suspense fallback={null}>
        </Suspense>
        <AppShell>{children}</AppShell>
          <MobilePwa />
          <Analytics />
        </ConfirmProvider>
      </body>
    </html>
  );
}







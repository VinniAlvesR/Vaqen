"use client"

import Link from "next/link"
import { useId, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { ArrowLeft, Mail } from "lucide-react"
import { track } from "@vercel/analytics"
import { useMobileViewport } from "@/components/MobileSheet"
import VaqenLogo from "@/components/VaqenLogo"
import { loginCallback, usePublicLogin } from "@/hooks/usePublicLogin"

function WelcomeFrame({ expanded, children }: { expanded?: boolean; children: React.ReactNode }) {
  return <main className="vq-mobile-welcome" data-expanded={expanded || undefined}>
    <div className="vq-mobile-welcome-art" aria-hidden="true" />
    <div className="vq-mobile-welcome-foreground">
      <div className="vq-mobile-welcome-content">
        <div className="vq-mobile-welcome-brand">
          <VaqenLogo variant="white" width={152} eager />
        </div>
        {children}
      </div>
    </div>
  </main>
}

export function MobileWelcomeLoading({ expanded }: { expanded?: boolean }) {
  return <WelcomeFrame expanded={expanded}>
    <p className="vq-mobile-welcome-status" role="status">Verificando sessão…</p>
  </WelcomeFrame>
}

export function MobileHomeEntry() {
  const mobile = useMobileViewport()
  return mobile ? <MobileHomeLogin /> : <MobileWelcomeLoading />
}

function MobileHomeLogin() {
  const auth = usePublicLogin("home")
  return <MobileWelcome auth={auth} entry="home" />
}

export function MobileWelcome({ auth, entry }: { auth: ReturnType<typeof usePublicLogin>; entry: "home" | "login" }) {
  const [expanded, setExpanded] = useState(entry === "login")
  const [googleBusy, setGoogleBusy] = useState(false)
  const emailRef = useRef<HTMLInputElement>(null)
  const revealRef = useRef<HTMLButtonElement>(null)
  const formId = useId()
  const location = entry === "home" ? "mobile_home" : "mobile_login"
  const busy = auth.loading || googleBusy

  async function googleLogin() {
    if (busy) return
    track("public_login_click", { location, method: "google" })
    auth.setError(null)
    setGoogleBusy(true)
    try {
      await auth.loginWithGoogle(entry === "login" ? loginCallback() : null)
    } catch {
      auth.setError("Não foi possível entrar com Google. Tente novamente ou continue com e-mail.")
    } finally {
      setGoogleBusy(false)
    }
  }

  if (auth.authLoading || auth.user) return <MobileWelcomeLoading expanded={expanded} />

  return <WelcomeFrame expanded={expanded}>
    <header className="vq-mobile-welcome-heading">
      <h1>{expanded ? "Acesse sua conta" : "Seu trabalho, em ordem."}</h1>
      {!expanded && <p>Organize suas entregas e saiba o que fazer a seguir.</p>}
    </header>
    {auth.error && <p className="vq-mobile-welcome-error" role="alert">{auth.error}</p>}

    <div className="vq-mobile-welcome-actions">
      {auth.googleAuthEnabled && <button type="button" onClick={googleLogin} disabled={busy} className="vq-welcome-button vq-welcome-google">
        <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.86-6.86C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l8 6.21C12.45 13.73 17.75 9.5 24 9.5Z"/>
          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.08-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.74 6C44.42 38.02 46.98 31.82 46.98 24.55Z"/>
          <path fill="#FBBC05" d="M10.56 28.57C10.08 27.13 9.81 25.59 9.81 24s.27-3.13.75-4.57l-8-6.21C.93 16.46 0 20.12 0 24s.93 7.54 2.56 10.78l8-6.21Z"/>
          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.9-5.8l-7.74-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.25 0-11.55-4.23-13.44-9.93l-8 6.21C6.51 42.62 14.62 48 24 48Z"/>
        </svg>
        {googleBusy ? "Abrindo Google…" : "Continuar com Google"}
      </button>}
      {!expanded && <button ref={revealRef} type="button" aria-expanded={false} aria-controls={formId} onClick={() => {
        track("public_login_click", { location, method: "email" })
        flushSync(() => { auth.setError(null); setExpanded(true) })
        emailRef.current?.focus()
      }} disabled={busy} className="vq-welcome-button vq-welcome-email"><Mail size={18} aria-hidden="true" />Entrar com e-mail</button>}
      <div id={formId} hidden={!expanded}>
        {expanded && <form onSubmit={auth.handleLogin} className="vq-mobile-welcome-form">
          <label>Email
            <input ref={emailRef} name="email" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false}
              value={auth.email} onChange={(event) => auth.setEmail(event.target.value)} disabled={busy} required className="public-input" />
          </label>
          <label>Senha
            <input name="password" type="password" autoComplete="current-password" value={auth.password}
              onChange={(event) => auth.setPassword(event.target.value)} disabled={busy} required className="public-input" />
          </label>
          <Link href="/auth/forgot-password" className="vq-mobile-welcome-recover">Esqueci minha senha</Link>
          <button type="submit" disabled={busy} className="vq-welcome-button vq-welcome-submit">{auth.loading ? "Entrando…" : "Entrar"}</button>
          {entry === "home" && <button type="button" className="vq-mobile-welcome-back" disabled={busy} onClick={() => {
            flushSync(() => { auth.setPassword(""); auth.setError(null); setExpanded(false) })
            revealRef.current?.focus({ preventScroll: true })
          }}><ArrowLeft size={16} aria-hidden="true" />Voltar às opções</button>}
        </form>}
      </div>
    </div>

    <Link href="/auth/signup" onClick={() => track("public_signup_click", { location })} className="vq-mobile-welcome-signup">Criar conta grátis</Link>
    <nav className="vq-mobile-welcome-legal" aria-label="Informações legais">
      <Link href="/privacy">Privacidade</Link>
      <span aria-hidden="true">·</span>
      <Link href="/terms">Termos de Uso</Link>
    </nav>
  </WelcomeFrame>
}

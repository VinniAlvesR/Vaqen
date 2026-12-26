// Server-only decision. Never enable a deployed build, even if a flag leaks into it.
export function isCompaniesLab(env = process.env) {
  return env.VAQEN_LOCAL_SANDBOX === "companies"
    && (env.NODE_ENV === "development" || env.NODE_ENV === "test")
    && !env.VERCEL && !env.VERCEL_ENV
    && env.BETTER_AUTH_URL === "http://127.0.0.1:4334"
    && env.DATABASE_URL === env.DIRECT_URL
    && /^postgresql:\/\/vaqen_lab:[a-f0-9]{64}@127\.0\.0\.1:57946\/vaqen_companies$/.test(env.DATABASE_URL ?? "")
}

export function companiesEnabled(env = process.env) {
  return env.VAQEN_COMPANIES_ENABLED === "true" && isCompaniesLab(env)
}

export function companiesDisabledResponse() {
  return Response.json(
    { error: { code: "COMPANIES_DISABLED", message: "A área Empresas está temporariamente indisponível." } },
    { status: 403, headers: { "Cache-Control": "private, no-store" } },
  )
}

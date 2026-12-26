import * as Sentry from "@sentry/nextjs"
import { minimizeTelemetry } from "@/lib/telemetry-privacy"

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  enabled: Boolean(process.env.NEXT_PUBLIC_SENTRY_DSN),
  tracesSampleRate: 0.1,
  sendDefaultPii: false,
  beforeSend: minimizeTelemetry,
  beforeSendTransaction: minimizeTelemetry,
})

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart

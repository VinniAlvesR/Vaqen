import type { Event } from "@sentry/nextjs"

export function minimizeTelemetry<T extends Event>(event: T): T {
  // Retain event identity, grouping and stack frames, not user-provided text or request data.
  const safe = { ...event }
  delete safe.request
  delete safe.user
  delete safe.extra
  delete safe.breadcrumbs
  delete safe.message
  delete safe.logentry
  delete safe.tags
  if (safe.exception?.values) {
    safe.exception = { values: safe.exception.values.map(({ type, stacktrace }) => ({
      type,
      stacktrace: stacktrace?.frames ? { frames: stacktrace.frames.map(({ filename, function: symbol, module, lineno, colno, in_app }) => ({
        filename, function: symbol, module, lineno, colno, in_app,
      })) } : undefined,
    })) }
  }
  if (safe.transaction) safe.transaction = "Vaqen"
  if (safe.spans) {
    safe.spans = safe.spans.map(({ span_id, trace_id, parent_span_id, op, start_timestamp, timestamp, status }) => ({
      span_id, trace_id, parent_span_id, op, start_timestamp, timestamp, status, data: {},
    }))
  }
  const trace = safe.contexts?.trace
  safe.contexts = trace ? { trace: { trace_id: trace.trace_id, span_id: trace.span_id, parent_span_id: trace.parent_span_id, op: trace.op, status: trace.status } } : undefined
  return safe
}

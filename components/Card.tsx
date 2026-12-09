type CardProps = {
  title: string
  value: string
  description?: string
  className?: string
}

export default function Card({ title, value, description, className = "" }: CardProps) {
  return (
    <article className={`vq-surface w-full p-5 ${className}`}>
      <p className="vq-label">{title}</p>
      <p className="mt-2 text-2xl font-semibold tracking-tight text-[var(--foreground)]">{value}</p>
      {description ? <p className="vq-muted mt-1 text-sm leading-5">{description}</p> : null}
    </article>
  )
}

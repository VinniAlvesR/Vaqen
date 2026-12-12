"use client"

import { useId, useState, type KeyboardEvent } from "react"
import { track } from "@vercel/analytics"
import {
  ArrowRight,
  BarChart3,
  BriefcaseBusiness,
  Building2,
  CalendarCheck2,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleDollarSign,
  Clock3,
  FileSpreadsheet,
  Gauge,
  Layers3,
  ListChecks,
  LockKeyhole,
  MessageSquareText,
  PanelTop,
  ShieldCheck,
  Sparkles,
  Target,
  UserRoundCheck,
  WalletCards,
} from "lucide-react"
import { PUBLIC_FREE_FEATURES, PUBLIC_PRODUCT, PUBLIC_PRO_FEATURES } from "@/lib/public-product"
import { starterModels } from "@/lib/starter-models"
import TrackedLink from "@/components/public/PublicTrackedLink"

type ProductView = "work" | "today" | "dashboard" | "finance"

const productViews = [
  { id: "work" as const, title: "Trabalho", description: "Um modelo ou uma planilha vira um projeto com contexto.", icon: BriefcaseBusiness },
  { id: "today" as const, title: "Hoje", description: "Um plano curto para saber por onde começar.", icon: CalendarDays },
  { id: "dashboard" as const, title: "Dashboard", description: "Prazos e ritmo de entrega sem caça aos dados.", icon: BarChart3 },
  { id: "finance" as const, title: "Financeiro Pro", description: "Valores e recebimentos ligados ao trabalho.", icon: CircleDollarSign },
]

const productPanels = {
  work: { eyebrow: "Central de Trabalho", title: "Do modelo ao primeiro projeto.", description: "Escolha um tipo de trabalho, ajuste o nome e as tarefas e confirme. Depois, abra o projeto ou leve as tarefas para o plano em Hoje.", icon: Layers3, label: "Exemplo de início", value: "Entrega para cliente" },
  today: { eyebrow: "Hoje", title: "O dia começa com uma escolha clara.", description: "Monte um plano realista, mantenha uma prioridade em foco e deixe o restante visível sem carregar tudo de uma vez.", icon: Target, label: "Plano do dia", value: "Prioridade → Ação → Conclusão" },
  dashboard: { eyebrow: "Dashboard", title: "A operação fica legível.", description: "Enxergue o que avançou, o que pede atenção e quais prazos se aproximam antes de abrir cada projeto.", icon: Gauge, label: "Leitura operacional", value: "Entregas → Prazos → Ritmo" },
  finance: { eyebrow: "Financeiro Pro", title: "O recebimento não fica solto.", description: "Acompanhe valores previstos, pendências e histórico com o projeto por perto — e decida quando agir.", icon: WalletCards, label: "Visão financeira", value: "Projeto → Valor → Recebimento" },
} satisfies Record<ProductView, { eyebrow: string; title: string; description: string; icon: typeof Layers3; label: string; value: string }>

const startingPoints = [
  { title: "Use um modelo pronto", description: "Escolha um tipo de projeto, edite as tarefas sugeridas e comece sem encarar uma página vazia.", icon: Layers3 },
  { title: "Traga sua planilha", description: "Importe contatos, projetos ou tarefas de um CSV. Associe as colunas e confira a prévia antes de salvar.", icon: FileSpreadsheet },
  { title: "Anote só a próxima tarefa", description: "Crie o que precisa fazer agora. Em Hoje, escolha até três tarefas para planejar seu dia.", icon: ListChecks },
]

const outcomes = [
  { moment: "Quando o dia começa", result: "você vê uma prioridade possível, não uma lista que cobra tudo ao mesmo tempo.", icon: Clock3 },
  { moment: "Quando o cliente chama", result: "o projeto e as tarefas ajudam a retomar a conversa sem depender da memória.", icon: MessageSquareText },
  { moment: "Quando o prazo se aproxima", result: "o que precisa de atenção fica visível para você decidir antes de apagar incêndios.", icon: CalendarCheck2 },
  { moment: "Quando chega a hora de receber", result: "o valor continua ligado ao projeto, sem disparos automáticos para o cliente.", icon: CircleDollarSign },
]

const trustItems = [
  { title: "Pessoal e equipe separados", description: "Seu trabalho pessoal fica separado dos projetos da empresa, que são acessíveis conforme as permissões.", icon: LockKeyhole },
  { title: "Você inicia cada comunicação", description: "O Vaqen não envia cobranças automaticamente. A decisão continua com você.", icon: UserRoundCheck },
  { title: "Comece sem cartão", description: "Conheça o fluxo gratuito antes de decidir se o Pro faz sentido para a sua rotina.", icon: ShieldCheck },
  { title: "Saída sob seu controle", description: "Você pode exportar seus dados e solicitar a exclusão da conta quando precisar.", icon: PanelTop },
]

const faqs = [
  ["Para quem é o Vaqen?", "Para freelancers, consultores, prestadores de serviço e pequenas agências que cuidam de clientes, projetos, tarefas, prazos e recebimentos."],
  ["Posso começar gratuitamente?", "Sim. Use modelos iniciais, importe e exporte CSV e acompanhe sua rotina em Hoje, Trabalho e no Dashboard do mês atual."],
  ["Já tenho clientes e tarefas em uma planilha. Preciso digitar tudo?", "Não. Exporte a planilha como CSV, escolha o tipo de registro e revise as linhas antes de importar."],
  ["Preciso cadastrar cartão?", "Não. A conta gratuita não pede cartão. Os detalhes aparecem antes de qualquer contratação do Pro."],
  ["O Vaqen substitui todas as ferramentas que eu uso?", "Não necessariamente. A proposta é dar um lugar central ao trabalho para reduzir a fragmentação. Você decide quais ferramentas ainda fazem sentido ao redor dele."],
  ["Posso usar o Vaqen com minha equipe?", "Sim. Em Empresas, você pode convidar pessoas e organizar projetos compartilhados em um espaço separado do trabalho pessoal. O acesso depende das permissões."],
  ["O Vaqen envia cobranças aos meus clientes?", "Não automaticamente. Ele ajuda você a preparar e acompanhar cobranças, mas nenhuma mensagem é enviada sem a sua ação."],
  ["Posso mudar para o Pro depois?", `Sim. Você pode começar no Gratuito e conhecer o Pro quando precisar de visualizações salvas, histórico, relatórios e controle financeiro. O período de teste informado atualmente é de ${PUBLIC_PRODUCT.pro.trialDays} dias.`],
]

export default function HomeLanding() {
  const [productView, setProductView] = useState<ProductView>("work")

  function chooseView(view: ProductView) {
    if (view === productView) return
    setProductView(view)
    track("public_product_preview", { view })
  }

  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = productViews.length - 1
    const next = event.key === "Home" ? 0 : event.key === "End" ? last
      : event.key === "ArrowLeft" ? (index + last) % productViews.length
        : event.key === "ArrowRight" ? (index + 1) % productViews.length : null
    if (next === null) return
    event.preventDefault()
    const view = productViews[next].id
    chooseView(view)
    document.getElementById(`product-tab-${view}`)?.focus()
  }

  return (
    <main className="relative isolate overflow-hidden bg-[var(--public-background)] text-[var(--public-text)]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[46rem] overflow-hidden">
        <div className="absolute -left-40 -top-56 h-[34rem] w-[34rem] rounded-full bg-[var(--public-brand-soft)] blur-3xl" />
        <div className="absolute -right-48 top-16 h-[30rem] w-[30rem] rounded-full bg-[var(--public-surface-elevated)] blur-3xl" />
      </div>

      <section className="vq-mobile-home-hero mx-auto grid max-w-7xl items-center gap-14 px-4 pb-20 pt-16 sm:px-6 sm:pb-28 sm:pt-24 lg:grid-cols-[0.9fr_1.1fr] lg:px-8 lg:pt-28">
        <div>
          <p className="public-eyebrow">Clientes, projetos e tarefas no mesmo lugar</p>
          <h1 className="mt-5 max-w-3xl text-4xl font-semibold leading-[1.06] tracking-[-0.045em] sm:text-6xl lg:text-[4.35rem]">Organize seu trabalho sem começar do zero.</h1>
          <p className="mt-6 max-w-xl text-lg leading-8 text-[var(--public-text-muted)] sm:text-xl">Comece com um modelo de projeto ou importe sua planilha CSV. Ajuste o que precisar e siga para a próxima entrega.</p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <TrackedLink href="/auth/signup" event="public_signup_click" className="public-btn-primary min-h-12 px-6 text-base">Criar conta grátis<ArrowRight size={17} aria-hidden="true" /></TrackedLink>
            <a href="#como-funciona" className="public-btn-secondary min-h-12 px-6 text-base">Ver como funciona</a>
          </div>
          <p className="mt-5 flex items-center gap-2 text-sm text-[var(--public-text-subtle)]"><CheckCircle2 size={16} className="shrink-0 text-[var(--public-brand-detail)]" aria-hidden="true" />Sem cartão para criar sua conta.</p>
        </div>
        <StarterPreview />
      </section>

      <section id="como-funciona" className="mx-auto max-w-7xl scroll-mt-20 px-4 pb-20 sm:px-6 sm:pb-24 lg:px-8">
        <div className="max-w-3xl"><h2 className="text-3xl font-semibold tracking-[-0.035em] sm:text-5xl">Três formas de começar</h2><p className="mt-4 leading-7 text-[var(--public-text-muted)]">Escolha o caminho que combina com o que você já tem.</p></div>
        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          {startingPoints.map(({ title, description, icon: Icon }) => (
            <article key={title} className="vq-mobile-compact-card rounded-2xl border border-[var(--public-border)] bg-[var(--public-surface)] p-5 sm:p-6">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--public-brand-soft)] text-[var(--public-brand-detail)]"><Icon size={21} aria-hidden="true" /></span>
              <h3 className="mt-5 text-lg font-semibold">{title}</h3><p className="mt-2 text-sm leading-6 text-[var(--public-text-muted)]">{description}</p>
            </article>
          ))}
        </div>
      </section>

      <section id="produto" className="scroll-mt-20 border-y border-[var(--public-border)] bg-[var(--public-surface)] py-20 sm:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl"><p className="public-eyebrow">O produto por dentro</p><h2 className="mt-4 text-3xl font-semibold tracking-[-0.035em] sm:text-5xl">Do primeiro projeto à próxima entrega.</h2><p className="mt-5 max-w-2xl text-lg leading-8 text-[var(--public-text-muted)]">Explore cada área. Os exemplos abaixo são demonstrativos e mostram como as informações se conectam na rotina.</p></div>
          <div className="mt-8 grid gap-3 md:grid-cols-2 lg:grid-cols-4" role="tablist" aria-label="Áreas do produto">
            {productViews.map((view, index) => { const Icon = view.icon; const selected = productView === view.id; return <button key={view.id} id={`product-tab-${view.id}`} type="button" role="tab" aria-selected={selected} tabIndex={selected ? 0 : -1} onKeyDown={(event) => handleTabKey(event, index)} aria-controls="product-preview-panel" onClick={() => chooseView(view.id)} className={`rounded-2xl border p-5 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--public-focus)] ${selected ? "border-[var(--public-brand-detail)] bg-[var(--public-brand-soft)]" : "border-[var(--public-border)] bg-[var(--public-background)] hover:bg-[var(--public-surface-muted)]"}`}><span className="flex items-center justify-between gap-3"><span className={`flex h-10 w-10 items-center justify-center rounded-xl ${selected ? "bg-[var(--public-brand)] text-white" : "bg-[var(--public-surface-muted)] text-[var(--public-text-muted)]"}`}><Icon size={19} aria-hidden="true" /></span>{selected ? <span className="text-xs font-semibold text-[var(--public-brand-detail)]">Em foco</span> : null}</span><strong className="mt-5 block text-lg">{view.title}</strong><span className="mt-2 block text-sm leading-6 text-[var(--public-text-muted)]">{view.description}</span></button> })}
          </div>
          <ProductPreview view={productView} />
          <aside className="mt-6 flex items-start gap-4 rounded-2xl border border-[var(--public-border)] bg-[var(--public-background)] p-5 sm:p-6" aria-label="Empresas">
            <Building2 size={22} className="mt-0.5 shrink-0 text-[var(--public-brand-detail)]" aria-hidden="true" />
            <div><h3 className="font-semibold">Quando o projeto é da equipe</h3><p className="mt-2 text-sm leading-6 text-[var(--public-text-muted)]">Em Empresas, você mantém os projetos compartilhados separados do seu espaço pessoal. Convide a equipe e defina quem pode acessar cada projeto.</p></div>
          </aside>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6 sm:py-28 lg:px-8">
        <div className="grid gap-12 lg:grid-cols-[0.72fr_1.28fr]">
          <div><p className="public-eyebrow">Alívio na rotina</p><h2 className="mt-4 text-3xl font-semibold tracking-[-0.035em] sm:text-5xl">O resultado aparece nos momentos em que sua cabeça costumava assumir tudo.</h2><p className="mt-5 max-w-md leading-7 text-[var(--public-text-muted)]">Sem promessas mágicas: o Vaqen organiza o contexto para que você possa tomar decisões com menos ruído.</p></div>
          <div className="grid gap-4 sm:grid-cols-2">{outcomes.map((outcome) => { const Icon = outcome.icon; return <article key={outcome.moment} className="vq-mobile-compact-card rounded-2xl border border-[var(--public-border)] bg-[var(--public-surface)] p-6"><Icon size={21} className="text-[var(--public-brand-detail)]" aria-hidden="true" /><h3 className="mt-5 font-semibold">{outcome.moment}</h3><p className="mt-2 text-sm leading-6 text-[var(--public-text-muted)]">{outcome.result}</p></article> })}</div>
        </div>
      </section>

      <section className="border-y border-[var(--public-border)] bg-[var(--public-surface)] py-20 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl"><p className="public-eyebrow">Confiança sem pressão</p><h2 className="mt-4 text-3xl font-semibold tracking-[-0.035em] sm:text-5xl">O controle continua com você.</h2><p className="mt-5 max-w-2xl leading-7 text-[var(--public-text-muted)]">Conheça o produto no seu tempo, mantenha cada decisão importante nas suas mãos e escolha um plano apenas quando fizer sentido.</p></div>
          <div className="mt-12 grid gap-px overflow-hidden rounded-3xl border border-[var(--public-border)] bg-[var(--public-border)] md:grid-cols-2 lg:grid-cols-4">{trustItems.map((item) => { const Icon = item.icon; return <article key={item.title} className="bg-[var(--public-background)] p-6 sm:p-7"><Icon size={21} className="text-[var(--public-brand-detail)]" aria-hidden="true" /><h3 className="mt-5 font-semibold">{item.title}</h3><p className="mt-2 text-sm leading-6 text-[var(--public-text-muted)]">{item.description}</p></article> })}</div>
        </div>
      </section>

      <section id="planos" className="scroll-mt-20 py-20 sm:py-28">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8"><div className="mx-auto max-w-3xl text-center"><p className="public-eyebrow">Planos simples</p><h2 className="mt-4 text-3xl font-semibold tracking-[-0.035em] sm:text-5xl">Comece grátis. Cresça quando o trabalho pedir.</h2><p className="mx-auto mt-5 max-w-2xl leading-7 text-[var(--public-text-muted)]">Os modelos e o CSV já estão no Gratuito. O Pro entra quando você precisar de ações em lote, relatórios e visão financeira.</p></div><div className="mt-12 grid gap-6 md:grid-cols-2"><PlanCard free /><PlanCard /></div><p className="mt-6 text-center"><TrackedLink href="/pricing#plan-details" event="public_pricing_click" location="plan_details" className="text-sm font-medium text-[var(--public-brand-detail)] underline underline-offset-4">Consultar detalhes dos planos</TrackedLink></p></div>
      </section>

      <section id="duvidas" className="scroll-mt-20 border-y border-[var(--public-border)] bg-[var(--public-surface)] py-20 sm:py-28">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 sm:px-6 lg:grid-cols-[0.65fr_1.35fr] lg:px-8"><div><p className="public-eyebrow">Dúvidas frequentes</p><h2 className="mt-4 text-3xl font-semibold tracking-[-0.035em] sm:text-5xl">Antes de começar</h2><p className="mt-5 max-w-sm leading-7 text-[var(--public-text-muted)]">Respostas diretas para você entender se o Vaqen cabe na sua forma de trabalhar.</p></div><div className="divide-y divide-[var(--public-border)] border-y border-[var(--public-border)]">{faqs.map(([question, answer]) => <details key={question} className="group"><summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 font-semibold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--public-focus)]"><span>{question}</span><ChevronDown size={18} className="shrink-0 text-[var(--public-text-subtle)] transition group-open:rotate-180" aria-hidden="true" /></summary><p className="max-w-2xl pb-6 pr-8 text-sm leading-7 text-[var(--public-text-muted)]">{answer}</p></details>)}</div></div>
      </section>

      <section className="px-4 py-20 sm:px-6 sm:py-28"><div className="mx-auto max-w-6xl overflow-hidden rounded-3xl border border-[var(--public-border)] bg-[var(--public-surface)] px-6 py-14 text-center sm:px-10 sm:py-16"><span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--public-brand-soft)] text-[var(--public-brand-detail)]"><Sparkles size={21} aria-hidden="true" /></span><h2 className="mx-auto mt-6 max-w-3xl text-3xl font-semibold tracking-[-0.035em] sm:text-5xl">Você não precisa organizar tudo hoje. Só precisa dar ao trabalho um lugar.</h2><p className="mx-auto mt-5 max-w-xl leading-7 text-[var(--public-text-muted)]">Comece gratuitamente, sem cartão, e transforme a próxima tarefa em um passo mais leve.</p><div className="mt-8 flex flex-col items-center justify-center gap-4 sm:flex-row"><TrackedLink href="/auth/signup" event="public_signup_click" location="final" className="public-btn-primary min-h-12 w-full px-6 text-base sm:w-auto">Criar conta grátis<ArrowRight size={17} aria-hidden="true" /></TrackedLink><TrackedLink href="/auth/login" event="public_login_click" location="final" className="text-sm font-semibold text-[var(--public-text-muted)] underline-offset-4 transition hover:text-[var(--public-text)] hover:underline">Já tenho uma conta</TrackedLink></div></div></section>
    </main>
  )
}

function StarterPreview() {
  const titleId = useId()
  const tasksId = useId()
  const [modelIndex, setModelIndex] = useState(0)
  const [projectOpen, setProjectOpen] = useState(false)
  const model = starterModels[modelIndex]

  function toggleProject() {
    setProjectOpen(!projectOpen)
    if (!projectOpen) track("public_product_preview", { view: "work", location: "hero" })
  }

  return (
    <section aria-labelledby={titleId} className="min-w-0 rounded-3xl border border-[var(--public-border)] bg-[var(--public-surface)] shadow-2xl shadow-black/25">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--public-border)] px-5 py-4 sm:px-6">
        <span className="flex items-center gap-2 text-sm font-semibold"><BriefcaseBusiness size={17} className="text-[var(--public-brand-detail)]" aria-hidden="true" /> Trabalho</span>
        <span className="rounded-full border border-[var(--public-border)] px-3 py-1 text-xs text-[var(--public-text-muted)]">Exemplo demonstrativo</span>
      </div>
      <div className="space-y-4 p-5 sm:p-6">
        <h2 id={titleId} className="text-xl font-semibold">Começar com um modelo</h2>
        <label className="public-field">
          Tipo de projeto
          <select className="public-input" value={modelIndex} onChange={(event) => { setModelIndex(Number(event.target.value)); setProjectOpen(false) }}>
            {starterModels.map((item, index) => <option key={item.id} value={index}>{item.name}</option>)}
          </select>
        </label>
        <div id={tasksId} className="rounded-2xl border border-[var(--public-border)] bg-[var(--public-background)] p-4" aria-live="polite">
          <p className="public-eyebrow">{projectOpen ? "Projeto de exemplo" : "Revise as tarefas"}</p>
          {projectOpen && <p className="mt-1 font-semibold">{model.name}</p>}
          <ul className="mt-3 space-y-2">
            {model.tasks.map((task) => (
              <li key={task} className="flex items-start gap-2.5 text-sm leading-6 text-[var(--public-text-muted)]">
                <span className="mt-1.5 size-3 shrink-0 rounded-full border border-[var(--public-brand-detail)]" aria-hidden="true" />
                <span>{task}</span>
              </li>
            ))}
          </ul>
        </div>
        <button type="button" className="public-btn-secondary min-h-11 w-full sm:w-auto" aria-controls={tasksId} onClick={toggleProject}>
          {projectOpen ? "Voltar à prévia" : "Abrir projeto de exemplo"}
          {!projectOpen && <ArrowRight size={16} aria-hidden="true" />}
        </button>
      </div>
    </section>
  )
}

function ProductPreview({ view }: { view: ProductView }) {
  const panel = productPanels[view]
  const Icon = panel.icon

  return (
    <div id="product-preview-panel" role="tabpanel" aria-labelledby={`product-tab-${view}`} tabIndex={0} className="mt-6 overflow-hidden rounded-3xl border border-[var(--public-border)] bg-[var(--public-background)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--public-focus)]">
      <div className="flex items-center justify-between border-b border-[var(--public-border)] px-5 py-4"><div className="flex gap-1.5" aria-hidden="true"><span className="h-2.5 w-2.5 rounded-full bg-[var(--public-control-border)]" /><span className="h-2.5 w-2.5 rounded-full bg-[var(--public-control-border)]" /><span className="h-2.5 w-2.5 rounded-full bg-[var(--public-control-border)]" /></div><span className="text-xs text-[var(--public-text-subtle)]">Prévia demonstrativa</span></div>
      <div className="grid gap-8 p-6 sm:p-8 lg:grid-cols-[0.72fr_1.28fr] lg:p-10">
        <div><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--public-brand-soft)] text-[var(--public-brand-detail)]"><Icon size={21} aria-hidden="true" /></span><p className="mt-6 text-xs font-bold uppercase tracking-[0.16em] text-[var(--public-brand-detail)]">{panel.eyebrow}</p><h3 className="mt-3 text-2xl font-semibold tracking-[-0.025em] sm:text-3xl">{panel.title}</h3><p className="mt-4 leading-7 text-[var(--public-text-muted)]">{panel.description}</p></div>
        <ProductPanelVisual view={view} label={panel.label} value={panel.value} />
      </div>
    </div>
  )
}

function ProductPanelVisual({ view, label, value }: { view: ProductView; label: string; value: string }) {
  const rows = { work: ["Escolher um modelo", "Revisar as tarefas", "Abrir o projeto"], today: ["Escolher a prioridade", "Avançar com foco", "Concluir ou reorganizar"], dashboard: ["Entregas", "Prazos", "Ritmo do período"], finance: ["Previsto", "Pendente", "Recebido"] }[view]
  return <div className="rounded-2xl border border-[var(--public-border)] bg-[var(--public-surface)] p-5 sm:p-6"><p className="text-xs text-[var(--public-text-subtle)]">{label}</p><p className="mt-2 font-semibold">{value}</p><div className="mt-6 space-y-3">{rows.map((row, index) => <div key={row} className={`flex items-center gap-3 rounded-xl border p-4 ${index === 0 ? "border-[var(--public-brand-detail)] bg-[var(--public-brand-soft)]" : "border-[var(--public-border)] bg-[var(--public-background)]"}`}><span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${index === 0 ? "bg-[var(--public-brand)] text-white" : "bg-[var(--public-surface-muted)] text-[var(--public-text-muted)]"}`}>{index + 1}</span><span className="text-sm font-medium">{row}</span>{index === 0 ? <CheckCircle2 size={17} className="ml-auto text-[var(--public-brand-detail)]" aria-hidden="true" /> : null}</div>)}</div></div>
}

function PlanCard({ free = false }: { free?: boolean }) {
  const items = free ? PUBLIC_FREE_FEATURES : PUBLIC_PRO_FEATURES
  return (
    <article className={`vq-pricing-compact vq-mobile-compact-card relative rounded-3xl border p-6 sm:p-8 ${free ? "border-[var(--public-border)] bg-[var(--public-surface)]" : "border-[var(--public-brand-detail)] bg-[var(--public-brand-soft)]"}`}>
      {!free ? <span className="absolute right-5 top-5 rounded-full border border-[var(--public-brand-detail)] px-3 py-1 text-xs font-semibold text-[var(--public-brand-detail)]">Teste por {PUBLIC_PRODUCT.pro.trialDays} dias</span> : null}
      <div className="pr-24"><p className="text-sm font-semibold text-[var(--public-brand-detail)]">{free ? "Gratuito" : "Pro"}</p><p className="mt-4 text-4xl font-semibold tracking-[-0.035em]">{free ? "R$ 0" : PUBLIC_PRODUCT.pro.priceLabel}</p><p className="mt-2 text-sm text-[var(--public-text-muted)]">{free ? "para começar, sem cartão" : "por mês após o período de teste"}</p></div>
      <ul className="mt-8 space-y-3">{items.map((item) => <li key={item} className="flex gap-2.5 text-sm leading-6 text-[var(--public-text-muted)]"><Check size={16} className="mt-1 shrink-0 text-[var(--public-brand-detail)]" aria-hidden="true" /><span>{item}</span></li>)}</ul>
      {free ? <TrackedLink href="/auth/signup" event="public_signup_click" location="pricing" className="public-btn-primary mt-8 min-h-12 w-full px-5">Criar conta grátis</TrackedLink> : <TrackedLink href="/pricing" event="public_pricing_click" location="pricing" className="public-btn-secondary mt-8 min-h-12 w-full px-5">Ver detalhes do Pro</TrackedLink>}
    </article>
  )
}

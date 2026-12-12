import Link from "next/link"
import type { CompanyAccess } from "@/types/company-plan"

export default function CompanyAccessNotice({ access, owner }: { access?: CompanyAccess; owner?: boolean }) {
  if (access?.mode !== "read-only") return null
  return <aside className="vq-surface space-y-2 p-4" aria-label="Acesso da empresa">
    <p className="font-semibold">Empresa somente para consulta</p>
    <p className="text-sm text-[var(--muted)]">{access.reason === "slot_inactive"
      ? owner ? "Selecione esta empresa para voltar a editar. O Pro mantém uma empresa ativa por vez."
        : "A edição volta quando o proprietário selecionar esta empresa para usar o Pro."
      : owner ? "Os dados e a equipe estão preservados. Ative o Pro para voltar a editar e convidar."
        : "Os dados continuam disponíveis. A edição volta quando o proprietário reativar o Pro."}</p>
    {owner && (access.reason === "owner_pro_required"
      ? <Link className="vq-btn-secondary" href="/pricing">Conhecer o Pro</Link>
      : <Link className="vq-btn-secondary" href="/companies">Gerenciar empresa ativa</Link>)}
  </aside>
}

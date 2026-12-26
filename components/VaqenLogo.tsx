import Image from "next/image"
import { brandImages, wordmarkRatio } from "@/lib/brand"

type LogoVariant = keyof typeof brandImages
type Props = {
  variant?: LogoVariant | "auto"
  width?: number
  eager?: boolean
  decorative?: boolean
}

export default function VaqenLogo({ variant = "auto", width, eager, decorative }: Props) {
  const size = width ?? (variant === "symbol" ? 32 : 114)

  function logo(kind: LogoVariant, visibility = "block") {
    return <Image
      src={brandImages[kind]}
      alt={decorative ? "" : "Vaqen"}
      width={size}
      height={kind === "symbol" ? size : Math.round(size / wordmarkRatio)}
      className={`h-auto max-w-full ${visibility}`}
      loading={eager ? "eager" : "lazy"}
    />
  }

  // The root theme class is set before hydration. Only the matching logo is visible.
  if (variant === "auto") return <>
    {logo("gradient", "block dark:hidden")}
    {logo("white", "hidden dark:block")}
  </>
  return logo(variant)
}

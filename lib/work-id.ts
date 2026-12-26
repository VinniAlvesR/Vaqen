import { z } from "zod"

/** Personal records can originate from the standard or starter creation flow. */
export const workId = z.union([z.cuid(), z.string().regex(/^st_[0-9a-f]{32}$/)])

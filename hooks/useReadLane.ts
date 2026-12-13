"use client"

import { useEffect, useMemo } from "react"
import { createReadLane } from "@/lib/read-lane"

// Each mounted consumer and query scope owns its requests. No response is cached.
export function useReadLane(scope = "") {
  const lane = useMemo(() => ({ scope, ...createReadLane() }), [scope])
  useEffect(() => {
    lane.activate()
    return lane.dispose
  }, [lane])
  return lane
}

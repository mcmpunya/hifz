import * as React from "react"

const MOBILE_BREAKPOINT = 768
const QUERY = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`

// media-query subscription without a setState-in-effect: the snapshot is
// read from the live media query list, so no cascading render
export function useIsMobile() {
  const subscribe = React.useCallback((cb: () => void) => {
    const mql = window.matchMedia(QUERY)
    mql.addEventListener("change", cb)
    return () => mql.removeEventListener("change", cb)
  }, [])

  const isMobile = React.useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false
  )

  return isMobile
}

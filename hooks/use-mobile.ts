import * as React from "react"

// Just under Tailwind's `lg`, where the sidebar column appears. Below it the navigation is a drawer.
// In rem, like `lg`, so both switch together when the browser's text size is larger.
const MOBILE_QUERY = "(max-width: 63.998rem)"

export function useIsMobile() {
  const [isMobile, setIsMobile] = React.useState<boolean | undefined>(undefined)

  React.useEffect(() => {
    const mql = window.matchMedia(MOBILE_QUERY)
    const onChange = () => setIsMobile(mql.matches)
    mql.addEventListener("change", onChange)
    onChange()
    return () => mql.removeEventListener("change", onChange)
  }, [])

  return !!isMobile
}

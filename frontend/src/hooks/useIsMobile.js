import { useEffect, useState } from 'react'

// Largura abaixo da qual o painel usa o layout de celular/tablet (menu em gaveta,
// cabeçalho compacto, grades empilhadas).
export const MOBILE_BREAKPOINT = 900

export default function useIsMobile(breakpoint = MOBILE_BREAKPOINT) {
  const query = `(max-width: ${breakpoint}px)`
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia(query).matches : false
  )
  useEffect(() => {
    const mq = window.matchMedia(query)
    const onChange = e => setIsMobile(e.matches)
    mq.addEventListener('change', onChange)
    setIsMobile(mq.matches)
    return () => mq.removeEventListener('change', onChange)
  }, [query])
  return isMobile
}

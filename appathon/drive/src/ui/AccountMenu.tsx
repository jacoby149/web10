import { useEffect, useRef } from 'react'
import { initAccountButton } from '../../../shared/account.ts'

interface Props {
  onToggleTheme(): void
  onSignOut(): void
  onSignIn?(): void
}

/** Mounts the shared Google-Account-style web10 profile & identity picker inside Drive. */
export function AccountMenu({ onToggleTheme, onSignOut, onSignIn }: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const callbacksRef = useRef({ onToggleTheme, onSignOut, onSignIn })
  callbacksRef.current = { onToggleTheme, onSignOut, onSignIn }

  useEffect(() => {
    const el = hostRef.current
    if (!el) return
    return initAccountButton({
      mount: el,
      extraActions: [
        {
          label: 'Switch light / dark theme',
          onClick: () => callbacksRef.current.onToggleTheme(),
        },
      ],
      onSignOut: () => callbacksRef.current.onSignOut(),
      onSignIn: () => callbacksRef.current.onSignIn?.(),
    }) ?? undefined
  }, [])

  return <div ref={hostRef} className="drive-account-slot" />
}

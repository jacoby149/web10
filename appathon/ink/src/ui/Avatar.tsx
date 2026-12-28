import { useState } from 'react'
import { authorInitials } from '../model.ts'

interface Props {
  name: string
  url?: string | null
  size?: 'sm' | 'md' | 'lg'
}

export function Avatar({ name, url, size = 'sm' }: Props) {
  const [broken, setBroken] = useState(false)
  const showImage = Boolean(url) && !broken
  return (
    <span className={`ink-avatar ink-avatar-${size}`} aria-hidden="true">
      {showImage ? (
        <img
          src={url!}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
        />
      ) : (
        <span>{authorInitials(name)}</span>
      )}
    </span>
  )
}

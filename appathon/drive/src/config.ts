const env = import.meta.env ?? {}
const { hostname, port, protocol } = typeof location === 'undefined'
  ? { hostname: 'drive.localhost', port: '', protocol: 'http:' }
  : location

const local = hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.localhost')
const dev = hostname.endsWith('.dev.web10.app')
const domain = dev ? 'dev.web10.app' : 'web10.app'
const own = port ? `:${port}` : ''

export const API_ORIGIN: string = env.VITE_API_ORIGIN || (local ? 'http://api.localhost' : `https://api.${domain}`)
export const AUTH_ORIGIN: string = env.VITE_AUTH_ORIGIN || (local ? 'http://auth.localhost' : `https://auth.${domain}`)

export const SOCIAL_ORIGIN: string = env.VITE_SOCIAL_ORIGIN || (local ? 'http://social.localhost' : `https://social.${domain}`)

/** Editors run here, on an address that never holds a login. See README.md. */
export const CRAFT_ORIGIN: string = env.VITE_CRAFT_ORIGIN || (local ? `${protocol}//craft.localhost${own}` : `https://craft.${domain}`)

/** The only pages allowed to drive the editor holder. */
export const DRIVE_ORIGINS: string[] = env.VITE_DRIVE_ORIGIN
  ? String(env.VITE_DRIVE_ORIGIN).split(',')
  : local
    ? [`${protocol}//drive.localhost${own}`]
    : [`https://drive.${domain}`]

/** Off for a node older than API 6.56.1, where turning sharing off does not take access away. */
export const SHARING: boolean = env.VITE_DRIVE_SHARING !== '0'

export const MAX_FILE_BYTES = 200 * 1024 * 1024

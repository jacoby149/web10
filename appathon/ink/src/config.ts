const env = import.meta.env ?? {}
const { hostname } = typeof location === 'undefined'
  ? { hostname: 'ink.localhost' }
  : location

const local = hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.localhost')
const dev = hostname === 'dev.web10.app' || hostname.endsWith('.dev.web10.app')
const domain = dev ? 'dev.web10.app' : 'web10.app'

export const API_ORIGIN: string = env.VITE_API_ORIGIN || (local ? 'http://api.localhost' : `https://api.${domain}`)
export const AUTH_ORIGIN: string = env.VITE_AUTH_ORIGIN || (local ? 'http://auth.localhost' : `https://auth.${domain}`)
export const SOCIAL_ORIGIN: string = env.VITE_SOCIAL_ORIGIN || (local ? 'http://social.localhost' : `https://social.${domain}`)
export const INK_ORIGIN: string = env.VITE_INK_ORIGIN || (typeof location === 'undefined' ? (local ? 'http://ink.localhost' : `https://ink.${domain}`) : location.origin)
export const NODE_PROVIDER: string = new URL(API_ORIGIN).hostname

declare module '*/wapi.js'
declare module '*/dist/rtc/index.js' {
  export function setPeer(peer: unknown): void
  export function createRTC(client: unknown): {
    peerId(provider: string, user: string, site: string, label?: string): string
    initP2P(inbound: (road: unknown, data: unknown) => void, label: string, secure: boolean): Promise<void>
  }
}

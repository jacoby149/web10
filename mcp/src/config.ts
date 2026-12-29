const origin = (name: string, fallback = '') => (process.env[name] || fallback).replace(/\/+$/, '')

/** The node this server speaks to. One server, one node. */
export const API_ORIGIN = origin('API_ORIGIN', 'http://api.localhost')
/** Optional in-network API address (e.g. behind a password gate). */
export const INTERNAL_API_ORIGIN = origin('INTERNAL_API_ORIGIN', API_ORIGIN)
/** Optional in-network S3 address with the same hostname as presigned URLs. */
export const INTERNAL_S3_ORIGIN = origin('INTERNAL_S3_ORIGIN')
/** This server's own public address. */
export const MCP_ORIGIN = origin('MCP_ORIGIN', 'http://localhost:8090')
export const RESOURCE = `${MCP_ORIGIN}/mcp`

/** Where results can be opened. An app this node doesn't have is left blank. */
export const APPS = {
  drive: origin('DRIVE_ORIGIN'),
  ink: origin('INK_ORIGIN'),
  social: origin('SOCIAL_ORIGIN'),
}

const ALL = ['readAll', 'create', 'updateOwn', 'deleteOwn']
/** Everything the tools use, and all the approval screen asks for. */
export const SCOPES = Object.entries({
  profile: ['readAll'],
  posts: ['readAll', 'create'],
  drive_files: ALL,
  drive_versions: ALL,
  web10_ink_articles: ALL,
  media_metadata: ['create'],
}).flatMap(([service, operations]) => operations.map((operation) => `${service}:${operation}`))

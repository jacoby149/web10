/**
 * web10-npm — TypeScript SDK for the web10 protocol.
 *
 * V3 only: ClickHouse-backed API, groups as the primitive,
 * CRUD with groups, app contracts, media, app store.
 *
 * @module web10-npm
 */

// V3 client
export { powerMeanRanking, knobsKey, MAX_RANKING_SETTINGS, type V3RankingInput, type V3RankingSpec } from './ranking'
export { createV3Client, pickThumbnail, diffGroupContract, mergeGroupRolesForReconcile, findDanglingGrants, type V3Client } from './v3'
export type {
  V3ClientOptions,
  V3AdPreference,
  PowerMeanSort,
  V3ContentEventRow,
  V3Document,
  V3ReviewStatus,
  V3ReviewDecision,
  V3ReviewItem,
  V3ReviewPage,
  V3QueryResult,
  V3Index,
  V3IndexSpec,
  V3BlockStatus,
  V3NodeIndexStatus,
  V3Prepare,
  V3PrepareFace,
  V3FeedPost,
  V3Group,
  V3GroupMember,
  V3IdentityGrant,
  V3NewAccount,
  V3GroupContractSpec,
  V3GroupContractDiff,
  V3UserGroupMembership,
  V3UserGroupsPage,
  V3GroupCount,
  V3InviteResponse,
  V3JoinRequest,
  V3ServiceContract,
  V3OauthAuthorizeOptions,
  V3OauthCodeResult,
  V3OauthTokenResponse,
  V3OauthClient,
  V3CR,
  V3AppCR,
  V3GroupCR,
  V3GroupRole,
  V3GroupMemberCR,
  V3User,
  V3LoginResponse,
  V3ResolvedMedia,
  V3Thumbnail,
  AccessVerdict,
  VerifyAccessOptions,
  AccessStatus,
  AccessTokenState,
  AccessUserState,
  AccessContractState,
  AccessAction,
} from './v3'

// Token utilities
export {
  cookieDict,
  readTokenCookie,
  setTokenCookie,
  scrubTokenCookie,
  decodeJwt,
  isTokenExpired,
} from './token'

// HTTP
export { Web10Error, extractDetail } from './http'

// Shared types
export type { TokenPayload } from './types'

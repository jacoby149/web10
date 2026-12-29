// ── v3.ts — the data client seam (D46: the SDK's createV3Client) ───────────
// The hand-rolled fetch client is retired. getV3Client() returns the SDK's
// createV3Client (web10-npm, the file:../../sdk dependency) — the same
// client the demos run. The data modules keep their API; the swap is inside
// this seam.
//
// Why this also fixes the data layer: the hand-rolled client sent
// `collection` in CRUD payloads, but the API's models expect `service`
// (renamed in #537, same day the app's data layer landed — the app was
// never updated, so its CRUD was 422ing). The SDK sends `service`.
//
// Token semantics: the SDK's readToken/isSignedIn are cookie-first (state
// fallback), and v3Post falls back to the cookie when state.token is null.
// v3Post is state-FIRST (state.token ?? cookie) — D45 rejected changing
// that precedence in the SDK — so the auth seam re-syncs state.token on
// session transitions (setToken on login, scrubToken on sign-out); see
// src/interfaces/auth.ts. The token cookie remains the session's source of
// truth (3.11.0).
//
// This module re-exports the SDK's token utilities + types so the @/data
// barrel (and the tests that mock this module) keep their surface.

import { createV3Client, readTokenCookie, type V3Client } from 'web10-npm';
import { invalidateMediaRecovery, withMediaRecovery } from '@web10/discover/media-recovery';
import { API_ORIGIN, RTC_HOST, gateCredentialsOption } from '../lib/origins';

export {
  cookieDict,
  readTokenCookie,
  setTokenCookie,
  scrubTokenCookie,
  decodeJwt,
  isTokenExpired,
  Web10Error,
  extractDetail,
} from 'web10-npm';
export type {
  TokenPayload,
  V3ClientOptions,
  V3Document,
  V3FeedPost,
  PowerMeanSort,
  V3Prepare,
  V3PrepareFace,
  V3Group,
  V3GroupMember,
  V3IdentityGrant,
  V3NewAccount,
  V3UserGroupMembership,
  V3UserGroupsPage,
  V3InviteResponse,
  V3JoinRequest,
  V3ServiceContract,
  V3CR,
  V3AppCR,
  V3GroupCR,
  V3GroupRole,
  V3GroupMemberCR,
  V3GroupContractSpec,
  V3GroupContractDiff,
  V3User,
  V3LoginResponse,
  V3Client,
  AccessVerdict,
  VerifyAccessOptions,
  AccessStatus,
  AccessTokenState,
  AccessUserState,
  AccessContractState,
  AccessAction,
} from 'web10-npm';

// ── V3 client singleton ─────────────────────────────────────────────────────

let v3Client: V3Client | null = null;

export function getV3Client(): V3Client {
  if (!v3Client) {
    const credentials = gateCredentialsOption();
    const client = createV3Client({ apiOrigin: API_ORIGIN, rtcServer: RTC_HOST, ...(credentials ? { credentials } : {}) });
    v3Client = withMediaRecovery(client, () => JSON.stringify([client.state?.apiOrigin || API_ORIGIN, client.state?.token, readTokenCookie()]));
  }
  return v3Client;
}

export function resetV3Client(): void {
  invalidateMediaRecovery();
  v3Client = null;
}

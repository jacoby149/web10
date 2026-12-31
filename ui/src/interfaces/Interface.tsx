import React from 'react';
import web10AuthAdapterInit from './authAdapter'
import { config, gateFetchInit, isGateOrigin } from '../config';
import { rememberAccount, getRememberedAccounts } from '../lib/rememberedAccounts';
import { vaultToken, getVaultedToken, vaultedAccountsFor, removeVaultedToken } from '../lib/tokenVault';
import { acquisitionTicket, identifyAnalytics, resetAnalytics } from '../lib/analytics';
import { contactHandoff, recoveryDestination } from '../lib/contactHandoff';

// ── v3 API helpers (ClickHouse-backed service contracts + groups) ──────────

/**
 * Resolve the API origin from the decoded token or fall back to the configured
 * default. Mirrors authAdapter's *.localhost / *.dev.web10.app detection.
 */
function v3ApiOrigin(decoded: { provider?: string } | null): string {
    const host = window.location.hostname;
    const isLocal = host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost');
    const isDev = host.endsWith('.dev.web10.app');
    const provider = decoded?.provider || (isLocal ? 'api.localhost' : isDev ? 'api.dev.web10.app' : config.REACT_APP_DEFAULT_API);
    // Port-aware: isolated e2e stacks (E2E_HTTP_PORT) serve *.localhost on a
    // non-80 port; the origin must carry the same port. Empty on :80.
    const port = window.location.port ? `:${window.location.port}` : '';
    return `${window.location.protocol}//${provider}${port}`;
}

/**
 * Call a v3 API endpoint. All v3 endpoints are POST with a JSON body that
 * carries the token + parameters. Mirrors api/app/v3/models/__init__.py Token.
 */
async function v3Post(action: string, body: Record<string, any>) {
    const decoded = (window.I?.v3?.readToken?.()) as { provider?: string } | null;
    const origin = v3ApiOrigin(decoded);
    const token = window.I?.v3?.state?.token;
    if (!token) throw new Error('No token available for v3 API');
    const url = `${origin}/v3/${action}`;
    const res = await fetch(url, gateFetchInit(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, token }),
    }));
    if (!res.ok) {
        const text = await res.text().catch(() => '');
        // Surface the API's `detail` (FastAPI `{"detail": "…"}`) as the message
        // so the user sees exactly what went wrong, not just the status code.
        // Falls back to the status + raw body when the body isn't JSON.
        const detail = extractDetail(text);
        throw new Error(detail ?? `v3 ${action} failed: ${res.status} ${text}`);
    }
    return res.json();
}

/**
 * Extract the human-readable reason from a FastAPI error body
 * (`{"detail": "…"}`). Returns null when the body isn't a JSON object with a
 * usable detail (a proxy page, an empty body, …) so the caller can fall back
 * to the status line. Mirrors the SDK's `extractDetail` (the auth UI keeps its
 * own copy — it doesn't import the SDK's http transport).
 */
function extractDetail(text: string): string | null {
    if (!text) return null;
    let data: unknown;
    try {
        data = JSON.parse(text);
    } catch {
        return null;
    }
    if (typeof data !== 'object' || data === null) return null;
    const detail = (data as { detail?: unknown }).detail;
    if (typeof detail === 'string' && detail.trim()) return detail;
    if (Array.isArray(detail)) {
        const parts = detail.map((d) => {
            const item = d as { msg?: unknown } | null;
            return typeof item?.msg === 'string' ? item.msg : null;
        });
        const joined = parts.filter(Boolean).join('; ');
        if (joined) return joined;
    }
    return null;
}

/**
 * Call an UNAUTHENTICATED v3 endpoint (the recovery flow — the user has no
 * token; the phone + code are the credential). Unlike v3Post, it never attaches
 * a token and surfaces the API's `detail` as the error message.
 */
async function v3PostAnon(action: string, body: Record<string, any>, pinnedOrigin?: string) {
    const decoded = (window.I?.v3?.readToken?.()) as { provider?: string } | null;
    const origin = pinnedOrigin || v3ApiOrigin(decoded);
    const url = `${origin}/v3/${action}`;
    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        credentials: isGateOrigin(url) ? 'include' : 'omit',
        redirect: 'error',
    });
    if (!res.ok) {
        let detail = `recovery ${action} failed: ${res.status}`;
        try {
            const data = await res.json();
            if (data && data.detail) detail = data.detail;
        } catch { /* non-JSON body — keep the status message */ }
        throw new Error(detail);
    }
    return res.json();
}

/**
 * JSON.stringify a value for logging, safely.
 *
 * Contract objects carry `_windowSource` — the cross-origin opener Window —
 * so the response can be posted back to it. JSON.stringify cannot serialize a
 * cross-origin Window: it reads `value.toJSON` BEFORE any replacer runs, and
 * reading any property off a cross-origin Window throws a SecurityError. That
 * SecurityError used to abort the contract message handler, so `setPendingContracts`
 * never ran and the popup showed "You're all set" with zero contracts.
 *
 * Strip `_windowSource` (the only Window in the graph) before serializing.
 */
function toLogString(value: any): string {
    try {
        return JSON.stringify(value, (_key, val) =>
            val && typeof val === 'object' && '_windowSource' in val
                ? Object.fromEntries(Object.entries(val).filter(([k]) => k !== '_windowSource'))
                : val,
        );
    } catch {
        return '[unserializable]';
    }
}

/**
 * Runtime + type guard for "is this a postable Window".
 *
 * `instanceof Window` is false for a cross-origin opener (its prototype is
 * from a different realm), which silently dropped the response. `postMessage`
 * is one of the few properties readable across origins, so `typeof
 * src.postMessage === 'function'` is the reliable runtime check; the `src is
 * Window` signature also narrows the type for tsc (the MessageEventSource
 * union's postMessage overload rejects a string targetOrigin).
 */
function isPostableWindow(src: MessageEventSource | null): src is Window {
    return !!src && typeof (src as Window).postMessage === 'function';
}

function useInterface() {
    const I = {} as Record<string, any>;

    I.config = config;

    // Build the v3 client — all auth goes through ClickHouse (v3).
    const adapter = web10AuthAdapterInit();
    const v3 = adapter.v3;

    // Restore auth from the "token=" cookie on load. A dead (expired) token
    // must NOT present the authenticated view (B7: it used to land the user on
    // an empty "Your contracts" with no way to log in) — scrub it so routing
    // sends them to login. Same for a token from the wrong provider (prod token
    // on dev or vice versa) — the JWT provider must match this node. Runs once,
    // in the lazy initializer, not every render.
    const restoreAuth = (): boolean => {
        const t = v3.readToken?.();
        if (!t) return false;
        const expires = t.expires ? Date.parse(t.expires) : NaN;
        if (!Number.isNaN(expires) && expires < Date.now()) {
            v3.scrubToken?.();
            return false;
        }
        // Provider mismatch: a prod token on dev (or vice versa) is useless —
        // the API won't recognize it. Scrub so the user gets a login prompt.
        const host = window.location.hostname;
    const isDev = host === 'dev.web10.app' || host.endsWith('.dev.web10.app');
        const isLocal = host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost');
        const expectedProvider = isLocal ? 'api.localhost' : isDev ? 'api.dev.web10.app' : config.REACT_APP_DEFAULT_API;
        if (t.provider !== expectedProvider && !isLocal) {
            v3.scrubToken?.();
            return false;
        }
        return true;
    };

    [I.theme, I.setTheme] = React.useState("dark");
    [I.logo,I.setLogo] = React.useState(config.REACT_APP_LOGO_DARK);
    [I.menuCollapsed, I.setMenuCollapsed] = React.useState(true);
    [I.mode, I._setMode] = React.useState("contracts");
    [I.search, I.setSearch] = React.useState("");

    [I.services, I.setServices] = React.useState([]);
    [I.requests, I.setRequests] = React.useState([]);
    [I.phone, I.setPhone] = React.useState("");
    // Registration contact (D61): phone OR email, entered on the signup form.
    [I.contact, I.setContact] = React.useState("");

    // Contact-anchored auth (D61): contact (phone OR email) → code → pick an
    // account (or create one) → sign in. The step is wizard state (default
    // "contact"; a fresh load can't resume code/pick because the contact isn't
    // persisted, so it always starts at contact).
    [I.recoveryStep, I._setRecoveryStep] = React.useState("contact");
    [I.recoveryContact, I.setRecoveryContact] = React.useState("");
    [I.recoveryVerifyToken, I.setRecoveryVerifyToken] = React.useState("");
    [I.recoveryAccounts, I.setRecoveryAccounts] = React.useState([]);
    const recoveryLinkSequence = React.useRef(0);
    const recoveryLinkOrigin = React.useRef<string | null>(null);

    [I.auth, I.setAuth] = React.useState(restoreAuth);
    [I.isAdmin, I.setIsAdmin] = React.useState(false);
    [I.verified, I.setVerified] = React.useState(false);
    [I.status, I.setStatus] = React.useState<string | null>(null);
    // Pending contract requests — unified list of ACRs and GCRs.
    // One popup, one consent screen, both types together.
    // ACR: { allowed_origin, permissions } — app contract (what can this app do)
    // GCR: { app_origin, action, params } — group contract (who can see my content)
    [I.pendingContracts, I.setPendingContracts] = React.useState<any[]>([]);
    const consentBatch = React.useRef<any>(null);
    const currentInterface = React.useRef(I);
    currentInterface.current = I;
    const principal = () => {
        const who = currentInterface.current.v3?.readToken?.();
        return JSON.stringify([who?.provider, who?.username || who?.sub]);
    };
    const grantsPrincipal = React.useRef<string | null>(null);
    const confirmedPrincipal = React.useRef<string | null>(principal());
    const handoffGeneration = React.useRef(0);
    const accountReadGeneration = React.useRef(0);
    const accountReadSequences = React.useRef<Record<string, number>>({});
    const seenRequests = React.useRef(new WeakMap<Window, Set<string>>());
    // D42: has this popup received a contract yet? React state, NOT a plain
    // property — `I` is recreated every render, and the contract listener
    // (attached once, capturing the first render's `I`) would set the flag on
    // a stale object that ConsentView never reads. The auto-complete depends
    // on this, so it must survive the re-render that setPendingContracts causes.
    [I._contractReceived, I.setContractReceived] = React.useState(false);
    // Did the user CONFIRM their identity in THIS popup's lifetime? React state
    // for the same reason as _contractReceived. A session restored from the
    // popup's own cookie does NOT count — when the opener is signed out, the
    // popup must not auto-complete on a stale session (that is the "can't switch
    // account" bug). The user confirms by an explicit action: logging in
    // (finishLogin), approving or denying a contract (they are acting as this
    // account), or the "Continue as" fast path. That confirmation is what lets
    // the popup settle.
    [I._userConfirmed, I.setUserConfirmed] = React.useState(false);
    // The username currently in the login form (null = untouched). The consent
    // popup's "Continue as {session user}" fast path is only honest while the
    // form targets the session's own account — once the user picks or types a
    // DIFFERENT account, the button would confirm the wrong identity, so it
    // hides (the password form is the only path left for the other account).
    [I.loginUsername, I.setLoginUsername] = React.useState<string | null>(null);

    // v3 service contracts (ClickHouse-backed — simpler model: origin + service)
    [I.v3Contracts, I.setV3Contracts] = React.useState<any[]>([]);
    const storeContracts = I.setV3Contracts;
    I.setV3Contracts = (contracts: any[]) => {
        grantsPrincipal.current = principal();
        storeContracts(contracts);
    };
    // v3 groups the user belongs to
    [I.v3Groups, I.setV3Groups] = React.useState<any[]>([]);
    // v3 groups the user manages (has management permissions)
    [I.v3ManagedGroups, I.setV3ManagedGroups] = React.useState<any[]>([]);
    // v3 pending invites (groups that invited this user)
    [I.v3Invites, I.setV3Invites] = React.useState<any[]>([]);

    I.v3 = v3;
    React.useEffect(() => {
        if (I.auth) void identifyAnalytics(() => v3.state?.token ?? null);
    }, [I.auth]);

    // The remembered-accounts list for the login screen's picker. Read fresh
    // every render (useInterface re-runs on each render) so a login that just
    // recorded a new account is reflected the moment the form re-shows.
    I.rememberedAccounts = getRememberedAccounts();

    // The expected provider for THIS node (mirrors restoreAuth's check) — the
    // vault only offers one-tap switches for tokens from this node; a token
    // from another provider would 401 here.
    const _expectedProvider = (() => {
        const host = window.location.hostname;
        const isDev = host === 'dev.web10.app' || host.endsWith('.dev.web10.app');
        const isLocal = host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost');
        return isLocal ? 'api.localhost' : isDev ? 'api.dev.web10.app' : config.REACT_APP_DEFAULT_API;
    })();
    I.vaultedAccounts = vaultedAccountsFor(_expectedProvider);

    // One-tap account switch from the picker: adopt the vaulted token as the
    // live session and confirm the identity (so the consent popup settles).
    // The password is skipped because the token IS the proof — it was minted
    // by a real login on this origin. A 401 (token revoked/expired server-side)
    // surfaces as the normal error and the vault entry is dropped.
    I.switchAccount = function (username: string, provider: string) {
        const token = getVaultedToken(username, provider);
        if (!token) {
            console.warn('[auth-ui] switchAccount — no vaulted token for', username, provider);
            return;
        }
        console.log('[auth-ui] switchAccount — adopting vaulted token for', username);
        resetConsentIdentity();
        I.v3.setToken(token);
        I.setAuth(true);
        I.setUserConfirmed(true);
        I.setStatus(null);
        I.setMode("contracts");
        // Safe default: clear the (now stale, previous account's) grants so the
        // consent screen shows until THIS account's grants load — never
        // auto-complete on another account's "already granted" state.
        I.setV3Contracts([]);
        I.checkAdmin();
        I.servicesLoad();
    };

    // Normalize contract requests into a unified list (app + group contracts).
    // contractListen delivers { contracts } where each CR is either:
    //   V3AppCR: { kind: 'app', app_origin, permissions }
    //   V3GroupCR: { kind: 'group', app_origin, action, name?, join_policy?, roles?, members?, group_id? }
    function normalizeContracts(cData: any, windowSource: MessageEventSource | null, origin: string, batch: object, requestId?: string) {
        const contracts: any[] = [];
        const owned = () => contracts.map((contract, index) => ({
            ...contract, _windowSource: windowSource,
            _consent: { batch, index, count: contracts.length, requestId, origin, started: false, settled: false },
        }));
        // Handle unified CR format: { contracts: [...] }
        if (Array.isArray(cData?.contracts)) {
            for (const cr of cData.contracts) {
                // Normalize old kind values ('acr'/'gcr') to new ('app'/'group')
                let kind = cr.kind;
                if (kind === 'acr') kind = 'app';
                if (kind === 'gcr') kind = 'group';
                if (!kind) kind = cr.permissions ? 'app' : 'group';

                const entry: any = {
                    kind,
                    app_origin: cr.app_origin || cr.allowed_origin || '',
                    _source: cr,
                    _windowSource: windowSource,
                };
                if (kind === 'app') {
                    entry.permissions = cr.permissions || {};
                } else {
                    // Group contract — typed fields, not a params bag
                    entry.action = cr.action || 'create_group';
                    entry.name = cr.name;
                    entry.join_policy = cr.join_policy;
                    entry.roles = cr.roles;
                    entry.members = cr.members;
                    entry.group_id = cr.group_id;
                    // Backward compat: if sender used old params bag, flatten it
                    if (cr.params) {
                        entry.name = entry.name || cr.params.name;
                        entry.join_policy = entry.join_policy || cr.params.join_policy;
                        entry.roles = entry.roles || cr.params.roles;
                        entry.members = entry.members || cr.params.members;
                        entry.group_id = entry.group_id || cr.params.group_id;
                    }
                    // Also keep a params bag for backward compat with ConsentView.summarizeGCR
                    entry.params = {
                        name: entry.name,
                        join_policy: entry.join_policy,
                        roles: entry.roles,
                        members: entry.members,
                        group_id: entry.group_id,
                    };
                }
                contracts.push(entry);
            }
            return owned();
        }
        // Fallback: legacy SMR { sirs, scrs } format (app contract only)
        const allRequests = [
            ...(Array.isArray(cData?.sirs) ? cData.sirs : []),
            ...(Array.isArray(cData?.scrs) ? cData.scrs : []),
        ];
        for (const req of allRequests) {
            const origins = Array.isArray(req.cross_origins) ? req.cross_origins : [];
            if (origins.length === 0) {
                console.warn('CR: request with no cross_origins — skipped', req);
                continue;
            }
            const perms = whitelistToPermissions(req.whitelist || []);
            if (perms.length === 0) perms.push('readAll');
            const permissions: Record<string, string[]> = { [req.service]: perms };
            for (const origin of origins) {
                contracts.push({
                    kind: 'app',
                    app_origin: origin,
                    permissions,
                    _source: req,
                });
            }
        }
        return owned();
    }

    // v3 contract listening — direct postMessage, no wapiAuth wrapper
    // Guard flag — this function must only run once per page load.
    // The contract listener needs to be active immediately (popup or not),
    // because the app may send a contract before the user logs in.
    let _authenticatorInitialized = false;
    I.initAuthenticator = function () {
        if (_authenticatorInitialized) {
            console.log('[auth-ui] initAuthenticator — already initialized, skipping')
            return
        }
        _authenticatorInitialized = true;
        if (typeof window === 'undefined') return;

        console.log('[auth-ui] initAuthenticator — initializing, window.opener:', window.opener ? 'present' : 'none')

        // Set up the contract listener — always, regardless of auth state.
        // The app sends the contract as soon as it gets auth_ready, which may
        // be before the user logs in (if they have a session cookie).
        window.addEventListener('message', (e) => {
            if (!e.origin) return;
            console.log('[auth-ui] message event — type:', e.data?.type, 'origin:', e.origin)
            if (e.data?.type === 'acr' || e.data?.type === 'contract') {
                const indexed = Object.prototype.hasOwnProperty.call(e.data, 'requestId');
                const requestId = indexed ? e.data.requestId : undefined;
                if (indexed) {
                    if (typeof requestId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(requestId) ||
                        !Array.isArray(e.data.contracts) ||
                        [...e.data.contracts].some(c => !c || typeof c !== 'object' || Array.isArray(c)) ||
                        !isPostableWindow(e.source) || e.origin === 'null') {
                        console.warn('[auth-ui] invalid indexed consent envelope; ignored');
                        return;
                    }
                    const seen = seenRequests.current.get(e.source) || new Set<string>();
                    const key = JSON.stringify([e.origin, requestId]);
                    if (seen.has(key)) { console.log('[auth-ui] duplicate consent request; ignored'); return; }
                    seen.add(key);
                    seenRequests.current.set(e.source, seen);
                }
                console.log('[auth-ui] contract message received — raw data:', JSON.stringify(e.data))
                cancelConsent('Request replaced');
                const batch = { rows: [] as any[], source: e.source, origin: e.origin, requestId, emptySettled: false };
                const normalized = normalizeContracts(e.data, e.source, e.origin, batch, requestId);
                batch.rows = normalized;
                consentBatch.current = batch;
                console.log('[auth-ui] normalized contracts:', toLogString(normalized))
                I.setPendingContracts(normalized);
                I.setStatus(null);
                // D42: a contract was sent to this popup. The auto-complete
                // (zero-UI token + close) only fires once a contract has been
                // received AND needs no approval — never before the contract
                // arrives.
                I.setContractReceived(true);
                console.log('[auth-ui] pendingContracts state set, count:', I.pendingContracts?.length)
            }
            if (e.data?.type === 'close_popup') {
                console.log('[auth-ui] close_popup received, closing')
                window.close();
            }
        });
        console.log('[auth-ui] initAuthenticator — contract listener attached')

        // Signal readiness to the opener — once, not continuously.
        // Deferred by one macrotask (setTimeout 0) so the message listener
        // above is guaranteed to be active in the event loop before the
        // opener receives auth_ready and fires back a contract. Without this,
        // headless browsers can deliver the contract before the listener is
        // ready to process it, and the popup shows "nothing to review".
        if (window.opener) {
            setTimeout(() => {
                try {
                    window.opener.postMessage({ type: 'auth_ready' }, '*');
                    console.log('[auth-ui] auth_ready sent to opener via postMessage')
                } catch (err) {
                    console.error('[auth-ui] auth_ready postMessage failed:', err)
                }
            }, 0);
        } else {
            console.log('[auth-ui] no opener — not sending auth_ready (not opened as popup)')
        }
    }

    // Debounce timers (useRef so they persist across re-renders). On load/login
    // the services load is re-triggered several times in quick succession — by
    // the [authTick] and [acrTick] effects AND by finishLogin — and checkAdmin
    // is re-triggered too. Each trigger bursts a set of concurrent
    // list/manages/profile/admin calls at the API, which serialize on the
    // single-threaded event loop and stall the "Checking node status..." /ready
    // probe. Collapsing each into one call (50ms window) cuts the burst.
    const _servicesLoadTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const _checkAdminTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

    function ownAccountRead(kind: string) {
        const generation = accountReadGeneration.current;
        const sequence = (accountReadSequences.current[kind] || 0) + 1;
        accountReadSequences.current[kind] = sequence;
        const account = principal();
        const token = currentInterface.current.v3.state?.token;
        return () => {
            const current = currentInterface.current;
            const owned = !!(current.auth && token && generation === accountReadGeneration.current &&
                sequence === accountReadSequences.current[kind] &&
                account === principal() && current.v3.state?.token === token);
            if (!owned) console.log('[auth-ui] ignoring stale account read');
            return owned;
        };
    }

    function resetAccountReads() {
        accountReadGeneration.current++;
        if (_servicesLoadTimer.current) clearTimeout(_servicesLoadTimer.current);
        if (_checkAdminTimer.current) clearTimeout(_checkAdminTimer.current);
        _servicesLoadTimer.current = _checkAdminTimer.current = null;
        I.setIsAdmin(false);
        I.setPhone('');
        I.setVerified(false);
        I.setV3Groups([]);
        I.setV3ManagedGroups([]);
        I.setV3Contracts([]);
        console.log('[auth-ui] reset account reads and display state');
    }

    I.servicesLoad = function () {
        if (!currentInterface.current.auth) {
            I.setServices([]);
            return;
        }
        if (_servicesLoadTimer.current) clearTimeout(_servicesLoadTimer.current);
        const owns = ownAccountRead('profile');
        _servicesLoadTimer.current = setTimeout(() => {
            _servicesLoadTimer.current = null;
            if (!owns()) return;
            const current = currentInterface.current;
            current.v3ContractsLoad();
            current.v3GroupsLoad();
            current.v3GroupsManagesLoad();

            console.log('[auth-ui] profile read started');
            current.v3.getProfile()
                .then((profile: any) => {
                    if (!owns()) return;
                    I.setPhone(profile?.phone || "");
                    I.setVerified(!!profile?.phone_verified);
                    console.log('[auth-ui] profile read applied');
                })
                .catch((e: any) => {
                    if (!owns()) return;
                    // A 401 from the node is DECISIVE: this cookie's session is
                    // dead server-side (revoked, re-minted signing key, deleted
                    // account) even though it restored fine locally. A restored
                    // session the node rejects must not keep posing as
                    // "signed in" — every consent approve under it 401s
                    // ("Some requests failed. Start a new request from the
                    // app.") and the popup's only escape is the manual
                    // log-out link (the death loop). Scrub the dead session and
                    // route to the login screen; re-login mints a token the
                    // node accepts. Non-auth failures (network, 5xx) are
                    // transient — stay put.
                    if (e?.status === 401) {
                        const dead = current.v3.readToken?.() || {};
                        console.warn('[auth-ui] profile read 401 — session dead server-side; scrubbing + routing to login:', e?.message || e);
                        current.v3.signOut?.();
                        if (dead.username && dead.provider) removeVaultedToken(dead.username, dead.provider);
                        current.setAuth(false);
                        current.setUserConfirmed(false);
                        current.setMode("login");
                        return;
                    }
                    console.warn('[auth-ui] profile read failed:', e?.message || e);
                });
        }, 50);
    }

    I.verificationChange = function (value) {
        if (value.length === 6) I.setVerified(true)
    }

    I.changePhoneNumber = function (password: string, newPhone: string) {
        I.setStatus("Changing phone number...");
        I.v3.changePhone(newPhone)
            .then(() => {
                I.setStatus("Successfully changed phone number. Reloading...");
                I.setVerified(false);
                setTimeout(() => I.servicesLoad(), 1000);
            })
            .catch((e) => {
                I.setStatus(e.message || String(e));
            });
    }

    I.setMode = function (mode: string) {
        I.setMenuCollapsed(true);
        I.setSearch("")
        I._setMode(mode);
    }

    I.toggleMenuCollapsed = function () {
        I.setMenuCollapsed(!I.menuCollapsed)
    }

    I.toggleTheme = function () {
        if(I.theme == "dark") {
            I.setTheme("light")
            I.setLogo(I.config.REACT_APP_LOGO_LIGHT)
        }
        else {
            I.setTheme("dark")
            I.setLogo(I.config.REACT_APP_LOGO_DARK)
        }
    }

    I.runSearch = function (value: string) {
        I.setSearch(value ?? "");
    }

    I.isAuthenticated = function () {
        return I.auth
    }

    // Ask the node whether THIS account is an admin, to show/hide Node Config.
    // POST /am_admin is the purpose-built check (returns {admin: bool},
    // never errors) — not /v3/apps/admin, which is the app-store admin list.
    I.checkAdmin = function () {
        const current = currentInterface.current;
        const decoded = current.v3.readToken?.();
        if (!decoded) {
            I.setIsAdmin(false);
            return;
        }
        const origin = v3ApiOrigin(decoded);
        const token = current.v3.state?.token ?? current.v3.readToken?.();
        if (!token) {
            I.setIsAdmin(false);
            return;
        }
        // Debounce: re-triggered on load/login; collapse into one call.
        if (_checkAdminTimer.current) clearTimeout(_checkAdminTimer.current);
        const owns = ownAccountRead('admin');
        _checkAdminTimer.current = setTimeout(() => {
            _checkAdminTimer.current = null;
            if (!owns()) return;
            console.log('[auth-ui] admin read started');
            const adminUrl = `${origin}/am_admin`;
            fetch(adminUrl, gateFetchInit(adminUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token }),
            }))
                .then(async (r) => {
                    const data = r.ok ? await r.json() : null;
                    if (!owns()) return;
                    I.setIsAdmin(!!data?.admin);
                    console.log('[auth-ui] admin read applied');
                })
                .catch(() => { if (owns()) I.setIsAdmin(false); });
        }, 50);
    }

    I.finishLogin = function () {
        void identifyAnalytics(() => I.v3.state?.token ?? null);
        const account = principal();
        const sameAccount = confirmedPrincipal.current === account;
        resetAccountReads();
        confirmedPrincipal.current = account;
        console.log('[auth-ui] finishLogin — setting auth=true, mode=contracts')
        I.setAuth(true);
        // The user just confirmed their identity (a login) — this is what lets
        // the consent popup settle when the opener is signed out. A session
        // restored from the popup's own cookie never sets this (that is the
        // stale-session case the picker exists for).
        I.setUserConfirmed(true);
        // Remember this account for the login screen's picker (Google-style).
        const who = I.v3.readToken?.();
        if (who?.username && who?.provider) {
            rememberAccount({ username: who.username, provider: who.provider });
            // And vault the live token so the picker can switch back to this
            // account later in ONE tap, no password (the token IS the proof).
            const token = I.v3.state?.token;
            if (token) {
                vaultToken({ username: who.username, provider: who.provider, token });
            }
        }
        I.checkAdmin();
        if (sameAccount) I.v3ContractsLoad();
        I.servicesLoad();
        I.setStatus(null);
        I.setMode("contracts");
    }

    I.login = function (provider: string, username: string, password: string) {
        console.log('[auth-ui] login — provider:', provider, 'username:', username)
        I.setStatus("Logging in...");
        I.v3.login(username, password, provider)
            .then(() => {
                console.log('[auth-ui] login — v3.login succeeded')
                I.finishLogin()
            })
            .catch((error: any) => {
                console.error('[auth-ui] login — v3.login failed:', error)
                // A failed login must never silently adopt the cookie's session.
                // isSignedIn() is true whenever ANY token cookie exists, so the
                // old fallback finished the login as the cookie's account — the
                // WRONG user whenever the popup held a session for a different
                // account (pick j2, mistype the password, get signed in as
                // jacoby149). Only adopt the cookie's session when it IS the
                // account the user just tried to log in as (the offline case:
                // the API is unreachable but the user's own session is live).
                const cookieUser = I.v3.readToken?.()?.username;
                const attempted = String(username).trim().toLowerCase();
                if (cookieUser && cookieUser.toLowerCase() === attempted) {
                    console.log('[auth-ui] login — cookie session matches the attempted user, finishing login')
                    I.finishLogin();
                } else {
                    console.log('[auth-ui] login — rejecting: cookie user', cookieUser || '(none)', '≠ attempted', attempted)
                    I.setStatus("Failed to Log In : " + (error.message || String(error)));
                }
            });
    }

    I.logout = function () {
        resetAnalytics();
        confirmedPrincipal.current = principal();
        // Explicit logout terminates consent, unlike choosing an account to review it.
        cancelConsent('Logged out');
        resetConsentIdentity();
        I.v3.signOut();
        I.setAuth(false);
        // A logout is not a confirmation — clear the flag so a stale session
        // can't settle the consent popup after the user explicitly signed out.
        I.setUserConfirmed(false);
        I.setVerified(false);
        I.setServices([]);
        I.setRequests([]);
        I.setPendingACRs([]);
        I.setV3Contracts([]);
        I.setV3Groups([]);
        I.setV3ManagedGroups([]);
        I.setV3Invites([]);
        I.setMode("login");
    }

    // ── Phone recovery (Phase 2): phone → code → pick account → sign in ──────
    // Unauthenticated — the phone + 6-digit code are the credential. The
    // current "forgot" (setRecoveryPhone) was broken (needs a token, never
    // sends a code); this is the net-new flow.

    I.setRecoveryStep = function (step: string) {
        I._setRecoveryStep(step);
        // Mirror the step in the URL (the deep-link rule). The contact isn't
        // persisted, so a fresh load always resumes at "contact" regardless.
        try {
            const url = new URL(window.location.href);
            if (step === "contact") url.searchParams.delete("recovery");
            else url.searchParams.set("recovery", step);
            window.history.replaceState({}, "", url.toString());
        } catch { /* non-navigable context — state still updates */ }
    }

    I.recoverRequest = function (contact: string) {
        recoveryLinkOrigin.current = null;
        I.setStatus("Sending code...");
        v3PostAnon("recovery/request", { contact })
            .then((res: any) => {
                I.setRecoveryContact(contact);
                I.setRecoveryStep("code");
                I.setStatus(res?.kind === "email" ? "Code sent — check your inbox." : "Code sent — check your phone.");
            })
            .catch((e: any) => I.setStatus(e.message || String(e)));
    }

    I.recoverVerify = function (contact: string, code: string) {
        I.setStatus("Verifying...");
        v3PostAnon("recovery/verify", { contact, code })
            .then((res: any) => {
                I.setRecoveryAccounts(res.accounts || []);
                I.setRecoveryVerifyToken(res.verify_token || "");
                I.setRecoveryStep("pick");
                I.setStatus(null);
            })
            .catch((e: any) => I.setStatus(e.message || String(e)));
    }

    I.recoverComplete = function (username: string, newPassword?: string) {
        I.setStatus("Signing you in...");
        const body: Record<string, any> = { verify_token: I.recoveryVerifyToken, username };
        if (newPassword) body.new_password = newPassword;
        const pinnedOrigin = recoveryLinkOrigin.current;
        const generation = accountReadGeneration.current;
        v3PostAnon("recovery/complete", { ...body, ...(acquisitionTicket() ? { analytics_context: acquisitionTicket() } : {}) }, pinnedOrigin || undefined)
            .then((res: any) => {
                if (pinnedOrigin && (generation !== accountReadGeneration.current ||
                    currentInterface.current.mode !== 'forgot' ||
                    new URL(currentInterface.current.v3.state.apiOrigin).origin !== pinnedOrigin)) return;
                // The token is a normal login token — store it exactly the way
                // v3.login does, then finish the sign-in.
                I.v3.setToken(res.token);
                const url = new URL(window.location.href);
                url.searchParams.delete('forgot');
                url.searchParams.delete('recovery');
                if (url.searchParams.get('mode') === 'forgot') url.searchParams.delete('mode');
                window.history.replaceState(window.history.state, '', url);
                I.finishLogin();
            })
            .catch((e: any) => I.setStatus(e.message || String(e)));
    }

    I.recoverLink = function (link: string) {
        const request = ++recoveryLinkSequence.current;
        const generation = accountReadGeneration.current;
        const owns = () => request === recoveryLinkSequence.current &&
            generation === accountReadGeneration.current && currentInterface.current.mode === 'forgot';
        I.setStatus("Verifying your email link...");
        let origin: string;
        try {
            origin = recoveryDestination(contactHandoff.node, I.v3.state.apiOrigin);
        } catch {
            I.setStatus("This link belongs to another node. Open it in that node’s configured authenticator.");
            return Promise.resolve(false);
        }
        return v3PostAnon("recovery/link", { link }, origin)
            .then((res: any) => {
                if (!owns()) return false;
                recoveryLinkOrigin.current = origin;
                I.setRecoveryContact(res.contact);
                I.setRecoveryAccounts(res.accounts || []);
                I.setRecoveryVerifyToken(res.verify_token || "");
                I.setRecoveryStep("pick");
                I.setStatus(null);
                return true;
            })
            .catch(() => {
                if (!owns()) return false;
                I.setStatus("This link is unavailable, expired or already used. Request a new email code.");
                return false;
            });
    }

    I.isVerified = function () {
        return I.verified;
    }

    // True when the account has at least one recovery channel (phone verified
    // or email verified). Used by the recovery nudge banner to decide whether
    // to show. Email is not yet implemented (A20 bite b), so today only phone
    // + verified matters.
    I.hasRecoveryContact = function () {
        return !!(I.verified || (I.phone && I.phone.trim().length >= 7));
    }

    // ── v3 App contracts (per-app with per-service permissions) ──────────────

    // Load app contracts from the ClickHouse-backed API.
    I.v3ContractsLoad = function () {
        if (!currentInterface.current.auth) {
            I.setV3Contracts([]);
            return;
        }
        const owns = ownAccountRead('contracts');
        if (!owns()) return;
        v3Post('app-contracts/list', {})
            .then((contracts: any[]) => {
                if (!owns()) return;
                I.setV3Contracts(contracts || []);
            })
            .catch((e) => {
                if (!owns()) return;
                console.warn('v3 app-contracts/list failed:', e);
                I.setV3Contracts([]);
            });
    }

    // Add an app contract (one per app, with per-service permissions).
    I.addV3Contract = function (allowedOrigin: string, permissions: Record<string, string[]>) {
        return v3Post('app-contracts/add', {
            allowed_origin: allowedOrigin,
            permissions,
        }).then(() => {
            I.v3ContractsLoad();
        });
    }

    // Revoke an app contract (by origin, or by OAuth client_id) or all contracts.
    I.revokeV3Contract = function (allowedOrigin?: string, clientId?: string) {
        return v3Post('app-contracts/revoke', {
            ...(clientId ? { client_id: clientId } : allowedOrigin ? { allowed_origin: allowedOrigin } : {}),
        }).then(() => {
            I.v3ContractsLoad();
        });
    }

    // Cleanup stale contracts where allowed_origin is not a URL.
    I.cleanupV3Contracts = function () {
        return v3Post('app-contracts/cleanup', {}).then(() => {
            I.v3ContractsLoad();
        });
    }

    // ── OAuth 2.0 delegated access (D92) ─────────────────────────────────────

    // Look up an OAuth client's public fields (name + redirect URIs) — never
    // the secret. The consent screen (O8) uses this to show who's asking.
    I.oauthClientLookup = function (clientId: string) {
        return v3Post('oauth/clients/lookup', { client_id: clientId });
    }

    // Record the approval and mint the code. `redirect_to` takes the person
    // back to the app, which exchanges the code.
    I.oauthAuthorize = function (params: { client_id: string | null; redirect_uri: string | null; state: string | null; scope: string; code_challenge: string | null; code_challenge_method: string | null }) {
        return v3Post('oauth/authorize', {
            client_id: params.client_id || '',
            redirect_uri: params.redirect_uri || '',
            response_type: 'code',
            scope: params.scope,
            code_challenge: params.code_challenge,
            code_challenge_method: params.code_challenge_method,
            ...(params.state != null && { state: params.state }),
        });
    }

    // Check if an app contract exists for a given origin.
    I.hasV3Contract = function (allowedOrigin: string): boolean {
        return (I.v3Contracts || []).some(
            (c: any) => c.allowed_origin === allowedOrigin,
        );
    }

    // ── v3 Groups ──────────────────────────────────────────────────────

    // Load the groups the user belongs to (v3).
    I.v3GroupsLoad = function () {
        if (!currentInterface.current.auth) {
            I.setV3Groups([]);
            return;
        }
        const owns = ownAccountRead('groups');
        if (!owns()) return;
        v3Post('groups/list', {})
            .then((groups: any[]) => {
                if (!owns()) return;
                I.setV3Groups(groups || []);
            })
            .catch((e) => {
                if (!owns()) return;
                console.warn('v3 groups/list failed:', e);
                I.setV3Groups([]);
            });
    }

    // Load groups where the user has management permissions.
    I.v3GroupsManagesLoad = async function () {
        if (!currentInterface.current.auth) {
            I.setV3ManagedGroups([]);
            return [];
        }
        const owns = ownAccountRead('managed-groups');
        if (!owns()) return [];
        try {
            const groups = await v3Post('groups/manages', {});
            if (!owns()) return [];
            I.setV3ManagedGroups(groups || []);
            return groups || [];
        } catch (e) {
            if (!owns()) return [];
            console.warn('v3 groups/manages failed:', e);
            I.setV3ManagedGroups([]);
            return [];
        }
    }

    // Create a new group.
    I.v3CreateGroup = function (name: string, joinPolicy: string, roles: Record<string, unknown>[], members: { member_key: string; role?: string }[]) {
        return v3Post('groups/create', { name, join_policy: joinPolicy, roles, members });
    }

    // Join a v3 group (open or request policy).
    I.v3JoinGroup = function (groupId: string) {
        return v3Post('groups/join', { group_id: groupId });
    }

    // Leave a v3 group.
    I.v3LeaveGroup = function (groupId: string) {
        return v3Post('groups/leave', { group_id: groupId });
    }

    // Delete a v3 group (requires deleteGroup permission).
    I.v3DeleteGroup = function (groupId: string) {
        return v3Post('groups/delete', { group_id: groupId });
    }

    // Block a user from seeing content in a v3 group.
    I.v3BlockUserInGroup = function (blockedKey: string, groupId: string) {
        return v3Post('groups/block', { blocked_key: blockedKey, group_id: groupId });
    }

    // Unblock a user in a v3 group.
    I.v3UnblockUserInGroup = function (blockedKey: string, groupId: string) {
        return v3Post('groups/unblock', { blocked_key: blockedKey, group_id: groupId });
    }

    // Get detailed info for a single group.
    I.v3GetGroup = function (groupId: string) {
        return v3Post('groups/get', { group_id: groupId });
    }

    // Get all members of a group.
    I.v3GetGroupMembers = function (groupId: string) {
        return v3Post('groups/members/list', { group_id: groupId });
    }

    // Add a member to a group with a specific role.
    I.v3AddGroupMember = function (groupId: string, memberKey: string, role: string) {
        return v3Post('groups/members/add', { group_id: groupId, member_key: memberKey, role });
    }

    // Remove a member from a group.
    I.v3RemoveGroupMember = function (groupId: string, memberKey: string) {
        return v3Post('groups/members/remove', { group_id: groupId, member_key: memberKey });
    }

    // Invite a user to a group (they receive an invite with the offered role).
    I.v3InviteMember = function (groupId: string, memberKey: string, role: string) {
        return v3Post('groups/invite', { group_id: groupId, member_key: memberKey, role });
    }

    // Accept an invite to a group.
    I.v3AcceptInvite = function (groupId: string) {
        return v3Post('groups/accept-invite', { group_id: groupId });
    }

    // Decline an invite to a group.
    I.v3DeclineInvite = function (groupId: string) {
        return v3Post('groups/decline-invite', { group_id: groupId });
    }

    // Update group settings (join policy, roles, discoverable).
    I.v3UpdateGroup = function (groupId: string, opts?: { join_policy?: string; roles?: Record<string, unknown>[]; discoverable?: boolean }) {
        const payload: Record<string, any> = { group_id: groupId };
        if (opts?.join_policy) payload.join_policy = opts.join_policy;
        if (opts?.roles) payload.roles = opts.roles;
        if (opts?.discoverable !== undefined) payload.discoverable = opts.discoverable;
        return v3Post('groups/update', payload);
    }

    // Toggle sharing for a group (pause sharing without leaving).
    I.v3SetSharing = function (groupId: string, enabled: boolean) {
        return v3Post('groups/sharing/set', { group_id: groupId, enabled });
    }

    // Block a user entirely (user-wide blacklist).
    I.v3BlockUser = function (blockedKey: string) {
        return v3Post('block', { blocked_key: blockedKey });
    }

    // Unblock a user (user-wide).
    I.v3UnblockUser = function (blockedKey: string) {
        return v3Post('unblock', { blocked_key: blockedKey });
    }

    // Derive v3 permissions from a whitelist.
    // Whitelist entries are { username, provider, <action>: true } — extract
    // the action keys (read, create, update, delete, etc.) and map them to
    // v3 permission names (readAll, create, updateOwn, deleteOwn, ...).
    function whitelistToPermissions(entries: any[]): string[] {
        const actionSet = new Set<string>();
        (Array.isArray(entries) ? entries : []).forEach((e: any) => {
            if (!e || typeof e !== 'object') return;
            const meta = new Set(['username', 'provider', 'anchor', 'allowed', 'denied']);
            Object.keys(e).forEach((k) => {
                if (!meta.has(k) && e[k] === true) actionSet.add(k);
            });
        });
        const map: Record<string, string> = {
            read: 'readAll',
            create: 'create',
            update: 'updateOwn',
            updateAll: 'updateAll',
            delete: 'deleteOwn',
            deleteAll: 'deleteAll',
            hide: 'hideAll',
            manageRoles: 'manageRoles',
            assignRoles: 'assignRoles',
            revokeRoles: 'revokeRoles',
        };
        const perms: string[] = [];
        actionSet.forEach((a) => {
            const mapped = map[a];
            if (mapped && !perms.includes(mapped)) perms.push(mapped);
        });
        if (perms.length === 0 && actionSet.size > 0) perms.push('readAll');
        return perms;
    }

// Merge the permissions object from an app contract into an existing contract's
// permissions (if any), then upsert the v3 contract in place.
//
// D42 fix: this used to do add → REVOKE (a tombstone dance) when a contract
// already existed. After a revoke the latest row is the TOMBSTONE, so the
// dedup-then-filter read (v3ContractsLoad — which the consent filter and the
// auto-complete depend on) doesn't see the re-grant: the popup re-renders the
// contract instead of settling, and the fix-access re-approve never restores
// access. `add_app_contract` upserts in place (one row per app, latest
// permissions win), so a re-grant is visible immediately — matching the API
// floor path (app-contracts/add) the anti-tests drive.
function applyACR(cr: any) {
    const origin = cr.app_origin;
    const newPerms: Record<string, string[]> = cr.permissions || {};

    const existing = (I.v3Contracts || []).find(
        (c: any) => c.allowed_origin === origin,
    );

    const mergedPerms: Record<string, string[]> = {};
    if (existing) {
        const existingPerms: Record<string, string[]> = existing.permissions || {};
        for (const [svc, ops] of Object.entries(existingPerms)) {
            if (!newPerms[svc]) mergedPerms[svc] = ops;
        }
    }
    for (const [svc, ops] of Object.entries(newPerms)) {
        mergedPerms[svc] = ops;
    }

    const perms = existing ? mergedPerms : newPerms;

    return I.addV3Contract(origin, perms);
}

    // Execute a group contract — the authenticator is the trusted party.
    function applyGCR(cr: any) {
        const action = cr.action || 'create_group';
        const decoded = I.v3?.readToken?.();
        const username = decoded?.username || decoded?.sub || '';
        const provider = decoded?.provider || '';

        if (action === 'update_group') {
            const groupId = cr.group_id;
            if (!groupId) throw new Error('CR update_group: missing group_id');
            return I.v3UpdateGroup(groupId, {
                join_policy: cr.join_policy,
                roles: cr.roles,
            }).then(() => {
                I.v3GroupsLoad?.();
                I.v3GroupsManagesLoad?.();
            });
        }

        const name = cr.name || `group-${Date.now()}`;
        const groupId = `${provider}/groups/users/${username}/${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

        const roles = cr.roles || [
            { name: 'owner', permissions: { '*': ['readAll', 'create', 'updateOwn', 'updateAll', 'deleteOwn', 'deleteAll', 'hideAll'], group: ['manageRoles', 'assignRoles', 'revokeRoles', 'deleteGroup'] } },
            { name: 'member', permissions: { posts: ['readAll', 'create', 'updateOwn', 'deleteOwn'], comments: ['readAll', 'create', 'updateOwn', 'deleteOwn'] } },
        ];

        const members = cr.members || [{ member_key: username, role: 'owner' }];

        return I.v3CreateGroup(
            name,
            cr.join_policy || 'invite_only',
            roles,
            members
        ).then(() => {
            I.v3GroupsLoad?.();
            I.v3GroupsManagesLoad?.();
        });
    }

    // Send contract response back to the requesting app window
    function resetConsentIdentity() {
        resetAnalytics();
        handoffGeneration.current++;
        resetAccountReads();
        const batch = consentBatch.current;
        // Unstarted requests can still be reviewed as the chosen account.
        // Dispatched/partly decided indexed batches must be retried by the app.
        if (batch && (batch.emptySettled || batch.handedOff || batch.rows.some((row: any) => row._consent.started || row._consent.settled))) cancelConsent('Account changed');
        I.setV3Contracts([]);
        grantsPrincipal.current = null;
    }

    function cancelConsent(reason: string) {
        const batch = consentBatch.current;
        consentBatch.current = null;
        if (!batch) return;
        console.log('[auth-ui] cancelling consent batch:', reason);
        for (const row of batch.rows) {
            sendContractResponse(row, 'error', [reason]);
            row._consent.settled = true;
        }
        settleEmptyBatch(batch, 'error');
        I.setPendingContracts([]);
        // Keep the credential-login roundtrip alive even after consent itself
        // terminates. The caller must retry a cancelled indexed consent request.
        I.setUserConfirmed(false);
    }

    function settleEmptyBatch(batch: any, status: string) {
        if (!batch.requestId || batch.rows.length || batch.emptySettled) return;
        batch.emptySettled = true;
        try {
            batch.source.postMessage({ type: 'contract_response', requestId: batch.requestId, status, contractCount: 0 }, batch.origin);
        } catch { console.warn('[auth-ui] empty consent response could not be delivered'); }
    }

    // This is the same inclusion predicate used by the consent view, not an
    // origin-only shortcut. An existing grant never confirms an identity.
    I.isContractGranted = function (contract: any): boolean {
        if (contract.kind !== 'app') return false;
        if (grantsPrincipal.current !== principal()) return false;
        const existing = (I.v3Contracts || []).find((c: any) => c.allowed_origin === (contract.app_origin || contract.allowed_origin));
        if (!existing) return false;
        return Object.entries(contract.permissions || {}).every(([service, ops]) =>
            (ops as string[]).every(perm => (existing.permissions?.[service] || []).includes(perm)));
    };

    I.completeConsent = function () {
        if (!I.auth || (!I._expectedUser && !I._userConfirmed)) return false;
        const username = I.v3.readToken?.()?.username;
        if (I._expectedUser && I._expectedUser !== username) return false;
        const batch = consentBatch.current;
        if (!batch) return true;
        for (const row of batch.rows) {
            if (!row._consent.started && !row._consent.settled && I.isContractGranted(row))
                sendContractResponse(row, 'approved');
        }
        if (batch.rows.some((row: any) => !row._consent.settled)) return false;
        settleEmptyBatch(batch, 'approved');
        return true;
    };

    I.skipConsent = function () {
        const batch = consentBatch.current;
        if (batch?.rows.some((row: any) => row._consent.started)) {
            I.setStatus('Wait for the current request to finish.');
            return;
        }
        for (const row of batch?.rows || []) sendContractResponse(row, 'denied');
        if (batch) settleEmptyBatch(batch, 'denied');
        I.setUserConfirmed(true);
        I.setPendingContracts([]);
        I.goToApp();
    };

    function sendContractResponse(contract: any, status: string, errors?: string[]) {
        const windowSource = contract._windowSource;
        const owner = contract._consent;
        if (owner?.settled) return;
        if (owner) {
            // Preserve retries for old clients; an indexed terminal error needs
            // a fresh request, never a later approval under the same ID.
            owner.settled = status !== 'error' || !!owner.requestId;
            owner.started = false;
        }
        console.log('[auth-ui] sendContractResponse — status:', status, 'errors:', errors)
        if (!windowSource) {
            console.warn('[auth-ui] sendContractResponse — no windowSource, cannot send response')
            return
        }
        try {
            const target = owner?.requestId ? owner.origin : '*';
            if (isPostableWindow(windowSource)) {
                const payload = { type: 'contract_response', status, errors,
                    ...(owner?.requestId ? { requestId: owner.requestId, contractIndex: owner.index } : {}), }
                console.log('[auth-ui] sendContractResponse — posting:', JSON.stringify(payload))
                windowSource.postMessage(payload, target);
            } else {
                console.warn('[auth-ui] sendContractResponse — source is not a Window:', windowSource)
            }
        } catch (err) {
            console.error('[auth-ui] sendContractResponse — postMessage failed (window closed?):', err)
        }
    }

    // Apply a single contract (app or group) and send the response back to the
    // opener. Shared by approveContract (single) and approveAll (batch) so the
    // two forks can't diverge — approve-all used to drop the app-contract
    // response entirely, so the opener's callback only fired late, mis-delivered
    // from the group's response. Re-throws on failure so the caller can react.
    function approveOne(contract: any): Promise<void> | null {
        const owner = contract._consent;
        if (owner && (owner.batch !== consentBatch.current || owner.started || owner.settled)) return null;
        if (owner) owner.started = true;
        const account = principal();
        let apply;
        try { apply = contract.kind === 'group' ? applyGCR(contract) : applyACR(contract); }
        catch (e) { apply = Promise.reject(e); }
        return Promise.resolve(apply)
            .then(() => {
                if (owner?.settled) return;
                if (account !== principal()) {
                    cancelConsent('Account changed');
                    return;
                }
                // Approving a contract is an identity confirmation (the user is
                // acting as this account) — let the popup settle once the pending
                // list empties, even when the opener is signed out.
                if (!owner || owner.batch === consentBatch.current) I.setUserConfirmed(true);
                sendContractResponse(contract, 'approved');
            })
            .catch((e: any) => {
                sendContractResponse(contract, 'error', [e.message || String(e)]);
                throw e;
            });
    }

    // Approve a single contract (app or group).
    I.approveContract = function (contract: any) {
        const operation = approveOne(contract);
        if (!operation) return;
        console.log('[auth-ui] approveContract — kind:', contract.kind, 'origin:', contract.app_origin)
        I.setStatus(contract.kind === 'group' ? "Creating group..." : "Allowing app permissions...");
        operation
            .then(() => {
                if (contract._consent && contract._consent.batch !== consentBatch.current) return;
                console.log('[auth-ui] approveContract — applied successfully')
                I.setStatus(contract.kind === 'group' ? "Group created!" : "App permissions allowed!");
                if (contract.kind === 'app') I.v3ContractsLoad?.();
                I.removePendingContract(contract);
                const completedBatch = consentBatch.current;
                setTimeout(() => { if (consentBatch.current === completedBatch) I.setStatus(null); }, 2000);
            })
            .catch((e) => {
                if (contract._consent && contract._consent.batch !== consentBatch.current) return;
                if (contract._consent?.requestId) I.removePendingContract(contract);
                console.error('[auth-ui] approveContract — failed:', e)
                I.setStatus((contract.kind === 'group' ? "Failed to create group: " : "Failed to approve: ") + (e.message || String(e)));
            });
    }

    // Remove a single contract from the pending list (after approve or deny).
    I.removePendingContract = function (contract: any) {
        const source = contract._source;
        I.setPendingContracts((prev: any[]) => {
            if (contract._consent) return prev.filter(c => c._consent !== contract._consent);
            if (source) {
                return prev.filter((c: any) => c._source !== source);
            }
            if (contract.kind === 'app') {
                return prev.filter((c: any) => c.app_origin !== contract.app_origin);
            }
            return prev.filter((c: any) => c.action !== contract.action || c.app_origin !== contract.app_origin);
        });
    }

    // Deny a contract — just remove it from the pending list.
    I.denyContract = function (contract: any) {
        const owner = contract._consent;
        if (owner && (owner.batch !== consentBatch.current || owner.started || owner.settled)) return;
        console.log('[auth-ui] denyContract — kind:', contract.kind, 'origin:', contract.app_origin)
        // Denying is also an identity confirmation — let the popup settle once
        // the pending list empties (the "continue without sharing" path).
        I.setUserConfirmed(true);
        I.removePendingContract(contract);
        sendContractResponse(contract, 'denied');
        I.setStatus("Request denied.");
    }

    // Approve every pending contract in one shot, then return to the app.
    I.approveAll = function () {
        if (!I.pendingContracts || I.pendingContracts.length === 0) { I.goToApp(); return; }
        const batch = consentBatch.current;
        I.setStatus("Approving all…");
        // approveOne sends each contract's own response (approve-all used to
        // drop the app-contract response — see the helper's comment).
        const work = I.pendingContracts.map((contract: any) => {
            if (!contract._consent?.started && !contract._consent?.settled && I.isContractGranted(contract)) {
                I.setUserConfirmed(true);
                sendContractResponse(contract, 'approved');
                I.removePendingContract(contract);
                return { contract, operation: Promise.resolve() };
            }
            return { contract, operation: approveOne(contract) };
        })
            .filter((entry: any) => entry.operation);
        if (!work.length) return;
        Promise.allSettled(work.map((entry: any) => entry.operation))
            .then((results) => {
                if (consentBatch.current !== batch) return;
                results.forEach((result, index) => {
                    if (result.status === 'fulfilled' || work[index].contract._consent?.settled)
                        I.removePendingContract(work[index].contract);
                });
                I.v3ContractsLoad?.();
                I.v3GroupsLoad?.();
                I.v3GroupsManagesLoad?.();
                if (results.some(result => result.status === 'rejected')) {
                    // The real reason (the API's `detail`, e.g. "incorrect
                    // token") goes in the on-screen status, not just the
                    // console — the death-loop report's screen showed only
                    // this generic line, which names no cause to fix.
                    const failed = results.find(
                        (result): result is { status: 'rejected'; reason: any } => result.status === 'rejected',
                    );
                    const detail = failed?.reason?.message || (failed?.reason ? String(failed.reason) : '');
                    I.setStatus("Some requests failed" + (detail ? `: ${detail}` : "") + ". Start a new request from the app.");
                    return;
                }
                if (I.pendingContracts.some((c: any) => c._consent && !c._consent.settled)) return;
                I.setStatus(null);
                I.goToApp();
            })
            .catch((e: any) => I.setStatus("Failed to approve all: " + (e.message || String(e))));
    }

    // Legacy aliases — keep old names working for tests + existing callers
    I.pendingACRs = I.pendingContracts;
    I.setPendingACRs = I.setPendingContracts;
    I.approveACR = (c: any) => I.approveContract({ ...c, kind: c.kind || 'app' });
    I.denyACR = (c: any) => I.denyContract({ ...c, kind: c.kind || 'app' });
    I.removePendingACR = (c: any) => I.removePendingContract({ ...c, kind: c.kind || 'app' });

    I.goToApp = function () {
        const batch = consentBatch.current;
        const account = principal();
        if (batch?.requestId) {
            if (batch.handedOff || !I.completeConsent()) return;
            batch.handedOff = true;
        }
        const token = I.v3.state?.token;
        const handoffNone = I._handoff === 'none';
        console.log('[auth-ui] goToApp — token:', token ? 'present' : 'none', 'handoff:', handoffNone ? 'none' : 'token', 'window.opener:', window.opener ? 'present' : 'none')
        if (token && window.opener && !handoffNone) {
            try {
                const referrer = document.referrer;
                let target: string | null = null;
                if (referrer) {
                    try {
                        const parsed = new URL(referrer);
                        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
                            target = parsed.origin;
                        }
                    } catch { }
                }
                if (!target || target === 'null') {
                    console.error('[auth-ui] goToApp — refusing token postMessage without valid http(s) referrer:', referrer)
                    I.setStatus("Could not verify calling app origin.");
                    return;
                }
                console.log('[auth-ui] goToApp — sending auth token to opener, target:', target, 'referrer:', referrer)
                I.setStatus("Connecting…");
                window.opener.postMessage({ type: 'auth', token }, target);
                // D42: each popup is self-contained — after handing back the
                // token, close. (The group contract, if needed, is a separate
                // lazy popup opened from a button click.) The short delay lets
                // the token message deliver before the window goes away.
                console.log('[auth-ui] goToApp — auth token sent, closing popup (self-contained)')
                const generation = ++handoffGeneration.current;
                setTimeout(() => {
                    if (handoffGeneration.current !== generation || consentBatch.current !== batch ||
                        principal() !== account || currentInterface.current.v3.state?.token !== token) {
                        console.log('[auth-ui] goToApp — ignoring stale popup close');
                        return;
                    }
                    window.close();
                }, 300);
            } catch (err) {
                console.error('[auth-ui] goToApp — postMessage failed:', err)
                I.setStatus("Failed to connect to app.");
            }
        } else if (window.opener) {
            // handoff=none (consent-only popup, e.g. the lazy group contract)
            // or no token — the opener already has what it needs; just close.
            console.log('[auth-ui] goToApp — closing popup (handoff:', handoffNone ? 'none' : 'no token', ')')
            window.close();
        } else {
            console.log('[auth-ui] goToApp — no opener, not closing')
        }
    }

    I.sendToken = function () {
        I.goToApp();
    }

    // v4 features — not available in v3
    I.deleteService = function (_serviceName: string) {
        I.setStatus("Service deletion is a v4 feature.");
    }

    I.wipeServiceData = function (_serviceName: string) {
        I.setStatus("Data wiping is a v4 feature.");
    }

    I.signup = function (provider: string, username: string, password: string, retype: string, betacode: string, contact: string) {
        if (password !== retype) {
            I.setStatus("Failed to Sign Up : Passwords do not match.");
            return;
        }
        else if (username === "" || password === "") {
            I.setStatus("Failed to Sign Up : Must not leave username or password blank");
            return;
        }
        // Contact (D61): phone OR email. The node's `require_contact` config
        // decides server-side whether one is required — the unauthenticated
        // signup screen has no public config read, so we validate format here
        // (a non-empty contact that looks like a phone or an email) and let
        // the server enforce the requirement.
        const c = (contact || "").trim();
        const isEmail = c.includes("@");
        const isPhone = c.replace(/[^\d]/g, "").length >= 7;
        if (c && !isEmail && !isPhone) {
            I.setStatus("Enter a valid phone number or email");
            return;
        }
        I.setStatus("Signing Up ...");
        I.v3
            .signup(username, password, isEmail ? undefined : c || undefined, isEmail ? c || undefined : undefined, ...(acquisitionTicket() ? [acquisitionTicket()] : []))
            .then(() =>
                I.login(provider, username, password)
            )
            .catch((error) =>
                I.setStatus("Failed to Sign Up : " + (error.message || String(error)))
            );
    }

    I.sendCode = function () {
        I.setStatus("Sending code...");
        I.v3
            .sendCode()
            .then(() => I.setStatus("Code sent!"))
            .catch((e: any) => I.setStatus("Failed to send code: " + (e?.message || String(e))));
    }

    I.verifyCode = function (code: string) {
        I.setStatus("Verifying code...");
        I.v3
            .verifyPhone(code)
            .then(() => {
                I.setVerified(true);
                I.setStatus("Phone verified! Reloading...");
                setTimeout(() => {
                    I.servicesLoad();
                    I.setStatus(null);
                }, 1000);
            })
            .catch((e: any) => I.setStatus("Verification failed: " + (e?.message || String(e))));
    }

    I.changePassword = function (currentPass: string, newPass: string, retypeNewPass: string) {
        if (newPass !== retypeNewPass) {
            I.setStatus("Passwords do not match.");
            return;
        }
        I.setStatus("Changing password...");
        I.v3
            .changePassword(currentPass, newPass)
            .then(() => {
                I.setStatus("Password changed!");
                setTimeout(() => I.setStatus(null), 2000);
            })
            .catch((e) => I.setStatus("Failed: " + (e.message || String(e))));
    }

    // v4 features — not available in v3
    I.manageBusiness = function () {
        I.setStatus("Business management is a v4 feature.");
    }

    I.businessLogin = function () {
        I.setStatus("Business login is a v4 feature.");
    }

    const [, authTick] = React.useState(0);
    const [, acrTick] = React.useState(0);

    React.useEffect(() => {
        if (I.auth) {
            I.servicesLoad();
        }
    }, [authTick])

    React.useEffect(() => {
        if (I.auth) {
            I.servicesLoad();
        }
    }, [acrTick])

    React.useEffect(() => {
        const referrer = window.document.referrer;
        if (referrer) {
            try {
                if (new URL(referrer).origin !== window.location.origin) {
                    I._hasReferrer = true;
                }
            } catch { }
        }
    }, [])

    // Vault the RESTORED session once, so the live account is always a one-tap
    // switch in the picker — even if it was never vaulted by a login in this
    // browser (e.g. the token came from a prior session). Idempotent: vaulting
    // the same (provider, username) just re-orders it to the front.
    React.useEffect(() => {
        const who = I.v3?.readToken?.();
        if (who?.username && who?.provider) {
            const token = I.v3.state?.token;
            if (token) {
                vaultToken({ username: who.username, provider: who.provider, token });
            }
        }
    }, [])

    const originalSetAuth = I.setAuth.bind(I);
    I.setAuth = function (val: boolean) {
        originalSetAuth(val);
        authTick(n => n + 1);
    }

    const originalSetPendingACRs = I.setPendingACRs.bind(I);
    I.setPendingACRs = function (val: any) {
        originalSetPendingACRs(val);
        acrTick(n => n + 1);
    }

    I.accountReadGeneration = accountReadGeneration.current;
    I.ownAccountRead = ownAccountRead;
    return I;
}

export default useInterface;

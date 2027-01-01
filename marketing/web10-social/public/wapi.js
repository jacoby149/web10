(() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  function __accessProp(key) {
    return this[key];
  }
  var __toCommonJS = (from) => {
    var entry = (__moduleCache ??= new WeakMap).get(from), desc;
    if (entry)
      return entry;
    entry = __defProp({}, "__esModule", { value: true });
    if (from && typeof from === "object" || typeof from === "function") {
      for (var key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(entry, key))
          __defProp(entry, key, {
            get: __accessProp.bind(from, key),
            enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable
          });
    }
    __moduleCache.set(from, entry);
    return entry;
  };
  var __moduleCache;
  var __returnValue = (v) => v;
  function __exportSetter(name, newValue) {
    this[name] = __returnValue.bind(null, newValue);
  }
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, {
        get: all[name],
        enumerable: true,
        configurable: true,
        set: __exportSetter.bind(all, name)
      });
  };

  // src/browser.ts
  var exports_browser = {};
  __export(exports_browser, {
    default: () => browser_default
  });

  // src/http.ts
  class Web10Error extends Error {
    status;
    details;
    constructor(message, status, details) {
      super(message);
      this.name = "Web10Error";
      this.status = status;
      this.details = details;
    }
  }
  function extractDetail(text) {
    if (!text)
      return null;
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return null;
    }
    if (typeof data !== "object" || data === null)
      return null;
    const detail = data.detail;
    if (typeof detail === "string" && detail.trim())
      return detail;
    if (Array.isArray(detail)) {
      const parts = detail.map((d) => {
        const item = d;
        return typeof item?.msg === "string" ? item.msg : null;
      });
      const joined = parts.filter(Boolean).join("; ");
      if (joined)
        return joined;
    }
    return null;
  }
  function httpError(status, statusText, body) {
    const detail = extractDetail(body);
    const fallback = `Request failed: ${status} ${statusText}`.trim();
    return new Web10Error(detail ?? fallback, status, body || undefined);
  }
  async function authPost(url, body, credentials) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      ...credentials ? { credentials } : {}
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw httpError(res.status, res.statusText, text);
    }
    return res.json();
  }
  async function authGet(url, params, credentials) {
    const qs = new URLSearchParams;
    for (const [k, v] of Object.entries(params ?? {})) {
      if (v != null)
        qs.set(k, String(v));
    }
    const sep = url.includes("?") ? "&" : "?";
    const full = qs.toString() ? `${url}${sep}${qs.toString()}` : url;
    const res = await fetch(full, {
      method: "GET",
      headers: { Accept: "application/json" },
      ...credentials ? { credentials } : {}
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw httpError(res.status, res.statusText, text);
    }
    return res.json();
  }

  // src/popup.ts
  var authPopup = null;
  var expectedOrigin = null;
  function trackAuthPopup(popup, url) {
    authPopup = popup;
    expectedOrigin = null;
    try {
      if (popup)
        expectedOrigin = new URL(url, window.location?.href).origin;
    } catch {}
  }
  function isAuthPopupMessage(event) {
    return authPopup !== null && expectedOrigin !== null && expectedOrigin !== "null" && event.source === authPopup && event.origin === expectedOrigin;
  }
  function isPopupMessage(event, source, url) {
    if (!source || !url)
      return false;
    try {
      const origin = new URL(url, window.location?.href).origin;
      return origin !== "null" && event.source === source && event.origin === origin;
    } catch {
      return false;
    }
  }

  // src/token.ts
  function cookieDict() {
    if (typeof document === "undefined")
      return {};
    return document.cookie.split(";").reduce((res, c) => {
      const eq = c.indexOf("=");
      if (eq === -1)
        return res;
      const key = c.substring(0, eq).trim();
      const val = c.substring(eq + 1).trim();
      let value;
      try {
        value = JSON.parse(decodeURIComponent(val));
      } catch {
        value = decodeURIComponent(val);
      }
      Object.defineProperty(res, key, { value, enumerable: true, writable: true, configurable: true });
      return res;
    }, {});
  }
  function readTokenCookie() {
    const cookies = cookieDict();
    if (!Object.hasOwn(cookies, "token"))
      return null;
    const raw = cookies["token"];
    if (!raw)
      return null;
    try {
      return typeof raw === "string" ? raw : String(raw);
    } catch {
      return null;
    }
  }
  function setTokenCookie(token, maxAgeDays = 60) {
    if (typeof document === "undefined")
      return;
    const age = 3600 * 24 * maxAgeDays;
    const secure = typeof location !== "undefined" && location.protocol === "https:" ? "Secure;" : "";
    document.cookie = `token=${token};${secure}path=/;max-age=${age};SameSite=Lax;`;
  }
  function scrubTokenCookie() {
    if (typeof document === "undefined")
      return;
    document.cookie = "token=;max-age=-1;path=/;";
  }
  function decodeJwt(token) {
    if (!token)
      return null;
    try {
      const parts = token.split(".");
      if (parts.length < 2)
        return null;
      return JSON.parse(atob(parts[1]));
    } catch {
      return null;
    }
  }
  function isTokenExpired(token) {
    const payload = decodeJwt(token);
    if (!payload || !payload.expires)
      return false;
    const expiresMs = Date.parse(payload.expires);
    if (Number.isNaN(expiresMs))
      return false;
    return Date.now() >= expiresMs;
  }

  // src/v3.ts
  function diffGroupContract(spec, current) {
    const curRoles = new Map((current.roles ?? []).map((r) => [r.name, r]));
    const curMemberKeys = new Set((current.members ?? []).map((m) => m.member_key));
    const curTags = new Set(current.tags ?? []);
    const missingRoles = [];
    const rolePermissionGaps = [];
    for (const role of spec.roles) {
      const actual = curRoles.get(role.name);
      if (!actual) {
        missingRoles.push(role);
        continue;
      }
      for (const [service, ops] of Object.entries(role.permissions ?? {})) {
        const have = new Set(actual.permissions?.[service] ?? []);
        for (const op of ops ?? []) {
          if (!have.has(op) && !rolePermissionGaps.some((g) => g.role === role.name && g.service === service && g.op === op)) {
            rolePermissionGaps.push({ role: role.name, service, op });
          }
        }
      }
    }
    const missingMembers = (spec.members ?? []).filter((m) => !curMemberKeys.has(m.member_key));
    const joinPolicyDrifted = spec.join_policy != null && current.join_policy != null && current.join_policy !== spec.join_policy;
    const missingTags = (spec.tags ?? []).filter((t) => !curTags.has(t));
    return {
      missingRoles,
      rolePermissionGaps,
      missingMembers,
      joinPolicyDrifted,
      missingTags,
      inSync: missingRoles.length === 0 && rolePermissionGaps.length === 0 && missingMembers.length === 0 && !joinPolicyDrifted && missingTags.length === 0
    };
  }
  function mergeGroupRolesForReconcile(currentRoles, specRoles, diff) {
    const merged = (currentRoles ?? []).map((r) => ({
      ...r,
      permissions: { ...r.permissions }
    }));
    const byName = new Map(merged.map((r) => [r.name, r]));
    for (const gap of diff.rolePermissionGaps) {
      const role = byName.get(gap.role);
      if (!role)
        continue;
      const ops = role.permissions[gap.service] ?? (role.permissions[gap.service] = []);
      if (!ops.includes(gap.op))
        ops.push(gap.op);
    }
    for (const role of diff.missingRoles) {
      merged.push({ name: role.name, permissions: { ...role.permissions } });
    }
    return merged;
  }
  function createV3Client(options = {}) {
    const apiOrigin = options.apiOrigin ?? "https://api.web10.app";
    const rtcServer = options.rtcServer ?? "rtc.web10.app";
    const state = {
      apiOrigin,
      token: options.token ?? readTokenCookie(),
      rtcServer,
      iceServers: options.iceServers,
      credentials: options.credentials
    };
    function post(url, body) {
      return state.credentials ? authPost(url, body, state.credentials) : authPost(url, body);
    }
    function get(url, params) {
      return state.credentials ? authGet(url, params, state.credentials) : authGet(url, params);
    }
    const indexMisses = new Map;
    async function v3Post(action, body) {
      const token = state.token ?? readTokenCookie();
      if (!token) {
        throw new Web10Error("No token available. Call login() or setToken() first.", 401);
      }
      return post(`${apiOrigin}/v3/${action}`, { ...body, token });
    }
    function resolveAppRegisterUrl() {
      const rawUrl = window.location.href.split(/[?#]/)[0];
      const fallback = rawUrl.replace(/\/index\.html$/, "/");
      if (typeof document === "undefined" || typeof document.querySelector !== "function") {
        return fallback;
      }
      try {
        const manifestHref = document.querySelector('link[rel="manifest"]')?.getAttribute("href")?.trim();
        if (!manifestHref)
          return fallback;
        const pageUrl = new URL(window.location.href);
        const base = document.baseURI || window.location.href;
        const manifestUrl = new URL(manifestHref, base);
        if (manifestUrl.protocol !== "http:" && manifestUrl.protocol !== "https:" || manifestUrl.origin !== pageUrl.origin) {
          return fallback;
        }
        manifestUrl.search = "";
        manifestUrl.hash = "";
        const lastSlash = manifestUrl.pathname.lastIndexOf("/");
        manifestUrl.pathname = lastSlash >= 0 ? manifestUrl.pathname.slice(0, lastSlash + 1) : "/";
        return manifestUrl.href;
      } catch {
        return fallback;
      }
    }
    function pingAppRegister() {
      if (typeof window === "undefined" || typeof window.location?.href !== "string")
        return;
      try {
        const token = state.token ?? readTokenCookie();
        const url = resolveAppRegisterUrl();
        const body = { url };
        if (token)
          body.token = token;
        fetch(`${apiOrigin}/v3/apps/register`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body }),
          ...state.credentials ? { credentials: state.credentials } : {}
        }).catch(() => {});
      } catch {}
    }
    let lastClientId = null;
    function currentClientId() {
      const payload = state.token ? decodeJwt(state.token) : null;
      const cid = payload?.client_id ?? null;
      if (cid)
        lastClientId = cid;
      return cid;
    }
    function readRefreshTokenCookie() {
      const raw = cookieDict()["refresh_token"];
      return typeof raw === "string" && raw ? raw : null;
    }
    function setRefreshTokenCookie(token) {
      if (typeof document === "undefined")
        return;
      if (!token) {
        document.cookie = "refresh_token=;max-age=-1;path=/;";
        return;
      }
      const age = 3600 * 24 * 60;
      const secure = typeof location !== "undefined" && location.protocol === "https:" ? "Secure;" : "";
      document.cookie = `refresh_token=${encodeURIComponent(token)};${secure}path=/;max-age=${age};SameSite=Lax;`;
    }
    const oauthState = { refresh_token: readRefreshTokenCookie() };
    async function oauthTokenRequest(body) {
      const res = await post(`${apiOrigin}/v3/oauth/token`, body);
      this.setToken(res.access_token);
      currentClientId();
      oauthState.refresh_token = res.refresh_token || null;
      setRefreshTokenCookie(res.refresh_token || null);
      return res;
    }
    const oauth = {
      authorize(options2) {
        const clientId = options2.clientId.trim().toLowerCase();
        if (!clientId)
          throw new Web10Error("oauth: clientId is required", 400);
        if (!options2.redirectUri)
          throw new Web10Error("oauth: redirectUri is required", 400);
        if (!options2.scope?.trim())
          throw new Web10Error("oauth: scope is required", 400);
        const params = new URLSearchParams({
          oauth: "1",
          client_id: clientId,
          redirect_uri: options2.redirectUri,
          response_type: "code",
          scope: options2.scope
        });
        if (options2.state != null)
          params.set("state", options2.state);
        const host = apiOrigin.replace(/^https?:\/\//, "").split("/")[0];
        const authHost = host.replace(/^[^.]*\./, "auth.");
        const protocol = typeof location !== "undefined" ? location.protocol : "https:";
        const authOrigin = options2.authOrigin ?? `${protocol}//${authHost}`;
        const url = `${authOrigin}/?${params.toString()}`;
        const inBrowser = typeof window !== "undefined" && typeof window.open === "function";
        if (!inBrowser || options2.openPopup === false) {
          return Promise.resolve({ url });
        }
        return new Promise((resolve, reject) => {
          const popup = window.open(url, "web10-oauth-consent", "width=480,height=720,scrollbars=yes");
          if (!popup) {
            reject(new Web10Error("Popup blocked — allow popups and try again", 400));
            return;
          }
          let settled = false;
          let poll = null;
          const cleanup = () => {
            if (poll)
              clearInterval(poll);
          };
          const fail = (message) => {
            if (settled)
              return;
            settled = true;
            cleanup();
            reject(new Web10Error(message, 400));
          };
          const succeed = (code, state2) => {
            if (settled)
              return;
            settled = true;
            cleanup();
            resolve({ code, state: state2 });
          };
          poll = setInterval(() => {
            let href = "";
            try {
              href = popup.location?.href ?? "";
            } catch {
              return;
            }
            if (!href)
              return;
            if (popup.closed) {
              setTimeout(() => fail("Consent window closed"), 250);
              return;
            }
            try {
              const u = new URL(href);
              const code = u.searchParams.get("code");
              if (code) {
                succeed(code, u.searchParams.get("state"));
                return;
              }
              const error = u.searchParams.get("error");
              if (error) {
                fail(error === "access_denied" ? "Consent denied by the user" : `OAuth error: ${error}`);
              }
            } catch {}
          }, 500);
          setTimeout(() => fail("Consent timed out"), options2.timeoutMs ?? 60000);
        });
      },
      exchangeCode(code, redirectUri, opts) {
        if (!code)
          throw new Web10Error("oauth: code is required", 400);
        if (!opts?.clientSecret)
          throw new Web10Error("oauth: clientSecret is required", 400);
        const cid = lastClientId ?? currentClientId();
        if (!cid)
          throw new Web10Error("No delegated token in use — run authorize() + exchangeCode() first.", 401);
        return oauthTokenRequest.call(client, {
          grant_type: "authorization_code",
          client_id: cid,
          client_secret: opts.clientSecret,
          code,
          redirect_uri: redirectUri
        });
      },
      refresh(opts) {
        if (!opts?.clientSecret)
          throw new Web10Error("oauth: clientSecret is required", 400);
        const stored = oauthState.refresh_token ?? readRefreshTokenCookie();
        if (!stored)
          throw new Web10Error("No refresh token stored. Run authorize() + exchangeCode() first.", 401);
        const cid = lastClientId ?? currentClientId();
        if (!cid)
          throw new Web10Error("No delegated token in use — run authorize() + exchangeCode() first.", 401);
        return oauthTokenRequest.call(client, {
          grant_type: "refresh_token",
          client_id: cid,
          client_secret: opts.clientSecret,
          refresh_token: stored
        });
      },
      getRefreshToken() {
        return oauthState.refresh_token ?? readRefreshTokenCookie();
      },
      setRefreshToken(token) {
        oauthState.refresh_token = token;
        setRefreshTokenCookie(token);
      }
    };
    const client = {
      get state() {
        return { ...state };
      },
      setToken(token) {
        state.token = token;
        setTokenCookie(token);
        pingAppRegister();
      },
      scrubToken() {
        state.token = null;
        scrubTokenCookie();
      },
      readToken() {
        const current = readTokenCookie() ?? state.token;
        return current ? decodeJwt(current) : null;
      },
      isSignedIn() {
        const current = readTokenCookie() ?? state.token;
        return current != null && current !== "";
      },
      signOut() {
        this.scrubToken();
      },
      oauth,
      async login(username, password, site) {
        const res = await post(`${apiOrigin}/v3/login`, { username, password, site: site ?? window?.location?.hostname ?? "web10" });
        this.setToken(res.token);
        return res;
      },
      async signup(username, password, phone, email, analytics_context) {
        return post(`${apiOrigin}/v3/signup`, { username, password, phone, email, ...analytics_context ? { analytics_context } : {} });
      },
      async getProfile() {
        return v3Post("profile", {});
      },
      async verifyAccess(options2 = {}) {
        const body = {};
        if (options2.services?.length)
          body.services = options2.services;
        if (options2.operations?.length)
          body.operations = options2.operations;
        return v3Post("access/verify", body);
      },
      async changePassword(currentPassword, newPassword) {
        return v3Post("change-pass", { password: currentPassword, new_pass: newPassword });
      },
      async changePhone(phone) {
        return v3Post("change-phone", { phone });
      },
      async setEmail(email) {
        return v3Post("set-email", { email });
      },
      async verifyPhone(code) {
        return v3Post("verify-phone", { code });
      },
      async verifyEmail(code) {
        return v3Post("verify-email", { code });
      },
      async sendCode() {
        return v3Post("send_code", {});
      },
      async setRecoveryPhone(phone) {
        return v3Post("set_recovery_phone", { query: { phone } });
      },
      async create(collection, body, opts) {
        const payload = { service: collection, body };
        if (opts?.groups)
          payload.groups = opts.groups;
        if (opts?.ad_preference)
          payload.ad_preference = opts.ad_preference;
        if (opts?.ref_value)
          payload.ref_value = opts.ref_value;
        if (opts?.author_as)
          payload.author_as = opts.author_as;
        return v3Post("create", payload);
      },
      async read(collection, opts) {
        const payload = { service: collection, groups: opts.groups };
        if (opts.limit != null)
          payload.limit = opts.limit;
        if (opts.offset != null)
          payload.offset = opts.offset;
        if (opts.ref != null)
          payload.ref = opts.ref;
        if (opts.sort != null)
          payload.sort = opts.sort;
        if (opts.tags != null)
          payload.tags = opts.tags;
        if (opts.cursor != null)
          payload.cursor = opts.cursor;
        if (opts.order != null)
          payload.order = opts.order;
        if (opts.surface != null)
          payload.surface = opts.surface;
        const token = state.token ?? readTokenCookie();
        if (token)
          payload.token = token;
        return post(`${apiOrigin}/v3/read`, payload);
      },
      async readRefCounts(collection, opts) {
        const payload = { service: collection, groups: opts.groups, ref: opts.ref, count: true };
        const token = state.token ?? readTokenCookie();
        if (token)
          payload.token = token;
        return post(`${apiOrigin}/v3/read`, payload);
      },
      async trackContentEvent(docId, opts) {
        const payload = {
          doc_id: docId,
          service: opts.service,
          surface: opts.surface,
          type: opts.type
        };
        if (opts.payload != null)
          payload.payload = opts.payload;
        const token = state.token ?? readTokenCookie();
        if (token)
          payload.token = token;
        return post(`${apiOrigin}/v3/trackContentEvent`, payload);
      },
      async contentAnalytics(opts) {
        const payload = { service: opts.service };
        if (opts.windowDays != null)
          payload.window_days = opts.windowDays;
        const token = state.token ?? readTokenCookie();
        if (token)
          payload.token = token;
        return post(`${apiOrigin}/v3/contentAnalytics`, payload);
      },
      async contentViews(opts) {
        const payload = { service: opts.service, doc_ids: opts.docIds, groups: opts.groups };
        const token = state.token ?? readTokenCookie();
        if (token)
          payload.token = token;
        return state.credentials ? authPost(`${apiOrigin}/v3/contentViews`, payload, state.credentials) : authPost(`${apiOrigin}/v3/contentViews`, payload);
      },
      async readById(docId, collection, opts) {
        const payload = { doc_id: docId, service: collection };
        if (opts?.surface != null)
          payload.surface = opts.surface;
        const token = state.token ?? readTokenCookie();
        if (token)
          payload.token = token;
        return post(`${apiOrigin}/v3/read`, payload);
      },
      async query(sql, opts) {
        const payload = { sql };
        if (opts?.groups)
          payload.groups = opts.groups;
        if (opts?.withGroupMeta)
          payload.withGroupMeta = true;
        if (opts?.prepare)
          payload.prepare = opts.prepare;
        if (opts?.surface != null)
          payload.surface = opts.surface;
        if (opts?.explain)
          payload.explain = true;
        if (opts?.contentService != null)
          payload.content_service = opts.contentService;
        const token = state.token ?? readTokenCookie();
        if (token)
          payload.token = token;
        return state.credentials ? authPost(`${apiOrigin}/v3/query`, payload, state.credentials) : authPost(`${apiOrigin}/v3/query`, payload);
      },
      async declareIndexes(service, indexes) {
        return (await v3Post("indexes/declare", { service, indexes })).indexes;
      },
      async listIndexes(service) {
        return (await post(`${apiOrigin}/v3/indexes/list`, { service })).indexes;
      },
      async removeIndex(service, name) {
        return (await v3Post("indexes/remove", { service, name })).indexes;
      },
      async nodeIndexStatus() {
        return v3Post("indexes/status", {});
      },
      async indexed(name, fast, plain) {
        if ((indexMisses.get(name) ?? 0) > Date.now())
          return plain();
        try {
          return await fast();
        } catch (error) {
          const status = error instanceof Web10Error ? error.status : 0;
          if (![403, 404, 409].includes(status))
            throw error;
          console.log("[wapi] index read unavailable, reading the plain way:", name, status);
          indexMisses.set(name, Date.now() + 30000);
          return plain();
        }
      },
      async listPeopleDirectory(opts) {
        const payload = {};
        if (opts?.limit != null)
          payload.limit = opts.limit;
        if (opts?.offset != null)
          payload.offset = opts.offset;
        if (opts?.sort != null)
          payload.sort = opts.sort;
        if (opts?.q)
          payload.q = opts.q;
        const token = state.token ?? readTokenCookie();
        if (token)
          payload.token = token;
        return post(`${apiOrigin}/v3/users/directory`, payload);
      },
      async update(docId, body, opts) {
        const payload = { doc_id: docId, body };
        if (opts?.author_as)
          payload.author_as = opts.author_as;
        if (opts?.groups)
          payload.groups = opts.groups;
        if (opts?.ad_preference)
          payload.ad_preference = opts.ad_preference;
        return v3Post("update", payload);
      },
      async documentAttachment(docId, groupId, opts) {
        return v3Post("attachment", { doc_id: docId, group_id: groupId, ...opts });
      },
      async delete(docId, opts) {
        const payload = { doc_id: docId };
        if (opts?.author_as)
          payload.author_as = opts.author_as;
        return v3Post("delete", payload);
      },
      async addAppContract(allowedOrigin, permissions) {
        return v3Post("app-contracts/add", {
          allowed_origin: allowedOrigin,
          permissions
        });
      },
      async listAppContracts() {
        return v3Post("app-contracts/list", {});
      },
      async revokeAppContract(allowedOrigin) {
        const payload = {};
        if (allowedOrigin)
          payload.allowed_origin = allowedOrigin;
        return v3Post("app-contracts/revoke", payload);
      },
      async reviewQueue(opts) {
        const payload = {};
        if (opts?.group_id)
          payload.group_id = opts.group_id;
        if (opts?.service)
          payload.service = opts.service;
        if (opts?.status)
          payload.status = opts.status;
        if (opts?.limit !== undefined)
          payload.limit = opts.limit;
        if (opts?.offset !== undefined)
          payload.offset = opts.offset;
        return v3Post("reviews/queue", payload);
      },
      async decideReview(docId, groupIds, decision, opts) {
        const payload = { doc_id: docId, group_ids: groupIds, decision };
        if (opts?.version !== undefined)
          payload.version = opts.version;
        if (opts?.note !== undefined)
          payload.note = opts.note;
        return v3Post("reviews/decide", payload);
      },
      async myReviews(opts) {
        const payload = {};
        if (opts?.service)
          payload.service = opts.service;
        if (opts?.status)
          payload.status = opts.status;
        if (opts?.limit !== undefined)
          payload.limit = opts.limit;
        if (opts?.offset !== undefined)
          payload.offset = opts.offset;
        return v3Post("reviews/mine", payload);
      },
      async createGroup(name, joinPolicy, roles, members, opts) {
        const payload = {
          name,
          join_policy: joinPolicy,
          roles,
          members
        };
        if (opts?.discoverable !== undefined)
          payload.discoverable = opts.discoverable;
        if (opts?.tags)
          payload.tags = opts.tags;
        if (opts?.membership_visibility)
          payload.membership_visibility = opts.membership_visibility;
        return v3Post("groups/create", payload);
      },
      async getGroup(groupId) {
        return v3Post("groups/get", { group_id: groupId });
      },
      async getMyGroups(opts) {
        const payload = {};
        if (opts?.tags)
          payload.tags = opts.tags;
        if (opts?.author_as)
          payload.author_as = opts.author_as;
        if (opts?.service)
          payload.service = opts.service;
        return v3Post("groups/list", payload);
      },
      async getGroupsManages() {
        return v3Post("groups/manages", {});
      },
      async updateGroup(groupId, opts) {
        const payload = { group_id: groupId };
        if (opts?.join_policy)
          payload.join_policy = opts.join_policy;
        if (opts?.roles)
          payload.roles = opts.roles;
        if (opts?.discoverable !== undefined)
          payload.discoverable = opts.discoverable;
        if (opts?.tags)
          payload.tags = opts.tags;
        if (opts?.membership_visibility !== undefined)
          payload.membership_visibility = opts.membership_visibility;
        return v3Post("groups/update", payload);
      },
      async reconcileGroupContract(groupId, spec) {
        const [group, members] = await Promise.all([
          this.getGroup(groupId),
          this.getGroupMembers(groupId)
        ]);
        const diff = diffGroupContract(spec, {
          roles: group.roles,
          members,
          join_policy: group.join_policy,
          tags: group.tags
        });
        if (diff.inSync)
          return { inSync: true, diff, healed: false };
        const updateOpts = {};
        if (diff.missingRoles.length || diff.rolePermissionGaps.length) {
          updateOpts.roles = mergeGroupRolesForReconcile(group.roles, spec.roles, diff);
        }
        if (diff.joinPolicyDrifted && spec.join_policy) {
          updateOpts.join_policy = spec.join_policy;
        }
        if (diff.missingTags.length) {
          updateOpts.tags = [...group.tags ?? [], ...diff.missingTags];
        }
        if (Object.keys(updateOpts).length) {
          await this.updateGroup(groupId, updateOpts);
        }
        for (const m of diff.missingMembers) {
          await this.addGroupMember(groupId, m.member_key, m.role);
        }
        return { inSync: false, diff, healed: true };
      },
      async deleteGroup(groupId) {
        return v3Post("groups/delete", { group_id: groupId });
      },
      async healGroupOwner(groupId) {
        return v3Post("groups/heal-owner", { group_id: groupId });
      },
      async joinGroup(groupId, opts) {
        return v3Post("groups/join", { group_id: groupId, ...opts?.author_as ? { author_as: opts.author_as } : {} });
      },
      async listIdentities() {
        return v3Post("identities/list", {});
      },
      async createAccount(account) {
        return v3Post("identities/create", { ...account });
      },
      async requestJoin(groupId) {
        return v3Post("groups/join", { group_id: groupId });
      },
      async leaveGroup(groupId, opts) {
        return v3Post("groups/leave", { group_id: groupId, ...opts?.author_as ? { author_as: opts.author_as } : {} });
      },
      async getGroupMembers(groupId, opts) {
        const body = { group_id: groupId };
        if (opts?.limit != null)
          body.limit = opts.limit;
        if (opts?.offset != null)
          body.offset = opts.offset;
        return v3Post("groups/members/list", body);
      },
      async byUserGroups(user, opts) {
        return get(`${apiOrigin}/v3/groups/by-user`, {
          user,
          tag: opts?.tag,
          limit: opts?.limit,
          offset: opts?.offset,
          ...opts?.count ? { count: "true" } : {}
        });
      },
      async countGroupMembers(groupIds, opts) {
        const body = { group_ids: groupIds };
        if (opts?.members?.length)
          body.members = opts.members;
        const token = state.token ?? readTokenCookie();
        if (token)
          body.token = token;
        return (await post(`${apiOrigin}/v3/groups/members/count`, body)).groups;
      },
      async addGroupMember(groupId, memberKey, role) {
        return v3Post("groups/members/add", {
          group_id: groupId,
          member_key: memberKey,
          role
        });
      },
      async removeGroupMember(groupId, memberKey) {
        return v3Post("groups/members/remove", {
          group_id: groupId,
          member_key: memberKey
        });
      },
      async inviteMember(groupId, memberKey, role) {
        return v3Post("groups/invite", {
          group_id: groupId,
          member_key: memberKey,
          role
        });
      },
      async acceptInvite(groupId) {
        return v3Post("groups/accept-invite", { group_id: groupId });
      },
      async declineInvite(groupId) {
        return v3Post("groups/decline-invite", { group_id: groupId });
      },
      async getJoinRequests(groupId) {
        return v3Post("groups/requests/join/list", { group_id: groupId });
      },
      async approveJoinRequest(groupId, requesterKey) {
        return v3Post("groups/requests/join/approve", {
          group_id: groupId,
          requester_key: requesterKey
        });
      },
      async denyJoinRequest(groupId, requesterKey) {
        return v3Post("groups/requests/join/deny", {
          group_id: groupId,
          requester_key: requesterKey
        });
      },
      async blockUser(blockedKey) {
        return v3Post("block", { blocked_key: blockedKey });
      },
      async unblockUser(blockedKey) {
        return v3Post("unblock", { blocked_key: blockedKey });
      },
      async blockUserInGroup(blockedKey, groupId) {
        return v3Post("groups/block", {
          blocked_key: blockedKey,
          group_id: groupId
        });
      },
      async unblockUserInGroup(blockedKey, groupId) {
        return v3Post("groups/unblock", {
          blocked_key: blockedKey,
          group_id: groupId
        });
      },
      async setSharing(groupId, enabled) {
        return v3Post("groups/sharing/set", {
          group_id: groupId,
          enabled
        });
      },
      async requestMediaUploadUrl(params) {
        return v3Post("media/upload-url", {
          body: {
            filename: params.filename,
            mime_type: params.mimeType ?? "application/octet-stream",
            size_bytes: params.sizeBytes ?? null
          }
        });
      },
      async getMediaReadUrl(objectKey) {
        return v3Post("media/read-url", { body: { object_key: objectKey } });
      },
      async confirmMediaUpload(metadata) {
        return v3Post("media/confirm", { body: metadata });
      },
      async listMedia(opts) {
        const payload = {};
        if (opts?.limit != null)
          payload.limit = opts.limit;
        if (opts?.offset != null)
          payload.offset = opts.offset;
        if (opts?.doc_ids?.length)
          payload.doc_ids = opts.doc_ids;
        return v3Post("media/list", payload);
      },
      async deleteMedia(docId) {
        return v3Post("media/delete", { doc_id: docId });
      },
      async getThumbnail(docId) {
        return v3Post("media/thumbnail", { doc_id: docId });
      },
      async getNodeStats() {
        return v3Post("stats", {});
      },
      async getIceServers() {
        const token = state.token ?? readTokenCookie();
        if (!token) {
          throw new Web10Error("No token available. Call login() or setToken() first.", 401);
        }
        const res = await post(`${apiOrigin}/ice`, { token });
        return res.iceServers;
      },
      async registerApp(app) {
        return post(`${apiOrigin}/v3/apps/register`, { body: app });
      },
      async getApps() {
        return v3Post("apps/list", {});
      },
      async rateApp(appId, rating) {
        if (!rating || rating < 1 || rating > 5) {
          throw new Web10Error("Rating must be between 1 and 5", 400);
        }
        return v3Post("apps/rating", { body: { target_app_id: appId, rating } });
      },
      async getAppRatings(appId) {
        return v3Post("apps/ratings", { body: { target_app_id: appId } });
      },
      contractRequest(contracts, authOrigin, callback) {
        if (typeof window === "undefined") {
          if (callback)
            callback({ status: "error", errors: ["Not in a browser"] });
          return;
        }
        trackAuthPopup(null, authOrigin);
        const popup = window.open(`${authOrigin}`, "web10-consent", "width=480,height=720,scrollbars=yes");
        trackAuthPopup(popup, authOrigin);
        if (!popup) {
          if (callback)
            callback({ status: "error", errors: ["Popup blocked — allow popups and try again"] });
          return;
        }
        let contractSent = false;
        const responseHandler = (e) => {
          if (e.data?.type === "contract_response" && contractSent && isPopupMessage(e, popup, authOrigin)) {
            window.removeEventListener("message", responseHandler);
            window.removeEventListener("message", readyHandler);
            clearTimeout(timeoutId);
            callback?.(e.data);
          }
        };
        window.addEventListener("message", responseHandler);
        const readyHandler = (e) => {
          if (e.data?.type === "auth_ready" && isPopupMessage(e, popup, authOrigin)) {
            window.removeEventListener("message", readyHandler);
            try {
              popup.postMessage({ type: "contract", contracts }, authOrigin);
              contractSent = true;
            } catch {
              window.removeEventListener("message", responseHandler);
              clearTimeout(timeoutId);
              callback?.({ status: "error", errors: ["Failed to send contract request to auth UI"] });
            }
          }
        };
        window.addEventListener("message", readyHandler);
        const timeoutId = setTimeout(() => {
          window.removeEventListener("message", responseHandler);
          window.removeEventListener("message", readyHandler);
          callback?.({ status: "error", errors: ["Auth popup closed — request cancelled"] });
        }, 30000);
      },
      contractOnReady(contracts, callback, authOrigin) {
        if (typeof window === "undefined" || !window.opener) {
          if (callback)
            callback({ status: "error", errors: ["No opener window — not in a popup"] });
          return;
        }
        const opener = window.opener;
        if (authOrigin)
          trackAuthPopup(opener, authOrigin);
        if (callback && !authOrigin) {
          callback({ status: "error", errors: ["Trusted auth origin required for consent responses"] });
          return;
        }
        if (callback) {
          const handler = (e) => {
            if (e.data?.type === "contract_response" && isPopupMessage(e, opener, authOrigin)) {
              window.removeEventListener("message", handler);
              callback(e.data);
            }
          };
          window.addEventListener("message", handler);
        }
        opener.postMessage({ type: "contract", contracts }, "*");
      }
    };
    pingAppRegister();
    return client;
  }

  // src/browser.ts
  var _authPopup = null;
  var _popupReady = false;
  var _readyListener = null;
  function openAuthPortal(authOrigin, options = {}) {
    const token = readTokenCookie();
    const decoded = token ? decodeJwt(token) : null;
    const as = decoded?.username ? `&as=${encodeURIComponent(decoded.username)}` : "";
    const handoff = options.handoff === "none" ? "&handoff=none" : "";
    const url = `${authOrigin}?redirect=${encodeURIComponent(window.location.href)}${as}${handoff}`;
    console.log("[wapi] openAuthPortal — opening popup:", url, "as:", decoded?.username || "(none)", "handoff:", options.handoff || "token");
    const winName = `web10-auth-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    if (options.handoff !== "none")
      trackAuthPopup(null, authOrigin);
    _authPopup = window.open(url, winName, "width=480,height=720,scrollbars=yes");
    if (options.handoff !== "none")
      trackAuthPopup(_authPopup, authOrigin);
    console.log("[wapi] openAuthPortal — popup returned:", _authPopup ? "open" : "blocked/null");
    _popupReady = false;
    if (_readyListener) {
      window.removeEventListener("message", _readyListener);
      console.log("[wapi] openAuthPortal — removed old auth_ready listener");
    }
    _readyListener = (e) => {
      if (e.data?.type === "auth_ready" && isPopupMessage(e, _authPopup, authOrigin)) {
        console.log("[wapi] message event received — type: auth_ready, source:", e.source, "origin:", e.origin);
        _popupReady = true;
        console.log("[wapi] auth_ready — popup is ready, flag set");
      }
    };
    window.addEventListener("message", _readyListener);
    console.log("[wapi] openAuthPortal — auth_ready listener attached");
    return _authPopup;
  }
  function authListen(onSignedIn) {
    const handler = (e) => {
      if (e.data?.type === "auth" && e.data?.token) {
        if (!isAuthPopupMessage(e)) {
          console.warn("[wapi] auth event rejected — unbound popup sender");
          return;
        }
        const incoming = decodeJwt(e.data.token);
        const current = readTokenCookie();
        const currentDecoded = current ? decodeJwt(current) : null;
        if (currentDecoded?.username && incoming?.username && currentDecoded.username !== incoming.username) {
          console.warn("[wapi] auth event — token user mismatch (current:", currentDecoded.username, ", incoming:", incoming.username, ") — rejecting to prevent identity hijack");
          return;
        }
        const sameUser = !!currentDecoded?.username && !!incoming?.username && currentDecoded.username === incoming.username;
        console.log("[wapi] auth event received from popup, setting token cookie" + (sameUser ? " (same user — skipping signed-in callback)" : ""));
        setTokenCookie(e.data.token);
        if (!sameUser)
          onSignedIn(true);
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }
  function createV3Client2(options) {
    const client = createV3Client(options);
    const originalContractRequest = client.contractRequest;
    client.contractRequest = function(contracts, authOrigin, callback) {
      console.log("[wapi] contractRequest — called with", contracts.length, "contract(s):", JSON.stringify(contracts));
      const token = readTokenCookie();
      if (token && !(_authPopup && !_authPopup.closed)) {
        checkExistingContracts(client, contracts, token).then((allExist) => {
          if (allExist) {
            console.log("[wapi] contractRequest — all contracts already exist, skipping popup");
            callback?.({ status: "approved" });
            return;
          }
          doContractRequest();
        }).catch(() => {
          doContractRequest();
        });
        return;
      }
      doContractRequest();
      function doContractRequest() {
        const popup = _authPopup;
        if (popup && !popup.closed) {
          console.log("[wapi] contractRequest — reusing existing popup (not closed)");
          let contractSent = false;
          let readyHandler = null;
          let timeoutId = null;
          const responseHandler = (e) => {
            if (e.data?.type === "contract_response" && contractSent && isPopupMessage(e, popup, authOrigin)) {
              console.log("[wapi] contract_response received:", e.data);
              window.removeEventListener("message", responseHandler);
              if (readyHandler)
                window.removeEventListener("message", readyHandler);
              if (timeoutId)
                clearTimeout(timeoutId);
              callback?.(e.data);
            }
          };
          window.addEventListener("message", responseHandler);
          console.log("[wapi] contractRequest — contract_response listener attached");
          const sendContract = () => {
            contractSent = true;
            if (readyHandler) {
              const eh = readyHandler;
              window.removeEventListener("message", eh);
            }
            if (timeoutId)
              clearTimeout(timeoutId);
            console.log("[wapi] contractRequest — sending contract to popup");
            try {
              popup.postMessage({ type: "contract", contracts }, "*");
              console.log("[wapi] contractRequest — contract sent via postMessage");
            } catch (err) {
              console.error("[wapi] postMessage to popup failed:", err);
              window.removeEventListener("message", responseHandler);
              callback?.({ status: "error", errors: ["Failed to send contract to auth UI"] });
            }
          };
          if (_popupReady) {
            console.log("[wapi] contractRequest — popup already ready, sending immediately");
            sendContract();
            return;
          }
          readyHandler = (e) => {
            if (e.data?.type === "auth_ready" && !contractSent && isPopupMessage(e, popup, authOrigin)) {
              console.log("[wapi] auth_ready received, sending contract to popup");
              sendContract();
            }
          };
          window.addEventListener("message", readyHandler);
          console.log("[wapi] contractRequest — auth_ready listener attached, waiting for popup signal");
          timeoutId = setTimeout(() => {
            console.warn("[wapi] contractRequest — 30s timeout reached, contractSent:", contractSent);
            window.removeEventListener("message", responseHandler);
            if (readyHandler) {
              const eh = readyHandler;
              window.removeEventListener("message", eh);
            }
            if (!contractSent) {
              callback?.({ status: "error", errors: ["Auth popup closed — request cancelled"] });
            }
          }, 30000);
          return;
        }
        console.log("[wapi] contractRequest — no existing popup, opening new one");
        originalContractRequest(contracts, authOrigin, callback);
      }
    };
    return client;
  }
  async function checkExistingContracts(client, contracts, _token) {
    for (const c of contracts) {
      if (c.kind === "app") {
        const list = await client.listAppContracts();
        const origin = c.app_origin;
        if (!list.some((ac) => ac.allowed_origin === origin))
          return false;
      } else if (c.kind === "group") {
        const token = readTokenCookie();
        const decoded = token ? decodeJwt(token) : null;
        const username = decoded?.username;
        const provider = decoded?.provider;
        if (!username || !provider)
          return false;
        const groupName = c.name;
        const groupId = `${provider}/groups/users/${username}/${groupName.toLowerCase().replace(/ /g, "-")}`;
        try {
          await client.getGroup(groupId);
        } catch {
          return false;
        }
      }
    }
    return true;
  }
  function closeAuthPopup() {
    if (_authPopup && !_authPopup.closed) {
      console.log("[wapi] closeAuthPopup — sending close_popup to popup");
      _authPopup.postMessage({ type: "close_popup" }, "*");
    }
  }
  var web10 = {
    createV3Client: createV3Client2,
    openAuthPortal,
    authListen,
    closeAuthPopup,
    cookieDict,
    readTokenCookie,
    setTokenCookie,
    scrubTokenCookie,
    decodeJwt,
    isTokenExpired,
    Web10Error
  };
  if (typeof window !== "undefined") {
    window.web10 = web10;
  }
  var browser_default = web10;
})();

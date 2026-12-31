import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import vm from "node:vm";

// Repro-gate test for api/rtc/index.ts (no network, no real PeerServer).
// Run with: node --experimental-vm-modules api/rtc/index.test.mjs
const targetPath = new URL("./index.ts", import.meta.url);
const rawTs = readFileSync(targetPath, "utf8");
const source = stripTypeScriptTypes(rawTs);

async function runCase(
  name: string,
  {
    claims = { provider: "peer.web10.app", username: "alice", site: "social.web10.app" } as unknown,
    raw = "synthetic~tab" as unknown,
    id,
    base,
    status = 200,
    reject = false,
    decodeThrow = false,
    postThrow = false,
    disconnect = false,
  }: Record<string, unknown> = {},
) {
  const handlers: Record<string, (client: unknown) => void> = {};
  const calls: unknown[][] = [];
  let closes = 0;
  let resolve!: (v: unknown) => void;
  let rejectPromise!: (e: unknown) => void;
  const promise = new Promise((a, b) => {
    resolve = a;
    rejectPromise = b;
  });
  const context = vm.createContext({
    process: { env: base === undefined ? {} : { CERTIFY_BASE_URL: base } },
    console: { log: () => {}, error: () => {} },
    URL,
  });
  const deps: Record<string, Record<string, unknown>> = {
    axios: {
      default: {
        post: (...args: unknown[]) => {
          calls.push(args);
          if (postThrow) throw new Error("sync post");
          return promise;
        },
      },
    },
    jsonwebtoken: {
      default: {
        decode: () => {
          if (decodeThrow) throw new Error("decode boom");
          return claims;
        },
      },
    },
    peer: { PeerServer: () => ({ on: (event: string, fn: (client: unknown) => void) => (handlers[event] = fn) }) },
  };
  const mod = new (vm as unknown as { SourceTextModule: new (s: string, o: object) => any }).SourceTextModule(source, {
    context,
  });
  await mod.link(
    (spec: string) =>
      new (vm as unknown as { SyntheticModule: new (e: string[], fn: () => void, o: object) => any }).SyntheticModule(
        Object.keys(deps[spec]),
        function (this: any) {
          for (const [k, v] of Object.entries(deps[spec])) this.setExport(k, v);
        },
        { context },
      ),
  );
  await mod.evaluate();

  const c = claims as { provider?: string; username?: string; site?: string } | null;
  const expected = `${c?.provider} ${c?.username} ${c?.site} tab`.replaceAll(".", "_");
  const client = {
    getToken: () => raw,
    getId: () => id ?? expected,
    getSocket: () => ({ close: () => closes++ }),
  };
  let thrown = false;
  try {
    handlers.connection(client);
  } catch {
    thrown = true;
  }
  if (calls.length > 0 && !postThrow) {
    if (reject) rejectPromise(new Error("net err"));
    else resolve({ status });
    await new Promise((r) => setImmediate(r));
  }
  if (disconnect) handlers.disconnect(client);
  return { name, closes, thrown, calls };
}

const deniedProviders = [
  "evil.invalid",
  "127.0.0.1",
  "169.254.169.254",
  "[::1]",
  "localhost",
  "sub.localhost",
  "node.internal",
  "printer.local",
  "evil.com/path#",
  "user@evil.com",
  "evil.com:8443",
  "no-dot",
];

for (const provider of deniedProviders) {
  const r = await runCase(`deny-${provider}`, {
    claims: { provider, username: "victim", site: "app.web10.app" },
  });
  assert.equal(r.calls.length, 0, `${r.name}: must not send token to untrusted provider ${provider}`);
  assert.equal(r.closes, 1, `${r.name}: must close socket`);
}

for (const [name, opts] of [
  ["decode-throw", { decodeThrow: true }],
  ["post-throw", { postThrow: true }],
] as const) {
  const r = await runCase(name, opts);
  assert.equal(r.thrown, false, `${name}: must not escape handler`);
  assert.equal(r.closes, 1, `${name}: must close socket on sync throw`);
}

const badClaims = await runCase("missing-username", {
  claims: { provider: "peer.web10.app", username: "", site: "social.web10.app" },
});
assert.equal(badClaims.calls.length, 0);
assert.equal(badClaims.closes, 1);

const validFed = await runCase("valid-federated", {
  claims: { provider: "peer.web10.app", username: "alice", site: "social.web10.app" },
});
assert.equal(validFed.closes, 0);
assert.equal(validFed.calls[0][0], "https://peer.web10.app/certify");
assert.equal((validFed.calls[0][2] as { maxRedirects?: number; timeout?: number })?.maxRedirects, 0);
assert.equal((validFed.calls[0][2] as { maxRedirects?: number; timeout?: number })?.timeout, 5000);

const validBase = await runCase("configured-base", { base: "http://api" });
assert.equal(validBase.closes, 0);
assert.equal(validBase.calls[0][0], "http://api/certify");
assert.equal((validBase.calls[0][2] as { maxRedirects?: number; timeout?: number })?.maxRedirects, 0);
assert.equal((validBase.calls[0][2] as { maxRedirects?: number; timeout?: number })?.timeout, 5000);

for (const [name, opts] of [
  ["nonstring", { raw: 42 }],
  ["null-decode", { claims: null }],
  ["wrong-id", { id: "different" }],
  ["status-201", { status: 201 }],
  ["status-401", { status: 401 }],
  ["rejected", { reject: true }],
  ["disconnect", { disconnect: true }],
] as const) {
  const r = await runCase(name, opts);
  assert.equal(r.closes, 1, `${name}: expected close`);
}

console.log("PASS: api/rtc/index.test.ts (all security + functional assertions)");

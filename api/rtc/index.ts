import axios from "axios";
import jwt from "jsonwebtoken";
import { PeerServer } from "peer";

interface DecodedToken {
  provider: string;
  username: string;
  site: string;
  [key: string]: unknown;
}

// The base URL the node's /certify endpoint is reached at. Defaults to the
// token's provider over HTTPS (the production shape: https://{provider}/certify).
// Overridable so an HTTP-only stack (the e2e + local dev compose, where the API
// is reachable by its docker service name on the shared network) can point the
// gate at the real API instead of an unreachable https:// host. Without this,
// the gate could never be reached on an HTTP stack and the fail-closed .catch
// below would drop every connection — P2P dead.
const CERTIFY_BASE_URL = process.env.CERTIFY_BASE_URL;
const CERTIFY_TIMEOUT_MS = 5000;

const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".invalid", ".arpa", ".test", ".example"];
const HOSTNAME_RE = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;

function isValidDecodedToken(decoded: unknown): decoded is DecodedToken {
  if (!decoded || typeof decoded !== "object") return false;
  const d = decoded as Record<string, unknown>;
  return (
    typeof d.provider === "string" &&
    d.provider.length > 0 &&
    typeof d.username === "string" &&
    d.username.length > 0 &&
    typeof d.site === "string" &&
    d.site.length > 0
  );
}

function resolveCertifyBase(provider: string): string | null {
  if (CERTIFY_BASE_URL) return CERTIFY_BASE_URL;
  const host = provider.toLowerCase();
  if (!HOSTNAME_RE.test(host) || IPV4_RE.test(host)) return null;
  if (BLOCKED_SUFFIXES.some((suffix) => host.endsWith(suffix))) return null;
  return `https://${host}`;
}

const peerServer = PeerServer({
  port: 80,
  path: "/",
  proxied: true,
});

peerServer.on("connection", (client) => {
  try {
    const rawToken = client.getToken();
    if (typeof rawToken !== "string") {
      client.getSocket()?.close();
      return;
    }

    const [token, label] = rawToken.split("~");

    const decoded = jwt.decode(token);
    if (!isValidDecodedToken(decoded)) {
      client.getSocket()?.close();
      return;
    }

    const base = resolveCertifyBase(decoded.provider);
    if (!base) {
      console.error("certify blocked — invalid provider host:", decoded.provider);
      client.getSocket()?.close();
      return;
    }

    // The node's /certify verifies the token (signature + provider + expiry) and
    // returns 200 only for a valid one. This is the gate: the socket is kept ONLY
    // on a 200. Everything else — a non-200, or the call failing to reach the
    // node at all — closes the socket (fail-closed).
    axios
      .post(`${base}/certify`, { token }, { maxRedirects: 0, timeout: CERTIFY_TIMEOUT_MS })
      .then((response) => {
        if (response.status === 200) {
          const id = `${decoded.provider} ${decoded.username} ${decoded.site} ${label}`
            .replaceAll(".", "_");
          console.log(client.getId());
          console.log(id);
          if (client.getId() === id) {
            return;
          }
        }
        client.getSocket()?.close();
      })
      .catch((err) => {
        console.error("certify failed — closing socket:", err?.message ?? err);
        client.getSocket()?.close();
      });
  } catch (err) {
    console.error("certify threw — closing socket:", (err as Error)?.message ?? err);
    client.getSocket()?.close();
  }
});

peerServer.on("disconnect", (client) => {
  client.getSocket()?.close();
  console.log("disconnected...");
});

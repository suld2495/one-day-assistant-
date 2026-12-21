export const localResponseHeaders = { "Cache-Control": "no-store" };

// Keep the backend bound to loopback. Only an explicitly configured
// Tailscale Serve origin with the selected owner's identity can use it remotely.
export function allowLocalRequest(request: Request) {
  if (
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )
    return false;
  const h = request.headers;
  const host = (h.get("host") ?? new URL(request.url).host).toLowerCase();
  const site = h.get("Sec-Fetch-Site");
  if (site && site !== "same-origin") return false;
  const identity = h.get("Tailscale-User-Login");
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host);
  if (local && !identity && !h.has("Tailscale-User-Name")) return true;
  const allowed = process.env.HARUFLOW_SERVE_HOST?.toLowerCase();
  const owner = process.env.HARUFLOW_SERVE_LOGIN;
  if (
    !allowed ||
    !owner ||
    !identity ||
    identity !== owner ||
    process.env.HOSTNAME !== "127.0.0.1"
  )
    return false;
  if (!/^[a-z0-9.-]+\.ts\.net$/.test(allowed) || host !== allowed) return false;
  const origin = h.get("origin");
  return origin ? origin === "https://" + allowed : request.method === "GET";
}

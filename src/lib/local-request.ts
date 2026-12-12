export const localResponseHeaders = { "Cache-Control": "no-store" };

export function allowLocalRequest(request: Request) {
  const cloud =
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const host = request.headers.get("host") ?? new URL(request.url).host;
  const site = request.headers.get("Sec-Fetch-Site");
  return (
    !cloud &&
    /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host) &&
    (!site || site === "same-origin")
  );
}

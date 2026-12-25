/**
 * The site answers on one secure address only. Returns where a visit on another
 * address (www, an old test name, or plain http) should go, or null when it is fine.
 * Other hosts, such as localhost and previews, are left alone.
 *
 * Plain http is read from Cloudflare's own "cf-visitor" header: behind the tunnel
 * every request reaches this server as http, so the connection itself says nothing.
 */
export function oneAddress(base: string, host: string | null, cfVisitor: string | null, pathAndQuery: string): string | null {
  const site = new URL(base);
  if (site.protocol !== "https:" || !host) return null;
  const name = host.toLowerCase().replace(/:\d+$/, "");
  const otherName = name.endsWith(`.${site.hostname}`);
  const plainHttp = name === site.hostname && /"scheme"\s*:\s*"http"/.test(cfVisitor ?? "");
  return otherName || plainHttp ? `${site.origin}${pathAndQuery}` : null;
}

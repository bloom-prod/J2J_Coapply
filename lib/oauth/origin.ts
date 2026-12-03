/** Public origin of this deployment (for OAuth metadata and setup snippets). */
export function publicOrigin(req: Request): string {
  const env = process.env.PUBLIC_APP_URL?.replace(/\/+$/, "");
  if (env) return env;
  const url = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || url.host;
  const proto = req.headers.get("x-forwarded-proto") || url.protocol.replace(":", "");
  return `${proto}://${host}`;
}

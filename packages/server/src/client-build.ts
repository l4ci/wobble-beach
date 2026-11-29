/** A client build id as `vite.config.ts` makes it: the first 12 hex digits of a SHA-256. */
export const CLIENT_BUILD_ID = /^[0-9a-f]{12}$/;

/** The request log's build field (#1655): the `X-Wobble-Build` header when it is one well-formed build id, else undefined.
 *  Anything else (missing, repeated, longer, other characters) is dropped, so a client cannot write into the log line. */
export function clientBuild(header: string | string[] | undefined): string | undefined {
  return typeof header === 'string' && CLIENT_BUILD_ID.test(header) ? header : undefined;
}

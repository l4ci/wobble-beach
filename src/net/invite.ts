/**
 * What a link-joining guest tells a host instead of its profile id: a hash of the guest's id and the host's invite
 * token. The host recognises a repeat guest; the hash means nothing at another host (another token) or to a third party.
 * Not a security boundary (a peer can send anything): it only keeps the real id off the wire. cyrb53, 53 bits, base 36.
 */
export function inviteHash(guestProfileId: string, inviteToken: string): string {
  const s = `${guestProfileId}\u0000${inviteToken}`;
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

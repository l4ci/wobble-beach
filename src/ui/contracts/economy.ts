/** The server's economy as the screens show it (#1346 T4; app/economy-service.ts). Display only: no screen writes a number through it. */
export interface EconomyPorts {
  /**
   * The numbers to show for a profile while the server's economy is live for it, `pending` being the gold estimate of finished
   * matches the server has not booked yet; null otherwise, and the screen shows the profile's own numbers as before.
   */
  shown(profileId: string): { gold: number; xp: number; pending: number } | null;
  /** Who owns the numbers of the profile: `offline` means the server owns them and cannot be reached (#1346 slice 4). Absent: `local`. */
  mode?(profileId: string): 'local' | 'live' | 'offline';
  /**
   * No connection to the server: the browser says so, or the last economy request ended in a network error. Unlike an `offline`
   * mode it stays false while the first economy read of a signed-in account is merely pending. Absent: an `offline` mode counts.
   */
  offline?(): boolean;
  /**
   * This device holds an account's save and its session is not confirmed yet (#2520: the boot read got no answer). The
   * server may own the numbers and nothing is paid here, so the offline indicator shows. Absent: false.
   */
  unconfirmed?(): boolean;
  /** A shop or claim command of the profile is on its way. */
  busy?(profileId: string): boolean;
}

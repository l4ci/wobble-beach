/** The server's economy as the screens show it (#1346 T4; app/economy-service.ts). Display only: no screen writes a number through it. */
export interface EconomyPorts {
  /**
   * The numbers to show for a profile while the server's economy is live for it, `pending` being the gold estimate of finished
   * matches the server has not booked yet; null otherwise, and the screen shows the profile's own numbers as before.
   */
  shown(profileId: string): { gold: number; xp: number; pending: number } | null;
}

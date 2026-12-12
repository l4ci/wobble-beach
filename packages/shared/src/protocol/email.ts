/** A bare ASCII addr-spec; no display-name parser or header syntax reaches the mail transport. */
export function normalizedEmail(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 254 || /[\s\u0000-\u001f\u007f]/.test(value) || !/^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+@[A-Za-z0-9.-]+$/.test(value)) return null;
  const [local, domain] = value.split('@');
  if (local === undefined || domain === undefined || local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return null;
  const labels = domain.split('.');
  if (labels.length < 2 || labels.some(label => label.length > 63 || !/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label))) return null;
  return value.toLowerCase();
}

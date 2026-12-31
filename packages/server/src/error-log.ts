/** One log-safe line for an error: class, pg/system code and message. Never a stack, SQL parameters or caller data. */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return 'non-error value thrown';
  const code = (error as { code?: unknown }).code;
  return `${error.name}${typeof code === 'string' ? ` [${code}]` : ''}: ${error.message}`;
}

const CODE = /^[A-Za-z0-9_]{1,40}$/;

/** Class and pg/system code only, without the message: for errors whose text may quote a value (#3155). */
export function errorKind(error: unknown): string {
  if (!(error instanceof Error)) return 'non-error value thrown';
  const code = (error as { code?: unknown }).code;
  return `${error.name}${typeof code === 'string' && CODE.test(code) ? ` [${code}]` : ''}`;
}

/** Why a mail did not go out. The SMTP answer quotes the recipient, so only its status number and command word are read. */
export function describeMailError(error: unknown): string {
  const { responseCode, command } = (error ?? {}) as { responseCode?: unknown; command?: unknown };
  return errorKind(error)
    + (typeof responseCode === 'number' ? ` smtp=${responseCode}` : '')
    + (typeof command === 'string' && /^[A-Z][A-Z -]{0,20}$/.test(command) ? ` command=${command}` : '');
}

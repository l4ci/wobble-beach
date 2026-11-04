type Environment = Readonly<Record<string, string | undefined>>;
type Suite = 'visual' | 'engines';

function integer(name: string, raw: string, min: number, max: number): number {
  const value = Number(raw);
  if (!/^[0-9]+$/.test(raw) || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer in ${min}..${max}, got "${raw}"`);
  }
  return value;
}

/** Reserve only this invocation's listeners: suites run sequentially and share their static server. */
export function playwrightPorts(suite: Suite, env: Environment = process.env, actualWorkers?: number) {
  const configuredWorkers = integer('PW_WORKERS', env.PW_WORKERS ?? '2', 1, 4);
  // Playwright's CLI can override the config; fixtures must validate the effective reservation too.
  const workers = actualWorkers === undefined ? configuredWorkers : integer('Playwright workers', String(actualWorkers), 1, 4);
  const port = integer('PORT', env.PORT ?? (suite === 'visual' ? '4173' : '4175'), 1, 65535);
  const workerBase = suite === 'visual' ? port + 1 : integer('SIGNAL_PORT', env.SIGNAL_PORT ?? '3175', 1, 65535);
  const workerPorts = Array.from({ length: workers }, (_, index) =>
    integer(`${suite} worker port`, String(workerBase + index), 1, 65535));
  const reserved = [port, ...workerPorts];
  if (new Set(reserved).size !== reserved.length) {
    throw new Error(`${suite} static and worker port ranges overlap`);
  }

  if (env.ROTA_PORT_BASE !== undefined || env.ROTA_PORT_BLOCK !== undefined) {
    if (env.ROTA_PORT_BASE === undefined || env.ROTA_PORT_BLOCK === undefined) {
      throw new Error('ROTA_PORT_BASE and ROTA_PORT_BLOCK must be set together');
    }
    const base = integer('ROTA_PORT_BASE', env.ROTA_PORT_BASE, 1, 65535);
    const block = integer('ROTA_PORT_BLOCK', env.ROTA_PORT_BLOCK, 1, 65535);
    const end = integer('ROTA port range end', String(base + block - 1), 1, 65535);
    for (const reservedPort of reserved) {
      if (reservedPort < base || reservedPort > end) {
        throw new Error(`${suite} port ${reservedPort} is outside the ROTA port range ${base}..${end}`);
      }
    }
  }

  return {
    workers,
    port,
    /** parallelIndex is stable when Playwright replaces a worker; workerIndex is not. */
    workerPort(parallelIndex: number): number {
      integer('parallelIndex', String(parallelIndex), 0, workers - 1);
      return workerPorts[parallelIndex];
    },
  };
}

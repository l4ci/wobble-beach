import { describe, expect, it } from 'vitest';
import { playwrightPorts } from '../../support/playwright-ports';

const slot = { PORT: '20200', SIGNAL_PORT: '20210', ROTA_PORT_BASE: '20200', ROTA_PORT_BLOCK: '20' };

describe('Playwright listener reservations', () => {
  it('retains standalone defaults for sequential suites', () => {
    const visual = playwrightPorts('visual', {}), engines = playwrightPorts('engines', {});
    expect(visual.workers).toBe(3);
    expect(engines.workers).toBe(4);
    expect([visual.port, visual.workerPort(0), visual.workerPort(1), visual.workerPort(2)]).toEqual([4173, 4174, 4175, 4176]);
    expect([engines.port, engines.workerPort(0), engines.workerPort(1), engines.workerPort(3)]).toEqual([4175, 3175, 3176, 3178]);
  });

  it.each(['visual', 'engines'] as const)('%s derives unspecified listeners from PORT with an optional slot width', suite => {
    for (const ROTA_PORT_BLOCK of ['100', undefined]) {
      const env = { PORT: '20200', ROTA_PORT_BASE: '20200', ROTA_PORT_BLOCK };
      expect(() => playwrightPorts(suite, env)).not.toThrow();
      const ports = playwrightPorts(suite, env);
      expect([ports.port, ports.workerPort(0), ports.workerPort(1)]).toEqual([20200, 20201, 20202]);
    }
  });

  it.each(['visual', 'engines'] as const)('%s falls back to the slot base when PORT is absent', suite => {
    const env = { ROTA_PORT_BASE: '20200' };
    expect(() => playwrightPorts(suite, env)).not.toThrow();
    const ports = playwrightPorts(suite, env);
    expect([ports.port, ports.workerPort(0), ports.workerPort(1)]).toEqual([20200, 20201, 20202]);
  });

  it('prefers explicit PORT over the slot base for default signaling listeners', () => {
    const ports = playwrightPorts('engines', { PORT: '20210', ROTA_PORT_BASE: '20200' });
    expect([ports.port, ports.workerPort(0), ports.workerPort(1)]).toEqual([20210, 20211, 20212]);
    const standalone = playwrightPorts('engines', { PORT: '20200' });
    expect([standalone.port, standalone.workerPort(0), standalone.workerPort(1)]).toEqual([20200, 20201, 20202]);
  });

  it.each(['visual', 'engines'] as const)('%s enforces the slot lower bound without inventing an upper width', suite => {
    expect(() => playwrightPorts(suite, { PORT: '20199', ROTA_PORT_BASE: '20200' })).toThrow(/outside/);
    expect(() => playwrightPorts(suite, { PORT: '65534', ROTA_PORT_BASE: '20200' })).toThrow(/worker port/);
    expect(() => playwrightPorts(suite, { PORT: '65000', ROTA_PORT_BASE: '20200' })).not.toThrow();
  });

  it('validates an explicit signaling base against the slot lower bound without a width', () => {
    expect(() => playwrightPorts('engines', { PORT: '20200', SIGNAL_PORT: '20198', ROTA_PORT_BASE: '20200', PW_WORKERS: '2' })).toThrow(/outside/);
  });

  it.each(['visual', 'engines'] as const)('%s supports one through four workers inside its slot', suite => {
    for (const workers of [1, 2, 3, 4]) {
      const ports = playwrightPorts(suite, { ...slot, PW_WORKERS: String(workers) });
      expect(ports.workers).toBe(workers);
      expect(ports.workerPort(workers - 1)).toBe((suite === 'visual' ? 20201 : 20210) + workers - 1);
    }
  });

  it.each(['', '0', '5', '-1', '1.5', '2x', 'NaN', ' 2', '2 '])('rejects invalid PW_WORKERS=%j', PW_WORKERS => {
    expect(() => playwrightPorts('engines', { ...slot, PW_WORKERS })).toThrow(/PW_WORKERS/);
  });

  it.each(['PORT', 'SIGNAL_PORT', 'ROTA_PORT_BASE', 'ROTA_PORT_BLOCK'])('rejects invalid %s values', name => {
    for (const value of ['', '0', '65536', '-1', '1.5', 'oops']) {
      expect(() => playwrightPorts('engines', { ...slot, [name]: value })).toThrow(name);
    }
  });

  it('requires a slot base when a slot width is supplied', () => {
    expect(() => playwrightPorts('visual', { ROTA_PORT_BLOCK: '100' })).toThrow(/ROTA_PORT_BASE/);
  });

  it('rejects allocations extending beyond the TCP port range', () => {
    expect(() => playwrightPorts('visual', { PORT: '65530', ROTA_PORT_BASE: '65530', ROTA_PORT_BLOCK: '7' })).toThrow(/range end/);
  });

  it('validates the last reserved worker port, including TCP overflow', () => {
    expect(() => playwrightPorts('visual', { PORT: '65534' })).toThrow(/worker port/);
    expect(playwrightPorts('visual', { PORT: '65534', PW_WORKERS: '1' }).workerPort(0)).toBe(65535);
    expect(() => playwrightPorts('engines', { SIGNAL_PORT: '65535' })).toThrow(/worker port/);
    expect(playwrightPorts('engines', { SIGNAL_PORT: '65534', PW_WORKERS: '2' }).workerPort(1)).toBe(65535);
  });

  it.each(['20200', '20199'])('rejects signaling range overlapping static PORT with SIGNAL_PORT=%s', SIGNAL_PORT => {
    expect(() => playwrightPorts('engines', { PORT: '20200', SIGNAL_PORT })).toThrow(/overlap/);
  });

  it('allows adjacent ranges and ignores ports used only by the other suite', () => {
    expect(playwrightPorts('engines', { PORT: '20200', SIGNAL_PORT: '20201' }).workerPort(0)).toBe(20201);
    expect(playwrightPorts('visual', { ...slot, SIGNAL_PORT: 'invalid' }).workerPort(1)).toBe(20202);
    expect(playwrightPorts('engines', { ...slot, SIGNAL_PORT: '20201' }).workerPort(1)).toBe(20202);
  });

  it.each(['visual', 'engines'] as const)('%s validates static and every worker listener against the slot', suite => {
    expect(() => playwrightPorts(suite, { ...slot, PORT: '20199' })).toThrow(/outside/);
    const env = suite === 'visual' ? { ...slot, ROTA_PORT_BLOCK: '2' } : { ...slot, SIGNAL_PORT: '20219' };
    expect(() => playwrightPorts(suite, env)).toThrow(/outside/);
  });

  it('uses actual CLI workers for runtime reservations, including the final parallel index', () => {
    const ports = playwrightPorts('engines', { ...slot, PW_WORKERS: '2' }, 4);
    expect(ports.workers).toBe(4);
    expect(ports.workerPort(3)).toBe(20213);
    expect(() => playwrightPorts('visual', { ...slot, ROTA_PORT_BLOCK: '3' }, 4)).toThrow(/outside/);
    expect(() => playwrightPorts('engines', { ...slot, SIGNAL_PORT: '20218' }, 4)).toThrow(/outside/);
  });

  it.each([0, 5, 1.5, Number.NaN])('rejects unsupported effective CLI worker count %s', workers => {
    expect(() => playwrightPorts('engines', slot, workers)).toThrow(/Playwright workers/);
  });

  it.each([-1, 2, 1.5, Number.NaN])('rejects unreserved parallelIndex %s', index => {
    expect(() => playwrightPorts('engines', { ...slot, PW_WORKERS: '2' }).workerPort(index)).toThrow(/parallelIndex/);
  });

});

describe('ui-library listener reservation', () => {
  it('defaults to 57961 and uses four workers', () => {
    const ports = playwrightPorts('ui-library', {});
    expect([ports.port, ports.workers]).toEqual([57961, 4]);
  });

  it('takes the slot base from ROTA_PORT_BASE', () => {
    expect(playwrightPorts('ui-library', { ROTA_PORT_BASE: '20200', ROTA_PORT_BLOCK: '20' }).port).toBe(20200);
  });

  it('rejects a port outside the slot range', () => {
    expect(() => playwrightPorts('ui-library', { PORT: '20199', ROTA_PORT_BASE: '20200' })).toThrow(/outside/);
  });
});


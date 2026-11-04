import { describe, expect, it } from 'vitest';
import { playwrightPorts } from '../../support/playwright-ports';

const slot = { PORT: '20200', SIGNAL_PORT: '20210', ROTA_PORT_BASE: '20200', ROTA_PORT_BLOCK: '20' };

describe('Playwright listener reservations', () => {
  it('retains standalone defaults for sequential suites', () => {
    const visual = playwrightPorts('visual', {}), engines = playwrightPorts('engines', {});
    expect([visual.workers, visual.port, visual.workerPort(0), visual.workerPort(1)]).toEqual([2, 4173, 4174, 4175]);
    expect([engines.workers, engines.port, engines.workerPort(0), engines.workerPort(1)]).toEqual([2, 4175, 3175, 3176]);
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

  it.each(['ROTA_PORT_BASE', 'ROTA_PORT_BLOCK'])('requires the other allocation variable when only %s exists', name => {
    expect(() => playwrightPorts('visual', { [name]: '20200' })).toThrow(/must be set together/);
  });

  it('rejects allocations extending beyond the TCP port range', () => {
    expect(() => playwrightPorts('visual', { PORT: '65530', ROTA_PORT_BASE: '65530', ROTA_PORT_BLOCK: '7' })).toThrow(/range end/);
  });

  it('validates the last reserved worker port, including TCP overflow', () => {
    expect(() => playwrightPorts('visual', { PORT: '65534' })).toThrow(/worker port/);
    expect(playwrightPorts('visual', { PORT: '65534', PW_WORKERS: '1' }).workerPort(0)).toBe(65535);
    expect(() => playwrightPorts('engines', { SIGNAL_PORT: '65535' })).toThrow(/worker port/);
    expect(playwrightPorts('engines', { SIGNAL_PORT: '65534' }).workerPort(1)).toBe(65535);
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
    const ports = playwrightPorts('engines', slot, 4);
    expect(ports.workers).toBe(4);
    expect(ports.workerPort(3)).toBe(20213);
    expect(() => playwrightPorts('visual', { ...slot, ROTA_PORT_BLOCK: '3' }, 4)).toThrow(/outside/);
    expect(() => playwrightPorts('engines', { ...slot, SIGNAL_PORT: '20218' }, 4)).toThrow(/outside/);
  });

  it.each([0, 5, 1.5, Number.NaN])('rejects unsupported effective CLI worker count %s', workers => {
    expect(() => playwrightPorts('engines', slot, workers)).toThrow(/Playwright workers/);
  });

  it.each([-1, 2, 1.5, Number.NaN])('rejects unreserved parallelIndex %s', index => {
    expect(() => playwrightPorts('engines', slot).workerPort(index)).toThrow(/parallelIndex/);
  });

});

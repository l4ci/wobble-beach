import { afterEach, expect, it, vi } from 'vitest';
import { screenMeta } from '../../../src/config/screens';
import { mountOnlineLobby, type OnlineLobbyPorts } from '../../../src/ui/screens/online-lobby';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));

class ElementFake {
  children: ElementFake[] = [];
  parentElement: ElementFake | null = null;
  hidden = false; disabled = false; value = ''; textContent = ''; className = ''; id = '';
  dataset = {}; style = {};
  attrs = new Map<string, string>();
  classList = { toggle() {}, add() {}, remove() {} };
  listeners = new Map<string, () => void>();
  set innerHTML(_html: string) { this.children = []; }
  append(...nodes: ElementFake[]) { for (const node of nodes) { node.parentElement = this; this.children.push(node); } }
  appendChild(node: ElementFake) { this.append(node); }
  prepend(...nodes: ElementFake[]) { this.children.unshift(...nodes); }
  replaceChildren(...nodes: ElementFake[]) { this.children = []; this.append(...nodes); }
  querySelectorAll(selector: string) { return selector === 'button' ? this.children : []; }
  setAttribute(k: string, v: string) { this.attrs.set(k, v); }
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  addEventListener(k: string, fn: () => void) { this.listeners.set(k, fn); }
  click() { this.listeners.get('click')?.(); }
}

afterEach(() => vi.unstubAllGlobals());

it('uses the registered back action for the board X and returns to Play', () => {
  const nodes = new Map<string, ElementFake>(['m-title', 'm-sub'].map(id => [id, new ElementFake()]));
  let markup = '';
  const root = {
    querySelector: () => null,
    insertAdjacentHTML(_position: string, html: string) {
      markup = html;
      for (const [, id] of html.matchAll(/id="([^"]+)"/g)) {
        const node = new ElementFake(); node.parentElement = new ElementFake(); nodes.set(id, node);
      }
      nodes.get('ol-rules')!.append(new ElementFake(), new ElementFake());
    },
  };
  vi.stubGlobal('document', {
    getElementById: (id: string) => nodes.get(id), activeElement: null,
    createElement: () => new ElementFake(), createTextNode: () => new ElementFake(),
  });
  vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
  const show = vi.fn(), to = vi.fn();
  mountOnlineLobby(root as unknown as HTMLElement, {
    router: { show }, home: { to }, actions: { online: { host: vi.fn(), join: vi.fn() } },
    screens: { onlineStatus: { openFrom: vi.fn(), render: vi.fn() } },
  } as unknown as OnlineLobbyPorts);
  expect(markup).toContain(`id="${screenMeta('m-online').backButton}" class="pclose"`);
  expect(markup).toContain('class="cv"');
  expect(markup).not.toContain('class="back btn"');
  nodes.get(screenMeta('m-online').backButton!)!.click();
  expect(to).toHaveBeenCalledExactlyOnceWith('m-sub');
  expect(show).not.toHaveBeenCalled();
});

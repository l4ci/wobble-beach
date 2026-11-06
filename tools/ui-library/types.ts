import type { Lang } from '../../src/i18n';

export interface SourceRef { file: string; symbol: string; selector?: string }
export interface FixtureEvent { name: string; value?: unknown }
export interface FixtureContext {
  locale: Lang;
  card: HTMLElement;
  emit(event: FixtureEvent): void;
}
export interface LibraryCase {
  id: string;
  title: string;
  group: 'Controls' | 'Screens' | 'Canvas';
  description: string;
  sources: readonly SourceRef[];
  owners: readonly string[];
  states: readonly string[];
  capabilities: string;
  mount(context: FixtureContext): Promise<void>;
}
export type FrameMessage =
  | { channel: 'wb-ui-library'; generation: string; type: 'rendered'; facts: string; accessibility: string[] }
  | { channel: 'wb-ui-library'; generation: string; type: 'event'; event: FixtureEvent }
  | { channel: 'wb-ui-library'; generation: string; type: 'error'; error: string };

import type { Lang } from '../../src/i18n';

/** Drops `readonly` from every key, so a fixture can patch a view in place. */
export type Mutable<T> = { -readonly [K in keyof T]: T[K] };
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
  group: 'Foundations' | 'Controls' | 'Feedback' | 'Screens' | 'Canvas' | 'Assets';
  description: string;
  sources: readonly SourceRef[];
  owners: readonly string[];
  states: readonly string[];
  capabilities: string;
  /** Per-state DOM expectations that the runtime verifier reads from the rendered frame. */
  expectations?: readonly StateExpectation[];
  /**
   * `atom` renders alone on a white sheet, one fresh frame per declared state; `composition` (the default) keeps
   * the game context it cannot exist without. The classification is documented in docs/ui-library.md.
   */
  presentation?: 'atom' | 'composition';
  /**
   * `per-state` (default for atoms) gives every declared state its own labelled frame. `single-sheet` keeps one
   * white frame for an atom whose states are members of one enumerated set or one drawing sheet.
   */
  atomLayout?: 'per-state' | 'single-sheet';
  /** Grow an opted-in atom single sheet to its full content height; the selected viewport still sets its width. */
  fitContent?: boolean;
  /** A scrollable asset gallery can fill the available space in Auto. */
  fluidSize?: boolean;
  /**
   * A composition whose states are device sizes (#1556): one frame per declared state at that state's size, with optional
   * safe-area insets, at the bottom and at both sides, the frame sets through the `--safe-raw-*` tokens. States not listed take the selected viewport.
   */
  viewports?: Readonly<Record<string, StateViewport>>;
  /** The hour of the backdrop behind a composition; noon without it. */
  daytime?: 'night';
  /** Initial CSS height of a state frame (default 160); frames grow to their content. Fixed-position specimens need room. */
  cellHeight?: number;
  /** Contextual limits of this case (what the fixture shows and what it does not prove); shown, never faked. */
  obligations?: readonly string[];
  mount(context: FixtureContext): Promise<void>;
}
export interface StateViewport { width: number; height: number; insetBottom?: number; insetSides?: number; insetRight?: number }
export type FrameMessage =
  | { channel: 'wb-ui-library'; generation: string; type: 'rendered'; facts: string; accessibility: string[]; verification: StateVerification[]; height: number }
  | { channel: 'wb-ui-library'; generation: string; type: 'event'; event: FixtureEvent }
  | { channel: 'wb-ui-library'; generation: string; type: 'error'; error: string };

/** A named state must be observable: the selector must match and, when given, role/attribute/text must agree. */
export interface StateExpectation {
  state: string;
  selector: string;
  role?: string;
  /** Exact attribute value; a function is evaluated lazily so it follows the frame locale. */
  attribute?: readonly [name: string, value: string | (() => string)];
  /** Substring the element text must contain; a function is evaluated lazily so it follows the frame locale. */
  text?: string | (() => string);
  /** Selector that must NOT match (for example a busy marker when the state is `ready`). */
  absent?: string;
  /** Some matched element must be the document's active element. */
  focused?: boolean;
  /** Current `.value` of the matched form control. */
  value?: string;
  /** Extra selector that stays visible in this state's isolated frame (for example the trigger of a transient overlay). */
  also?: string;
  /** Native interaction run in the frame before this state is read (key press, click, fast-forwarded timer). */
  act?: () => void | Promise<void>;
}

export type CandidateKind = 'ui-module' | 'screen' | 'control' | 'state-member' | 'registry-item';
/** Source-discovered UI producer. `key` is `<file>#<kind-prefixed id>`; see coverage.ts. */
export interface Candidate { key: string; kind: CandidateKind; file: string; label: string }

/** Reviewed mapping: candidate -> family occurrence -> required named states -> executable cases. */
export interface Obligation {
  key: string;
  family?: string;
  states: readonly string[];
  cases: readonly string[];
  /** Narrow nonvisual alias of another candidate key. */
  alias?: { of: string; reason: string };
  /** Narrow nonvisual exclusion; blanket reasons are rejected. */
  exclusion?: { reason: string };
}
export interface CaseDecl { id: string; states: readonly string[] }
export interface CoverageInput {
  candidates: readonly Candidate[];
  obligations: readonly Obligation[];
  cases: readonly CaseDecl[];
  /** Case ids that rendered in this run; omitted in static mode. */
  rendered?: ReadonlySet<string>;
  /** Case ids whose StateExpectations all passed in this run; omitted in static mode. */
  verified?: ReadonlySet<string>;
}
export type GapKind =
  | 'unmapped-candidate' | 'stale-obligation' | 'unknown-case' | 'missing-state' | 'no-case'
  | 'weak-exclusion' | 'bad-alias' | 'unrendered' | 'unverified' | 'ledger' | 'sound' | 'presentation';
export interface Gap { kind: GapKind; key: string; detail: string }
export interface CoverageReport {
  gaps: Gap[];
  /** discovered >= declared >= rendered >= verified; each counts obligations, never files. */
  counts: { discovered: number; declared: number; rendered: number; verified: number };
}

export interface StateVerification { state: string; status: 'pass' | 'fail' | 'no-expectation'; failures: string[] }

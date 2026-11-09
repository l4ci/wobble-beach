import ts from 'typescript';
import type { Candidate } from './types';

const CONTROL_TAGS = new Set(['button', 'input', 'select', 'textarea', 'a', 'summary']);
const TAG = /<([a-zA-Z][a-zA-Z0-9-]*)\b([^<>]*)>/g;

function controlKey(tag: string, attrs: string): string {
  const id = /\bid="([^"\s$][^"$]*)"/.exec(attrs)?.[1]?.trim();
  if (id) return `${tag}#${id}`;
  // Identity-bearing data attributes distinguish otherwise anonymous controls (mode cards, quick starts, tabs).
  const data = /\bdata-(?!i18n)([a-z-]+)="([^"\s$][^"$]*)"/.exec(attrs);
  if (data) return `${tag}[data-${data[1]}=${data[2]}]`;
  const i18n = /\bdata-i18n(?:-html)?="([^"$]+)"/.exec(attrs)?.[1];
  if (i18n) return `${tag}~${i18n}`;
  const cls = /\bclass="([^"]*)"/.exec(attrs)?.[1]?.trim().split(/\s+/)[0];
  return cls ? `${tag}.${cls}` : tag;
}

/** Scans markup text (an HTML template or a whole .html file) for interactive controls. */
function markupControls(file: string, markup: string, out: Map<string, Candidate>): void {
  for (const match of markup.matchAll(TAG)) {
    const tag = match[1].toLowerCase();
    if (!CONTROL_TAGS.has(tag)) continue;
    let label = controlKey(tag, match[2]);
    for (let n = 2; out.has(`${file}#control:${label}`); n++) label = `${controlKey(tag, match[2])}@${n}`;
    out.set(`${file}#control:${label}`, { key: `${file}#control:${label}`, kind: 'control', file, label });
  }
}

function templateText(node: ts.TemplateLiteral): string {
  if (ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return node.head.text + node.templateSpans.map(span => ' ' + span.literal.text).join('');
}

/**
 * Stable member name of one registry array element: a string literal, the first string of a tuple,
 * an object literal's `id`, or the first string argument of a helper call (`def('games', ...)`).
 * Anything else (spread, mapped or computed) returns undefined and becomes an explicit `*computed` candidate.
 */
function arrayMember(el: ts.Expression): string | undefined {
  const node = unwrap(el);
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isArrayLiteralExpression(node)) { const first = node.elements[0]; return first && ts.isStringLiteralLike(first) ? first.text : undefined; }
  if (ts.isObjectLiteralExpression(node)) {
    for (const prop of node.properties) if (ts.isPropertyAssignment(prop) && propName(prop.name) === 'id' && ts.isStringLiteralLike(prop.initializer)) return prop.initializer.text;
    return undefined;
  }
  if (ts.isCallExpression(node)) { const first = node.arguments[0]; return first && ts.isStringLiteralLike(first) ? first.text : undefined; }
  return undefined;
}
const exported = (node: ts.Node): boolean =>
  ts.canHaveModifiers(node) && !!ts.getModifiers(node)?.some(m => m.kind === ts.SyntaxKind.ExportKeyword);
const propName = (name: ts.PropertyName): string | undefined =>
  ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name) ? name.text : undefined;
function unwrap(expr: ts.Expression): ts.Expression {
  while (ts.isAsExpression(expr) || ts.isSatisfiesExpression(expr) || ts.isParenthesizedExpression(expr)) expr = expr.expression;
  return expr;
}
function enclosingFunction(node: ts.Node): string {
  for (let cur: ts.Node | undefined = node.parent; cur; cur = cur.parent) {
    if ((ts.isFunctionDeclaration(cur) || ts.isMethodDeclaration(cur)) && cur.name) return cur.name.getText();
    if ((ts.isArrowFunction(cur) || ts.isFunctionExpression(cur)) && ts.isVariableDeclaration(cur.parent) && ts.isIdentifier(cur.parent.name)) return cur.parent.name.text;
  }
  return '<module>';
}

/** Parses one source file and returns its UI producers: screens, controls, state members, registry items. */
export function scanCandidates(file: string, text: string): Candidate[] {
  const out = new Map<string, Candidate>();
  const add = (kind: Candidate['kind'], id: string, label: string) => out.set(`${file}#${id}`, { key: `${file}#${id}`, kind, file, label });
  if (file.endsWith('.html')) { markupControls(file, text, out); return [...out.values()]; }
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const visit = (node: ts.Node): void => {
    if (ts.isTemplateLiteral(node)) markupControls(file, templateText(node), out);
    else if (ts.isStringLiteral(node) && node.text.includes('<')) markupControls(file, node.text, out);
    // `menuHeader({ backId: 'x' })` (ui/components/menu-header.ts) builds the Back pill: the id lives in the call, not in the screen's markup.
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'menuHeader') {
      const arg = node.arguments[0] && unwrap(node.arguments[0]);
      const back = arg && ts.isObjectLiteralExpression(arg)
        ? arg.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && propName(p.name) === 'backId' && ts.isStringLiteralLike(p.initializer))
        : undefined;
      if (back) add('control', `control:button#${(back.initializer as ts.StringLiteral).text}`, `button#${(back.initializer as ts.StringLiteral).text}`);
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'createElement') {
      const arg = node.arguments[0];
      if (arg && ts.isStringLiteralLike(arg) && CONTROL_TAGS.has(arg.text)) add('control', `control:create:${arg.text}@${enclosingFunction(node)}`, `create:${arg.text}@${enclosingFunction(node)}`);
    }
    if (ts.isVariableDeclaration(node) && node.initializer) {
      const typeName = node.type && ts.isTypeReferenceNode(node.type) ? node.type.typeName.getText() : '';
      const init = unwrap(node.initializer);
      if (typeName === 'ScreenDef' && ts.isObjectLiteralExpression(init)) {
        for (const prop of init.properties) {
          if (ts.isPropertyAssignment(prop) && propName(prop.name) === 'id' && ts.isStringLiteralLike(prop.initializer)) add('screen', `screen:${prop.initializer.text}`, prop.initializer.text);
        }
      } else if (ts.isIdentifier(node.name) && ts.isVariableDeclarationList(node.parent) && exported(node.parent.parent)) {
        const name = node.name.text;
        if (ts.isObjectLiteralExpression(init)) {
          for (const prop of init.properties) {
            const key = (ts.isPropertyAssignment(prop) || ts.isShorthandPropertyAssignment(prop)) ? propName(prop.name) : undefined;
            if (key !== undefined) add('registry-item', `registry:${name}.${key}`, `${name}.${key}`);
          }
        } else if (ts.isArrayLiteralExpression(init)) {
          for (const el of init.elements) {
            const member = arrayMember(el);
            add('registry-item', `registry:${name}.${member ?? '*computed'}`, `${name}.${member ?? '*computed'}`);
          }
        }
      }
    }
    // Exported interface properties typed as a string-literal union (`status: 'idle' | 'error'`) are state domains too.
    if (ts.isInterfaceDeclaration(node) && exported(node)) {
      for (const member of node.members) {
        if (!ts.isPropertySignature(member) || !member.type || !ts.isUnionTypeNode(member.type)) continue;
        const prop = propName(member.name);
        const literals = member.type.types.filter((t): t is ts.LiteralTypeNode => ts.isLiteralTypeNode(t) && ts.isStringLiteral(t.literal));
        const others = member.type.types.filter(t => !(ts.isLiteralTypeNode(t) && (ts.isStringLiteral(t.literal) || t.literal.kind === ts.SyntaxKind.NullKeyword)));
        if (prop && literals.length >= 2 && !others.length) for (const t of literals) add('state-member', `state:${node.name.text}.${prop}.${(t.literal as ts.StringLiteral).text}`, `${node.name.text}.${prop}.${(t.literal as ts.StringLiteral).text}`);
      }
    }
    if (ts.isTypeAliasDeclaration(node) && exported(node) && ts.isUnionTypeNode(node.type)) {
      const literals = node.type.types.filter((t): t is ts.LiteralTypeNode => ts.isLiteralTypeNode(t) && ts.isStringLiteral(t.literal));
      if (literals.length === node.type.types.length) for (const t of literals) add('state-member', `state:${node.name.text}.${(t.literal as ts.StringLiteral).text}`, `${node.name.text}.${(t.literal as ts.StringLiteral).text}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...out.values()];
}


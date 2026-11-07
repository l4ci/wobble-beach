import ts from 'typescript';
import type { Candidate } from './types';

const CONTROL_TAGS = new Set(['button', 'input', 'select', 'textarea', 'a', 'summary']);
const TAG = /<([a-zA-Z][a-zA-Z0-9-]*)\b([^<>]*)>/g;

function controlKey(tag: string, attrs: string): string {
  const id = /\bid="([^"$]+)"/.exec(attrs)?.[1];
  if (id) return `${tag}#${id}`;
  const cls = /\bclass="([^"]*)"/.exec(attrs)?.[1]?.trim().split(/\s+/)[0];
  return cls ? `${tag}.${cls}` : tag;
}

/** Scans markup text (an HTML template or a whole .html file) for interactive controls. */
function markupControls(file: string, markup: string, out: Map<string, Candidate>): void {
  for (const match of markup.matchAll(TAG)) {
    const tag = match[1].toLowerCase();
    if (!CONTROL_TAGS.has(tag)) continue;
    const label = controlKey(tag, match[2]);
    out.set(`${file}#control:${label}`, { key: `${file}#control:${label}`, kind: 'control', file, label });
  }
}

function templateText(node: ts.TemplateLiteral): string {
  if (ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return node.head.text + node.templateSpans.map(span => ' ' + span.literal.text).join('');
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
          for (const el of init.elements) if (ts.isStringLiteralLike(el)) add('registry-item', `registry:${name}.${el.text}`, `${name}.${el.text}`);
        }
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


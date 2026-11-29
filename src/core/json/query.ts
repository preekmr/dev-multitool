/**
 * Full JSONPath queries (`$..price`, `$.items[*].id`, `$.books[?(@.price > 10)]`, slices, unions)
 * through jsonpath-plus, mapped back to ranges in the document.
 * Pure: no `vscode` import.
 *
 * Filters run in jsonpath-plus's "safe" evaluator, which reads values but never runs JavaScript.
 * The document is turned into plain values from jsonc-parser's tree, so comments, trailing commas
 * and half-written JSON work as they do everywhere else here, and duplicate keys keep the last
 * value (JSON.parse semantics).
 */
import { JSONPath } from 'jsonpath-plus';
import type { Node } from 'jsonc-parser';
import { ToolError } from '../tool';
import { parseJson, resolveInTree, type OffsetRange } from './locate';
import type { PathSegment } from './path';

/** More matches than this are counted but not all highlighted, so the editor stays responsive. */
export const MAX_HIGHLIGHTED_MATCHES = 5000;

export interface QueryMatch extends OffsetRange {
  path: PathSegment[];
}

export interface QueryResult {
  /** Matches in document order, without repeats. */
  matches: QueryMatch[];
  /** How many matches there were, even when `matches` was cut to MAX_HIGHLIGHTED_MATCHES. */
  total: number;
}

/** Plain JS value of a jsonc-parser node. Every key becomes an own property, `__proto__` included. */
function valueOf(node: Node): unknown {
  switch (node.type) {
    case 'object': {
      const out: Record<string, unknown> = {};
      for (const prop of node.children ?? []) {
        const [key, value] = prop.children ?? [];
        if (!key) continue;
        Object.defineProperty(out, String(key.value), {
          value: value ? valueOf(value) : null,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return out;
    }
    case 'array':
      return (node.children ?? []).map(valueOf);
    default:
      return node.value ?? null;
  }
}

/** Splits a JSON Pointer (RFC 6901) as jsonpath-plus writes it into path segments. */
function pointerSegments(pointer: string): PathSegment[] {
  if (pointer === '') return [];
  return pointer
    .slice(1)
    .split('/')
    .map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
}

function evaluate(query: string, json: unknown): string[] {
  try {
    const out = JSONPath({ path: query, json: json as object, resultType: 'pointer', eval: 'safe', wrap: true });
    return Array.isArray(out) ? (out as string[]) : [];
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new ToolError(`Invalid query: ${message.replace(/^jsonPath:\s*/, '')}`);
  }
}

/**
 * Throws a ToolError when `query` is not a JSONPath query jsonpath-plus can run. Best effort: a
 * filter is only parsed where there is a value to test, so this runs the query on a small probe.
 * `runQuery` reports anything this misses.
 */
export function checkQuery(query: string): void {
  const q = query.trim();
  if (!q.startsWith('$')) throw new ToolError('A query starts with $, e.g. $..price or $.items[*].id');
  evaluate(q, [{}]);
}

/** Runs a JSONPath query on `text`. Throws a ToolError for a query that can't run. */
export function runQuery(text: string, query: string): QueryResult {
  const q = query.trim();
  checkQuery(q);
  const { root } = parseJson(text);
  if (!root) return { matches: [], total: 0 };
  const pointers = evaluate(q, valueOf(root));
  const seen = new Set<string>();
  const all: QueryMatch[] = [];
  for (const p of pointers) {
    if (seen.has(p)) continue;
    seen.add(p);
    const path = pointerSegments(p);
    const r = resolveInTree(root, path);
    // Array segments come back as digit strings; store them as numbers like the rest of the module.
    if (r.found) all.push({ offset: r.offset, length: r.length, path: numbered(root, path) });
  }
  all.sort((a, b) => a.offset - b.offset || b.length - a.length);
  return { matches: all.slice(0, MAX_HIGHLIGHTED_MATCHES), total: all.length };
}

/** Turns digit segments that index into arrays into numbers. */
function numbered(root: Node, path: PathSegment[]): PathSegment[] {
  const out: PathSegment[] = [];
  let node: Node | undefined = root;
  for (const seg of path) {
    if (node?.type === 'array') {
      const i = Number(seg);
      out.push(i);
      node = node.children?.[i];
    } else {
      out.push(seg);
      const prop: Node | undefined = node?.children?.filter((c) => c.children?.[0]?.value === seg).pop();
      node = prop?.children?.[1];
    }
  }
  return out;
}

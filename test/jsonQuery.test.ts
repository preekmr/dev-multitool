import { describe, expect, it } from 'vitest';
import { checkQuery, MAX_HIGHLIGHTED_MATCHES, parsePath, QuerySyntaxError, runQuery } from '../src/core/json';

const doc = `{
  "store": {
    "book": [
      {"title": "A", "price": 8},
      {"title": "B", "price": 22},
      {"title": "C", "price": 12}
    ],
    "bike": {"price": 19}
  },
  "a-b": [1, 2, 3],
  "a/b": {"~x": true}
}`;
const texts = (text: string, q: string) => runQuery(text, q).matches.map((m) => text.slice(m.offset, m.offset + m.length));

describe('runQuery', () => {
  it('recursive descent, in document order', () => {
    const r = runQuery(doc, '$..price');
    expect(r.total).toBe(4);
    expect(texts(doc, '$..price')).toEqual(['8', '22', '12', '19']);
    expect(r.matches[3].path).toEqual(['store', 'bike', 'price']);
  });

  it('wildcards, slices, unions', () => {
    expect(texts(doc, '$.store.book[*].title')).toEqual(['"A"', '"B"', '"C"']);
    expect(texts(doc, "$['a-b'][1:]")).toEqual(['2', '3']);
    expect(texts(doc, '$.store.book[0,2].price')).toEqual(['8', '12']);
    expect(runQuery(doc, '$.store.book[1]').matches[0].path).toEqual(['store', 'book', 1]);
  });

  it('filters', () => {
    expect(texts(doc, '$.store.book[?(@.price > 10)].title')).toEqual(['"B"', '"C"']);
    expect(texts(doc, '$..book[?(@.title === "A")].price')).toEqual(['8']);
  });

  it('keys with / and ~ map back through the pointer', () => {
    expect(texts(doc, "$['a/b']['~x']")).toEqual(['true']);
  });

  it('no match is an empty result, not an error', () => {
    expect(runQuery(doc, '$..nope')).toEqual({ matches: [], total: 0 });
    expect(runQuery('', '$..a')).toEqual({ matches: [], total: 0 });
  });

  it('JSONC, duplicate keys and half-written JSON', () => {
    const jsonc = '{\n  // c\n  "a": [1, 2,],\n  "a": [3],\n}';
    expect(texts(jsonc, '$.a[*]')).toEqual(['3']);
    expect(texts('{"a": [1, 2, {"b": 3', '$..b')).toEqual(['3']);
  });

  it('__proto__ is an ordinary key', () => {
    const t = '{"__proto__": {"x": 1}, "y": {"x": 2}}';
    expect(texts(t, '$..x')).toEqual(['1', '2']);
  });

  it('filters never run JavaScript', () => {
    expect(() => runQuery(doc, '$[?(@.constructor.constructor("return process")().exit())]')).toThrow(/Invalid query/);
  });

  it('caps highlighted matches but counts them all', () => {
    const big = '[' + Array.from({ length: MAX_HIGHLIGHTED_MATCHES + 10 }, () => 1).join(',') + ']';
    const r = runQuery(big, '$[*]');
    expect(r.total).toBe(MAX_HIGHLIGHTED_MATCHES + 10);
    expect(r.matches).toHaveLength(MAX_HIGHLIGHTED_MATCHES);
  });
});

describe('checkQuery', () => {
  it('needs a leading $ and valid syntax', () => {
    expect(() => checkQuery('$..price')).not.toThrow();
    expect(() => checkQuery('..price')).toThrow(/starts with \$/);
    expect(() => checkQuery('$[?(')).toThrow(/Invalid query/);
  });

  it('parsePath marks query syntax with QuerySyntaxError', () => {
    for (const q of ['$..a', '$.a[*]', '$.a[?(@.b)]', '$.a[1:2]', '$.a[0,1]', '$.*']) {
      expect(() => parsePath(q), q).toThrow(QuerySyntaxError);
    }
  });
});

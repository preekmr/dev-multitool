/**
 * Inline array count hints ("12 items" after each `[`). Pure: no `vscode` import.
 */
import type { ArrayLocation } from './locate';

export interface CountHint {
  /** Where the hint goes: right after the array's `[`. */
  offset: number;
  label: string;
}

export function itemsLabel(count: number): string {
  return `${count} ${count === 1 ? 'item' : 'items'}`;
}

/** Hints for arrays with at least `minItems` items whose `[` lies in `[from, to]`. */
export function countHints(arrays: readonly ArrayLocation[], minItems: number, from = 0, to = Infinity): CountHint[] {
  return arrays
    .filter((a) => a.count >= minItems && a.openBracketOffset >= from && a.openBracketOffset <= to)
    .map((a) => ({ offset: a.openBracketOffset + 1, label: itemsLabel(a.count) }));
}

/**
 * Count hints for collapsed arrays and objects ("12 items", "5 keys" after the `[` or `{`).
 * Pure: no `vscode` import.
 *
 * VS Code has no API that says which regions are folded. A folded region hides the lines after its
 * first line, so it shows up as a gap between the editor's visible ranges. A container is collapsed
 * when its opening line is the last visible line before a gap that ends at its closing line, or on
 * the line before it (JSON folding keeps the closing bracket's line visible).
 */
import type { ContainerLocation } from './locate';

export interface CountHint {
  /** Where the hint goes: right after the `[` or `{`. */
  offset: number;
  label: string;
}

/** A run of hidden lines between two visible ranges. */
export interface FoldGap {
  /** Last visible line before the hidden lines: where the fold starts. */
  startLine: number;
  /** Last hidden line. */
  endLine: number;
}

/** 0-based line ranges, both ends included, as `TextEditor.visibleRanges` gives them. */
export interface LineRange {
  start: number;
  end: number;
}

export function itemsLabel(count: number): string {
  return `${count} ${count === 1 ? 'item' : 'items'}`;
}

export function keysLabel(count: number): string {
  return `${count} ${count === 1 ? 'key' : 'keys'}`;
}

/** Hidden runs of lines between visible ranges. Lines above or below the viewport are not gaps. */
export function foldGaps(visible: readonly LineRange[]): FoldGap[] {
  const sorted = [...visible].sort((a, b) => a.start - b.start);
  const gaps: FoldGap[] = [];
  for (let i = 0; i + 1 < sorted.length; i++) {
    const end = sorted[i].end;
    const next = sorted[i + 1].start;
    if (next > end + 1) gaps.push({ startLine: end, endLine: next - 1 });
  }
  return gaps;
}

/**
 * Hints for the containers that are collapsed, per `gaps`.
 * `lineOf` maps an offset to its 0-based line. Containers with fewer than `minItems` entries get none.
 */
export function collapsedHints(
  containers: readonly ContainerLocation[],
  gaps: readonly FoldGap[],
  lineOf: (offset: number) => number,
  minItems: number,
): CountHint[] {
  if (gaps.length === 0) return [];
  const byStart = new Map(gaps.map((g) => [g.startLine, g]));
  const hints: CountHint[] = [];
  const used = new Set<number>();
  for (const c of containers) {
    const open = lineOf(c.openOffset);
    const gap = byStart.get(open);
    if (!gap || used.has(open)) continue;
    const close = lineOf(c.closeOffset);
    if (gap.endLine !== close && gap.endLine !== close - 1) continue;
    // Containers come outer first, so with `[{` on one line the outer one that matches wins.
    used.add(open);
    if (c.count < minItems) continue;
    hints.push({ offset: c.openOffset + 1, label: c.kind === 'array' ? itemsLabel(c.count) : keysLabel(c.count) });
  }
  return hints.sort((a, b) => a.offset - b.offset);
}

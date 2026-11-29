/**
 * Count hints on collapsed arrays and objects: "12 items" / "5 keys" right after the `[` or `{`
 * of a folded region in JSON and JSONC files.
 *
 * VS Code has no fold-state API, so folds are read from each editor's visible ranges (a fold hides
 * the lines after its first line). The hints are redrawn when the set of folds changes.
 * The parse is cached per document version.
 */
import * as vscode from 'vscode';
import { collapsedHints, collectContainers, foldGaps, type ContainerLocation, type FoldGap } from '../../core/json';
import {
  HINT_DEFAULTS,
  HINT_LANGUAGES,
  HINTS_ENABLED_SETTING,
  HINTS_MIN_ITEMS_SETTING,
  MAX_FILE_SIZE_SETTING,
} from './commands';

/** Folding fires many visible-range events while scrolling; redraw at most this often. */
const REFRESH_DELAY_MS = 100;

interface Settings {
  enabled: boolean;
  minItems: number;
  maxChars: number;
}

function settings(): Settings {
  const config = vscode.workspace.getConfiguration('multitool');
  const num = (key: string, fallback: number) => {
    const v = config.get<number>(key, fallback);
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback;
  };
  return {
    enabled: config.get<boolean>(HINTS_ENABLED_SETTING, HINT_DEFAULTS.enabled) !== false,
    minItems: num(HINTS_MIN_ITEMS_SETTING, HINT_DEFAULTS.minItems),
    // Text length is in UTF-16 code units; close enough to bytes for a size guard.
    maxChars: num(MAX_FILE_SIZE_SETTING, HINT_DEFAULTS.maxFileSizeKB) * 1024,
  };
}

const isHintLanguage = (document: vscode.TextDocument) => (HINT_LANGUAGES as readonly string[]).includes(document.languageId);

/** Folds of one editor, from its visible ranges. */
function editorGaps(editor: vscode.TextEditor): FoldGap[] {
  return foldGaps(editor.visibleRanges.map((r) => ({ start: r.start.line, end: r.end.line })));
}

/** A key for the folds shown for a document across its editors, to tell when they change. */
function foldKey(gaps: readonly FoldGap[]): string {
  return gaps.map((g) => `${g.startLine}-${g.endLine}`).join(',');
}

export class ArrayCountHints implements vscode.InlayHintsProvider, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeInlayHints = this.changed.event;
  private readonly cache = new Map<string, { version: number; containers: ContainerLocation[] }>();
  /** Last seen folds per document, so scrolling alone doesn't redraw. */
  private readonly folds = new Map<string, string>();
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** Asks VS Code to redraw the hints, e.g. after a settings change. */
  refresh(): void {
    this.changed.fire();
  }

  /** Called when an editor's visible ranges change: redraws when its document's folds changed. */
  visibleRangesChanged(editor: vscode.TextEditor): void {
    if (!isHintLanguage(editor.document)) return;
    const key = editor.document.uri.toString();
    const now = foldKey(this.gapsFor(editor.document));
    if ((this.folds.get(key) ?? '') === now) return;
    this.folds.set(key, now);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.refresh();
    }, REFRESH_DELAY_MS);
  }

  forget(document: vscode.TextDocument): void {
    const key = document.uri.toString();
    this.cache.delete(key);
    this.folds.delete(key);
  }

  /** Folds of every visible editor showing `document` (split editors can fold differently). */
  private gapsFor(document: vscode.TextDocument): FoldGap[] {
    const key = document.uri.toString();
    const gaps = vscode.window.visibleTextEditors.filter((e) => e.document.uri.toString() === key).flatMap(editorGaps);
    return gaps.sort((a, b) => a.startLine - b.startLine || a.endLine - b.endLine);
  }

  private containers(document: vscode.TextDocument): ContainerLocation[] {
    const key = document.uri.toString();
    const hit = this.cache.get(key);
    if (hit && hit.version === document.version) return hit.containers;
    const containers = collectContainers(document.getText());
    this.cache.set(key, { version: document.version, containers });
    return containers;
  }

  provideInlayHints(document: vscode.TextDocument, range: vscode.Range): vscode.InlayHint[] {
    const s = settings();
    if (!s.enabled) return [];
    const gaps = this.gapsFor(document);
    this.folds.set(document.uri.toString(), foldKey(gaps));
    if (gaps.length === 0) return [];
    const last = document.lineAt(document.lineCount - 1).range.end;
    if (document.offsetAt(last) > s.maxChars) return [];
    const from = document.offsetAt(range.start);
    const to = document.offsetAt(range.end);
    const lineOf = (offset: number) => document.positionAt(offset).line;
    return collapsedHints(this.containers(document), gaps, lineOf, s.minItems)
      .filter((h) => h.offset - 1 >= from && h.offset - 1 <= to)
      .map((h) => {
        const hint = new vscode.InlayHint(document.positionAt(h.offset), h.label);
        hint.paddingLeft = true;
        hint.paddingRight = true;
        return hint;
      });
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.changed.dispose();
    this.cache.clear();
    this.folds.clear();
  }
}

export function registerArrayCountHints(context: vscode.ExtensionContext): ArrayCountHints {
  const provider = new ArrayCountHints();
  context.subscriptions.push(
    provider,
    vscode.languages.registerInlayHintsProvider(
      HINT_LANGUAGES.map((language) => ({ language })),
      provider,
    ),
    vscode.window.onDidChangeTextEditorVisibleRanges((e) => provider.visibleRangesChanged(e.textEditor)),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('multitool.json')) provider.refresh();
    }),
    vscode.workspace.onDidCloseTextDocument((d) => provider.forget(d)),
  );
  return provider;
}

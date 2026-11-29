/**
 * Inline array count hints: "12 items" right after each `[` in JSON and JSONC files.
 * The parse is cached per document version, and only hints in the requested (visible) range are made.
 */
import * as vscode from 'vscode';
import { collectArrays, countHints, type ArrayLocation } from '../../core/json';
import {
  HINT_DEFAULTS,
  HINT_LANGUAGES,
  HINTS_ENABLED_SETTING,
  HINTS_MIN_ITEMS_SETTING,
  MAX_FILE_SIZE_SETTING,
} from './commands';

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

export class ArrayCountHints implements vscode.InlayHintsProvider, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeInlayHints = this.changed.event;
  private readonly cache = new Map<string, { version: number; arrays: ArrayLocation[] }>();

  /** Asks VS Code to redraw the hints, e.g. after a settings change. */
  refresh(): void {
    this.changed.fire();
  }

  forget(document: vscode.TextDocument): void {
    this.cache.delete(document.uri.toString());
  }

  private arrays(document: vscode.TextDocument): ArrayLocation[] {
    const key = document.uri.toString();
    const hit = this.cache.get(key);
    if (hit && hit.version === document.version) return hit.arrays;
    const arrays = collectArrays(document.getText());
    this.cache.set(key, { version: document.version, arrays });
    return arrays;
  }

  provideInlayHints(document: vscode.TextDocument, range: vscode.Range): vscode.InlayHint[] {
    const s = settings();
    if (!s.enabled) return [];
    const last = document.lineAt(document.lineCount - 1).range.end;
    if (document.offsetAt(last) > s.maxChars) return [];
    const from = document.offsetAt(range.start);
    const to = document.offsetAt(range.end);
    return countHints(this.arrays(document), s.minItems, from, to).map((h) => {
      const hint = new vscode.InlayHint(document.positionAt(h.offset), h.label);
      hint.paddingRight = true;
      return hint;
    });
  }

  dispose(): void {
    this.changed.dispose();
    this.cache.clear();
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
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('multitool.json')) provider.refresh();
    }),
    vscode.workspace.onDidCloseTextDocument((d) => provider.forget(d)),
  );
  return provider;
}

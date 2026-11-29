/**
 * Query mode for Go to Path…: every match of a JSONPath query is highlighted, the current one is
 * selected, and the status bar shows "2 of 12". Next/Previous Query Match (F3 / Shift+F3) move
 * between them, Clear Query Matches (Escape) removes them. Editing the document or switching
 * editors clears the matches, since their ranges would be out of date.
 */
import * as vscode from 'vscode';
import type { QueryResult } from '../../core/json';
import { JSON_PATH, QUERY_ACTIVE_CONTEXT } from './commands';

interface Active {
  editor: vscode.TextEditor;
  version: number;
  query: string;
  ranges: vscode.Range[];
  total: number;
  index: number;
}

export class QueryMatches implements vscode.Disposable {
  private readonly all = vscode.window.createTextEditorDecorationType({
    backgroundColor: new vscode.ThemeColor('editor.findMatchHighlightBackground'),
    borderColor: new vscode.ThemeColor('editor.findMatchHighlightBorder'),
    borderStyle: 'solid',
    borderWidth: '1px',
    overviewRulerColor: new vscode.ThemeColor('editorOverviewRuler.findMatchForeground'),
    overviewRulerLane: vscode.OverviewRulerLane.Center,
  });
  private readonly current = vscode.window.createTextEditorDecorationType({
    backgroundColor: new vscode.ThemeColor('editor.findMatchBackground'),
    borderColor: new vscode.ThemeColor('editor.findMatchBorder'),
    borderStyle: 'solid',
    borderWidth: '1px',
  });
  readonly item: vscode.StatusBarItem;
  private active: Active | undefined;

  constructor() {
    this.item = vscode.window.createStatusBarItem('multitool.json.matches', vscode.StatusBarAlignment.Right, 101);
    this.item.name = 'Multitool JSON Query Matches';
    this.item.command = JSON_PATH.nextMatch;
  }

  get isActive(): boolean {
    return this.active !== undefined;
  }

  /** Shows the matches of `query` in `editor` and selects the first one at or after the cursor. */
  show(editor: vscode.TextEditor, query: string, result: QueryResult): void {
    this.clear();
    const doc = editor.document;
    const ranges = result.matches.map((m) => new vscode.Range(doc.positionAt(m.offset), doc.positionAt(m.offset + m.length)));
    const cursor = editor.selection.start;
    const after = ranges.findIndex((r) => r.start.compareTo(cursor) >= 0);
    this.active = { editor, version: doc.version, query, ranges, total: result.total, index: after === -1 ? 0 : after };
    editor.setDecorations(this.all, ranges);
    void vscode.commands.executeCommand('setContext', QUERY_ACTIVE_CONTEXT, true);
    this.go(0);
  }

  /** Moves to the next (+1) or previous (-1) match, wrapping around. */
  go(step: number): void {
    const a = this.active;
    if (!a) return;
    if (a.editor !== vscode.window.activeTextEditor || a.editor.document.version !== a.version) {
      this.clear();
      return;
    }
    const n = a.ranges.length;
    a.index = (((a.index + step) % n) + n) % n;
    const range = a.ranges[a.index];
    a.editor.selection = new vscode.Selection(range.start, range.end);
    a.editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    a.editor.setDecorations(this.current, [range]);
    const cut = a.total > n ? ` (${a.total} found, first ${n} shown)` : '';
    this.item.text = `$(search) ${a.index + 1} of ${n}${cut}`;
    this.item.tooltip = `${a.query}\nMatch ${a.index + 1} of ${n}${cut}. Click or press F3 for the next one, Shift+F3 for the previous one, Escape to clear.`;
    this.item.show();
  }

  clear(): void {
    const a = this.active;
    this.active = undefined;
    if (a) {
      a.editor.setDecorations(this.all, []);
      a.editor.setDecorations(this.current, []);
      void vscode.commands.executeCommand('setContext', QUERY_ACTIVE_CONTEXT, false);
    }
    this.item.hide();
  }

  /** Clears when the matched document changes or another editor becomes active. */
  onDocumentChanged(document: vscode.TextDocument): void {
    if (this.active && this.active.editor.document === document) this.clear();
  }

  onActiveEditorChanged(editor: vscode.TextEditor | undefined): void {
    if (this.active && this.active.editor !== editor) this.clear();
  }

  dispose(): void {
    this.clear();
    this.all.dispose();
    this.current.dispose();
    this.item.dispose();
  }
}

/** Registers Next/Previous/Clear Query Match and the listeners that clear stale matches. */
export function registerQueryMatches(context: vscode.ExtensionContext): QueryMatches {
  const matches = new QueryMatches();
  const noMatches = () => void vscode.window.setStatusBarMessage('$(search) No JSONPath query matches to move between', 3000);
  context.subscriptions.push(
    matches,
    vscode.commands.registerCommand(JSON_PATH.nextMatch, () => (matches.isActive ? matches.go(1) : noMatches())),
    vscode.commands.registerCommand(JSON_PATH.previousMatch, () => (matches.isActive ? matches.go(-1) : noMatches())),
    vscode.commands.registerCommand(JSON_PATH.clearMatches, () => matches.clear()),
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.contentChanges.length > 0) matches.onDocumentChanged(e.document);
    }),
    vscode.window.onDidChangeActiveTextEditor((e) => matches.onActiveEditorChanged(e)),
  );
  return matches;
}


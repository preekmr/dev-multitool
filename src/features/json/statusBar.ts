/**
 * Status bar for JSON and JSONC files: the path at the cursor (click copies it) and, when the
 * cursor is inside an array, that array's item count (click runs Count Array Items).
 * Updates are debounced and the parse is cached per document version.
 */
import * as vscode from 'vscode';
import { cursorInfo, DEFAULT_PATH_STYLE, describePath, itemsLabel, parseJson, PATH_STYLES, type PathStyle } from '../../core/json';
import type { ParsedJson } from '../../core/json';
import { HINT_DEFAULTS, HINT_LANGUAGES, JSON_PATH, MAX_FILE_SIZE_SETTING, PATH_STYLE_SETTING, STATUS_BAR_SETTING } from './commands';

const UPDATE_DELAY_MS = 100;
/** Longer paths are cut from the left, keeping the end: that's the part that tells values apart. */
const MAX_SHOWN = 60;

const isJsonLanguage = (document: vscode.TextDocument) => (HINT_LANGUAGES as readonly string[]).includes(document.languageId);

function shorten(path: string): string {
  return path.length <= MAX_SHOWN ? path : `…${path.slice(path.length - MAX_SHOWN + 1)}`;
}

export class JsonStatusBar implements vscode.Disposable {
  readonly path: vscode.StatusBarItem;
  readonly count: vscode.StatusBarItem;
  private cache: { uri: string; version: number; parsed: ParsedJson } | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.path = vscode.window.createStatusBarItem('multitool.json.path', vscode.StatusBarAlignment.Right, 100);
    this.path.name = 'Multitool JSON Path';
    this.path.command = JSON_PATH.copyPath;
    this.count = vscode.window.createStatusBarItem('multitool.json.count', vscode.StatusBarAlignment.Right, 99);
    this.count.name = 'Multitool JSON Array Count';
    this.count.command = JSON_PATH.countArrayItems;
  }

  /** Schedules an update, so a burst of cursor moves or keystrokes costs one parse. */
  schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.update();
    }, UPDATE_DELAY_MS);
  }

  private hide(): void {
    this.path.hide();
    this.count.hide();
  }

  private parsed(document: vscode.TextDocument): ParsedJson {
    const uri = document.uri.toString();
    if (this.cache && this.cache.uri === uri && this.cache.version === document.version) return this.cache.parsed;
    const parsed = parseJson(document.getText());
    this.cache = { uri, version: document.version, parsed };
    return parsed;
  }

  update(): void {
    const editor = vscode.window.activeTextEditor;
    const config = vscode.workspace.getConfiguration('multitool');
    if (!editor || !isJsonLanguage(editor.document) || config.get<boolean>(STATUS_BAR_SETTING, true) === false) {
      this.hide();
      return;
    }
    const document = editor.document;
    const kb = config.get<number>(MAX_FILE_SIZE_SETTING, HINT_DEFAULTS.maxFileSizeKB);
    const maxChars = (typeof kb === 'number' && Number.isFinite(kb) && kb >= 0 ? kb : HINT_DEFAULTS.maxFileSizeKB) * 1024;
    const end = document.lineAt(document.lineCount - 1).range.end;
    if (document.offsetAt(end) > maxChars) {
      this.hide();
      return;
    }
    const info = cursorInfo(this.parsed(document).root, document.offsetAt(editor.selection.active));
    if (!info) {
      this.hide();
      return;
    }
    const styleSetting = config.get<string>(PATH_STYLE_SETTING, DEFAULT_PATH_STYLE);
    const style: PathStyle = (PATH_STYLES as readonly string[]).includes(styleSetting) ? (styleSetting as PathStyle) : DEFAULT_PATH_STYLE;
    const full = describePath(info.path, style);
    this.path.text = `$(json) ${shorten(full)}`;
    this.path.tooltip = `${full}\nClick to copy the path`;
    this.path.show();
    if (info.array) {
      this.count.text = `[ ${itemsLabel(info.array.count)} ]`;
      this.count.tooltip = `${describePath(info.array.path, style)} holds ${itemsLabel(info.array.count)}`;
      this.count.show();
    } else {
      this.count.hide();
    }
  }

  forget(document: vscode.TextDocument): void {
    if (this.cache?.uri === document.uri.toString()) this.cache = undefined;
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.path.dispose();
    this.count.dispose();
    this.cache = undefined;
  }
}

export function registerJsonStatusBar(context: vscode.ExtensionContext): JsonStatusBar {
  const bar = new JsonStatusBar();
  context.subscriptions.push(
    bar,
    vscode.window.onDidChangeActiveTextEditor(() => bar.schedule()),
    vscode.window.onDidChangeTextEditorSelection((e) => {
      if (e.textEditor === vscode.window.activeTextEditor) bar.schedule();
    }),
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document === vscode.window.activeTextEditor?.document) bar.schedule();
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('multitool.json')) bar.schedule();
    }),
    vscode.workspace.onDidCloseTextDocument((d) => bar.forget(d)),
  );
  bar.update();
  return bar;
}

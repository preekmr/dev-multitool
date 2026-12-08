/**
 * Certificate Check Host: asks for a host, connects only when the user confirms the input box, and opens
 * the certificate report in a new tab. The logic lives in src/core/cert (pure, tested).
 */
import * as vscode from 'vscode';
import { checkHost, parseHostTarget } from '../../core/cert/host';
import { describeProxy, resolveProxy } from '../../core/cert/proxy';
import { ToolError } from '../../core/tool';
import { tracked } from '../tracked';
import { CERT } from './commands';

/** A selection that looks like a host or URL, to prefill the input box. */
function hostFromSelection(): string {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.selection.isEmpty) return '';
  const text = editor.document.getText(editor.selection).trim();
  if (text.length > 300 || /\s/.test(text)) return '';
  try {
    parseHostTarget(text);
    return text;
  } catch {
    return '';
  }
}

async function checkHostCommand(): Promise<void> {
  const title = 'Certificate Check Host';
  const input = await vscode.window.showInputBox({
    title,
    value: hostFromSelection(),
    prompt: 'Host to connect to, e.g. example.com, example.com:8443 or https://example.com. Only a TLS handshake is sent.',
    placeHolder: 'example.com:443',
    validateInput: (value) => {
      try {
        parseHostTarget(value);
        return undefined;
      } catch (err) {
        return err instanceof Error ? err.message : String(err);
      }
    },
  });
  if (input === undefined) return;
  const target = parseHostTarget(input);
  const http = vscode.workspace.getConfiguration('http');
  const indent = vscode.workspace.getConfiguration('multitool').get<string | number>('indent', 'auto');
  const space = indent === 'tab' ? '\t' : typeof indent === 'number' ? indent : 2;

  try {
    await tracked(CERT.checkHost, 'newDocument', 1, async () => {
      // VS Code's proxy settings first, then HTTPS_PROXY / HTTP_PROXY / ALL_PROXY / NO_PROXY.
      const proxy = resolveProxy(target, {
        proxy: http.get<string>('proxy', ''),
        noProxy: http.get<string[]>('noProxy', []),
        proxyAuthorization: http.get<string | null>('proxyAuthorization', null),
        proxyStrictSSL: http.get<boolean>('proxyStrictSSL', true),
        proxySupport: http.get<string>('proxySupport', 'override'),
        env: process.env,
      });
      const via = proxy ? ` via ${describeProxy(proxy)}` : '';
      const result = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `Connecting to ${target.host}:${target.port}${via}…` },
        () => checkHost(target, { proxy }),
      );
      const doc = await vscode.workspace.openTextDocument({ content: JSON.stringify(result, null, space), language: 'json' });
      await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.Beside, preview: false });
      return 'ok' as const;
    });
  } catch (err) {
    const message = err instanceof ToolError || err instanceof Error ? err.message : String(err);
    void vscode.window.showErrorMessage(`Multitool ${title}: ${message}`);
  }
}

export function registerCertHost(context: vscode.ExtensionContext): void {
  context.subscriptions.push(vscode.commands.registerCommand(CERT.checkHost, checkHostCommand));
}

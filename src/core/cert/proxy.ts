/**
 * HTTP(S) proxy support for Certificate Check Host: picks the proxy the way VS Code's settings and the
 * usual environment variables describe it, and opens a CONNECT tunnel through it. The TLS handshake then
 * runs end to end through the tunnel, so the report shows the host's own certificate (or the one a
 * TLS-inspecting proxy substitutes). Pure; no `vscode` import: the caller passes the settings in.
 */
import * as net from 'node:net';
import * as tls from 'node:tls';
import { ToolError } from '../tool';
import type { HostTarget } from './host';

export interface ProxySettings {
  /** VS Code `http.proxy`. Empty means: fall back to the environment. */
  proxy?: string;
  /** VS Code `http.noProxy`: hosts that are reached directly. */
  noProxy?: readonly string[];
  /** VS Code `http.proxyAuthorization`: the Proxy-Authorization header value, if set. */
  proxyAuthorization?: string | null;
  /** VS Code `http.proxyStrictSSL`: verify an https:// proxy's own certificate. Default true. */
  proxyStrictSSL?: boolean;
  /** VS Code `http.proxySupport`: 'off' means connect directly. */
  proxySupport?: string;
  /** Environment variables to read HTTPS_PROXY / HTTP_PROXY / ALL_PROXY / NO_PROXY from. */
  env?: Readonly<Record<string, string | undefined>>;
}

export interface ProxyConfig {
  url: URL;
  /** Where it came from, for the report: "http.proxy" or an environment variable name. */
  source: string;
  authorization?: string;
  strictSSL: boolean;
}

function envValue(env: ProxySettings['env'], name: string): { name: string; value: string } | undefined {
  if (!env) return undefined;
  for (const key of [name.toUpperCase(), name.toLowerCase()]) {
    const value = env[key]?.trim();
    if (value) return { name: key, value };
  }
  return undefined;
}

/** True when `host` (and `port`) matches a no-proxy entry: `example.com`, `.example.com`, `*.example.com`, `host:port` or `*`. */
export function bypassesProxy(target: HostTarget, entries: readonly string[]): boolean {
  const host = target.host.toLowerCase();
  for (const raw of entries) {
    let entry = raw.trim().toLowerCase();
    if (!entry) continue;
    if (entry === '*') return true;
    let port: number | undefined;
    const withPort = entry.match(/^(.*?):(\d+)$/);
    if (withPort && !entry.includes('::')) {
      entry = withPort[1];
      port = Number(withPort[2]);
    }
    entry = entry.replace(/^\[|\]$/g, '');
    if (port !== undefined && port !== target.port) continue;
    if (entry.startsWith('*.')) entry = entry.slice(1);
    if (entry.startsWith('.') ? host.endsWith(entry) || host === entry.slice(1) : host === entry || host.endsWith(`.${entry}`)) {
      return true;
    }
  }
  return false;
}

/** The proxy to use for `target`, or undefined to connect directly. Throws a ToolError for a proxy URL it can't use. */
export function resolveProxy(target: HostTarget, settings: ProxySettings): ProxyConfig | undefined {
  if (settings.proxySupport === 'off') return undefined;
  let source = 'http.proxy';
  let value = settings.proxy?.trim() ?? '';
  if (!value) {
    const fromEnv = envValue(settings.env, 'https_proxy') ?? envValue(settings.env, 'http_proxy') ?? envValue(settings.env, 'all_proxy');
    if (!fromEnv) return undefined;
    source = fromEnv.name;
    value = fromEnv.value;
  }

  const noProxy = [...(settings.noProxy ?? []), ...(envValue(settings.env, 'no_proxy')?.value.split(',') ?? [])];
  if (bypassesProxy(target, noProxy)) return undefined;

  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `http://${value}`);
  } catch {
    throw new ToolError(`The proxy in ${source} is not a valid URL.`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ToolError(`The proxy in ${source} uses ${url.protocol.replace(/:$/, '')}; Check Host supports http:// and https:// proxies.`);
  }

  let authorization = settings.proxyAuthorization?.trim() || undefined;
  if (!authorization && url.username) {
    const user = decodeURIComponent(url.username);
    const pass = decodeURIComponent(url.password);
    authorization = `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
  }
  return { url, source, authorization, strictSSL: settings.proxyStrictSSL !== false };
}

/** The proxy as shown in the report: scheme, host and port, never the user name or password. */
export function describeProxy(proxy: ProxyConfig): string {
  return `${proxy.url.protocol}//${proxy.url.host} (from ${proxy.source})`;
}

function proxyPort(url: URL): number {
  return url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80;
}

/** Opens a CONNECT tunnel to `target` through `proxy`. Resolves with the raw socket, ready for TLS. */
export function openTunnel(proxy: ProxyConfig, target: HostTarget): { socket: net.Socket; ready: Promise<net.Socket> } {
  const host = proxy.url.hostname.replace(/^\[|\]$/g, '');
  const port = proxyPort(proxy.url);
  const socket: net.Socket =
    proxy.url.protocol === 'https:'
      ? tls.connect({ host, port, servername: net.isIP(host) ? undefined : host, rejectUnauthorized: proxy.strictSSL })
      : net.connect({ host, port });
  const where = `${proxy.url.hostname}:${port}`;
  const authority = net.isIP(target.host) === 6 ? `[${target.host}]:${target.port}` : `${target.host}:${target.port}`;

  const ready = new Promise<net.Socket>((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    const onError = (err: NodeJS.ErrnoException) => {
      cleanup();
      const reason = err.code === 'ECONNREFUSED' ? 'it refused the connection' : err.code === 'ENOTFOUND' ? 'its name was not found' : err.message;
      reject(new ToolError(`Could not connect to the proxy ${where} (from ${proxy.source}): ${reason}.`));
    };
    const onClose = () => {
      cleanup();
      reject(new ToolError(`The proxy ${where} closed the connection before answering.`));
    };
    const onData = (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      const end = buffer.indexOf('\r\n\r\n');
      if (end === -1) {
        if (buffer.length > 16_384) onError(new Error('the proxy sent an oversized answer'));
        return;
      }
      cleanup();
      const statusLine = buffer.subarray(0, buffer.indexOf('\r\n')).toString('latin1');
      const status = Number(statusLine.split(' ')[1]);
      if (status === 200) {
        const rest = buffer.subarray(end + 4);
        if (rest.length) socket.unshift(rest);
        resolve(socket);
        return;
      }
      if (status === 407) {
        reject(
          new ToolError(
            `The proxy ${where} asks for a sign-in (407). Set http.proxyAuthorization, or add the user name and password to http.proxy.`,
          ),
        );
        return;
      }
      reject(new ToolError(`The proxy ${where} would not connect to ${authority}: ${statusLine.replace(/^HTTP\/[\d.]+ /, '') || 'no answer'}.`));
    };
    const cleanup = () => {
      socket.off('data', onData);
      socket.off('error', onError);
      socket.off('close', onClose);
    };
    socket.on('data', onData);
    socket.once('error', onError);
    socket.once('close', onClose);
    socket.once(proxy.url.protocol === 'https:' ? 'secureConnect' : 'connect', () => {
      const lines = [`CONNECT ${authority} HTTP/1.1`, `Host: ${authority}`];
      if (proxy.authorization) lines.push(`Proxy-Authorization: ${proxy.authorization}`);
      socket.write(`${lines.join('\r\n')}\r\n\r\n`);
    });
  });
  return { socket, ready };
}

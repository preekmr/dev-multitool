/**
 * Certificate Check Host: connects to a host the user typed (through their proxy, if they have one),
 * reads the certificate chain it presents and describes it. The only Dev Multitool code that opens a
 * network connection, and only when the user runs this command. Nothing but a TLS handshake (and, with
 * a proxy, a CONNECT request naming the host) is sent. Pure; no `vscode` import.
 */
import * as net from 'node:net';
import { isIP } from 'node:net';
import * as tls from 'node:tls';
import { X509Certificate } from 'node:crypto';
import { ToolError } from '../tool';
import { inspectCertificates, type InspectResult } from './inspect';
import { describeProxy, openTunnel, type ProxyConfig } from './proxy';

export const DEFAULT_PORT = 443;
export const CONNECT_TIMEOUT_MS = 10_000;

export interface HostTarget {
  host: string;
  port: number;
}

/** Reads "example.com", "example.com:8443", "https://example.com/path" or "[::1]:443". */
export function parseHostTarget(input: string): HostTarget {
  let text = input.trim();
  if (!text) throw new ToolError('Type a host name like example.com or example.com:8443.');
  let defaultPort = DEFAULT_PORT;
  const scheme = text.match(/^([a-z][a-z0-9+.-]*):\/\//i);
  if (scheme) {
    const known: Record<string, number> = { https: 443, wss: 443, ldaps: 636, smtps: 465, imaps: 993, pop3s: 995, ftps: 990 };
    defaultPort = known[scheme[1].toLowerCase()] ?? DEFAULT_PORT;
    text = text.slice(scheme[0].length);
  }
  text = text.replace(/[/?#].*$/, '').replace(/^[^@]*@/, '');

  let host: string;
  let portText: string | undefined;
  const v6 = text.match(/^\[([0-9a-f:.]+)\](?::(\d+))?$/i);
  if (v6) {
    host = v6[1];
    portText = v6[2];
  } else if (isIP(text) === 6) {
    host = text;
  } else {
    const m = text.match(/^([^:\s]+)(?::(\d+))?$/);
    if (!m) throw new ToolError(`"${input.trim()}" is not a host name. Try example.com or example.com:8443.`);
    host = m[1];
    portText = m[2];
  }
  if (!isIP(host) && !/^(?=.{1,253}$)([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?)(\.[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?)*\.?$/i.test(host)) {
    throw new ToolError(`"${host}" is not a valid host name.`);
  }
  const port = portText === undefined ? defaultPort : Number(portText);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new ToolError(`Port ${portText} is out of range (1-65535).`);
  return { host: host.replace(/\.$/, '').toLowerCase(), port };
}

export interface HostResult {
  host: string;
  port: number;
  connection: {
    /** "direct", or the proxy it went through (without credentials). */
    via: string;
    protocol: string | null;
    cipher: string;
    /** Whether the chain is trusted by the runtime's CA list. */
    trusted: boolean;
    trustError?: string;
    /** Whether the certificate covers the host name (or IP). */
    hostnameMatches: boolean;
    hostnameError?: string;
  };
  summary: InspectResult['summary'];
  certificates: InspectResult['certificates'];
  note: string;
}

export const HOST_NOTE =
  'Trust is checked against the CA list this runtime uses; revocation is not checked. Only the TLS handshake was sent to the host.';

/** Certificates the server sent, leaf first, as far as the peer chain goes. */
function peerChain(socket: tls.TLSSocket): X509Certificate[] {
  const out: X509Certificate[] = [];
  const seen = new Set<string>();
  let cert: tls.DetailedPeerCertificate | undefined = socket.getPeerCertificate(true);
  while (cert && cert.raw && !seen.has(cert.fingerprint256)) {
    seen.add(cert.fingerprint256);
    out.push(new X509Certificate(cert.raw));
    cert = cert.issuerCertificate;
  }
  return out;
}

function connectError(err: NodeJS.ErrnoException, target: HostTarget, proxy?: ProxyConfig): ToolError {
  if (err instanceof ToolError) return err;
  const where = `${target.host}:${target.port}`;
  switch (err.code) {
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      if (proxy) return new ToolError(`Could not reach ${where} through the proxy: ${err.message}`);
      return new ToolError(`Could not find ${target.host} (DNS lookup failed).`);
    case 'ECONNREFUSED':
      return new ToolError(`${where} refused the connection.`);
    case 'ECONNRESET':
      return new ToolError(`${where} closed the connection during the TLS handshake. Is TLS served on port ${target.port}?`);
    case 'ETIMEDOUT':
      return new ToolError(
        proxy
          ? `Could not reach ${where} through the proxy ${proxy.url.host} within ${CONNECT_TIMEOUT_MS / 1000} seconds.`
          : `Could not connect to ${where} within ${CONNECT_TIMEOUT_MS / 1000} seconds. If you're behind a proxy, set http.proxy in VS Code.`,
      );
    default:
      if (/wrong version number|unknown protocol|packet length too long/i.test(err.message)) {
        return new ToolError(`${where} did not answer with TLS. Is TLS served on port ${target.port}?`);
      }
      return new ToolError(`Could not connect to ${where}: ${err.message}`);
  }
}

export interface CheckHostOptions {
  /** Clock for the validity report. */
  now?: () => Date;
  /** Connect through this HTTP(S) proxy (see `resolveProxy`). Default: directly. */
  proxy?: ProxyConfig;
  /** Extra TLS options, e.g. a test CA. */
  connectOptions?: Partial<tls.ConnectionOptions>;
}

/** Connects (directly or through a proxy tunnel), reads the chain and describes it. */
export async function checkHost(target: HostTarget, options: CheckHostOptions = {}): Promise<HostResult> {
  const { now = () => new Date(), proxy, connectOptions = {} } = options;
  const sockets: net.Socket[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err: NodeJS.ErrnoException = new Error('timeout');
      err.code = 'ETIMEDOUT';
      reject(connectError(err, target, proxy));
    }, CONNECT_TIMEOUT_MS);
  });

  const run = async (): Promise<HostResult> => {
    let tunnel: net.Socket | undefined;
    if (proxy) {
      const opened = openTunnel(proxy, target);
      sockets.push(opened.socket);
      tunnel = await opened.ready;
    }
    const socket = tls.connect({
      ...(tunnel ? { socket: tunnel } : { host: target.host, port: target.port }),
      servername: isIP(target.host) ? undefined : target.host,
      // We want to see bad certificates too, so the handshake must not fail on them; trust is reported below.
      rejectUnauthorized: false,
      ...connectOptions,
    });
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once('error', (err: NodeJS.ErrnoException) => reject(connectError(err, target, proxy)));
      socket.once('secureConnect', () => resolve());
    });

    const chain = peerChain(socket);
    if (chain.length === 0) throw new ToolError(`${target.host}:${target.port} sent no certificate.`);
    const identity = tls.checkServerIdentity(target.host, socket.getPeerCertificate());
    const inspected = inspectCertificates(chain, now());
    const authError = socket.authorizationError;
    return {
      host: target.host,
      port: target.port,
      connection: {
        via: proxy ? `proxy ${describeProxy(proxy)}` : 'direct',
        protocol: socket.getProtocol(),
        cipher: socket.getCipher().name,
        trusted: socket.authorized,
        ...(socket.authorized || !authError ? {} : { trustError: String(authError) }),
        hostnameMatches: identity === undefined,
        ...(identity ? { hostnameError: identity.message } : {}),
      },
      summary: inspected.summary,
      certificates: inspected.certificates,
      note: HOST_NOTE,
    };
  };

  try {
    const running = run();
    running.catch(() => undefined); // a late failure after a timeout is already reported
    return await Promise.race([running, timeout]);
  } finally {
    clearTimeout(timer);
    // Outermost first: destroying a TLS socket also closes the tunnel under it.
    for (const s of sockets.reverse()) if (!s.destroyed) s.destroy();
  }
}

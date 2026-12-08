import { readFileSync } from 'node:fs';
import { createServer as createHttpServer, type IncomingMessage, type Server as HttpServer } from 'node:http';
import { connect, createServer as createNetServer, type AddressInfo, type Socket } from 'node:net';
import { resolve } from 'node:path';
import { createServer, type Server } from 'node:tls';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bypassesProxy, checkHost, describeProxy, resolveProxy } from '../src/core/cert';

const fixture = (name: string) => readFileSync(resolve(__dirname, 'fixtures', 'certs', name), 'utf8');
const target = { host: 'example.com', port: 443 };

describe('proxy settings for Certificate Check Host', () => {
  it('uses http.proxy first, then the environment', () => {
    const env = { HTTPS_PROXY: 'http://env-proxy:3128', http_proxy: 'http://other:1' };
    expect(resolveProxy(target, { proxy: 'http://corp-proxy:8080', env })).toMatchObject({ source: 'http.proxy' });
    expect(resolveProxy(target, { proxy: 'http://corp-proxy:8080', env })?.url.host).toBe('corp-proxy:8080');
    expect(resolveProxy(target, { proxy: '', env })).toMatchObject({ source: 'HTTPS_PROXY' });
    expect(resolveProxy(target, { env: { http_proxy: 'other:3128' } })?.url.href).toBe('http://other:3128/');
    expect(resolveProxy(target, { env: {} })).toBeUndefined();
    expect(resolveProxy(target, { proxy: 'http://corp-proxy:8080', proxySupport: 'off' })).toBeUndefined();
  });

  it('skips the proxy for http.noProxy and NO_PROXY hosts', () => {
    const settings = { proxy: 'http://corp-proxy:8080', noProxy: ['.internal.example'], env: { NO_PROXY: 'localhost,example.com:443' } };
    expect(resolveProxy({ host: 'api.internal.example', port: 443 }, settings)).toBeUndefined();
    expect(resolveProxy(target, settings)).toBeUndefined();
    expect(resolveProxy({ host: 'example.com', port: 8443 }, settings)).toBeDefined();
    expect(resolveProxy({ host: 'github.com', port: 443 }, settings)).toBeDefined();
  });

  it('matches no-proxy entries', () => {
    const at = (host: string, port = 443) => ({ host, port });
    expect(bypassesProxy(at('a.example.com'), ['example.com'])).toBe(true);
    expect(bypassesProxy(at('example.com'), ['.example.com'])).toBe(true);
    expect(bypassesProxy(at('a.example.com'), ['*.example.com'])).toBe(true);
    expect(bypassesProxy(at('notexample.com'), ['example.com'])).toBe(false);
    expect(bypassesProxy(at('::1'), ['[::1]'])).toBe(true);
    expect(bypassesProxy(at('anything'), ['*'])).toBe(true);
    expect(bypassesProxy(at('example.com', 8443), ['example.com:443'])).toBe(false);
  });

  it('builds the Proxy-Authorization header and keeps credentials out of the report', () => {
    const withUser = resolveProxy(target, { proxy: 'http://jo%40corp:s3cret@corp-proxy:8080' });
    expect(withUser?.authorization).toBe(`Basic ${Buffer.from('jo@corp:s3cret').toString('base64')}`);
    expect(describeProxy(withUser!)).toBe('http://corp-proxy:8080 (from http.proxy)');
    expect(resolveProxy(target, { proxy: 'http://u:p@corp-proxy:8080', proxyAuthorization: 'Negotiate abc' })?.authorization).toBe('Negotiate abc');
    expect(resolveProxy(target, { proxy: 'https://corp-proxy', proxyStrictSSL: false })).toMatchObject({ strictSSL: false });
  });

  it('rejects proxies it cannot use', () => {
    expect(() => resolveProxy(target, { proxy: 'socks5://corp-proxy:1080' })).toThrow(/supports http:\/\/ and https:\/\//);
    expect(() => resolveProxy(target, { proxy: 'http://[bad' })).toThrow(/not a valid URL/);
  });
});

describe('Certificate Check Host through a proxy', () => {
  let tlsServer: Server;
  let tlsPort: number;
  let proxy: HttpServer;
  let proxyPort: number;
  const seen: { url?: string; auth?: string }[] = [];
  const open: Socket[] = [];

  beforeAll(async () => {
    tlsServer = createServer({ key: fixture('localhost.key'), cert: fixture('localhost.pem') + fixture('intermediate.pem') }, (s) => s.end());
    await new Promise<void>((done) => tlsServer.listen(0, '127.0.0.1', done));
    tlsPort = (tlsServer.address() as AddressInfo).port;

    proxy = createHttpServer();
    proxy.on('connect', (req: IncomingMessage, client: Socket) => {
      open.push(client);
      seen.push({ url: req.url, auth: req.headers['proxy-authorization'] });
      if (req.headers['proxy-authorization'] === undefined && req.url?.startsWith('needs-auth')) {
        client.end('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n');
        return;
      }
      const [host, port] = (req.url ?? '').split(':');
      const upstream = connect(Number(port), host === 'needs-auth' ? '127.0.0.1' : host);
      open.push(upstream);
      upstream.once('connect', () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        upstream.pipe(client);
        client.pipe(upstream);
      });
      upstream.once('error', () => client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'));
      client.on('error', () => upstream.destroy());
    });
    await new Promise<void>((done) => proxy.listen(0, '127.0.0.1', done));
    proxyPort = (proxy.address() as AddressInfo).port;
  });

  afterAll(() => {
    open.forEach((s) => s.destroy());
    tlsServer.close();
    proxy.close();
  });

  it('tunnels the TLS handshake through the proxy', async () => {
    const config = resolveProxy({ host: '127.0.0.1', port: tlsPort }, { proxy: `http://me:pw@127.0.0.1:${proxyPort}` })!;
    const result = await checkHost({ host: '127.0.0.1', port: tlsPort }, { proxy: config, connectOptions: { ca: fixture('root.pem') } });
    expect(result.connection).toMatchObject({ via: `proxy http://127.0.0.1:${proxyPort} (from http.proxy)`, trusted: true, hostnameMatches: true });
    expect(result.certificates[0].subject).toBe('O=Dev Multitool Test, CN=localhost');
    expect(seen.at(-1)).toEqual({ url: `127.0.0.1:${tlsPort}`, auth: `Basic ${Buffer.from('me:pw').toString('base64')}` });
  });

  it('explains proxy failures', async () => {
    const via = (url: string) => resolveProxy({ host: 'needs-auth', port: tlsPort }, { proxy: url })!;
    await expect(checkHost({ host: 'needs-auth', port: tlsPort }, { proxy: via(`http://127.0.0.1:${proxyPort}`) })).rejects.toThrow(/asks for a sign-in \(407\)/);

    const closed = createNetServer();
    await new Promise<void>((done) => closed.listen(0, '127.0.0.1', done));
    const closedPort = (closed.address() as AddressInfo).port;
    await new Promise<void>((done) => closed.close(() => done()));
    await expect(checkHost(target, { proxy: via(`http://127.0.0.1:${closedPort}`) })).rejects.toThrow(/Could not connect to the proxy .*refused the connection/);
    await expect(checkHost({ host: '127.0.0.1', port: closedPort }, { proxy: via(`http://127.0.0.1:${proxyPort}`) })).rejects.toThrow(/would not connect to 127\.0\.0\.1:\d+: 502 Bad Gateway/);
  });
});

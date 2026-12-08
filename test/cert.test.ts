import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer as createNetServer, type AddressInfo, type Socket } from 'node:net';
import { resolve } from 'node:path';
import { createServer, type Server } from 'node:tls';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkHost, decodeTime, inspectText, parseCertificates, parseHostTarget, readCertFields, validity } from '../src/core/cert';
import { run } from './helpers';

// Test-only certificates made with OpenSSL: a root CA (RSA), an intermediate (EC) and a localhost leaf (EC).
const fixture = (name: string) => readFileSync(resolve(__dirname, 'fixtures', 'certs', name), 'utf8');
const root = fixture('root.pem');
const intermediate = fixture('intermediate.pem');
const leaf = fixture('localhost.pem');
const leafKey = fixture('localhost.key');
const ed25519 = fixture('ed25519.pem');

const DAY = 86_400_000;
const leafCert = new X509Certificate(leaf);
const notBefore = new Date(leafCert.validFrom);
const notAfter = new Date(leafCert.validTo);
const at = (base: Date, ms: number) => new Date(base.getTime() + ms);

describe('Certificate Inspect', () => {
  it('describes a single certificate', () => {
    const result = inspectText(leaf, at(notBefore, DAY));
    expect(result.summary.certificates).toBe(1);
    const [c] = result.certificates;
    expect(c).toMatchObject({
      status: 'valid, expires in 89 days',
      daysRemaining: 89,
      validFrom: notBefore.toISOString(),
      validTo: notAfter.toISOString(),
      subject: 'O=Dev Multitool Test, CN=localhost',
      issuer: 'C=US, O=Dev Multitool Test, CN=Dev Multitool Test Intermediate',
      subjectAltNames: ['DNS:localhost', 'DNS:*.localhost', 'IP Address:127.0.0.1'],
      serialNumber: leafCert.serialNumber.toUpperCase(),
      version: 3,
      signatureAlgorithm: 'ecdsa-with-SHA256',
      publicKey: 'EC P-256',
      isCA: false,
      selfSigned: false,
      keyUsage: ['Digital Signature'],
      extendedKeyUsage: ['TLS Web Server Authentication', 'TLS Web Client Authentication'],
      authorityInfoAccess: ['OCSP - URI:http://ocsp.example.test', 'CA Issuers - URI:http://ca.example.test/int.crt'],
      fingerprints: { sha1: leafCert.fingerprint, sha256: leafCert.fingerprint256 },
    });
    expect(c.warnings).toBeUndefined();
    expect(c.issuedBy).toBeUndefined();
  });

  it('reports expiring, expired and not-yet-valid certificates', () => {
    const soon = inspectText(leaf, at(notAfter, -10 * DAY - 3_600_000)).certificates[0];
    expect(soon.status).toBe('valid, expires in 10 days');
    expect(soon.warnings).toEqual(['Expires in under 30 days.']);

    const expired = inspectText(leaf, at(notAfter, 3 * DAY + 60_000));
    expect(expired.summary.status).toBe('EXPIRED 3 days ago');
    expect(expired.certificates[0].daysRemaining).toBe(-3);

    expect(inspectText(leaf, at(notAfter, 5 * 3_600_000)).certificates[0]).toMatchObject({ status: 'EXPIRED 5 hours ago', daysRemaining: 0 });
    expect(inspectText(leaf, at(notBefore, -2 * DAY - 60_000)).certificates[0].status).toBe('not yet valid, starts in 2 days');
  });

  it('checks a chain, leaf first, and skips keys without showing them', () => {
    const result = inspectText([leaf, intermediate, root, leafKey].join('\n'), at(notBefore, DAY));
    expect(result.summary).toEqual({
      certificates: 3,
      status: 'all valid, the first expires in 89 days',
      expiresFirst: `localhost on ${notAfter.toISOString()}`,
      chain: 'in order: each certificate is signed by the next',
      skippedBlocks: ['EC PRIVATE KEY'],
    });
    expect(result.certificates.map((c) => c.issuedBy)).toEqual([
      'certificate 2 (signature verified)',
      'certificate 3 (signature verified)',
      'itself (root)',
    ]);
    expect(result.certificates[1]).toMatchObject({ isCA: true, pathLength: 0, signatureAlgorithm: 'sha384WithRSAEncryption', keyUsage: ['Certificate Sign', 'CRL Sign'] });
    expect(result.certificates[2]).toMatchObject({ selfSigned: true, publicKey: 'RSA 2048-bit', signatureAlgorithm: 'sha256WithRSAEncryption' });
    expect(JSON.stringify(result)).not.toContain('PRIVATE KEY-----');
  });

  it('flags a chain in the wrong order and one that is partly expired', () => {
    const wrongOrder = inspectText([leaf, root].join('\n'), at(notBefore, DAY));
    expect(wrongOrder.summary.chain).toBe('broken: 1 certificate not signed by the next one');
    expect(wrongOrder.certificates[0].issuedBy).toBe('NOT certificate 2');

    const partly = inspectText([leaf, intermediate].join('\n'), at(notAfter, DAY + 60_000));
    expect(partly.summary.status).toBe('1 certificate EXPIRED');
    expect(partly.certificates[1].issuedBy).toBe('a certificate not included (usually a root in the trust store)');
  });

  it('reads Ed25519 keys', () => {
    expect(inspectText(ed25519, new Date(new X509Certificate(ed25519).validFrom)).certificates[0]).toMatchObject({
      publicKey: 'Ed25519',
      signatureAlgorithm: 'Ed25519',
      selfSigned: true,
    });
  });

  it('accepts Base64 DER, Base64 of a PEM (Kubernetes secrets) and PEM with escaped newlines', () => {
    const der = leafCert.raw.toString('base64');
    expect(parseCertificates(der).certs[0].fingerprint256).toBe(leafCert.fingerprint256);
    expect(parseCertificates(der.replace(/(.{64})/g, '$1\n')).certs).toHaveLength(1);
    expect(parseCertificates(Buffer.from(leaf + intermediate).toString('base64')).certs).toHaveLength(2);
    expect(parseCertificates(JSON.stringify(leaf)).certs[0].fingerprint256).toBe(leafCert.fingerprint256);
  });

  it('runs as a tool and explains bad input', async () => {
    const out = JSON.parse(await run('cert.inspect', leaf));
    expect(out.certificates[0].subject).toBe('O=Dev Multitool Test, CN=localhost');
    expect(out.note).toMatch(/offline/i);
    await expect(run('cert.inspect', 'hello world')).rejects.toThrow(/No certificate found/);
    await expect(run('cert.inspect', leafKey)).rejects.toThrow(/only: EC PRIVATE KEY/);
    await expect(run('cert.inspect', '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----')).rejects.toThrow(/could not be read/);
  });
});

describe('DER helpers', () => {
  it('reads UTCTime and GeneralizedTime', () => {
    const time = (tag: number, s: string) => decodeTime(Buffer.from([tag, s.length, ...Buffer.from(s)]), { tag, start: 2, end: 2 + s.length });
    expect(time(0x17, '491231235959Z').toISOString()).toBe('2049-12-31T23:59:59.000Z');
    expect(time(0x17, '500101000000Z').toISOString()).toBe('1950-01-01T00:00:00.000Z');
    expect(time(0x18, '20540424144149Z').toISOString()).toBe('2054-04-24T14:41:49.000Z');
  });

  it('matches the dates Node reads', () => {
    for (const pem of [root, intermediate, leaf]) {
      const cert = new X509Certificate(pem);
      const fields = readCertFields(cert.raw);
      expect(fields.notBefore.getTime()).toBe(Date.parse(cert.validFrom));
      expect(fields.notAfter.getTime()).toBe(Date.parse(cert.validTo));
    }
  });

  it('computes validity at the edges', () => {
    const from = new Date('2026-01-01T00:00:00Z');
    const to = new Date('2026-01-31T00:00:00Z');
    expect(validity(from, to, from).state).toBe('valid');
    expect(validity(from, to, to).state).toBe('valid');
    expect(validity(from, to, new Date(to.getTime() + 1)).state).toBe('expired');
    expect(validity(from, to, new Date(from.getTime() - 1)).state).toBe('notYetValid');
  });
});

describe('Certificate Check Host', () => {
  it('parses host names, URLs and ports', () => {
    expect(parseHostTarget('example.com')).toEqual({ host: 'example.com', port: 443 });
    expect(parseHostTarget(' Example.COM:8443 ')).toEqual({ host: 'example.com', port: 8443 });
    expect(parseHostTarget('https://user@example.com/path?q=1')).toEqual({ host: 'example.com', port: 443 });
    expect(parseHostTarget('ldaps://dc.corp.example')).toEqual({ host: 'dc.corp.example', port: 636 });
    expect(parseHostTarget('[::1]:9443')).toEqual({ host: '::1', port: 9443 });
    expect(parseHostTarget('::1')).toEqual({ host: '::1', port: 443 });
    expect(parseHostTarget('10.0.0.1:443')).toEqual({ host: '10.0.0.1', port: 443 });
    expect(() => parseHostTarget('')).toThrow(/Type a host/);
    expect(() => parseHostTarget('example.com:99999')).toThrow(/out of range/);
    expect(() => parseHostTarget('not a host')).toThrow(/not a host name/);
    expect(() => parseHostTarget('bad!name.com')).toThrow(/not a valid host name/);
  });

  let server: Server;
  let port: number;
  beforeAll(async () => {
    server = createServer({ key: leafKey, cert: leaf + intermediate }, (socket) => socket.end());
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((done) => server.close(() => done())));

  it('reads the chain a server sends and checks trust and host name', async () => {
    const trusted = await checkHost({ host: 'localhost', port }, { now: () => at(notBefore, DAY), connectOptions: { host: '127.0.0.1', ca: root } });
    expect(trusted.connection).toMatchObject({ via: 'direct', trusted: true, hostnameMatches: true });
    expect(trusted.connection.protocol).toMatch(/^TLSv1\.[23]$/);
    // A trusted chain is completed with the root from the CA list.
    expect(trusted.summary).toMatchObject({ certificates: 3, chain: 'in order: each certificate is signed by the next' });
    expect(trusted.certificates[2].issuedBy).toBe('itself (root)');
    expect(trusted.certificates[0].subject).toBe('O=Dev Multitool Test, CN=localhost');

    const untrusted = await checkHost({ host: '127.0.0.1', port });
    expect(untrusted.connection.trusted).toBe(false);
    expect(untrusted.connection.trustError).toMatch(/UNABLE_TO_GET_ISSUER_CERT|unable to get/i);
    expect(untrusted.connection.hostnameMatches).toBe(true); // IP SAN 127.0.0.1
    expect(untrusted.summary.certificates).toBe(2);

    const wrongName = await checkHost({ host: 'example.test', port }, { connectOptions: { host: '127.0.0.1', ca: root } });
    expect(wrongName.connection.hostnameMatches).toBe(false);
    expect(wrongName.connection.hostnameError).toMatch(/example\.test/);
  });

  it('explains connection failures', async () => {
    const closed = createNetServer();
    await new Promise<void>((done) => closed.listen(0, '127.0.0.1', done));
    const freePort = (closed.address() as AddressInfo).port;
    await new Promise<void>((done) => closed.close(() => done()));
    await expect(checkHost({ host: '127.0.0.1', port: freePort })).rejects.toThrow(/refused the connection/);

    const sockets: Socket[] = [];
    const plain = createNetServer((socket) => {
      sockets.push(socket);
      socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    });
    await new Promise<void>((done) => plain.listen(0, '127.0.0.1', done));
    const plainPort = (plain.address() as AddressInfo).port;
    await expect(checkHost({ host: '127.0.0.1', port: plainPort })).rejects.toThrow(/TLS/);
    sockets.forEach((s) => s.destroy());
    plain.close();
  });
});

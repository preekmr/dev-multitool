/**
 * Certificate Inspect: validity and metadata for one or more X.509 certificates (PEM, a chain, or
 * Base64 DER), read entirely offline. Pure; no `vscode` import.
 */
import { X509Certificate } from 'node:crypto';
import { ToolError } from '../tool';
import { DerError, derLength, readCertFields } from './der';

const DAY_MS = 86_400_000;
/** Certificates that expire within this many days get a warning. */
export const EXPIRY_WARNING_DAYS = 30;

const SIGNATURE_ALGORITHMS: Record<string, string> = {
  '1.2.840.113549.1.1.4': 'md5WithRSAEncryption',
  '1.2.840.113549.1.1.5': 'sha1WithRSAEncryption',
  '1.2.840.113549.1.1.10': 'RSASSA-PSS',
  '1.2.840.113549.1.1.11': 'sha256WithRSAEncryption',
  '1.2.840.113549.1.1.12': 'sha384WithRSAEncryption',
  '1.2.840.113549.1.1.13': 'sha512WithRSAEncryption',
  '1.2.840.10045.4.1': 'ecdsa-with-SHA1',
  '1.2.840.10045.4.3.2': 'ecdsa-with-SHA256',
  '1.2.840.10045.4.3.3': 'ecdsa-with-SHA384',
  '1.2.840.10045.4.3.4': 'ecdsa-with-SHA512',
  '1.3.101.112': 'Ed25519',
  '1.3.101.113': 'Ed448',
  '1.2.840.10040.4.3': 'dsa-with-SHA1',
  '2.16.840.1.101.3.4.3.2': 'dsa-with-SHA256',
};

const WEAK_SIGNATURES = new Set(['md5WithRSAEncryption', 'sha1WithRSAEncryption', 'ecdsa-with-SHA1', 'dsa-with-SHA1']);

const EXTENDED_KEY_USAGES: Record<string, string> = {
  '1.3.6.1.5.5.7.3.1': 'TLS Web Server Authentication',
  '1.3.6.1.5.5.7.3.2': 'TLS Web Client Authentication',
  '1.3.6.1.5.5.7.3.3': 'Code Signing',
  '1.3.6.1.5.5.7.3.4': 'E-mail Protection',
  '1.3.6.1.5.5.7.3.8': 'Time Stamping',
  '1.3.6.1.5.5.7.3.9': 'OCSP Signing',
  '2.5.29.37.0': 'Any Extended Key Usage',
};

const CURVES: Record<string, string> = {
  prime256v1: 'P-256',
  secp384r1: 'P-384',
  secp521r1: 'P-521',
};

const CERT_LABELS = new Set(['CERTIFICATE', 'TRUSTED CERTIFICATE', 'X509 CERTIFICATE', 'X.509 CERTIFICATE']);

export interface ParsedInput {
  certs: X509Certificate[];
  /** Labels of PEM blocks that aren't certificates (keys, CSRs). Their content is never read or shown. */
  skipped: string[];
}

function toCert(der: Buffer, what: string): X509Certificate {
  try {
    return new X509Certificate(der.subarray(0, derLength(der)));
  } catch (err) {
    const reason = err instanceof DerError ? err.message : 'not a valid X.509 certificate';
    throw new ToolError(`${what} could not be read: ${reason}.`);
  }
}

const isBase64 = (s: string) => s.length > 0 && /^[A-Za-z0-9+/_-]+={0,2}$/.test(s);

/** Finds certificates in text: PEM blocks (with real or escaped `\n`), Base64 DER, or Base64 of a PEM (as in a Kubernetes TLS secret). */
export function parseCertificates(input: string, depth = 0): ParsedInput {
  const text = input.replace(/\\r\\n|\\n/g, '\n');
  const certs: X509Certificate[] = [];
  const skipped: string[] = [];
  const pem = /-----BEGIN ([A-Z0-9 .]+)-----([\s\S]*?)-----END \1-----/g;
  let match: RegExpExecArray | null;
  let found = false;
  while ((match = pem.exec(text))) {
    found = true;
    const label = match[1];
    if (!CERT_LABELS.has(label)) {
      skipped.push(label);
      continue;
    }
    // Skip PEM headers like "Proc-Type:" if any, then read the Base64 body.
    const body = match[2]
      .split(/\r?\n/)
      .filter((line) => !line.includes(':'))
      .join('')
      .replace(/\s+/g, '');
    if (!isBase64(body)) throw new ToolError(`Certificate ${certs.length + 1} is not valid Base64.`);
    certs.push(toCert(Buffer.from(body, 'base64'), `Certificate ${certs.length + 1}`));
  }
  if (found) {
    if (certs.length === 0) {
      throw new ToolError(`No certificate found, only: ${[...new Set(skipped)].join(', ')}. Paste or select a -----BEGIN CERTIFICATE----- block.`);
    }
    return { certs, skipped };
  }

  // No PEM armour: maybe Base64 DER, or Base64 of a PEM.
  const compact = text.replace(/\s+/g, '').replace(/^"|"$/g, '');
  if (isBase64(compact)) {
    const bytes = Buffer.from(compact, compact.includes('-') || compact.includes('_') ? 'base64url' : 'base64');
    if (bytes[0] === 0x30) return { certs: [toCert(bytes, 'The certificate')], skipped };
    const decoded = bytes.toString('utf8');
    if (depth === 0 && decoded.includes('-----BEGIN ')) return parseCertificates(decoded, 1);
  }
  throw new ToolError('No certificate found. Select a PEM block (-----BEGIN CERTIFICATE-----), a chain, or Base64 DER.');
}

function plural(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

/** "42 days" or, under a day, "5 hours". */
function span(ms: number): string {
  const abs = Math.abs(ms);
  if (abs >= DAY_MS) return plural(Math.floor(abs / DAY_MS), 'day');
  if (abs >= 3_600_000) return plural(Math.floor(abs / 3_600_000), 'hour');
  return plural(Math.max(1, Math.floor(abs / 60_000)), 'minute');
}

export interface Validity {
  status: string;
  /** Whole days until expiry; negative (days since expiry) once expired. */
  daysRemaining: number;
  state: 'valid' | 'expired' | 'notYetValid';
}

export function validity(notBefore: Date, notAfter: Date, now: Date): Validity {
  const t = now.getTime();
  const left = notAfter.getTime() - t;
  const daysRemaining = Math.trunc(left / DAY_MS) || 0;
  if (t < notBefore.getTime()) {
    return { state: 'notYetValid', daysRemaining, status: `not yet valid, starts in ${span(notBefore.getTime() - t)}` };
  }
  if (left < 0) return { state: 'expired', daysRemaining, status: `EXPIRED ${span(left)} ago` };
  return { state: 'valid', daysRemaining, status: `valid, expires in ${span(left)}` };
}

/** "CN=a, O=b" from Node's one-attribute-per-line form. */
function distinguishedName(dn: string): string {
  return dn.split('\n').filter(Boolean).join(', ');
}

function commonName(dn: string): string | undefined {
  const line = dn.split('\n').find((l) => l.startsWith('CN='));
  return line?.slice(3);
}

/** Splits Node's "DNS:a, DNS:b" list, keeping commas inside quoted values. */
export function splitAltNames(value: string | undefined): string[] {
  if (!value) return [];
  return (value.match(/(?:[^,"]|"(?:\\.|[^"])*")+/g) ?? []).map((s) => s.trim()).filter(Boolean);
}

function publicKeyText(cert: X509Certificate): string {
  const key = cert.publicKey;
  const type = key.asymmetricKeyType ?? 'unknown';
  const details = key.asymmetricKeyDetails ?? {};
  if (type === 'rsa' || type === 'rsa-pss' || type === 'dsa') {
    return `${type.toUpperCase()} ${details.modulusLength ?? '?'}-bit`;
  }
  if (type === 'ec') {
    const curve = details.namedCurve ?? '?';
    return `EC ${CURVES[curve] ?? curve}`;
  }
  const names: Record<string, string> = { ed25519: 'Ed25519', ed448: 'Ed448', x25519: 'X25519', x448: 'X448' };
  return names[type] ?? type;
}

function signedBy(cert: X509Certificate, issuer: X509Certificate): boolean {
  try {
    return cert.checkIssued(issuer) && cert.verify(issuer.publicKey);
  } catch {
    return false;
  }
}

export interface CertificateInfo {
  status: string;
  daysRemaining: number;
  validFrom: string;
  validTo: string;
  subject: string;
  issuer: string;
  subjectAltNames?: string[];
  serialNumber: string;
  version: number;
  signatureAlgorithm: string;
  publicKey: string;
  isCA: boolean;
  pathLength?: number;
  selfSigned: boolean;
  keyUsage?: string[];
  extendedKeyUsage?: string[];
  authorityInfoAccess?: string[];
  fingerprints: { sha1: string; sha256: string };
  warnings?: string[];
  /** Chains only: how this certificate relates to the next one. */
  issuedBy?: string;
}

export function describeCertificate(cert: X509Certificate, now: Date): CertificateInfo & { state: Validity['state'] } {
  const fields = readCertFields(cert.raw);
  const v = validity(fields.notBefore, fields.notAfter, now);
  const signatureAlgorithm = SIGNATURE_ALGORITHMS[fields.signatureAlgorithmOid] ?? fields.signatureAlgorithmOid;
  const selfSigned = cert.subject === cert.issuer && signedBy(cert, cert);
  const altNames = splitAltNames(cert.subjectAltName);

  const warnings: string[] = [];
  if (v.state === 'valid' && v.daysRemaining < EXPIRY_WARNING_DAYS) warnings.push(`Expires in under ${EXPIRY_WARNING_DAYS} days.`);
  if (WEAK_SIGNATURES.has(signatureAlgorithm)) warnings.push(`Weak signature algorithm (${signatureAlgorithm}).`);
  const bits = cert.publicKey.asymmetricKeyDetails?.modulusLength;
  if (cert.publicKey.asymmetricKeyType === 'rsa' && bits !== undefined && bits < 2048) warnings.push(`RSA key under 2048 bits.`);
  if (!cert.ca && altNames.length === 0) warnings.push('No subject alternative names: browsers ignore the CN for host names.');

  return {
    state: v.state,
    status: v.status,
    daysRemaining: v.daysRemaining,
    validFrom: fields.notBefore.toISOString(),
    validTo: fields.notAfter.toISOString(),
    subject: distinguishedName(cert.subject),
    issuer: distinguishedName(cert.issuer),
    ...(altNames.length ? { subjectAltNames: altNames } : {}),
    serialNumber: cert.serialNumber.toUpperCase(),
    version: fields.version,
    signatureAlgorithm,
    publicKey: publicKeyText(cert),
    isCA: cert.ca,
    ...(fields.pathLength !== undefined ? { pathLength: fields.pathLength } : {}),
    selfSigned,
    ...(fields.keyUsage ? { keyUsage: fields.keyUsage } : {}),
    ...(fields.extendedKeyUsage ? { extendedKeyUsage: fields.extendedKeyUsage.map((o) => EXTENDED_KEY_USAGES[o] ?? o) } : {}),
    ...(cert.infoAccess ? { authorityInfoAccess: cert.infoAccess.split('\n').filter(Boolean) } : {}),
    fingerprints: { sha1: cert.fingerprint, sha256: cert.fingerprint256 },
    ...(warnings.length ? { warnings } : {}),
  };
}

export interface InspectResult {
  summary: {
    certificates: number;
    status: string;
    /** The certificate that expires first, when there is more than one. */
    expiresFirst?: string;
    chain?: string;
    skippedBlocks?: string[];
  };
  certificates: CertificateInfo[];
  note: string;
}

export const INSPECT_NOTE =
  'Read offline. Dates and the signatures between certificates in the input are checked; trust in a root store and revocation are not.';

/** Describes certificates (a single one or a chain, leaf first). */
export function inspectCertificates(certs: X509Certificate[], now: Date = new Date(), skipped: string[] = []): InspectResult {
  const described = certs.map((c) => describeCertificate(c, now));

  let chain: string | undefined;
  if (certs.length > 1) {
    let broken = 0;
    described.forEach((d, i) => {
      const next = certs[i + 1];
      if (next) {
        if (signedBy(certs[i], next)) {
          d.issuedBy = `certificate ${i + 2} (signature verified)`;
        } else {
          d.issuedBy = `NOT certificate ${i + 2}`;
          broken++;
        }
      } else {
        d.issuedBy = d.selfSigned ? 'itself (root)' : 'a certificate not included (usually a root in the trust store)';
      }
    });
    chain = broken === 0 ? 'in order: each certificate is signed by the next' : `broken: ${plural(broken, 'certificate')} not signed by the next one`;
  }

  const expired = described.filter((d) => d.state === 'expired').length;
  const pending = described.filter((d) => d.state === 'notYetValid').length;
  const first = described.reduce((a, b) => (Date.parse(b.validTo) < Date.parse(a.validTo) ? b : a));
  let status: string;
  if (certs.length === 1) status = described[0].status;
  else if (expired) status = `${plural(expired, 'certificate')} EXPIRED`;
  else if (pending) status = `${plural(pending, 'certificate')} not yet valid`;
  else status = `all valid, the first expires in ${first.status.replace(/^valid, expires in /, '')}`;

  return {
    summary: {
      certificates: certs.length,
      status,
      ...(certs.length > 1 ? { expiresFirst: `${commonName(certs[described.indexOf(first)].subject) ?? first.subject} on ${first.validTo}` } : {}),
      ...(chain ? { chain } : {}),
      ...(skipped.length ? { skippedBlocks: skipped } : {}),
    },
    certificates: described.map(({ state: _state, ...rest }) => rest),
    note: INSPECT_NOTE,
  };
}

/** Parses and describes the certificates in `input`. */
export function inspectText(input: string, now: Date = new Date()): InspectResult {
  const { certs, skipped } = parseCertificates(input);
  return inspectCertificates(certs, now, skipped);
}

/**
 * Just enough DER reading to get what Node's X509Certificate doesn't expose: the version, the
 * signature algorithm, the exact validity dates and the key usage bits. Pure; no `vscode` import.
 */

export interface DerNode {
  /** Full tag byte, e.g. 0x30 for SEQUENCE. */
  tag: number;
  /** Offset of the content (after tag and length). */
  start: number;
  /** Offset just past the content. */
  end: number;
}

export class DerError extends Error {}

/** Reads the element at `offset`. */
export function readNode(buf: Uint8Array, offset: number): DerNode {
  if (offset + 2 > buf.length) throw new DerError('truncated DER');
  const tag = buf[offset];
  if ((tag & 0x1f) === 0x1f) throw new DerError('multi-byte DER tags are not supported');
  let pos = offset + 1;
  let length = buf[pos++];
  if (length & 0x80) {
    const bytes = length & 0x7f;
    if (bytes === 0 || bytes > 4) throw new DerError('unsupported DER length');
    length = 0;
    for (let i = 0; i < bytes; i++) {
      if (pos >= buf.length) throw new DerError('truncated DER');
      length = length * 256 + buf[pos++];
    }
  }
  const end = pos + length;
  if (end > buf.length) throw new DerError('truncated DER');
  return { tag, start: pos, end };
}

/** The direct children of a constructed element. */
export function children(buf: Uint8Array, node: DerNode): DerNode[] {
  const out: DerNode[] = [];
  let pos = node.start;
  while (pos < node.end) {
    const child = readNode(buf, pos);
    out.push(child);
    pos = child.end;
  }
  return out;
}

export function decodeOid(buf: Uint8Array, node: DerNode): string {
  const bytes = buf.subarray(node.start, node.end);
  if (bytes.length === 0) throw new DerError('empty OID');
  const parts: number[] = [];
  let value = 0;
  for (const b of bytes) {
    value = value * 128 + (b & 0x7f);
    if (!(b & 0x80)) {
      parts.push(value);
      value = 0;
    }
  }
  const first = parts.shift() ?? 0;
  const a = first < 80 ? Math.floor(first / 40) : 2;
  return [a, first - a * 40, ...parts].join('.');
}

/** UTCTime (0x17) or GeneralizedTime (0x18) to a Date. */
export function decodeTime(buf: Uint8Array, node: DerNode): Date {
  const text = Buffer.from(buf.subarray(node.start, node.end)).toString('latin1');
  let m: RegExpMatchArray | null;
  let year: number;
  if (node.tag === 0x17 && (m = text.match(/^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?Z$/))) {
    const yy = Number(m[1]);
    year = yy >= 50 ? 1900 + yy : 2000 + yy;
  } else if (node.tag === 0x18 && (m = text.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(?:\.\d+)?Z$/))) {
    year = Number(m[1]);
  } else {
    throw new DerError(`unsupported time "${text}"`);
  }
  return new Date(Date.UTC(year, Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0)));
}

/** Length in bytes of the DER element at offset 0, so trailing data (e.g. OpenSSL's TRUSTED CERTIFICATE aux) can be cut. */
export function derLength(buf: Uint8Array): number {
  return readNode(buf, 0).end;
}

export interface CertFields {
  version: number;
  signatureAlgorithmOid: string;
  notBefore: Date;
  notAfter: Date;
  /** Key usage names, when the extension is present. */
  keyUsage?: string[];
  /** Extended key usage OIDs, when the extension is present. */
  extendedKeyUsage?: string[];
  /** Max intermediate CAs below this one (basicConstraints pathLen), when set. */
  pathLength?: number;
}

const KEY_USAGE_BITS = [
  'Digital Signature',
  'Non Repudiation',
  'Key Encipherment',
  'Data Encipherment',
  'Key Agreement',
  'Certificate Sign',
  'CRL Sign',
  'Encipher Only',
  'Decipher Only',
];

function decodeKeyUsage(buf: Uint8Array, octets: DerNode): string[] {
  const bits = readNode(buf, octets.start);
  if (bits.tag !== 0x03) return [];
  const data = buf.subarray(bits.start + 1, bits.end); // first byte = unused bit count
  const names: string[] = [];
  KEY_USAGE_BITS.forEach((name, i) => {
    const byte = data[i >> 3] ?? 0;
    if (byte & (0x80 >> (i & 7))) names.push(name);
  });
  return names;
}

/** Reads the fields Node doesn't give us from a DER certificate. */
export function readCertFields(der: Uint8Array): CertFields {
  const cert = readNode(der, 0);
  const [tbs, sigAlg] = children(der, cert);
  if (!tbs || !sigAlg) throw new DerError('not an X.509 certificate');
  const parts = children(der, tbs);
  let i = 0;
  let version = 1;
  if (parts[0]?.tag === 0xa0) {
    const v = readNode(der, parts[0].start);
    version = der[v.end - 1] + 1;
    i = 1;
  }
  // serialNumber, signature, issuer, validity, subject, subjectPublicKeyInfo, then optional fields.
  const validity = parts[i + 3];
  if (!validity) throw new DerError('certificate has no validity');
  const [nb, na] = children(der, validity);
  const fields: CertFields = {
    version,
    signatureAlgorithmOid: decodeOid(der, children(der, sigAlg)[0]),
    notBefore: decodeTime(der, nb),
    notAfter: decodeTime(der, na),
  };

  const extWrapper = parts.slice(i + 6).find((p) => p.tag === 0xa3);
  if (extWrapper) {
    const list = readNode(der, extWrapper.start);
    for (const ext of children(der, list)) {
      const items = children(der, ext);
      const oid = decodeOid(der, items[0]);
      const octets = items[items.length - 1];
      if (oid === '2.5.29.15') fields.keyUsage = decodeKeyUsage(der, octets);
      if (oid === '2.5.29.37') {
        fields.extendedKeyUsage = children(der, readNode(der, octets.start)).map((n) => decodeOid(der, n));
      }
      if (oid === '2.5.29.19') {
        const seq = children(der, readNode(der, octets.start));
        const len = seq.find((n) => n.tag === 0x02);
        if (len && len.end - len.start <= 4) {
          let n = 0;
          for (let k = len.start; k < len.end; k++) n = n * 256 + der[k];
          fields.pathLength = n;
        }
      }
    }
  }
  return fields;
}

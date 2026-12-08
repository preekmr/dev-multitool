import { defineTool } from '../core/tool';
import { indentString } from '../core/util';
import { inspectText } from '../core/cert/inspect';

export const certTools = [
  defineTool({
    id: 'cert.inspect',
    category: 'Certificate',
    title: 'Inspect',
    description: 'Validity, days left, subject, issuer, SANs, key, fingerprints of a PEM certificate or chain (offline)',
    output: 'newDocument',
    outputLanguage: 'json',
    run: (input, ctx) => JSON.stringify(inspectText(input), null, indentString(ctx)),
  }),
];

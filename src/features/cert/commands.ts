/**
 * Command ids and titles for Certificate Check Host. No `vscode` import: the manifest generator uses this.
 */
import { defineFeature } from '../feature';

export const CERT = {
  checkHost: 'multitool.cert.checkHost',
} as const;

export const certHostFeature = defineFeature({
  id: 'certHost',
  category: 'Certificate',
  commands: [
    {
      command: CERT.checkHost,
      title: 'Check Host…',
      description: 'Connect to a host you type (e.g. example.com:443) and show its certificate chain, expiry and trust',
      when: 'true',
      contextMenu: true,
      picker: true,
    },
  ],
});

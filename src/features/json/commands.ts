/**
 * Command ids, titles and settings for JSON Path and array counts.
 * No `vscode` import: the manifest generator uses this.
 */
import { DEFAULT_PATH_STYLE, PATH_STYLES } from '../../core/json/path';
import { defineFeature } from '../feature';

export const JSON_PATH = {
  copyPath: 'multitool.json.copyPath',
  goToPath: 'multitool.json.goToPath',
  countArrayItems: 'multitool.json.countArrayItems',
  nextMatch: 'multitool.json.nextMatch',
  previousMatch: 'multitool.json.previousMatch',
  clearMatches: 'multitool.json.clearMatches',
} as const;

/** Context key that is true while query matches are highlighted in the active editor. */
export const QUERY_ACTIVE_CONTEXT = 'multitool.json.queryActive';
const whileMatches = `editorTextFocus && ${QUERY_ACTIVE_CONTEXT} && !findWidgetVisible`;

/** Setting keys without the `multitool.` section. */
export const PATH_STYLE_SETTING = 'json.pathStyle';
export const HINTS_ENABLED_SETTING = 'json.arrayCountHints.enabled';
export const HINTS_MIN_ITEMS_SETTING = 'json.arrayCountHints.minItems';
export const MAX_FILE_SIZE_SETTING = 'json.maxFileSizeKB';
export const STATUS_BAR_SETTING = 'json.statusBar.enabled';

export const HINT_DEFAULTS = { enabled: true, minItems: 2, maxFileSizeKB: 10240 } as const;

/** Languages that get inline hints. Commands also work in any other tab whose text is JSON. */
export const HINT_LANGUAGES = ['json', 'jsonc'] as const;

export const jsonPathFeature = defineFeature({
  id: 'jsonPath',
  category: 'JSON',
  commands: [
    {
      command: JSON_PATH.copyPath,
      title: 'Copy Path at Cursor',
      description: 'Copy the path of the value at the cursor, e.g. $.users[3].name (one line per cursor)',
      contextMenu: true,
      picker: true,
    },
    {
      command: JSON_PATH.goToPath,
      title: 'Go to Path…',
      description: 'Select the value at a path like $.users[3].name, or highlight every match of a query like $..price',
      contextMenu: true,
      picker: true,
    },
    {
      command: JSON_PATH.countArrayItems,
      title: 'Count Array Items',
      description: 'Count the items of the array at the cursor',
      contextMenu: true,
      picker: true,
    },
    {
      command: JSON_PATH.nextMatch,
      title: 'Next Query Match',
      when: QUERY_ACTIVE_CONTEXT,
      keybinding: { key: 'f3', when: whileMatches },
    },
    {
      command: JSON_PATH.previousMatch,
      title: 'Previous Query Match',
      when: QUERY_ACTIVE_CONTEXT,
      keybinding: { key: 'shift+f3', when: whileMatches },
    },
    {
      command: JSON_PATH.clearMatches,
      title: 'Clear Query Matches',
      when: QUERY_ACTIVE_CONTEXT,
      keybinding: { key: 'escape', when: whileMatches },
    },
  ],
  settings: {
    [`multitool.${PATH_STYLE_SETTING}`]: {
      type: 'string',
      enum: [...PATH_STYLES],
      default: DEFAULT_PATH_STYLE,
      markdownEnumDescriptions: [
        'JSONPath: `$.users[3].name`, keys that are not identifiers in quotes: `$[\'a-b\']`',
        'JSON Pointer (RFC 6901): `/users/3/name`',
        'JavaScript: `users[3].name`',
      ],
      markdownDescription:
        'How **JSON Copy Path at Cursor** and **JSON Go to Path…** write paths. **Go to Path…** reads all three styles.',
    },
    [`multitool.${HINTS_ENABLED_SETTING}`]: {
      type: 'boolean',
      default: HINT_DEFAULTS.enabled,
      markdownDescription:
        'When you fold an array or object in a JSON or JSON with comments file, show how many items (`12 items`) or keys (`5 keys`) it holds, right after its `[` or `{`. Hints also follow `#editor.inlayHints.enabled#`.',
    },
    [`multitool.${HINTS_MIN_ITEMS_SETTING}`]: {
      type: 'integer',
      default: HINT_DEFAULTS.minItems,
      minimum: 0,
      markdownDescription: 'Only show the count on folded arrays and objects with at least this many items or keys.',
    },
    [`multitool.${STATUS_BAR_SETTING}`]: {
      type: 'boolean',
      default: true,
      markdownDescription:
        'In JSON and JSON with comments files, show the path at the cursor (click to copy) and the item count of the array around it in the status bar.',
    },
    [`multitool.${MAX_FILE_SIZE_SETTING}`]: {
      type: 'integer',
      default: HINT_DEFAULTS.maxFileSizeKB,
      minimum: 0,
      markdownDescription:
        'Files larger than this (in KB) get no count hints and no status bar path, so big files stay fast. The JSON commands still work on them.',
    },
  },
  activationEvents: HINT_LANGUAGES.map((l) => `onLanguage:${l}`),
});

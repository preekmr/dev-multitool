import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tools } from '../src/tools';
import { validateTools } from '../src/core/validate';
import { buildActivationEvents, buildContributes } from '../scripts/manifest';
import { COMPARE_COMMANDS } from '../src/compare/commands';
import { features } from '../src/features';
import { validateFeatures } from '../src/features/feature';
import { commandId } from '../src/core/tool';

describe('registry', () => {
  it('has valid, unique tool ids', () => {
    expect(validateTools(tools)).toEqual([]);
  });

  it('package.json is in sync with the registry (run "npm run sync" if this fails)', () => {
    const pkg = JSON.parse(readFileSync(resolve(__dirname, '..', 'package.json'), 'utf8'));
    expect(pkg.contributes).toEqual(JSON.parse(JSON.stringify(buildContributes(tools))));
  });

  it('every tool command is contributed and has a context-menu entry', () => {
    const { commands, menus } = buildContributes(tools);
    const ids = new Set(commands.map((c) => c.command));
    const inMenus = new Set(
      Object.values(menus)
        .flat()
        .map((m) => (m as { command?: string }).command),
    );
    for (const tool of tools) {
      expect(ids.has(`multitool.${tool.id}`)).toBe(true);
      expect(inMenus.has(`multitool.${tool.id}`)).toBe(true);
    }
  });

  it('every tool is exercised by at least one test', () => {
    const testDir = __dirname;
    const testSources = readdirSync(testDir)
      .filter((f) => f.endsWith('.test.ts') && f !== 'registry.test.ts')
      .map((f) => readFileSync(resolve(testDir, f), 'utf8'))
      .join('\n');
    const untested = tools.filter((t) => !testSources.includes(`'${t.id}'`)).map((t) => t.id);
    expect(untested, 'Add a test that calls run(<id>, ...) for each of these tools').toEqual([]);
  });

  it('JSON Compare commands are contributed and reachable from menus', () => {
    const { commands, menus } = buildContributes(tools);
    const ids = new Set(commands.map((c) => c.command));
    for (const c of COMPARE_COMMANDS) expect(ids.has(c.command)).toBe(true);
    const where = (cmd: string) =>
      Object.entries(menus)
        .filter(([, items]) => items.some((m) => (m as { command?: string }).command === cmd))
        .map(([menu]) => menu);
    expect(where('multitool.jsonCompare.compareWith')).toEqual(
      expect.arrayContaining(['commandPalette', 'editor/title/context', 'multitool.context.json']),
    );
    expect(where('multitool.jsonCompare.compareSelected')).toEqual(expect.arrayContaining(['explorer/context']));
  });

  it('feature commands are valid, contributed and reachable from menus', () => {
    const taken = [...COMPARE_COMMANDS.map((c) => c.command), ...tools.map(commandId)];
    expect(validateFeatures(features, taken)).toEqual([]);
    const { commands, menus, configuration } = buildContributes(tools);
    const ids = new Set(commands.map((c) => c.command));
    for (const f of features) {
      for (const c of f.commands) {
        expect(ids.has(c.command)).toBe(true);
        expect(menus.commandPalette).toContainEqual({ command: c.command, when: c.when ?? 'editorIsOpen' });
        if (c.contextMenu) expect(menus[`multitool.context.${f.category.toLowerCase()}`]).toContainEqual(expect.objectContaining({ command: c.command }));
      }
    }
    expect(configuration.properties['multitool.json.pathStyle']).toMatchObject({ default: 'jsonpath' });
    expect(configuration.properties['multitool.json.arrayCountHints.enabled']).toMatchObject({ default: true });
    expect(configuration.properties['multitool.json.arrayCountHints.minItems']).toMatchObject({ default: 2 });
    expect(configuration.properties['multitool.json.maxFileSizeKB']).toMatchObject({ default: 10240 });
    expect(configuration.properties['multitool.json.statusBar.enabled']).toMatchObject({ default: true });
  });

  it('telemetry is opt-in: off by default and tagged as telemetry', () => {
    const { configuration } = buildContributes(tools);
    expect(configuration.properties['multitool.telemetry.enabled']).toMatchObject({
      type: 'boolean',
      default: false,
      tags: ['telemetry', 'usesOnlineServices'],
    });
  });

  it('query match commands only show while matches are highlighted, with F3 / Shift+F3 / Escape', () => {
    const { menus, keybindings } = buildContributes(tools);
    const when = 'editorTextFocus && multitool.json.queryActive && !findWidgetVisible';
    for (const [command, key] of [
      ['multitool.json.nextMatch', 'f3'],
      ['multitool.json.previousMatch', 'shift+f3'],
      ['multitool.json.clearMatches', 'escape'],
    ]) {
      expect(menus.commandPalette).toContainEqual({ command, when: 'multitool.json.queryActive' });
      expect(keybindings).toContainEqual({ command, key, mac: key, when });
    }
  });

  it('package.json activation events match the features (run "npm run sync" if this fails)', () => {
    const pkg = JSON.parse(readFileSync(resolve(__dirname, '..', 'package.json'), 'utf8'));
    expect(pkg.activationEvents).toEqual(buildActivationEvents());
    expect(pkg.activationEvents).toEqual(['onLanguage:json', 'onLanguage:jsonc']);
  });

  it('validateFeatures catches clashes and bad ids', () => {
    const bad = [
      { id: 'x', category: 'X', commands: [{ command: 'multitool.json.format', title: 'Dup' }, { command: 'nope', title: '' }] },
      { id: 'x', category: '', commands: [], settings: { 'other.key': { default: 1 } } },
    ];
    expect(validateFeatures(bad, tools.map(commandId))).toEqual([
      '"multitool.json.format": command id is already used.',
      '"nope": command id must look like "multitool.area.action".',
      '"nope": title is empty.',
      'feature "x": duplicate id.',
      'feature "x": category is empty.',
      'setting "other.key" must start with "multitool.".',
    ]);
  });
});

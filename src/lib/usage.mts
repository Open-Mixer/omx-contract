// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * The command line of `omx-contract`: its usage text, and the one parser that holds every subcommand to it. The parser
 * reads what a subcommand takes from the text itself, so the two cannot differ: an option is `--name`, with a value when
 * a `<placeholder>` follows it, and may be given more than once when `...` follows it; any other placeholder is a word
 * in its place. A `<... dir>` or `<... tree>` is a directory that exists, a `<file>` or `<x.json>` a file that exists,
 * a `<path>` either. A place a command may make has another name (`<out>`, `<catalogs>`).
 */
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';

/** A command line the tool cannot run: exit 2, never a pass. */
export class Usage extends Error {}

/** What reads the declarations, `<input>` in the lines below. */
const INPUT = "--data <data dir> | --contract-dir <dir> | --installed [--needs <package>@'>= x.y.z']... [--with-domain <domain dir>]... [--json]";

/** Each subcommand and what it takes. */
const COMMANDS: Record<string, string> = {
  validate: '[<input>] [--catalogs <dir>]',
  domain: 'check <new.json> <committed.json>',
  fmt: '[--check] [<input>]',
  render: '--target <c|ts|json|lv2|md|py> --out <out> [--check] [--shapes [--shapes-dir <dir>]] [<input> [--package <name>]]',
  semver: '(<previous tag> | --from-dir <data dir> --from-version <x.y.z>) [--report] [--schema-version] [--version <x.y.z>] [<input>]',
  links: '[--check] [--root <tree>] [<input>] [--package <name>] [--at <package>=<tree>]... [--require-impl]',
  translate: '[--check] [--lang <xx>] [--owner <tree> | <input> --catalogs <catalogs> | --source <file> --catalogs <catalogs>] [--package <name>] [--model <alias>] [--batch <n>]',
  units: '<path>... --check',
  'check-names': '<repo dir> [--module <m>] [--installed <include dir>] [--table <modules.json>]',
  'migrate-names': '[--check] <repo dir> [--module <m>] [--table <modules.json>]',
  'restated-words': '<repo dir> (--all | --item <NAME>...) [--known <n>] [--sabotage] [--contract-dir <dir>]',
};

/** The usage text, as a refused command line prints it. */
export const USAGE = `usage: ${Object.entries(COMMANDS).map(([name, takes]) => `omx-contract ${name} ${takes}`).join('\n       ')}\n  <input>: ${INPUT}`;

/** One word a subcommand takes: an option (`name`) or a word in its place (no `name`). */
interface Taken { name?: string; value?: string; many: boolean }

/**
 * What the usage line `takes` declares, in its order.
 * PRE: `takes` is a line of COMMANDS. POST: each option once.
 */
function takenBy(takes: string): Taken[] {
  assert.ok(takes !== '', 'takenBy: PRE broken: a usage line');
  const taken: Taken[] = [];
  let open: Taken | undefined; // the option the next placeholder is the value of
  let last: Taken | undefined; // what `...` repeats
  for (const [word] of takes.replaceAll('<input>', INPUT).matchAll(/--[\w-]+|<[^>]*>(?:=<[^>]*>|@'[^']*')?|\.\.\.|[a-z]+|[|()[\]]/g)) {
    if (word === '...') { if (last) last.many = true; continue; }
    if (word.startsWith('--')) {
      open = taken.find((t) => t.name === word);
      if (!open) taken.push(open = { name: word, many: false });
      last = open;
      continue;
    }
    if (open && word.startsWith('<')) open.value = word;
    else if (/^[<a-z]/.test(word)) taken.push(last = { value: word, many: false });
    open = undefined;
  }
  assert.equal(new Set(taken.filter((t) => t.name).map((t) => t.name)).size, taken.filter((t) => t.name).length, 'takenBy: POST broken: each option once');
  return taken;
}

/**
 * Refuse a value that names a place its placeholder says exists, where nothing (or something else) is.
 * PRE: `said` names the word in a message.
 * POST: none: a return is a place that is there, or a placeholder that names none.
 */
function checkPlace(said: string, placeholder: string, value: string): void {
  assert.ok(said !== '', 'checkPlace: PRE broken: the word has a name');
  const kind = /(?:^<| )(?:dir|tree)>$/.test(placeholder) ? 'directory' : /^<(?:file|[\w-]+\.json)>$/.test(placeholder) ? 'file' : placeholder === '<path>' ? 'file or directory' : undefined;
  if (kind === undefined) return;
  const at = statSync(value, { throwIfNoEntry: false });
  if (!at) throw new Usage(`${said}: no ${kind} ${value}`);
  if (kind === 'directory' ? !at.isDirectory() : kind === 'file' && at.isDirectory()) throw new Usage(`${said}: ${value} is not a ${kind}`);
}

/**
 * The words of a command line that belong to no option, once the whole line is held to the usage of its subcommand: an
 * unknown subcommand or option, an option with no value or given twice, a word too many, and a file or directory that is
 * not there are each refused by a Usage thrown.
 * PRE: `argv[0]` names the subcommand.
 * POST: none, the return is what is left: the words in their places, in order. Whether one is missing is the subcommand's
 * to say, for the usage offers alternatives.
 */
export function readArgs(argv: string[]): string[] {
  const [command, ...rest] = argv;
  if (command === undefined) throw new Usage('no command');
  if (!Object.hasOwn(COMMANDS, command)) throw new Usage(`unknown command ${command}`);
  const taken = takenBy(COMMANDS[command]!);
  const places = taken.filter((t) => t.name === undefined);
  const words: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i]!;
    if (!word.startsWith('-') || word === '-') {
      const place = places[words.length] ?? (places.at(-1)?.many ? places.at(-1) : undefined);
      if (!place) throw new Usage(`${command} takes no ${JSON.stringify(word)}`);
      checkPlace(command, place.value!, word);
      words.push(word);
      continue;
    }
    const option = taken.find((t) => t.name === word);
    if (!option) throw new Usage(`${command} has no option ${word}`);
    if (seen.has(word) && !option.many) throw new Usage(`${word} is given twice`);
    seen.add(word);
    if (option.value === undefined) continue;
    const value = rest[++i];
    if (value === undefined || value === '' || value.startsWith('--')) throw new Usage(`${word} needs a value`);
    checkPlace(word, option.value, value);
  }
  return words;
}

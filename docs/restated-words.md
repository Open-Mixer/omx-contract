# Restated words

A closed word list a domain declares is written once, in its domain. A consumer reads the render (`METER_KINDS_WORDS`,
`OMX_METER_MEASUREMENTS(X)`, the resolved JSON) or the installed document, and never writes the list again: five
lists of the meter words in three spellings (`gain-reduction`, `gainReduction`, `gain_reduction`; `lufs` beside
`lufs-m`) are what this gate exists for (operator ruling 2026-12-04, contract-single-definition audit 2026-12-10).

`omx-contract restated-words <repo dir> --item <NAME>... [--contract-dir <dir>]` reads the items from the domain
documents of `--contract-dir` (an installed contract directory), else from the command's own `contract.d`, and the
tree's tracked code and data files (TypeScript, JavaScript, Vue single-file components, Python, C and JSON), less `node_modules/`,
`vendor/` and tests (`*.test.*`, `*.spec.*`, `test/`, `tests/`, `__tests__/`, `__fixtures__/`: a test holds a list as
its oracle and spells a word wrong to see it refused). It reports, one `<file>:<line>: <rule>: <message>` line each,
and exits 1 when there is any:

| Rule | Found |
|---|---|
| `restated-list` | One bracketed group (`[...]`, `{...}`, `(...)`) whose own members, the string literals directly inside it that are list elements (after `[`, `(`, `{` or `,`) or keys (before `:`), hold two or more distinct words of one item, each written as the word or as its title: an array, a set, a tuple, an enum or a map keyed by the words. |
| `respelt-word` | A string literal, or a bare key of an object literal, that spells a hyphenated word with underscores (`gain_reduction`). |

What it does not report, by design: a word used alone (`"kind": "gain-reduction"`, `m.kind === 'level'`), a value
after a key or `=`, a `case` label, a word in a comment's back-quoted span, and a title used as a name (a field
`gainReduction`, a macro): the title is the word's key, the name the renders give it.

A consumer runs it in its own check against the installed contract, naming the items it reads, e.g. the meter words:

```
omx-contract restated-words . --item METER_KINDS --item METER_MEASUREMENTS --contract-dir /usr/share/omx-contract/contract.d
```

`test/restated-words.test.mjs` holds the rules, the CLI red and green over a scratch tree, and the sabotage: a copy of
the detector with its list rule broken misses the list the test refuses.

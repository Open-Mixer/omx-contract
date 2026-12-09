<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
# The contract ratchet and the checked-condition header

The house rule, ruled 2026-07-30 and restated 2026-12-01 and 2026-12-05: every function a change touches has a
docstring that states its PRE and POST conditions, and checks them where that is possible outside the real-time path.
No duplicates. omx-contract ships the one tool and the one header that hold every OpenMixer repository to it. A
repository never keeps a copy of either.

## `omx-contract-ratchet`

Installed by the `omx-contract` package (`/usr/bin/omx-contract-ratchet`). The source is `tools/contract-ratchet.mjs`.

```
omx-contract-ratchet --self-test [ts] [c] [py]
omx-contract-ratchet ts <dir> [--base <ref>] [--src <path>]...
omx-contract-ratchet c  <dir> [--base <ref>] [--src <path>]... [--check <regex>]
omx-contract-ratchet py <dir> [--base <ref>] [--src <path>]...
```

It judges only what the branch touches: the diff against `--base`, else `$CONTRACT_BASE`, else the merge base with
`origin/devel` (`origin/main` where there is no devel). The working tree and files not yet added count. Existing code
is never a debt list. It gets its contract when it is next changed.

| mode | a function is judged when | it must carry |
|---|---|---|
| `ts` | it is exported (`export function`, or an exported const arrow or function expression) from a `.ts .mts .cts .js .mjs .cjs` source under a `--src` path (default `src`, `app`) | a `/** */` docstring, `PRE:` and `POST:` lines, the PRE checked in the body (`throw`, `assert`, a refusal, a zod `.parse`), and a test file naming it |
| `c` | it is non-static and a header of the repository declares it (or it is a header prototype), in a `.c`/`.h` under a `--src` path (default the tree, without `test/`, `tests/`, `fuzz/`, `bench/`, `examples/`) | a doc comment (`/** */`, `/*! */` or `///`) on its declaration or definition with `PRE:` and `POST:` lines, and the PRE checked in the definition by an assertion |
| `py` | it is a public module-level `def` in a `.py` under a `--src` path (tests excluded) | a docstring with `PRE:` and `POST:` lines, the PRE checked by `assert` or `raise` |

`PRE: none` needs no check. The long forms `Precondition:` and `Postcondition:`, and doxygen's `@pre`/`\pre` and `@post`/`\post`, are the same words. In C, an
assertion is `assert(`, or any macro or function whose name carries a PRE, POST, ASSERT, REQUIRE or INVARIANT word
(this header's `OMXC_PRE`, omx-dsp's `OMX_PRE`). `--check` adds a repository's own word.

Exit 0 is green. Exit 1 prints one `CONTRACT <file>:<line> <name>: missing <what>` line per function. Exit 2 is NOT
MEASURED (no base, no typescript for `ts`, no python3 for `py`) and is never a pass. The self-test also runs over a
copy of the tool whose detector words are sabotaged, and must go red there (R-006).

A repository wires it into the target its CI runs, for example `make contract-ratchet`:

```make
contract-ratchet:
	omx-contract-ratchet --self-test c
	omx-contract-ratchet c . --src include --src src
```

## `<omxcontract/omx_check.h>`

Shipped in the development package with the other headers.

- `OMXC_PRE(cond)` and `OMXC_POST(cond)` are checked in every build. A false condition prints
  `contract: PRE failed: <cond> (<file>:<line> <function>)` and aborts. They are for code outside the audio thread.
- `OMXC_RT_PRE(cond)` and `OMXC_RT_POST(cond)` are for the real-time path. They are checked only in a debug build
  (`NDEBUG` undefined, the same switch `assert()` uses). A release build compiles them to nothing and never evaluates
  `cond`, so the audio thread does no extra work.
- Define `OMXC_CONTRACT_FAIL(kind, text, file, line, func)` before the include to replace the abort, for a test that
  observes a violation.

<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
# The contract ratchet and the checked-condition header

The house rule, ruled 2026-07-30 and restated 2026-12-01, 2026-12-05 and 2026-12-11: every function a change touches,
public or internal, has a docstring that states its PRE and POST conditions, and its body checks both. On the
real-time path the checks go through the forms a release build compiles out, so the audio thread never pays.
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

Every function the diff touches is judged, internal ones too (owner ruling 2026-12-11, #324). A function declared
inside another function's body is part of that function and is not judged on its own. Tests, fixtures, bench,
examples and generated files stay out: a generated file says `GENERATED`, `@generated` or "do not edit" in its first
15 lines.

| mode | a function is judged when | it must carry |
|---|---|---|
| `ts` | it is a module-level function declaration or a const bound to an arrow or function expression, exported or not, or a method, constructor, accessor or arrow property of a module-level class (named `Class.member`), in a `.ts .mts .cts .js .mjs .cjs` source under a `--src` path (default `src`, `app`). An overload signature is not a function; its docstring serves the body | a `/** */` docstring, `PRE:` and `POST:` lines, both checked in the body, and, for an exported function only, a test file naming it |
| `c` | it is a definition, static or not (a `static inline` in a header too), or a prototype in a header, in a `.c`/`.h` under a `--src` path (default the tree, without `test/`, `tests/`, `fuzz/`, `bench/`, `examples/`). A static function is its own file's | a doc comment (`/** */`, `/*! */` or `///`) on a declaration or the definition with `PRE:` and `POST:` lines, both checked in the definition by an assertion; a prototype with no definition in the repository is judged on its docs only |
| `py` | it is a module-level `def`, private ones too, or a method of a module-level class (named `Class.method`), in a `.py` under a `--src` path (tests excluded). An `@overload` stub is not a function | a docstring with `PRE:` and `POST:` lines, both checked by an `assert` or a `raise` |

`PRE: none` and `POST: none` need no check. The long forms `Precondition:` and `Postcondition:`, and doxygen's
`@pre`/`\pre` and `@post`/`\post`, are the same words.

A check serves one condition. In C, a check is `assert(`, or any macro or function whose name carries a PRE, POST,
ASSERT, REQUIRE, ENSURE or INVARIANT word, or one matching `--check`. A name with a PRE or REQUIRE word serves the PRE
(`OMXC_PRE`, omx-dsp's `OMX_PRE`), one with a POST or ENSURE word the POST (`OMXC_POST`); a neutral one (`assert`,
`ASSERT`, `INVARIANT`) serves either, but only one, so a PRE and a POST need two checks. In TS, a refusal built or
returned (a call whose name ends in `Refusal` or begins with `refuse`) and a zod `.parse(` serve the PRE, a call whose
name begins with `ensure` the POST, and a `throw` or an `assert` either. In Python every `assert` and `raise` is
neutral.

### The real-time rule

A C file is on the real-time (audio) path when it carries the comment `/* omx-contract: real-time */` (or
`// omx-contract: real-time`) alone on a line, for example under its copyright lines; a mention in prose marks nothing. That is the one way to mark it; the ratchet never guesses
from a function's name. A body in a marked file checks only through the forms a release build compiles out:
`OMXC_RT_PRE` and `OMXC_RT_POST` of `<omx-contract/check.h>` (nothing in an `NDEBUG` build), or omx-dsp's `OMX_PRE`,
`OMX_POST` and `OMX_INVARIANT` (compiled by `OMX_CONTRACTS`). Any other check there, a plain `assert(` or an always-on
`OMXC_PRE`, is a finding of its own, `real-time check (<name>)`, and serves no condition. Off the real-time path the
checks are `OMXC_PRE` and `OMXC_POST`, which always run. TS and Python have no real-time path.

Exit 0 is green. Exit 1 prints one `CONTRACT <file>:<line> <name>: missing <what>` line per function. Exit 2 is NOT
MEASURED (no base, no typescript for `ts`, no python3 for `py`) and is never a pass. The self-test also runs over one
copy of the tool per arm, each with that arm sabotaged (the detector words, the internal scope, the checked POST, the
real-time mark), and every copy must go red (R-006).

A repository wires it into the target its CI runs, for example `make contract-ratchet`:

```make
contract-ratchet:
	omx-contract-ratchet --self-test c
	omx-contract-ratchet c . --src include --src src
```

## `<omx-contract/check.h>`

Shipped in the development package with the other headers.

- `OMXC_PRE(cond)` and `OMXC_POST(cond)` are checked in every build. A false condition prints
  `contract: PRE failed: <cond> (<file>:<line> <function>)` and aborts. They are for code outside the audio thread.
- `OMXC_RT_PRE(cond)` and `OMXC_RT_POST(cond)` are for the real-time path. They are checked only in a debug build
  (`NDEBUG` undefined, the same switch `assert()` uses). A release build compiles them to nothing and never evaluates
  `cond`, so the audio thread does no extra work.
- Define `OMXC_CONTRACT_FAIL(kind, text, file, line, func)` before the include to replace the abort, for a test that
  observes a violation.

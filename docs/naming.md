# The naming standard

Status: RULED by the owner 2026-11-28 ("I want a standard way to be decided; omx-contract is the base of all").
The table is `naming/modules.json`; `omx-contract check-names <repo dir>` holds a tree to it.

Every package that installs C headers, a pkg-config file or a contract directory is one **module**, named like its
package. The names it installs follow from that one name, so a consumer never has to learn a second spelling.

| Module | Repository | Include directory | pkg-config | Contract directories |
|---|---|---|---|---|
| omx-contract (the base) | omx-contract | none: the include root | omx-contract, omx-contract-domain | omx-contract, contract, param |
| omx-dsp | omx-dsp | omx-dsp/ | omx-dsp, omx-dsp-contracts, omx-dsp-tsan | omx-dsp |
| omx-clap | omx-clap-core | omx-clap/ | omx-clap, omx-clap-lv2 | omx-clap, clap, hosting, omx-clap-scale, omx-param-contract, scan |
| omx-panel | omx-panel | omx-panel/ | omx-panel-render, omx-panel-ui, omx-panel-window, omx-panel-store | panel, gestures |
| omx-plugins | omx-plugins | omx-plugins/ | omx-plugins | omx-plugins, omx-plugin-labels |
| plugin-db | plugin-db | plugin-db/ | plugin-db | plugin-db, format, lv2, plugin-feature |
| plugin-qualification-db | plugin-db-qualification | plugin-qualification-db/ | plugin-qualification-db | none |
| plugin-hostd | plugin-hostd | plugin-hostd/ | plugin-hostd | plugin-hostd, machine, qualification |
| plugin-hostd-protocol | plugin-hostd-protocol | plugin-hostd-protocol/ | plugin-hostd-protocol | plugin-hostd-protocol, estimate, host, hosting-verb, pin, probe |
| plugin-qualify | plugin-qualify | none | none | qualify |
| diginet | libdiginet | diginet/ | diginet, diginet-transport, diginet-emu | none |
| openmixer | openmixer | none | none | openmixer |

## The rules

1. **Headers.** The base, omx-contract, installs its headers straight into the include root: `<omx_contract.h>`,
   `<omx_domain.h>`, `<omx_vocabulary.h>`, `<omx_contract_codes.h>`. Only the base installs unprefixed. Every other
   module installs its headers only under `include/<module>/`, a directory no other package installs into, and every
   `#include` spells that directory: `<omx-dsp/biquad.h>`, never `"biquad.h"` from another tree. In the source tree
   the installed headers sit the same way, under an `include/<module>/` (a subproject may hold its own,
   `store/include/omx-panel/`).
2. **No repeated word.** No word of a header's include path appears twice. The directory already says whose the file
   is, so the file name says only what it holds: omx-dsp's PRE/POST laws are `<omx-dsp/laws.h>`, never
   `<omx-dsp/omx_dsp_laws.h>` or `<omx-dsp/omx_contract.h>`. A plural and its singular are one word
   (`<omx-plugins/plugin_param.h>` repeats), and a word spelling two of the path's words run together repeats them
   (`<omx-dsp/omxdsp.h>`). For the base's root names the rule is the same within the one file name
   (`omx_contract_codes.h` is fine).
3. **Include guards.** The guard is the include path, uppercased, every character that is not a letter or a digit an
   underscore: `<omx_contract.h>` is `OMX_CONTRACT_H`, `<omx-dsp/laws.h>` is `OMX_DSP_LAWS_H`,
   `<plugin-hostd-protocol/host_verbs.h>` is `PLUGIN_HOSTD_PROTOCOL_HOST_VERBS_H`. A generated header gets it from
   omx-contract's renderers, which derive it from the path they write; no data file names a guard. `#pragma once` is
   not a guard of this standard. Two modules can no longer collide on a guard: before the standard omx-dsp's
   `omxdsp/omx_contract.h` and omx-contract's own numbers header were both `OMX_CONTRACT_H`.
4. **pkg-config.** A module installs `<module>.pc`, and a sub-library `<module>-<part>.pc` (`omx-dsp-tsan.pc`,
   `omx-contract-domain.pc`), each registered to the module in the table. The library file names (`libomxdsp.a`,
   `libomx-domain.so.0`) are the ABI's and outside this rule.
5. **Contract directories.** Every `<contractdir>/<dir>/` is registered to exactly one module in the table: the
   package's own manifest directory and each domain it owns.

## The checker

`omx-contract check-names <repo dir> [--module <m>] [--installed <includedir>] [--table <modules.json>]` reads the
tree's tracked files: every header under an `include/` segment (test, fixture, vendor and fuzz trees left out), every
`*.pc` and `*.pc.in`, every `contract.d/<dir>/`, and the include, pkgconfig and contract-directory paths the RPM spec's
`%files` sections and the Debian `.install` files install. The module is `--module`, else the table row whose repository
is the tree's origin (or its directory). `--installed` holds a staged include root (a `DESTDIR` after `make install`)
to the same rules, which reaches the headers a build generates. Each name off the rule is one line,
`<file>: <rule>: <message>`, the rules `naming.header.place`, `naming.header.word`, `naming.header.guard`, `naming.pc`,
`naming.contract-dir` and `naming.table`, then the count per rule; exit 1 names them, 0 is a pass, 2 a usage error.

## Before the standard (red first, 2026-11-28)

`check-names` over each repository's `origin/devel` (omx-contract at `lane/omx-contract-h`, 69df906), the names off
the rule per repository and rule (place / word / guard / pc / contract-dir):

| Repository | place | word | guard | pc | contract-dir |
|---|---|---|---|---|---|
| omx-contract | 18 | 0 | 7 | 3 | 0 |
| omx-dsp | 135 | 5 | 133 | 4 | 0 |
| omx-clap-core | 4 | 0 | 0 | 0 | 0 |
| omx-panel | 12 | 1 | 2 | 0 | 0 |
| omx-plugins | 11 | 0 | 0 | 3 | 0 |
| plugin-db | 0 | 5 | 4 | 0 | 0 |
| plugin-db-qualification | 0 | 0 | 0 | 0 | 0 |
| plugin-hostd | 0 | 1 | 2 | 0 | 0 |
| plugin-hostd-protocol | 15 | 2 | 5 | 0 | 0 |
| libdiginet | 0 | 6 | 10 | 9 | 0 |
| openmixer | 0 | 0 | 0 | 0 | 1 |
| plugin-qualify | 0 | 0 | 0 | 0 | 0 |

The tracked-file scan undercounts two trees whose installed headers sit outside `include/`: omx-clap-core installs
19 headers from `src/` and `lv2/` (into two directories, `omx-clap-host/` and `omx-clap-lv2/`, one of them,
`abi_guard.h`, into both), and omx-plugins installs every plugin's `plugins/<p>/*.h` and `generated/*.h` flat into
`omx-plugins/`. Both move under `include/<module>/` with the standard. openmixer's one red is its Debian install
naming `contract.d/3/`, the schema-major level the contract directory dropped (omx-contract 0.23.0).

Not in the table, so `check-names` refuses them as no module: libmackie (`mackie/`, `libmackie.pc`), libsurface
(`surface/`, `libsurface*.pc`) and mod-host (`mod-host/`, `mod-host-protocol.pc`) install headers and pc files too;
their module names wait on the owner.

## Landing (one devel wave, inside out)

Every move changes what a consumer spells, and no old name stays behind (no forwarding header, no alias), so the
modules land in one devel wave, each after the layers it builds on: omx-contract, omx-dsp, plugin-hostd-protocol,
plugin-db, omx-panel, omx-clap (omx-clap-core), plugin-qualification-db (plugin-db-qualification), plugin-hostd,
omx-plugins, plugin-qualify, openmixer; diginet (libdiginet) and its consumer libsurface beside them. omx-contract and
omx-dsp land together: omx-dsp's old `omxdsp/omx_contract.h` and the base's `<omx_contract.h>` shared the guard
`OMX_CONTRACT_H`, so a new base beside an old omx-dsp drops one of the two headers without a word.

Each module whose installed names change raises its version as an incompatible change: omx-contract (its headers
leave omxcontract/, the loader's pc is omx-contract-domain, and the schema drops the renderHeader `guard` word, a
MAJOR schema change), omx-dsp, plugin-hostd-protocol, plugin-db, omx-panel, omx-clap, plugin-hostd, omx-plugins and
diginet. plugin-qualification-db, plugin-qualify, libsurface and openmixer change only what they ask of the others.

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
| omx-panel | omx-panel | omx-panel/ | omx-panel-render, omx-panel-ui, omx-panel-window, omx-panel-db | panel, gestures |
| omx-plugins | omx-plugins | omx-plugins/ | omx-plugins | omx-plugins, omx-plugin-labels |
| plugin-db | plugin-db | plugin-db/ | plugin-db | plugin-db, format, lv2, plugin-feature |
| plugin-qualification-db (the qualification db) | plugin-qualification-db | plugin-qualification-db/ | plugin-qualification-db | none |
| plugin-hostd | plugin-hostd | plugin-hostd/ | plugin-hostd | plugin-hostd, machine, qualification |
| plugin-hostd-protocol | plugin-hostd-protocol | plugin-hostd-protocol/ | plugin-hostd-protocol | plugin-hostd-protocol, estimate, host, hosting-verb, pin, probe |
| plugin-qualification (the tool; its commands stay plugin-qualify, plugin-qualify-sync) | plugin-qualification | none | none | qualify |
| diginet (C library) | libdiginet | diginet/ | diginet, diginet-transport, diginet-emu | none |
| mackie (C library) | libmackie | mackie/ | mackie | none |
| surface (C library) | libsurface | surface/ | surface, surface-diginet, surface-mackie | none |
| mod-host | mod-host | mod-host/ | mod-host-protocol | none |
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
6. **A renamed package carries its upgrade path, for one release.** The table's `renames` names each package the
   standard renamed; the new package's rpm stanza declares `Obsoletes: <old> < %{version}-%{release}` and
   `Provides: <old> = %{version}-%{release}`, its deb stanza `Replaces: <old> (<< ${binary:Version})` and
   `Breaks: <old> (<< ${binary:Version})`, each with a comment that it goes in the next release (and the entry with it).
   A pc-only rename needs none. The renames of this wave (owner 2026-11-28): the two sqlite stores speak one word,
   db (`lib<X>-db0`/`-dev`, pc `<X>-db`, command `<X>-db`, `<X>-db-write`, `<X>-db-schema`, the base layer
   `<X>-db-base`; the sqlite file names stay): omx-panel-store -> omx-panel-db, omx-panel-store-devel ->
   omx-panel-db-devel, libomx-panel-store0/-dev -> libomx-panel-db0/-dev (the library libomx-panel-db.so.0),
   omx-panel-descriptions -> omx-panel-db-base, `<omx-panel/store.h>` -> `<omx-panel/db.h>`;
   plugin-qualification-records -> plugin-qualification-db-base; and plugin-qualify -> plugin-qualification
   (with its language packs, and npm @openmixer/plugin-qualify -> @openmixer/plugin-qualification).
7. **A shared C library.** A module marked `library` is its library's name without `lib` (diginet, mackie, surface)
   and drives `include/<module>/` and `<module>.pc`; its packages keep the distribution's library naming and are never
   renamed: deb `lib<module>[-<part>]<soversion>` and `lib<module>[-<part>]-dev`, rpm `lib<module>[-<part>]` and
   `lib<module>[-<part>]-devel`, and the repository's other packages `<module>-<what>` (diginet-tools, surface-c24).
   The repository may keep its `lib<module>` name.

## The checker

`omx-contract check-names <repo dir> [--module <m>] [--installed <includedir>] [--table <modules.json>]` reads the
tree's tracked files: every header under an `include/` segment (test, fixture, vendor and fuzz trees left out), every
`*.pc` and `*.pc.in`, every `contract.d/<dir>/`, and the include, pkgconfig and contract-directory paths the RPM spec's
`%files` sections and the Debian `.install` files install. The module is `--module`, else the table row whose repository
is the tree's origin (or its directory). `--installed` holds a staged include root (a `DESTDIR` after `make install`)
to the same rules, which reaches the headers a build generates. Each name off the rule is one line,
`<file>: <rule>: <message>`, the rules `naming.header.place`, `naming.header.word`, `naming.header.guard`, `naming.pc`,
`naming.contract-dir`, `naming.package-rename`, `naming.package` and `naming.table`, then the count per rule; exit 1 names them, 0 is a pass, 2 a usage error.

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

libmackie, libsurface and mod-host joined the table on the owner's word (2026-11-28): mackie/mackie.h ->
mackie/protocol.h, mackie_codec.h -> codec.h, libmackie.pc -> mackie.pc; surface/surface.h -> surface/device.h,
surface_diginet.h -> diginet.h, surface_diginet_keys.h -> diginet_keys.h, surface_mackie.h -> mackie.h,
libsurface*.pc -> surface*.pc; mod-host's installed headers move from src/ to include/mod-host/ (host-backend.h ->
backend.h, host-dispatch.h -> dispatch.h, host-errors.h -> errors.h, host-scenario.h -> scenario.h, mod-host.h ->
commands.h; protocol.h, socket.h, utils.h keep their names), mod-host-protocol.pc's Cflags -I${includedir}.
The repositories plugin-qualify and plugin-db-qualification become plugin-qualification and plugin-qualification-db
on GitHub (the owner's rename); every reference inside the trees already says the new names.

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

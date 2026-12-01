# The naming standard

Status: RULED by the owner 2026-11-28 ("I want a standard way to be decided; omx-contract is the base of all").
The table is `naming/modules.json`; `omx-contract check-names <repo dir>` holds a tree to it, and
`omx-contract migrate-names [--check] <repo dir>` applies its renames (below, "Migrating").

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

## Migrating (migrate-names, omx-contract#290)

The renames are data too, in the same table: each module's `migrate` row names its header moves (`from` -> `to`,
the include path `is` and any older spelling `was` a consumer used), its pc files (`was` -> `is`), a directory renamed
whole (`dirs`; `omxcontract` becomes the include root, its whole-directory `%files` line the glob `omx_*.h`), other
files, and words (a repository, an npm package, a command; a `stem` renames the names it starts too:
`omx-panel-store-devel`, `libomx-panel-store0`). The renamed packages are the `renames` above. `keep` names the files
no migration edits: history and the standard's own record of the old names. `migrate-names` derives the rest from the
rules: every installed header's guard from its path (rule 3), Cflags at the include root (rule 1), the upgrade path of
each renamed package (rule 6), a whole old directory in a packaging line as the headers it held, and the source package
name in debian/changelog's entries.

One pass, `git mv` and then one alternation over each text file, so nothing written is read again; the table is refused
(exit 2, nothing written) when a name a migration writes contains one it replaces, or when one old spelling belongs to
two modules, so a second run changes nothing. A tree that is no module of the table (plugin-hostd-full) is a consumer:
it renames what it spells of the others.

Dry run, 2026-12-01, over each repository's `origin/devel` (`--check`, the renames it would make), and over the base
each `lane/naming-standard` branch was cut from, migrated and compared with that branch: after the migration every
tree passes `check-names` and a second `--check` finds nothing. "Differ" counts the files whose bytes are not the hand
branch's; read by sampling, they are the branches' hand edits beyond renaming (render and schema changes in
omx-contract, generated guards in omx-plugins, reworded prose) and names the hand pass missed (openmixer's
`<host-errors.h>`, prose `omxdsp/` paths), never a name the tool left off the standard.

| Repository | renames on devel | move | include | name | pc | guard | package + upgrade path | differ from the hand branch |
|---|---|---|---|---|---|---|---|---|
| omx-contract | 311 | 11 | 136 | 141 | 22 | 1 | 0 | 80 |
| omx-dsp | 2674 | 134 | 1104 | 1241 | 63 | 132 | 0 | 21 |
| libdiginet | 333 | 9 | 77 | 210 | 29 | 8 | 0 | 18 |
| libmackie | 150 | 3 | 22 | 110 | 14 | 1 | 0 | 11 |
| mod-host | 81 | 8 | 49 | 15 | 1 | 8 | 0 | 6 |
| plugin-hostd-protocol | 403 | 15 | 122 | 248 | 5 | 13 | 0 | 31 |
| plugin-db | 242 | 5 | 43 | 188 | 4 | 2 | 0 | 22 |
| omx-panel | 596 | 12 | 71 | 476 | 29 | 1 | 7 | 17 |
| omx-clap-core | 538 | 19 | 217 | 274 | 18 | 10 | 0 | 23 |
| libsurface | 256 | 7 | 47 | 147 | 54 | 1 | 0 | 16 |
| plugin-db-qualification | 134 | 2 | 1 | 114 | 12 | 0 | 5 | 11 |
| plugin-hostd | 239 | 2 | 160 | 53 | 23 | 1 | 0 | 9 |
| omx-plugins | 1919 | 85 | 825 | 810 | 188 | 11 | 0 | 173 |
| plugin-qualify | 188 | 18 | 34 | 87 | 7 | 0 | 42 | 21 |
| plugin-hostd-full | 11 | 0 | 0 | 9 | 0 | 0 | 2 | 4 |
| openmixer | 1077 | 0 | 593 | 307 | 173 | 0 | 4 | 105 |

## Landing (one devel wave, inside out)

The wave's first line is migrate-names itself; each repository's line is then re-made from devel by it (and the hand
edits of its `lane/naming-standard` branch that are not renames, carried over), rather than rebased by hand.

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

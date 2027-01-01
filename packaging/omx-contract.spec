# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
Name: omx-contract
Version: 0.35.0
Release: %{?omx_build}%{!?omx_build:1}%{?dist}
# the command carries ajv and its dependencies (vendor/): MIT, and BSD-3-Clause for fast-uri
License: GPL-3.0-or-later AND MIT AND BSD-3-Clause
Summary: One shared source of truth for every OpenMixer knob, range and default
URL: https://github.com/Open-Mixer/omx-contract
# the main package is the command, a script; it is arch-dependent only because the C loader of the same source is built
# here (libomx-contract-domain below), and a spec has one source: every other package that needs no compiler is noarch

Source0: %{url}/archive/v%{version}/%{name}-%{version}.tar.gz

BuildRequires: gcc
# the C loader (libomx-contract-domain) reads JSON with the distribution's jansson
BuildRequires: pkgconfig(jansson)
BuildRequires: binutils
BuildRequires: make
BuildRequires: sed
BuildRequires: tar
BuildRequires: gzip
# the library modules are TypeScript (src/lib/*.mts), built into lib/*.mjs by `make build-lib`; node's own types and
# ajv's come from the tarballs in vendor/, unpacked for the build only (no network)
BuildRequires: nodejs
BuildRequires: typescript >= 4.8.4
# the Python readers' package (python3-omx-contract) installs under python3_sitelib
BuildRequires: python3-devel

Requires: nodejs
# omx-contract-ratchet reads TypeScript and JavaScript with the one, Python with the other; a touched file whose reader is
# missing is not measured, which stops the check
Requires: typescript >= 4.8.4
Requires: python3
# the command reads the installed contract directory, omx-contract's own files among them
Requires: %{name}-data = %{version}-%{release}
# --installed finds the contract directory through pkg-config
Recommends: /usr/bin/pkg-config
Provides: bundled(nodejs-ajv) = 8.20.0
Provides: bundled(nodejs-fast-deep-equal) = 3.1.3
Provides: bundled(nodejs-fast-uri) = 3.1.8
Provides: bundled(nodejs-json-schema-traverse) = 1.0.0
Provides: bundled(nodejs-require-from-string) = 2.0.2

%description
A fader range, a default, a plugin parameter, a supported sample rate: in
OpenMixer each of these is written down once, in omx-contract, and everything
else reads it. That is why the console, the DSP library and the plugins agree
on what a knob does and how far it turns. The declarations are plain JSON with
a JSON Schema, so tools in any language can read them, and they are rendered
as C headers for the code that is built from them.
Its documentation is on openmixer.org.

This package holds the omx-contract command, which validates, formats and
renders the declarations, and reads the contract directory the packages
install their definitions into as one checked set.

%package data
License: GPL-3.0-or-later
BuildArch: noarch
Summary: The OpenMixer declarations a reader reads at run time: contract directory, schema, json
# the files every reader of the contract directory reads at run time, the same on every architecture
# 3.13.0: OMX_PLUGIN_FACE_IDS is installed by omx-plugins-contract 0.19.3 on; an older one leaves it declared by no one

%description data
The files a program reads at run time to know the OpenMixer declarations:
omx-contract's own package of the contract directory
(share/omx-contract/contract.d/omx-contract/, where every owner installs its
definitions beside it), the JSON Schema, the resolved json render, the
vocabulary's schema fragment and the resource hints' Turtle, under
share/omx-contract. A package that reads them at run time requires this one,
never the development package.
Its documentation is on openmixer.org.

%package -n python3-omx-contract
License: GPL-3.0-or-later
Summary: omx-contract's readers for Python: import omx_contract.catalog, .scale, .clap
BuildArch: noarch
# the three readers use the standard library alone; the catalogs they read are each owner's
Requires: python3

%description -n python3-omx-contract
The Python package omx_contract: omx_contract.catalog reads an owner's catalogs
(the sentence of a code in a language, falling back to its English source),
omx_contract.scale is the position law of a control (scale_position,
scale_value). A program writes `import omx_contract.catalog` instead of loading a
file by its path. Each submodule is the file omx-contract-data ships under
share/omx-contract, byte for byte; those files stay there for one release.
Its documentation is on openmixer.org.

%package langpack-ca
License: GPL-3.0-or-later
BuildArch: noarch
Summary: The Catalan sentences of the OpenMixer declarations' codes and words
Requires: %{name}-data = %{version}-%{release}
Supplements: (%{name}-data and langpacks-ca)

%description langpack-ca
The Catalan catalog of omx-contract's codes and words
(share/omx-contract/catalogs/ca.json): a surface shows these sentences on a
host in that language, and the English source sentence for any key the
catalog lacks. Installed with omx-contract-data when the host carries the
Catalan langpacks.

%package langpack-es
License: GPL-3.0-or-later
BuildArch: noarch
Summary: The Spanish sentences of the OpenMixer declarations' codes and words
Requires: %{name}-data = %{version}-%{release}
Supplements: (%{name}-data and langpacks-es)

%description langpack-es
The Spanish catalog of omx-contract's codes and words
(share/omx-contract/catalogs/es.json): a surface shows these sentences on a
host in that language, and the English source sentence for any key the
catalog lacks. Installed with omx-contract-data when the host carries the
Spanish langpacks.

%package langpack-fr
License: GPL-3.0-or-later
BuildArch: noarch
Summary: The French sentences of the OpenMixer declarations' codes and words
Requires: %{name}-data = %{version}-%{release}
Supplements: (%{name}-data and langpacks-fr)

%description langpack-fr
The French catalog of omx-contract's codes and words
(share/omx-contract/catalogs/fr.json): a surface shows these sentences on a
host in that language, and the English source sentence for any key the
catalog lacks. Installed with omx-contract-data when the host carries the
French langpacks.

%package langpack-de
License: GPL-3.0-or-later
BuildArch: noarch
Summary: The German sentences of the OpenMixer declarations' codes and words
Requires: %{name}-data = %{version}-%{release}
Supplements: (%{name}-data and langpacks-de)

%description langpack-de
The German catalog of omx-contract's codes and words
(share/omx-contract/catalogs/de.json): a surface shows these sentences on a
host in that language, and the English source sentence for any key the
catalog lacks. Installed with omx-contract-data when the host carries the
German langpacks.

%package langpack-it
License: GPL-3.0-or-later
BuildArch: noarch
Summary: The Italian sentences of the OpenMixer declarations' codes and words
Requires: %{name}-data = %{version}-%{release}
Supplements: (%{name}-data and langpacks-it)

%description langpack-it
The Italian catalog of omx-contract's codes and words
(share/omx-contract/catalogs/it.json): a surface shows these sentences on a
host in that language, and the English source sentence for any key the
catalog lacks. Installed with omx-contract-data when the host carries the
Italian langpacks.

%package langpack-pt
License: GPL-3.0-or-later
BuildArch: noarch
Summary: The Portuguese sentences of the OpenMixer declarations' codes and words
Requires: %{name}-data = %{version}-%{release}
Supplements: (%{name}-data and langpacks-pt)

%description langpack-pt
The Portuguese catalog of omx-contract's codes and words
(share/omx-contract/catalogs/pt.json): a surface shows these sentences on a
host in that language, and the English source sentence for any key the
catalog lacks. Installed with omx-contract-data when the host carries the
Portuguese langpacks.

%package devel
License: GPL-3.0-or-later
BuildArch: noarch
Summary: Headers and pkg-config file to build on the OpenMixer declarations
# the C headers need no node; the union of the contract directory is read by the command
Requires: %{name}-data = %{version}-%{release}
Recommends: %{name} = %{version}-%{release}
Provides: %{name}-static = %{version}-%{release}
# the owners' releases before schema 3 read words and names this release no longer carries

%description devel
Everything you need to build against omx-contract: the C render of
omx-contract under include/omx-contract/ (the numbers header), omx-contract.pc
(version, datadir, contractdir) and install-contract-dir.sh, which an owner's
build installs its definitions with. The data it builds against is
omx-contract-data, which it requires. A consumer names it with no version: it
builds against the release installed beside it.
Its documentation is on openmixer.org.

%package -n libomx-contract-domain
License: GPL-3.0-or-later
Summary: The C loader of an OpenMixer contract domain
# the upgrade path from libomx-domain (omx-contract docs/naming.md, rule 6): it goes in the next release
Obsoletes: libomx-domain < %{version}-%{release}
Provides: libomx-domain = %{version}-%{release}
# the library only: its header, pkg-config file and ABI list are libomx-contract-domain-devel's

%description -n libomx-contract-domain
libomx-contract-domain reads a contract domain (the installed
contract.d/<domain>/<last segment>.json and its catalogs, omx-contract-data and the
owners' packages install them) at program start-up: a word, a range, a sentence,
looked up by function instead of compiled in. A missing or invalid domain is
refused with a code of CONTRACT_CODES. It is a start-up library and is never
called from an audio thread. It reads JSON with jansson.

%package -n libomx-contract-domain-devel
License: GPL-3.0-or-later
Summary: Headers, pkg-config file and ABI list to build on libomx-contract-domain
# the upgrade path from libomx-domain-devel (omx-contract docs/naming.md, rule 6): it goes in the next release
Obsoletes: libomx-domain-devel < %{version}-%{release}
Provides: libomx-domain-devel = %{version}-%{release}
Requires: libomx-contract-domain%{?_isa} >= %{version}-%{release}
Requires: pkgconfig(jansson)
Requires: /usr/bin/pkg-config

%description -n libomx-contract-domain-devel
Everything to build a program on libomx-contract-domain: omx-contract/domain.h,
omx-contract/codes.h (the CONTRACT_CODES values the functions
return), omx-contract-domain.pc, the list of the library's exports
(share/omx-contract/abi/libomx-contract-domain.abi) and the omx-domain
command, which opens a domain and prints a word or a range. A consumer requires
the library at a floor, the lowest release whose functions it calls.

%prep
%autosetup

%build
%make_build
%make_build build-c CONTRACTDIR=%{_datadir}/omx-contract/contract.d CFLAGS="%{build_cflags}" LDFLAGS="%{build_ldflags}"

%install
%make_install PREFIX=%{_prefix} INCLUDEDIR=%{_includedir} DATADIR=%{_datadir} CLIDIR=%{_prefix}/lib/omx-contract
%{__make} install-c DESTDIR=%{buildroot} PREFIX=%{_prefix} INCLUDEDIR=%{_includedir} DATADIR=%{_datadir} LIBDIR=%{_libdir} BINDIR=%{_bindir} CONTRACTDIR=%{_datadir}/omx-contract/contract.d CFLAGS="%{build_cflags}" LDFLAGS="%{build_ldflags}"
%{__make} install-rpm-macros DESTDIR=%{buildroot} PREFIX=%{_prefix} RPMMACRODIR=%{_rpmmacrodir}
%{__make} install-python DESTDIR=%{buildroot} PYTHONDIR=%{python3_sitelib}
%{__make} install-cli DESTDIR=%{buildroot} PREFIX=%{_prefix} DATADIR=%{_datadir} BINDIR=%{_bindir} CLIDIR=%{_prefix}/lib/omx-contract MANDIR=%{_mandir}

%check
%make_build check
# the library exports exactly what abi/libomx-contract-domain.abi lists
%make_build check-abi CONTRACTDIR=%{_datadir}/omx-contract/contract.d CFLAGS="%{build_cflags}" LDFLAGS="%{build_ldflags}"

%files
%license LICENSE
%doc README.md
%{_bindir}/omx-contract
%{_bindir}/omx-contract-ratchet
%{_bindir}/omx-clone-detect
%{_prefix}/lib/omx-contract/
%{_mandir}/man1/omx-contract.1*
%{_mandir}/man1/omx-contract-ratchet.1*
%{_mandir}/man1/omx-clone-detect.1*

%files data
%license LICENSE
%doc README.md
%dir %{_datadir}/omx-contract
%{_datadir}/omx-contract/contract.d/
%{_datadir}/omx-contract/omx-contract.schema.json
%{_datadir}/omx-contract/domain.schema.json
%{_datadir}/omx-contract/shapes/
%{_datadir}/omx-contract/omx-contract.json
%{_datadir}/omx-contract/omx-vocabulary.schema.json
%{_datadir}/omx-contract/omx_contract_catalog.py
%{_datadir}/omx-contract/omx_contract_scale.py
%{_datadir}/omx-contract/scale-vectors.json
%{_datadir}/omx-contract/clap-kind-vectors.json
%{_datadir}/omx-contract/languages.json
%dir %{_datadir}/omx-contract/catalogs

%files -n python3-omx-contract
%license LICENSE
%{python3_sitelib}/omx_contract/

%files langpack-ca
%{_datadir}/omx-contract/catalogs/ca.json

%files langpack-es
%{_datadir}/omx-contract/catalogs/es.json

%files langpack-fr
%{_datadir}/omx-contract/catalogs/fr.json

%files langpack-de
%{_datadir}/omx-contract/catalogs/de.json

%files langpack-it
%{_datadir}/omx-contract/catalogs/it.json

%files langpack-pt
%{_datadir}/omx-contract/catalogs/pt.json

%files devel
%license LICENSE
%doc README.md
%dir %{_includedir}/omx-contract
%{_includedir}/omx-contract/*.h
%exclude %{_includedir}/omx-contract/domain.h
%exclude %{_includedir}/omx-contract/codes.h
%{_datadir}/omx-contract/install-contract-dir.sh
%{_datadir}/omx-contract/recipes/
%{_datadir}/pkgconfig/omx-contract.pc
%{_rpmmacrodir}/macros.omx-contract

%files -n libomx-contract-domain
%license LICENSE
%{_libdir}/libomx-contract-domain.so.0

%files -n libomx-contract-domain-devel
%license LICENSE
%{_libdir}/libomx-contract-domain.so
%{_libdir}/pkgconfig/omx-contract-domain.pc
%dir %{_includedir}/omx-contract
%{_includedir}/omx-contract/domain.h
%{_includedir}/omx-contract/codes.h
%{_datadir}/omx-contract/abi/
%{_bindir}/omx-domain
%{_mandir}/man1/omx-domain.1*

%changelog
* Fri Jan 01 2027 Pau Aliagas <linuxnow@gmail.com> - 0.35.0-1
- omx-clone-detect finds the code a repository holds more than once and holds
  it to a baseline that only shrinks; it lists the clones two repositories
  share as well.
- The package carries one Turtle reader for Node programs, exported as
  ./turtle.
- omx-contract-ratchet no longer takes an added line that begins with "++ "
  for the name of a file.

* Sat Dec 26 2026 Pau Aliagas <linuxnow@gmail.com> - 0.34.0-1
- The console domain, 0.4.0, declares five numbers that openmixer wrote as
  literals: the largest step of an autosoundcheck answer's trim, the highest
  pixel ratio of a canvas, how late a hand usually taps, one press of the
  less-gain tile, and how long a live picture plays once nobody holds it.

* Fri Dec 25 2026 Pau Aliagas <linuxnow@gmail.com> - 0.33.1-1
- A tag on devel whose dependency set is a draft builds a devel round
  and makes no public release; a tag on main releases as before, and a
  tag that is neither is refused by name.

* Thu Dec 24 2026 Pau Aliagas <linuxnow@gmail.com> - 0.33.0-1
- translate --check refuses an entry whose placeholders are not exactly
  the source sentence's (renamed, dropped, or an arg the source does not
  use), an incompatible change: a catalog that passed can be refused. A
  --source sentence with no args no longer stops the check.
- The ratchet's thread rule, an incompatible change: a C check that
  reads an atomic is a finding, with the way out declared (one writer at
  the field, atomic read at the place).
- The README's render example carries --out; tests for six wrong
  answers of the readers and tools the suite let pass.

* Tue Dec 22 2026 Pau Aliagas <linuxnow@gmail.com> - 0.32.0-1
- omx-contract-ratchet <dir> judges the whole tree, every language in
  one run, an incompatible change: the mode words ts, c and py and --src
  are refused. The scripts of a Vue single-file component are read too,
  and what no judge reads is printed.
- OMXC_INVARIANT and OMXC_RT_INVARIANT, and their rule: a C struct that
  keeps state between calls says its invariant, and a function that
  takes it checks it.
- A domain's own catalog is keyed ITEM.word for a reply code too, an
  incompatible change: the bare code is refused.
- One grammar for every text form (grammar/contract.abnf, RFC 5234), and
  the forms that had more than one spelling have one, an incompatible
  change (docs/grammar.md). A brace in a description is {ITEM.word} and
  nothing else.
- The term domain: the kinds and the status of a format's term
  (TERM_KINDS, TERM_STATUSES). The schema is 0.32.0.

* Tue Dec 22 2026 Pau Aliagas <linuxnow@gmail.com> - 0.31.1-1
- The check of which file lands in which package reads the Python modules
  from the tree and expects no omx-resource-hints.ttl, which is plugin-hostd-
  protocol's; the packages hold the files of 0.31.0.

* Tue Dec 22 2026 Pau Aliagas <linuxnow@gmail.com> - 0.31.0-1
- The sample rates, the block quanta and the resource profile are at their
  owners, an incompatible change: <omx-dsp/definitions.h> and <plugin-hostd-
  protocol/resource_hints.h> carry what omx-contract's headers did.
- The descriptor word scan names the scanner that wrote a scanned descriptor
  (schema 0.31.0).
- PARAM_FILTER_RESPONSES.peaking says peaking in every language.

* Tue Dec 22 2026 Pau Aliagas <linuxnow@gmail.com> - 0.30.1-1
- Release of the wave merged on devel: the console domain 0.2.0 declares
  CONSOLE_AUTOMIX_GROUP_MODES, share (0) and gate (1), the one list the
  console and omx-dsp's automix kernel read, with its catalog entries and
  renders.
- restated-words no longer reads ownership/words.json, the record
  check-ownership --update writes from the tree, so a new words item is no
  restatement; CI's known count falls from 50 to 16.

* Mon Dec 21 2026 Pau Aliagas <linuxnow@gmail.com> - 0.30.0-1
- Release of the wave merged on devel: check-ownership refuses an item that
  restates another domain's words; restated-words --all guards every words
  item; a word's x-unit and x-param, read by the C and TS readers
  (omx_domain_word_unit, omx_domain_word_param);
  OMX_METER_MEASUREMENTS_UNITS; the description grammar in validate. Schema
  0.30.0.

* Sat Dec 19 2026 Pau Aliagas <linuxnow@gmail.com> - 0.29.4-1
- Release of the wave merged on devel, built and published on GitHub (0.29.3
  was published for x86_64 alone by the local fallback).

* Fri Dec 18 2026 Pau Aliagas <linuxnow@gmail.com> - 0.29.3-1
- Release of the wave merged on devel.

* Tue Dec 15 2026 Pau Aliagas <linuxnow@gmail.com> - 0.29.2-1
- a release raise no longer moves the schema's version, which states the
  release that last changed the vocabulary (omx-contract#346)

* Tue Dec 15 2026 Pau Aliagas <linuxnow@gmail.com> - 0.29.1-1
- the contract ratchet keys a C name no header declares (every program's
  main, a non-static function) by file and name, so each is judged against
  its own body (omx-contract#16); the py and ts arms already did

* Mon Dec 14 2026 Pau Aliagas <linuxnow@gmail.com> - 0.29.0-1
- the headers install under include/omx-contract/ like every module's
  (docs/naming.md rule 1, no exception): <omx-contract/numbers.h> (was
  omx_contract.h), codes.h, domain.h, check.h, vocabulary.h, json_write.h,
  resource_hints.h and travel_shape.h, each guarded by its path; an
  incompatible change
- migrate-names moves a consumer from the root names and the omxcontract/
  spellings straight to the new paths; check-names refuses a header at the
  include root and the table's base key

* Mon Dec 14 2026 Pau Aliagas <linuxnow@gmail.com> - 0.28.0-1
- the naming standard (docs/naming.md): the headers install into the include
  root, out of omxcontract/; the loader's library is libomx-contract-domain
  (libomx-contract-domain.so.0) and its pc file omx-contract-domain.pc; the
  renamed library packages obsolete and provide the old names
- the renderers write an owner's headers under <owner>/ without its words,
  each guarded by its path; the renderHeader guard word is gone from the
  schema, an incompatible change
- the meter domain: contract.d/meter/meter.json holds METER_KINDS and
  METER_MEASUREMENTS, the one meter word list; measurements gain rms, vu
  and ppm; the schema's descriptorMeter enums render from it
- omx-contract restated-words: a domain's word list written again in a
  consumer tree is refused by file and line

* Mon Dec 07 2026 Pau Aliagas <linuxnow@gmail.com> - 0.27.0-1
- the law domain: contract.d/law/law.json holds LAW_KINDS, the closed law
  vocabulary a DSP stage's postconditions are classified under, rendered as
  TS LAW_KINDS and LAW_KINDS_WORDS and C OMX_LAW_KINDS_* (#318)
- the C renders spell a name's upper snake case with one helper, constCase;
  every committed render is byte-identical (#318)

* Mon Dec 07 2026 Pau Aliagas <linuxnow@gmail.com> - 0.26.0-1
- the readout measurement codes in the contract domain,
  contract.readout.measurement-* (#301)
- a bad contract-directory entry is dropped alone and named, never the whole
  file (#304)
- libomx-domain answers a handle's version and its items (#308)
- omx-contract-ratchet: one contract ratchet for TypeScript, C and Python,
  and omx_check.h (#310)

* Mon Nov 30 2026 Pau Aliagas <linuxnow@gmail.com> - 0.25.1-1
- The override directories: lib/override-dir.mjs (./override-dir) gives the
  layers (starter, system, user), one file per plugin, and the override
  module's write, edit and removal (#293).

* Mon Nov 30 2026 Pau Aliagas <linuxnow@gmail.com> - 0.25.0-1
- the schema's x-omx-schema-version raised to 0.25.0: PARAM_MEANINGS gained
  position (#287), a minor the release gate's semver --schema-version
  refused at 0.24.2 (release run 46317191000)

* Sun Nov 29 2026 Pau Aliagas <linuxnow@gmail.com> - 0.24.4-1
- regenerate: the generated files over omx-contract 0.24.3
- descriptors: position, an element's place in its chain's run order, is a
  meaning
- test: position is a meaning word before unknown, its code its place
- PARAM_MEANINGS: position, an element's place in its chain's run order

* Sun Nov 29 2026 Pau Aliagas <linuxnow@gmail.com> - 0.24.3-1
- docs: no document cites an issue under the organisation's former name
- docs: the packages are built for Fedora 45 (x86_64, aarch64) and Debian
  trixie (amd64, arm64)

* Sat Nov 28 2026 Pau Aliagas <linuxnow@gmail.com> - 0.24.2-1
- release: a staged dispatch builds the full matrix by default, quick only
  when asked
- ci: Debian is trixie only, no bookworm cell behind the full switch

* Fri Nov 27 2026 Pau Aliagas <linuxnow@gmail.com> - 0.24.1-1
- contractRoots() asks pkg-config once per process and keeps its answer, so
  a long-lived host never forks per call (#273)

* Fri Nov 27 2026 Pau Aliagas <linuxnow@gmail.com> - 0.24.0-1
- RESOURCE_HINTS names its factory, org.openmixer.resource-hints-
  factory.draft/0: the same hints by plugin id, before any instance (#268).
- omx-contract semver <previous tag> refuses by name an item new since the
  tag whose x-since is not its domain's raised info.version (#246).

* Fri Nov 27 2026 Pau Aliagas <linuxnow@gmail.com> - 0.23.4-1
- make install-cli: the CLI tree installs every declaration and module
  package.json exports as types or import (lib/*.d.mts, render/c/*.d.mts,
  dist/ts/), so a TypeScript consumer linking the installed tree resolves
  them (#266). 0.23.4 because devel already published 0.23.3.

* Thu Nov 26 2026 Pau Aliagas <linuxnow@gmail.com> - 0.23.3-1
- Published by the devel release of the full matrix (every Fedora release
  and architecture, every Debian cell), with every change merged to devel
  since 0.23.2.

* Wed Nov 25 2026 Pau Aliagas <linuxnow@gmail.com> - 0.23.2-1
- tools/consumer-drift.mjs: every consumer's use of the install interface
  (the installer's arguments, the rpm macros, the pkg-config variables) read
  at its devel head and held to this tree; ci.yml's consumer-drift job is red
  on the drift a change makes (#262). No change to the installed files;
  0.23.2 because the staging channel already serves 0.23.1.

* Wed Nov 25 2026 Pau Aliagas <linuxnow@gmail.com> - 0.23.1-1
- Test audit rows 9 and 16: the FreeMixer issue references are kept as
  records, and the packaging facts are held on the built packages
  (tools/package-files.sh). No change to the format, the schema's words or
  the installed files; 0.23.1 because the staging channel already serves
  0.23.0.

* Wed Nov 25 2026 Pau Aliagas <linuxnow@gmail.com> - 0.23.0-1
- 3.23.0 (#252): a descriptor control may state its filter's response, a word
  of PARAM_FILTER_RESPONSES, a new words item of the param domain (#208);
  omx-dsp's EQ design reads its section kinds from it.

* Mon Nov 23 2026 Pau Aliagas <linuxnow@gmail.com> - 3.22.0-1
- The unit codes of org.openmixer.param-contract/1 (OMX_PARAM_CONTRACT_UNITS,
  data/param-contract.json) and their header omxcontract/omx_param_units.h move
  to omx-clap in one step (V23d); a consumer that includes the header here
  fails to build, naming it.
- PARAM_UNITS_CLAP_ENCODED, a words item of the param domain: the standard unit
  ids the CLAP extension encodes, each a copy of its PARAM_UNITS word.
- A sheet of strings, and a header's strings section: the X-macro of a
  code-to-id map over the defines a sibling header renders.
- VERB_HOSTS and data/verbs.json are removed (sorting pass V29): the hosts a
  verb's implementedBy names are omx-clap's HOSTING_VERB_HOSTS, and the verbs
  validator and render read them from the read only, refusing by name a read
  that declares verbs and no HOSTING_VERB_HOSTS.

* Sat Nov 21 2026 Pau Aliagas <linuxnow@gmail.com> - 3.21.0-1
- The vocabulary sorting pass (S0): each item lives with its owner.
- The domain format carries verbs, reply codes, terms, sets and unit lists, a
  stored x-args slot and words and scalar items; a word's x-from may name
  another domain's word; render --with-domain repeats, a domain may refer to
  the domains its x-requires names, and an owner may be domains only
  (install-contract-dir.sh --owner).
- CONTRACT_CODES is the contract domain's (V20); PARAM_SCALES and PARAM_UNITS
  are the param domain's (V21, V23a+b): PARAM_UNITS grows to the units the
  descriptors and the resource words use, each with its symbol, dimension and
  scope, and the schema's unit enums are its render.
- Removed, each held by its new home: READOUT_RATE_HZ (V22, omx-dsp),
  RT_HARD_TARGET and the oracle rates (V25, omx-dsp), CURVE_AXES and
  CURVE_KINDS (V26, omx-dsp), PLUGIN_FEATURE_* (V24, plugin-db), the LV2 terms
  with their inventory and coverage (V27a, plugin-db) and the CLAP terms with
  theirs (V27b, omx-clap), with omx_formats.h, omx_contract.py and
  omx_contract.clap.
- The CLAP core's packages are named omx-clap.
- A plugin descriptor's latency gains sweep { min, max } (#155).
- omx_vocabulary.h spells the PARAM_UNITS X-macro OMX_PARAM_UNITS_WORDS(X): the
  released omx_param_units.h defines OMX_PARAM_UNITS(X), and the two headers
  together broke the build under -Werror.

* Thu Nov 19 2026 Pau Aliagas <linuxnow@gmail.com> - 3.20.2-1
- The omx-contract command run through a symlink (npx, npm run,
  node_modules/.bin/omx-contract) runs the command: it exited 0 and did nothing,
  so a gate calling it that way passed on a refusal. The CLI and the tools
  decide "run, not imported" on real paths (#135).
- @openmixer/omx-contract/entry exports isMain(import.meta.url), that check,
  for other packages' command-line entry points (#135).
- omx-contract.pc names the installed command's directory, pkg-config
  --variable=clidir omx-contract; a package with no npm dependency imports
  <clidir>/lib/entry.mjs, which ships in omx-contract, so it build-depends on
  omx-contract itself (#135).

* Thu Nov 19 2026 Pau Aliagas <linuxnow@gmail.com> - 3.20.1-1
- omx-contract domain check <new> <committed>: an owner's generated domain
  document against its committed one, refused by name (exit 1): words or items
  added or removed while info.version is unchanged, an existing word whose
  x-code moved at any version, an info.version that goes down or is not x.y.z
  (#128, omx-contract#124).
- validate refuses an installed domain item whose x-since is not a version or
  is above its document's info.version (rule domain-x-since, one line per
  item); the readers do not, so the C loader and the TS reader still open the
  same documents. docs/contract-dir.md: x-since is the info.version of the
  domain document that first carried the item (#127, #128).
- The C loader and the TS reader (openDomainAt) give one verdict per case of
  one conformance suite, run in CI with the C runner required; the C loader
  refuses a catalog whose "lang" is not its file's name, and a domain with no
  x.y.z info.version or no info.x-owner as MANIFEST_INVALID (#121, #126).
- Packaging: the TypeScript build dependency is a floor only (>= 4.8.4), with
  no ceiling (#122).

* Wed Nov 18 2026 Pau Aliagas <linuxnow@gmail.com> - 3.20.0-1
- Schema 3.20.0: the domain document, <domain>/<last segment>.json, one JSON Schema
  document with info{title,version,x-owner,x-stability}; words may carry
  x-group, x-groups and x-from, and a domain directory holds
  catalogs/<lang>.json. info.x-stability (experimental or stable) is required by
  the TypeScript reader and the C loader. The document has its own schema,
  schema/domain.schema.json (#84, #113). A domain renders its codes header only,
  and its item names carry the domain prefix. Schema ids name the major version
  only (#108).
- REMOVED: the scan words (SCAN_DOCUMENTS, SCAN_FIELD_SCOPES), the machine words
  (MACHINE_CLASS_FIELDS, MACHINE_PROFILE_FIELDS, MACHINE_CORE_BANDS,
  MACHINE_CLOCK_BANDS, MACHINE_ARCHES) and the qualification words (MEASUREMENT_*,
  six RESOURCE_* items, MACHINE_CLASSES) leave this package, with their
  translations; they are the scan, machine and qualification domains of their
  owners, the same OMX_* macros byte for byte (#83, #85, #86).
- A C loader of the domain document: libomx-domain and libomx-domain-devel, and
  the omx-domain command, on jansson (#105). Its memory safety, strict versions
  and a fuzz target are in #110, its spec gaps and the contract.catalog.invalid
  code in #115, a word with no description in #116; the library's ABI list gives
  a consumer a version floor (#109).
- A word's description is optional (#116).
- install-contract-dir.sh --domain installs a domain as it is, and the RPM macro
  %%{omx_contract_domain_dir} names its directory (#117).
- fmt formats a domain document by the one rule (#119).
- docs/consumer-move.md: the recipe of one consumer move onto a domain (#114).
* Tue Nov 17 2026 Pau Aliagas <linuxnow@gmail.com> - 3.19.1-1
- The npm package @openmixer/omx-contract is now published with the release: the
  publish workflow's prove step installs the shape generators' requirements
  (tools/shapes-requirements.txt), as release.yml does (#94). 3.19.0's npm
  publish failed there. Nothing else changed since 3.19.0.
* Tue Nov 17 2026 Pau Aliagas <linuxnow@gmail.com> - 3.19.0-1
- Schema 3.19.0: a catalog entry may be by: same, the sentence the source
  sentence is, with its source hash; readers keep it and no generator
  rewrites it. The Catalan catalog's plain entries carry their by form (#44,
  which carries #37, the Catalan catalog's by form).
- The C vocabulary renders every words item as an X-macro (#52), and the panel
  declares its display kinds, display sources and placements (#52, #73), each
  since 3.19.0. The panel vocabulary also reads as a domain document,
  <domain>/<domain>.json, beside the package layout (#79), and an ownership
  gate refuses a new word in an item moving out of the contract (#82).
- A typed-contract shapes facility, a new public generator: a document's shape
  is one JSON Schema file under shapes/, rendered by render --shapes to a
  TypeScript interface, a Python TypedDict and the C keys as X-macros, held by
  --check; the first shape is the travel (#69).
- Back-compat REMOVED, consumers must know: the schema history and the
  floor-understated check, the Conflicts, Breaks and Replaces lines, the bare
  string catalog entry, the old code-host $schema address, the alias fixtures
  and render --sheet are gone (#58, #55).
- The C text helpers live in their own module, render/c/c-literals.mjs, and the
  ./contract-limits-render export is gone (#60).
- A scanned CLAP parameter's kind is decided by one rule, with the vectors every
  reader is held to in share/omx-contract/clap-kind-vectors.json (#67).
- translate --owner resolves a tree's requires and its declared code
  locations, or refuses by name (#41).
- The utility panel family joins the panel families (#50).
- The -devel floors are unchanged: the lowest accepted are omx-dsp-devel
  0.25.0, omx-clap-core-devel 0.13.0 and omx-plugins-devel 0.13.0.
* Fri Nov 13 2026 Pau Aliagas <linuxnow@gmail.com> - 3.18.1-1
- python3-omx-contract (#28), one package on RPM and DEB from the same source:
  omx_contract in the interpreter's site-packages with catalog, scale and clap
  as submodules, each the share/omx-contract reader byte for byte, so a
  program writes import omx_contract.catalog instead of loading a file by its
  path; the share/omx-contract readers stay installed for this release
- npm: ./catalog names its types and ./contract-dir exports loadContractDir
- Schema 3.18.0, unchanged; the -devel floors stay: omx-dsp-devel before
  0.25.0, omx-clap-core-devel before 0.13.0 and omx-plugins-devel before 0.13.0.

* Fri Nov 13 2026 Pau Aliagas <linuxnow@gmail.com> - 3.18.0-1
- Schema 3.18.0: a reply code may declare itself transient (transient: true),
  the refusal one the same request may be taken past later; the package
  vocabulary header has <CODE>_TRANSIENT 1 for it and the TS render the
  property (plugin-hostd-protocol#23).
- The schemas are identified on openmixer.org
  (https://openmixer.org/schema/omx-contract/<ref>/<file>); a contract file
  naming the code host's address is still read. An issue may name FreeMixer
  or Open-Mixer. The organisation's name is Open-Mixer in addresses and
  OpenMixer in prose.
- The -devel floors stay: omx-dsp-devel before 0.25.0, omx-clap-core-devel
  before 0.13.0 and omx-plugins-devel before 0.13.0.

* Thu Nov 12 2026 Pau Aliagas <linuxnow@gmail.com> - 3.17.1-1
- share/omx-contract/omx_contract_scale.py, the Python twin of the
  position-law reader (#20): scale_position and scale_value for every law the
  contract declares, held to data/scale-vectors.json and to the TypeScript
  reader on a grid; installed by omx-contract-data
- Schema 3.16.0, unchanged; the -devel floors stay: omx-dsp-devel before
  0.25.0, omx-clap-core-devel before 0.13.0 and omx-plugins-devel before 0.13.0.

* Thu Nov 12 2026 Pau Aliagas <linuxnow@gmail.com> - 3.17.0-1
- omx-contract translate --source <file>: an owner's source sentences from a
  file of key -> { text, args }, for strings that are no contract data (a
  surface's own); the gate, the provenance, the paid-fallback guard and
  --check are the same
- Schema 3.16.0, unchanged; the -devel floors stay: omx-dsp-devel before
  0.25.0, omx-clap-core-devel before 0.13.0 and omx-plugins-devel before 0.13.0.

* Thu Nov 12 2026 Pau Aliagas <linuxnow@gmail.com> - 3.16.1-1
- the installed command reads languages.json where omx-contract-data installs
  it (share/omx-contract), not in its own tree: translate --check no longer
  fails on an installed host
- Schema 3.16.0, unchanged; the -devel floors stay: omx-dsp-devel before
  0.25.0, omx-clap-core-devel before 0.13.0 and omx-plugins-devel before 0.13.0.

* Thu Nov 12 2026 Pau Aliagas <linuxnow@gmail.com> - 3.16.0-1
- language packs: each language of share/omx-contract/languages.json is its own
  package, omx-contract-langpack-<lang>, holding its one catalog and
  supplementing the host's langpacks-<lang>; omx-contract-data keeps the
  catalogs directory and installs languages.json
- a catalog entry carries how it was made: a person's, or a model's with its
  model and the hash of its source sentence; both readers skip a stale one
- omx-contract translate makes and keeps a language's catalog through an
  OpenAI-compatible endpoint, behind the placeholder gate; --check is the
  release gate; it never runs inside a package build
- Schema 3.16.0, a minor; 3.15.0 is frozen in schema/history. omx-dsp-devel
  before 0.25.0, omx-clap-core-devel before 0.13.0 and omx-plugins-devel
  before 0.13.0 stay the floors.

* Thu Nov 12 2026 Pau Aliagas <linuxnow@gmail.com> - 3.15.0-1
- the library modules are TypeScript (src/lib/*.mts), built into lib/*.mjs with
  their declarations; the build needs typescript >= 4.8.4 and < 7, and node's
  and ajv's types come from vendor/ for the build only
- a code's or a word's text carrying ca is refused (code-text-language,
  word-text-language): the source sentence is the only language; the
  catalog-migration warning is gone
- the catalog reader loads no validator and builds with no implicit any
- Schema 3.15.0, a patch (the ca description); 3.14.0 is frozen in
  schema/history. omx-dsp-devel before 0.25.0,
  omx-clap-core-devel before 0.13.0 and omx-plugins-devel before 0.13.0 stay the
  floors.

* Thu Nov 12 2026 Pau Aliagas <linuxnow@gmail.com> - 3.14.0-1
- a codes item's code may be a console code as the console spells it: a refusal
  code in UPPER_SNAKE or a message code in dotted kebab; schema 3.13.0 is frozen
  in schema/history
- every word in data/ carries its English source sentence
- omx_contract_catalog.py, a small Python catalog reader, is installed beside
  omx_contract.py; MEASUREMENT_UNMEASURED_REASONS gains needs-content
- Schema 3.14.0; the -devel floors stay.

* Tue Nov 10 2026 Pau Aliagas <linuxnow@gmail.com> - 3.13.0-1
- roleMeanings, a new item kind: a package declares the panel roles its panels
  name and the meaning each plays; a role has one owner, a second is refused as
  contract.role.duplicate
- OMX_PLUGIN_FACE_IDS leaves omx-contract for omx-plugins, which installs it
  from 0.19.3; omx-contract-data conflicts with omx-plugins-contract before it
- SCAN_FIELD_SCOPES names its writers, omx-clap-core's scan and plugin-hostd's
  field dump; the package metadata names the Open-Mixer repository
- Schema 3.13.0; the -devel floors stay.

* Mon Nov 09 2026 Pau Aliagas <linuxnow@gmail.com> - 3.12.0-1
- a code's and a word's text is the source sentence with its args; the
  translations move to the owner's catalogs/<lang>.json; text.ca is deprecated
  with a warning; validate --catalogs checks an owner's catalogs; the C renders
  carry _TEXT_EN only; a code may be panel.<a>.<b>...
- Schema 3.12.0; nothing breaks, the floors stay.

* Sun Nov 08 2026 Pau Aliagas <linuxnow@gmail.com> - 3.11.0-1
- A code carries its sentence: text in en and ca and the args it names,
  written by the code's owner; the validator refuses a missing language and
  mismatched placeholders. omx-contract's own codes carry theirs.
- scalePosition and scaleValue, the position law of each scale word, with
  golden vectors in share/omx-contract/scale-vectors.json.
- descriptorMeter gains held, clip and measurement; dBTP and LU join the
  plugin-only units. Schema 3.11.0; nothing breaks, the floors stay.

* Thu Nov 05 2026 Pau Aliagas <linuxnow@gmail.com> - 3.9.1-1
- The npm package now carries every header the -devel packages install:
  omxcontract/omx_json_write.h moved from src/ to include/omxcontract/, so the
  tarball's include/ holds it. A test compares the tarball's header list with
  what make install puts in the -devel packages.
- It breaks nothing: the floors of omx-dsp-devel 0.25.0, omx-clap-core-devel
  0.13.0 and omx-plugins-devel 0.13.0 stay.

* Wed Nov 04 2026 Pau Aliagas <linuxnow@gmail.com> - 3.9.0-1
- A descriptor may list its meters, the values a plugin publishes while it
  runs: host id, output symbol, kind, channels, unit, display range and scale,
  and the kernel readout it publishes; contract.descriptor.meter refuses a
  repeated id or symbol, or a control's symbol (#198).
- A kernel's use may take another kernel's item, so two kernels share one
  declaration; a use whose item nothing declares, or of another kind, is
  refused (#199).
- OMX_PLUGIN_FACE_IDS (omxcontract/omx_plugin_face_ids.h): one permanent CLAP
  bypass id, 0x7FFF0000, and the LV2 enabled and latency port indices (#200).
- The contract-limits renderer and its split are exported for consumers.
- units:coef carries the word x.
- The tests over omx-dsp's data move to omx-dsp.
- The packages install their licence and a short README and no other markdown.
- It breaks nothing new: omx-dsp-devel before 0.25.0, omx-clap-core-devel before
  0.13.0 and omx-plugins-devel before 0.13.0 stay the floors.

* Tue Nov 03 2026 Pau Aliagas <linuxnow@gmail.com> - 3.8.0-1
- The example descriptors are published with the package, under
  examples/descriptors/, and exported as
  @openmixer/omx-contract/examples/descriptors/* (#193).
- The commit message and private reference checks run from the shared
  FreeMixer/.github workflow; the local copies are gone (#190).
- It breaks nothing: the RPMs and debs install the same files, and the floors
  stay where 3.7.1 put them.

* Sun Nov 01 2026 Pau Aliagas <linuxnow@gmail.com> - 3.7.1-1
- 3.7.0 was tagged but not published: the release proof lacked
  OMX_LIVE_OWNER_DATA, fixed in #187. Everything 3.7.0 carries is in this release;
  the release and publish workflows fetch the live owner's data as ci does.
- It breaks nothing new: omx-dsp-devel before 0.25.0, omx-clap-core-devel before
  0.13.0 and omx-plugins-devel before 0.13.0 stay the floors.

* Sun Nov 01 2026 Pau Aliagas <linuxnow@gmail.com> - 3.7.0-1
- Overrides: $defs.override, the contract.override.* codes and applyOverride,
  which lays override files over a scanned descriptor (docs/overrides.md, #105).
- Descriptors: easy, the controls of a plugin's Easy face; the meanings shape,
  model, algorithm, mode, type and pingpong (on and speed are not meanings);
  every CLAP plugin feature and LV2 plugin class mapped onto the four feature
  words or other (#100, #120).
- The panel families and widgets and the names of the scan documents and field
  dump scopes are declared (#157). The units LUFS and dB/s join the items'.
- CI runs the live-owner check against the latest omx-dsp release (#109).
- It breaks nothing new: omx-dsp-devel before 0.25.0, omx-clap-core-devel before
  0.13.0 and omx-plugins-devel before 0.13.0 stay the floors.

* Sat Oct 31 2026 Pau Aliagas <linuxnow@gmail.com> - 3.6.0-1
- The unit codes of org.openmixer.param-contract/1 are declared here
  (OMX_PARAM_CONTRACT_UNITS, data/param-contract.json) and rendered to
  omxcontract/omx_param_units.h as OMX_CLAP_UNIT_* defines. omx-plugins includes
  the header and omx-panel reads the item from omx-contract-data, so omx-panel
  no longer reads anything of omx-plugins (#145). The codes are the ones
  omx-plugins shipped.
- A sheet whose name starts with OMX_ is spelled once in omx_contract.h.
- omx-resource-hints.ttl validates with sord_validate (a label on every term) and
  states its integer figures as xsd:integer, which lilv reads (#144).
- semver classifies the schema too and has --report; every pull request runs it
  (#92). The tests leave no scratch directory in TMPDIR (#116); the LV2 inventory
  records a bundle that is no specification (#143).
- It breaks nothing new: omx-dsp-devel before 0.25.0, omx-clap-core-devel before
  0.13.0 and omx-plugins-devel before 0.13.0 stay the floors. omx-plugins before
  the release that includes omx_param_units.h declares the same item in its own
  contract directory: installed together, the reader refuses the twin.

* Sat Oct 31 2026 Pau Aliagas <linuxnow@gmail.com> - 3.5.1-1
- The installed command carries schema/history, so a reader of the installed
  package validates a file at an older floor (3.5.0 left it out).
- It breaks nothing new: omx-dsp-devel before 0.25.0, omx-clap-core-devel before
  0.13.0 and omx-plugins-devel before 0.13.0 stay the floors.

* Sat Oct 31 2026 Pau Aliagas <linuxnow@gmail.com> - 3.5.0-1
- STANDARD_QUANTA declares the buffer sizes the console offers (32 to 1024
  frames), beside STANDARD_SAMPLE_RATES.
- A file whose schema floor understates what it needs is refused
  (contract.schema.floor-understated); past minors keep a frozen schema under
  schema/history.
- No render carries an em dash.

* Tue Oct 27 2026 Pau Aliagas <linuxnow@gmail.com> - 3.4.0-1
- A reply code that carries a resp number renders as OMX_REPLY_<CODE>_RESP, so a
  host defines no refusal number by hand.
- The format identifiers render to C, TypeScript and Python.
- validate() is exported.
- omx_contract.py lands in omx-contract-data.

* Mon Oct 26 2026 Pau Aliagas <linuxnow@gmail.com> - 3.3.0-1
- Schema 3.3.0: a verbs item declares the verbs of a host: the verb, its
  argument format, its reply, the codes it can answer with and which hosts
  implement it. A package installs its verbs into its own directory of the
  contract directory, and the C header and TypeScript renders carry them.
- The contract directory's files of omx-contract move to the noarch package
  omx-contract-data; omx-contract and omx-contract-devel require it.

* Sun Oct 25 2026 Pau Aliagas <linuxnow@gmail.com> - 3.2.0-1
- Schema 3.2.0: a source field names an element of a struct's fixed array as
  <member>[<index>]; each segment admits one [<digits>] index. An empty index,
  a non-digit, a sign, two indexes, an index alone or a space before it stay
  refused.

* Sat Oct 24 2026 Pau Aliagas <linuxnow@gmail.com> - 3.1.0-1
- Schema 3.1.0: a words item may name the items its words take a unit and a
  basis from (units, bases) and declare an extension (the id of a CLAP
  extension and the prefix and namespace of LV2 properties); a word may carry
  a unit and a basis. The validator refuses a unit or basis that is no word of
  the item named (word-unit, word-basis).
- The resource hints (docs/resource-hints.md): RESOURCE_HINTS declares the
  seven hints a plugin states about its own footprint, each with its resource,
  unit and basis, and the flag unit joins RESOURCE_UNITS. The CLAP draft
  org.openmixer.resource-hints.draft/0 is rendered as
  omxcontract/omx_resource_hints.h and the LV2 properties of the omxres
  namespace as share/omx-contract/omx-resource-hints.ttl, by the new render
  --target lv2. The ts and json renders carry the item. Each carrier has a
  conformance test with a sabotage.
- Schema 3.1.0 also lets a words item name the item its words are drawn on
  (axes); a word then names its x and y, and an axis word states its unit
  and scale. The validator refuses a missing or unknown axis (word-axis) and
  an axis with no unit or scale (axis).
- The curve kinds (docs/curves.md): CURVE_KINDS declares the eight kinds of
  picture a panel draws, each with its two axes, and CURVE_AXES each axis's
  unit and scale. The five graph kinds of the omx-plugins schema are kept;
  comb-response, modulation-shape (the picture lfo stood for) and
  interval-map are added for the remaining-FX wave (#107).
- Per-band readouts (docs/readouts.md): band<n> and the one-band name,
  numbered from 1 in order with no gap and drawn alike; the validator refuses
  a gap, a band out of order or a band drawn unlike the others
  (readout-band). The grammar names the wave's readouts: band1GainDb to
  band6GainDb, band1GainReductionDb to band5GainReductionDb, attackGainDb and
  sustainGainDb, declared by omx-dsp's kernel files.
- The unit dB/oct, a slope in dB per octave, for the key tilt of the
  compressor and the gate (FreeMixer/omx-dsp#188); cents, which the
  doubler's detune needs, was already a unit.

* Tue Oct 20 2026 Pau Aliagas <linuxnow@gmail.com> - 3.0.0-1
- Schema major 3: the word formerly (a list's former name) and the word
  c.alias (a travel's second C spelling) are removed, x-omx-schema-version is
  3.0.0, an installed file's $schema is the v3 URL and the reader reads
  contract.d/3/ only.
- The hosting codes leave: the 16 data/hosting files move to omx-clap-core
  byte for byte, installed as contract.d/3/omx-clap-core/hosting/.
  omx_vocabulary.h, the JSON render, the vocabulary schema and the ts golden
  hold no hosting code; omx-clap-core renders them with render --package
  omx-clap-core, under the C names omx_vocabulary.h gave them.
- render --target c|ts --package <pkg> also writes the package's vocabulary
  (<stem>_vocabulary.h, <stem>-vocabulary.js and .d.ts): every codes and words
  item of its files with no render word, spelled as the whole read spells it,
  a code by its code, never by its key.
- The default EQ rule leaves for omx-dsp (#1841): lib/eq-defaults.mjs, the C
  render's omx_eq_default_centres() and omx_eq_default_type(), the ts module's
  eqDefault exports and the validator's three EQ rules. The file word checks
  declares a budget (a sum of named numbers held at or under a named one), and
  a count sheet's default is held inside its min and max.
- Descriptor words: extensions (a per-format bag, carried verbatim),
  plugin.doc, the ratio unit, and the item kind formatMap (a format's source
  fields, each mapped to a word, carried as an extension or dropped by a named
  decision).
- It conflicts with omx-dsp-devel before 0.25.0, omx-clap-core-devel before
  0.13.0 and omx-plugins-devel before 0.13.0, the releases built against
  schema 3.

* Tue Oct 20 2026 Pau Aliagas <linuxnow@gmail.com> - 2.20.0-1
- hosting.features.cv-ports is removed: its only writer, omx-clap-core's LV2
  adapter, no longer refuses CV ports (a CV port counts against the auxiliary
  limit of 64 a side, and one past it is hosting.topology.too-many-ports). A
  code its writers stop writing is removed in the next release, never carried
  as retired; semver classes a removed code MINOR in the development phase.
- omx_vocabulary.h loses OMX_HOSTING_FEATURES_CV_PORTS; the JSON render, the
  vocabulary schema and the ts golden follow the data.
- No installed definition file of an owner names the removed code (only
  omx-clap-core's sources and tests did, and omx-clap-core#269 stops them), so
  the conflicts stay at omx-dsp-devel 0.22.0, omx-clap-core-devel 0.10.0 and
  omx-plugins-devel 0.10.0.
- Every changelog entry is dated by its tag.

* Tue Oct 20 2026 Pau Aliagas <linuxnow@gmail.com> - 2.19.0-1
- Five hosting codes for the audio layouts omx-clap-core writes, in
  data/hosting/topology.json: hosting.topology.too-many-ports, port-too-wide,
  port-without-channels, channel-map-unknown and ambisonic-config, each with
  its meaning and an OMX_HOSTING_TOPOLOGY_* define in omx_vocabulary.h.
- Two codes retired, still declared because removing a code needs a major
  release: hosting.features.required-not-provided, for
  hosting.features.missing, which names the same fact, and
  hosting.topology.extra-inputs-fed-silence, for too-many-ports. Their docs
  say so; the first major release removes them.
- hosting.topology.wider-than-strip reads as a main port wider than the lane
  the caller runs the plugin on; the code is unchanged.
- The RME_RATES alias is gone: read ORACLE_FULL_RATES, as every consumer's
  main already does. OMX_RME_RATES_COUNT, OMX_RME_RATES_INIT, the RME_RATES
  export and the JSON render's formerNames go with it.
- Only the test suites of omx-dsp 0.23.0, omx-clap-core 0.10.0 and
  omx-plugins 0.10.0 read RME_RATES, none of their installed files, so the
  conflicts stay at omx-dsp-devel 0.22.0, omx-clap-core-devel 0.10.0 and
  omx-plugins-devel 0.10.0.

* Tue Oct 20 2026 Pau Aliagas <linuxnow@gmail.com> - 2.18.0-1
- The hosting vocabulary: 73 hosting.* codes in data/hosting/, one file per
  dimension, with the measurement terms, the plugin resource profile and the
  machine classes beside them.
- The whole LV2 vocabulary of lv2 1.18.10 (24 specifications, 452 terms) and
  the whole CLAP vocabulary of clap 1.2.10 (all 58 headers, 297 identifiers),
  one file per specification or extension.
- Renders: a C header omx_vocabulary.h, the JSON-schema enums and the
  TypeScript constants, each generated from the data; checks hold the layout
  and the coverage.
- Additive: no term is removed or renamed, so a consumer built against 2.17.0
  reads the same data. The deprecated RME_RATES alias stays while its readers
  do.
- No owner needs a newer release, so the conflicts stay at omx-dsp-devel
  0.22.0, omx-clap-core-devel 0.10.0 and omx-plugins-devel 0.10.0.

* Mon Oct 19 2026 Pau Aliagas <linuxnow@gmail.com> - 2.17.0-1
- The command has a DEB of its own, omx-contract: the CLI, its vendored
  npm packages and its man page, as the RPM has shipped it since 2.15.0.
  It depends on nodejs with no version and runs on bookworm's node 18.
  libomx-contract-dev recommends it.
- Both command packages recommend pkg-config, which --installed reads to
  find the contract directory: the DEB pkgconf | pkg-config, the RPM
  /usr/bin/pkg-config.
- The deprecated RME_RATES alias stays until 2.18.0: omx-dsp, omx-clap-core
  and omx-plugins still read it. The schema's formerly gains readers, the
  consumers whose main still reads the former name, and a test holds the
  removal release to them.
- omx-new-kernel resolves a bare source name to the one archive directory
  whose file of that name declares the symbol, and refuses none or two
  with a named reason.
- The -dev and -devel descriptions say a consumer requires the contract at
  a floor, not at an exact version. The C render's rate tail names
  STANDARD_SAMPLE_RATES in rates.json; only the comment changes.
- No owner needs a newer release, so the conflicts stay at omx-dsp-devel
  0.22.0, omx-clap-core-devel 0.10.0 and omx-plugins-devel 0.10.0.

* Sat Oct 17 2026 Pau Aliagas <linuxnow@gmail.com> - 2.16.0-1
- The nine-rate list RME_RATES is renamed ORACLE_FULL_RATES, the full grid
  of rates a professional interface can clock at, 32 to 192 kHz, beside the
  four-rate ORACLE_FLOOR_RATES. Its values are unchanged and its doc names
  no vendor.
- The old name stays for this release as a deprecated alias of the new one:
  OMX_RME_RATES_COUNT and OMX_RME_RATES_INIT expand to the
  OMX_ORACLE_FULL_RATES_* defines, the TypeScript RME_RATES export is the
  ORACLE_FULL_RATES export, and the JSON render lists it under formerNames.
  2.17.0 removes it.
- The schema gains formerly, the word a renamed list keeps its old name
  with, and the release that removes it.
- No owner needs a newer release: the alias keeps the old name building, so
  the conflicts stay at omx-dsp-devel 0.22.0, omx-clap-core-devel 0.10.0
  and omx-plugins-devel 0.10.0, as in 2.15.0.

* Sat Oct 17 2026 Pau Aliagas <linuxnow@gmail.com> - 2.15.0-1
- Packages install their own definitions into a shared contract directory,
  contract.d/2/<package>/ with a MANIFEST.json, named by contractdir in
  omx-contract.pc, and every reader reads it through one call that refuses an
  incomplete, altered or conflicting set with a named contract.* code.
  A definition file states the lowest schema it needs (requires) and where its
  values come from and which code implements them (source); links --check
  holds those links to the owner's code.
- The schema gains the plugin descriptor words: controls with their ids,
  symbols, groups, meanings and flags, audio and note ports, instruments, what
  a plugin needs from its host, and latency, with five more units.
- An owner frames its own C headers and TypeScript module with a render word
  in its files, and renders them with render --package.
- The kernels, the DSP design constants and the hosting limits and codes now
  ship with omx-dsp and omx-clap-core, and the console-only rows with the
  console. This package keeps the shared facts: the sample rate sets, the
  hard real-time target, the readout rate and the parameter scales.
  clap_host_limits.h is no longer installed here.
- It conflicts with omx-dsp-devel before 0.22.0, omx-clap-core-devel before 0.10.0
  and omx-plugins-devel before 0.10.0, the releases that do not yet ship their
  own definitions.
- The omx-contract command ships in its own package, omx-contract, with its
  man page and the npm packages it runs on, so the union of the contract
  directory can be read on a system with node and nothing else installed.

* Sat Oct 17 2026 Pau Aliagas <linuxnow@gmail.com> - 2.14.0-1
- The kernel files declare what the console engine still typed as literals: the FBS, HRP, balance,
  generator, align and idelay travels and constants, and the multiband compressor's limits
  (MBC_MIN_BANDS, MBC_MAX_BANDS, MBC_CORNER_MAX_FRACTION and the come-up corners by band count).
  The delay's read-tap travel, its per-tap gain and pan limits and the tap factor set as two integer lists are declared.
  The instrument families (INSTRUMENT_FAMILIES) and the pitch search each one implies (HRP_FAMILY_SEARCH) are declared,
  and so are the EQ biquad kinds (BIQUAD_KINDS) and the low-pass hand-over table (LOWPASS_HANDOVER).
  The graphic EQ declares its design mode, GEQ_MODES, and the designClamped readout; the drive curve and band choices
  declare their come-up; HRP_AMOUNT_RANGE's come-up is held to what its readers derive; seconds and minutes join the unit list.
  The docs say what semver classifies and the development-phase rule, and describe the shapes the data uses.

* Fri Oct 16 2026 Pau Aliagas <linuxnow@gmail.com> - 2.13.0-1
- The EQ curve grid is contract data now: EQ_CURVE_GRID declares the start frequency
  (20 Hz), the points per decade (53) and the upper bound (0.999 of the Nyquist
  frequency); the C render has OMX_EQ_CURVE_GRID_* defines and the TypeScript
  render the EQ_CURVE_GRID export, so an engine and a UI draw the same curve.

* Fri Oct 16 2026 Pau Aliagas <linuxnow@gmail.com> - 2.12.1-1
- Packages for 2.12.0 were not built because the release workflow lacked
  a permission; 2.12.1 is the same data with the fix

* Fri Oct 16 2026 Pau Aliagas <linuxnow@gmail.com> - 2.12.0-1
- The hosting limits and refusal codes are contract data now:
  HOSTED_STAGE_LIMITS and HOSTING_CODES, rendered by the C target as
  clap_host_limits.h. The schema gains a codes kind and per-sheet docs
- The pitch shifter's limits carry their step, unit and come-up value as
  the console shows them; st (semitones) joins the list of units
- The documentation in the data states plain facts and names the console
  engine instead of other repositories; every 2.11.0 define is unchanged

* Wed Oct 14 2026 Pau Aliagas <linuxnow@gmail.com> - 2.11.0-1
- DRIVE_HF_ROLLOFFS ids are off, 12000, 16000, each carrying its corner
  in Hz, off none (#29); a set's ids may carry values. The C header
  renumbers the roll-off set and adds omx_drive_hf_rolloffs_value()

* Wed Oct 14 2026 Pau Aliagas <linuxnow@gmail.com> - 2.10.1-1
- Packages for the 2.10 data: the release gate takes a MAJOR class on
  a minor bump in the development phase (#54), so the RPM and DEB that
  2.10.0 never built are built here. The data is 2.10.0's, unchanged

* Tue Oct 13 2026 Pau Aliagas <linuxnow@gmail.com> - 2.10.0-1
- DETECTOR_OVERSAMPLINGS ids are auto, off, 4x (#28); the C header
  spells OMX_DETECTOR_OVERSAMPLINGS_4X (still 2), every other 2.9.0
  define unchanged

* Tue Oct 13 2026 Pau Aliagas <linuxnow@gmail.com> - 2.9.0-1
- An EQ band comes up off: EQ_BAND_ONS defaults to off (#26); the C
  header adds OMX_EQ_BAND_ONS_DEFAULT and keeps every 2.8.0 define

* Tue Oct 13 2026 Pau Aliagas <linuxnow@gmail.com> - 2.8.0-1
- The drive's oversampling factor is a control, oversample
  (DRIVE_OVERSAMPLES: 1, 2, 4, coming up at 4); the C header keeps every
  2.7.0 define

* Tue Oct 13 2026 Pau Aliagas <linuxnow@gmail.com> - 2.7.0-1
- The keyed gate's detector filter edges, hpHz and lpHz, are gate
  controls (GATE_KEY_LIMITS: 0..20000 Hz, step 1, no come-up value); the
  C header keeps every 2.6.0 define

* Tue Oct 13 2026 Pau Aliagas <linuxnow@gmail.com> - 2.6.0-1
- The sample-rate converter's design constants (src: SRC_TAPS,
  SRC_STOPBAND_DB, SRC_ROLLOFF, SRC_MAX_L) and the generators' kind and
  waveform sets (generator: GENERATOR_KINDS, WAVEFORMS); the C header
  keeps every 2.5.0 define

* Tue Oct 13 2026 Pau Aliagas <linuxnow@gmail.com> - 2.5.0-1
- The compressor's detector topology is a control, detectorTopology
  (DETECTOR_TOPOLOGY: feedforward, feedback), and the feedback loop's
  one-sample delay is a constant, DYN_FB_LOOP_DELAY_SAMPLES; the C header
  keeps every 2.4.0 define

* Mon Oct 12 2026 Pau Aliagas <linuxnow@gmail.com> - 2.4.0-1
- Readouts: a kernel file may list the meters the kernel reports, each
  with its unit, display range, scale and publish rate (docs/readouts.md)
- The compressor, the de-esser, the gate and the limiter declare their
  gain reduction, its range read off the travel that bounds it; the C
  header spells them OMX_<KERNEL>_READOUT_* and keeps every 2.3.0 define

* Sat Oct 10 2026 Pau Aliagas <linuxnow@gmail.com> - 2.3.0-1
- The input trim is a kernel, trim, with the one control trimDb (the
  console's TRIM_RANGE, -24 to +24 dB); the C header spells it
  OMX_TRIM_RANGE_* and keeps every 2.2.0 define
- TRIM_TRAVELS is that control's aggregate: the same value, declared once

* Fri Oct 09 2026 Pau Aliagas <linuxnow@gmail.com> - 2.2.0-1
- New controls: the delay's ping-pong switch (its come-up value is
  FX_DELAY_PINGPONG_DEFAULT), the drive's auto-gain and stereo-link switches
  and HF roll-off corner, and the compressor's kind and detector oversampling.
- The EQ kernel lists the controls an EQ instance takes, in its order: pass
  filter switches, corners and slopes, then the per-band type, frequency,
  gain, Q and switch, counted by EQ_BAND_COUNTS. The notch's Q travel is the
  Q control's travel while the band is a notch.
- A control may use the item another control declares, and a choice's
  default may refer to the scalar that states it. Every 2.1.0 C define is
  unchanged; the new sets are added.

* Fri Oct 09 2026 Pau Aliagas <linuxnow@gmail.com> - 2.1.0-1
- The JSON render lists each kernel's controls in their declared order, with
  the kind, the global each one lives in and the table of a table field, so a
  consumer reads control order and kinds from the render instead of the kernel
  files. The existing JSON keys and the C and TypeScript renders are unchanged.
- A control may declare "rearms": changing it re-arms the kernel's state, so
  it is not a smooth parameter. The limiter's look-ahead declares it.

* Fri Oct 09 2026 Pau Aliagas <linuxnow@gmail.com> - 2.0.0-1
- A kernel file now holds four sections: its controls (each a travel or a
  choice, in order), the tables some of them are fields of, the aggregates
  that list controls by name, and its constants. A control's item name follows
  from the kernel and its own name unless it says otherwise. Every render is
  the same: the C headers byte for byte, the JSON item for item, the
  TypeScript declaration for declaration. A kernel file written the old way,
  as a flat map of items, is refused by `omx-contract validate`, and the
  kernel wizard writes the new shape.
- The band_dyn kernel: the travels of a multiband dynamics band, read from the
  de-esser and the compressor where they declare them, its modes, its knee and
  its band count, plus the shortest attack at which the compressor's detector
  does not alias, the floor of the band's attack travel.
- HRP_AMOUNT_RANGE comes up from the desk, like every other travel.
- `omx-contract semver` against a release before 2.0.0 reads that release's
  kernel files in the new shape, so it reports only the items that changed.

* Thu Oct 08 2026 Pau Aliagas <linuxnow@gmail.com> - 1.3.0-1
- Corrects the 1.2.0 note: omx-dsp could not yet build against the header
  rendered here, because 38 limits its code reads were missing from it (the
  feedback detector, the ring correction, the RTA, the bus input cap and the
  EQ band reserve). They are all here now, with the value omx-dsp uses today,
  so the list of limits omx-contract lacks that omx-dsp keeps ends empty. The
  three EQ band budget numbers that 1.2.0 said stay in openmixer are in too:
  the budget is declared here and `omx-contract validate` refuses data where
  the operator's reserve plus the feedback and ring planters' bands no longer
  fit the EQ's maximum.
- A new kind of item, the set: ordered ids with an optional default and
  labels. C gets an enum with a `_COUNT` and, where there is a default, a
  `_DEFAULT`; TypeScript gets the list of ids; the JSON render carries the
  default and the labels. A travel can now say how a host draws it (`scale`,
  one of `PARAM_SCALES`: linear, log or stepped), a derivation `ceilSum`
  rounds a sum up, and an item outside the kernels can record the release that
  added it (`since`).
- The fbs kernel: 20 values the feedback detector reads, from the guard bands
  and the growth gates to the default thresholds and the notch policy, read
  from the engine where it declares them.
- The hrp kernel: 9 values the ring correction reads, read from the engine
  where it declares them, plus its amount travel with the come-up value 0.5
  omx-dsp uses.
- The rta kernel: 2 values, read from the engine where it declares them: the
  target bin width and the largest FFT.
- The mixmatrix kernel: 1 value, read from the engine where it declares it:
  the input cap of a summing bus.
- The eq kernel: 8 more values. The band types and the pass-filter slopes as
  sets, with the labels a host shows. The operator's band reserve. How many
  bands each strip type starts with and may hold (`channel` 4 of 24, `strip`
  4, `eq8` 8, `eq16` 16, `eq32` 32): a start never exceeds the maximum, and
  the default centres of any count come from one rule for every strip, host
  and consumer, with no override. The rule: four bands start at 100, 400, 2000
  and 8000 Hz; any other count is spread evenly on a log axis across the band
  frequency range and snapped to the ISO 266 R10 preferred frequencies (to R20
  where R10 is too coarse to give each band its own centre, as at 32 bands);
  the first band is a low shelf and the last a high shelf, each switchable to
  a bell, and every band between is a bell. Every band comes up flat at Q 1,
  the value omx-plugins ship for bells and shelves, so no shelf Q is invented.
  The pass filters come up at 80 Hz and 18 kHz. `eqDefaultCentres`,
  `eqDefaultTypes` and `eqDefaultBands` in the TypeScript module and
  `omx_eq_default_centres` and `omx_eq_default_type` in the C header run the
  rule, and a test holds the three equal for every count. The console's
  previous starter bands (a low shelf at 120 Hz, bells at 800 and 3000 Hz, a
  high shelf at 10 kHz, Q 0.7 and 1) change to these; gains come up at 0 dB,
  so nothing sounds different.
- The EQ's three frequency travels, as a host draws them, in
  `EQ_CONTINUOUS_TRAVELS`: the band frequency and the two pass-filter corners
  with no step, on a log scale.
- The deesser kernel: 1 more value, the de-esser's modes, as a set.
- The drive kernel: 2 more values, the curves and the bands, as sets.
- The reverb kernel: 2 more values, the algorithms as a set and the gated
  reverb's gate attack.
- The rotary kernel: 1 more value, the speeds, as a set.
- The tremolo kernel: 1 more value, the modes, as a set coming up as tremolo.
- The gate kernel: 1 more value, the key sources (self or sidechain), as a
  set.
- The chorus kernel: 2 more values, the base delay and the longest delay a
  voice reaches (the base plus the depth maximum, rounded up).
- The flanger kernel: 2 more values, likewise.
- The phaser kernel: 1 more value, the top frequency of the sweep.
- Two measurement rate sets for the oracles: the four every kernel runs at
  (`ORACLE_FLOOR_RATES`) and the nine an RME interface clocks at
  (`RME_RATES`).
- The ISO third-octave centres now have a C spelling
  (`OMX_ISO_THIRD_OCTAVE_CENTRES_HZ_INIT`).
- The leftover parameter-header renderer of the retired plugin data is gone,
  with the frozen delay header it was proved against: omx-plugins renders its
  own parameter headers.
- The kernel wizard cites an item the engine does not declare by an `origin`
  sentence (the omx-dsp header or the decision that first declares it) and takes
  a doc for a value that shares its comment, and the importer resolves
  `@openmixer/omx-contract` from the engine's installed copy.

* Wed Oct 07 2026 Pau Aliagas <linuxnow@gmail.com> - 1.2.1-1
- 1.2.1 repackages 1.2.0 with no data change. The 1.2.0 Debian changelog
  carried the same date as 1.1.0, which lintian refuses, so the Debian
  packages of 1.2.0 were never built.

* Wed Oct 07 2026 Pau Aliagas <linuxnow@gmail.com> - 1.2.0-1
- omx-dsp can build against the C header rendered here: every limit its code
  reads is now in it, with the value omx-dsp uses today. The only ones left
  out are the three EQ band budget numbers (`OPERATOR_EQ_BANDS_RESERVE` and
  the FBS and HRP auto-band defaults), which stay in openmixer.
- The chorus kernel: 4 more values, read from the engine where it declares
  them: rate, depth, voices and mix.
- The drive kernel: 5 more values, read from the engine where it declares
  them: drive, character, band, mix and trim, with the C names omx-dsp already
  reads (`OMX_DRIVE_DRIVE_DB_MIN` and the rest).
- The eq kernel: 6 more values, read from the engine where it declares them:
  the band frequency, gain and Q, the notch Q, and the high- and low-pass
  corners.
- The reverb kernel: 11 more values, read from the engine where it declares
  them: mix, size, damping, width, pre-delay, low and high cut, the reverse
  window, and the gated hold, release and threshold.
- The balance kernel: 1 value, read from the engine where it declares it: the
  pan travel, with the `OMX_PAN_PAN_MIN` and `OMX_PAN_PAN_MAX` names the
  balance law clamps to.
- Continuous forms of the gate's threshold, range, release and ratio and the
  compressor's threshold and release (`GATE_CONTINUOUS_TRAVELS`,
  `COMP_CONTINUOUS_TRAVELS`), for a plugin that offers them without steps, and
  the input trim as a travel (`TRIM_TRAVELS`). `GATE_LIMITS` and `COMP_LIMITS`
  are unchanged.
- An item added to a kernel after its first release records the release that
  added it, and the kernel wizard can add items to a released kernel.

* Wed Oct 07 2026 Pau Aliagas <linuxnow@gmail.com> - 1.1.0-1
- Every kernel cites where the engine declares each of its values
  (`recipes/answers/`), and `make completeness` checks each kernel against the
  kernel recipe: its file, the citations, the renders and the changelog.
  `tools/omx-new-kernel.mjs` adds a kernel by reading its values from the
  engine's own code.
- The delay plugin's parameter selection (`data/plugins/delay.json`,
  `DELAY_PLUGIN`) and the `omxcontract/params/` headers are gone: omx-plugins
  now declares each plugin's parameters by reference to the kernel travels
  here and renders those headers itself. While every consumer of omx-contract
  is a FreeMixer repository, removing an item is a minor release.
- A travels table may name each field's travel by reference, and `x` (a
  multiplier) joins the units.
- The flanger kernel: 4 values, read from the engine where it declares them.
- The deesser kernel: 8 values, read from the engine where it declares them.
- The geq kernel: 4 values, read from the engine where it declares them.
- The phaser kernel: 8 values, read from the engine where it declares them.
- The rotary kernel: 20 values, read from the engine where it declares them.
- The tremolo kernel: 4 values, read from the engine where it declares them.

* Wed Oct 07 2026 Pau Aliagas <linuxnow@gmail.com> - 1.0.0-1
- First release: the shared declarations the FreeMixer DSP library needs
  (value ranges, defaults, kernel constants, sample rates and plugin parameter
  choices), as JSON data with a JSON Schema and as C headers. The headers
  match the ones omx-dsp 0.1.3 shipped, unit for unit.

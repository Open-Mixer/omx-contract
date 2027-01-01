# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
#
# Installs the committed renders (include/omx-contract/, share/omx-contract/omx-contract.json), the hand-written C of
# include/omx-contract/json_write.h (hand-written, the one JSON string writer) beside them, the
# schema, omx-contract.pc, and data/ as the package omx-contract of the contract directory
# (CONTRACTDIR/omx-contract/, docs/contract-dir.md: no schema-major level) with tools/install-contract-dir.sh, which is
# installed beside the schema for the packages that install their own definitions. No node runs here: a release build (RPM, deb) installs what
# `omx-contract render --check` already holds equal to the data (R-056). `make test` is the node suite.
#
# `make install-cli` installs the omx-contract command, which needs node at run time: the CLI's own files under
# CLIDIR with its runtime dependencies unpacked from the npm tarballs in vendor/ (no network, no npm) and their
# development files (dot files, tests, benchmarks, lint and TypeScript configuration) and their markdown left out, the command in
# BINDIR and its man page.

PREFIX ?= /usr/local
INCLUDEDIR ?= $(PREFIX)/include
DATADIR ?= $(PREFIX)/share
PKGCONFIGDIR ?= $(DATADIR)/pkgconfig
CONTRACTDIR ?= $(DATADIR)/omx-contract/contract.d
BINDIR ?= $(PREFIX)/bin
CLIDIR ?= $(PREFIX)/lib/omx-contract
MANDIR ?= $(DATADIR)/man
RPMMACRODIR ?= $(PREFIX)/lib/rpm/macros.d
CC ?= cc
VERSION := $(shell sed -n 's/^  "version": "\(.*\)",$$/\1/p' package.json)

.PHONY: all build-lib build-c install-c check-abi test-c fuzz fuzz-replay check ownership doxygen-check layout public-sources install install-cli install-python install-rpm-macros test

all:
	@test -n "$(VERSION)" || { echo "no version in package.json" >&2; exit 1; }

# the contract ratchet of this repository (tools/contract-ratchet.mjs, the one every OpenMixer repository runs as the
# installed omx-contract-ratchet): its self-test, then every touched TS/JS, C and Python function of the whole tree,
# internal ones too, against the merge base with origin/devel (CONTRACT_BASE to name another); red-first, a touched
# function without its contract fails. It comes after all, which stays the default goal (a package build runs a bare make), and reads lib/, so it builds it first
.PHONY: contract-ratchet
contract-ratchet: build-lib
	node tools/contract-ratchet.mjs --self-test
	node tools/contract-ratchet.mjs .

# the clone detector of this repository (tools/clone-detect.mjs, installed as omx-clone-detect): its self-test, then no
# code changed since the merge base with CLONES_BASE may be a copy of code elsewhere here
CLONES_BASE ?= origin/devel
.PHONY: clones
clones:
	node tools/clone-detect.mjs --self-test
	node tools/clone-detect.mjs --changed $(CLONES_BASE)

# The library modules (#15): src/lib/*.mts, built by tsc into lib/*.mjs with their .d.mts, a build product the CLI,
# the npm package and every checkout caller load from lib/. TSC is the checkout's (npm ci), else the system's
# (typescript >= 4.8.4, < 7). A package build has no network: when node_modules/ holds no @types/node, the build-only
# types (vendor/build/: @types/node, undici-types) and the runtime tarballs whose types the modules import (vendor/:
# ajv) are unpacked into node_modules/ by their package name first.
TSC ?= $(firstword $(wildcard node_modules/.bin/tsc) tsc)
build-lib: lib/codes.mjs

# A real file target (tsc emits every module of the library in one run, and lib/codes.mjs is one of them): a lib/ no older
# than its sources is a no-op, so an install run beside a parallel test suite never rewrites the modules the suite loads.
lib/codes.mjs: $(wildcard src/lib/*.mts) tsconfig.lib.json
	@if [ ! -d node_modules/@types/node ]; then \
	  for t in vendor/build/*.tgz vendor/*.tgz; do \
	    n=$$(tar -xzOf $$t --wildcards --no-wildcards-match-slash '*/package.json' | sed -n 's/^ *"name": *"\([^"]*\)",*$$/\1/p' | head -1); \
	    test -n "$$n" || { echo "build-lib: $$t names no package" >&2; exit 1; }; \
	    install -d node_modules/$$n && tar -xzf $$t --no-same-owner --strip-components=1 -C node_modules/$$n || exit 1; \
	  done; \
	fi
	$(TSC) -p tsconfig.lib.json

# The headers compile on their own, warnings as errors: the committed renders and the verbs fixture's (test/golden/verbs/).
check: all
	printf '#include <omx-contract/numbers.h>\n#include <omx-contract/vocabulary.h>\n#include <omx-contract/json_write.h>\nint main(void) { return OMX_PARAM_SCALES_LINEAR < OMX_PARAM_SCALES_COUNT && omx_json_string(0, 0, "a") == 3 ? 0 : 1; }\n' > check-headers.c
	$(CC) -std=c11 -Wall -Wextra -Werror -Wno-unused-function -Iinclude -Isrc check-headers.c -o check-headers
	./check-headers
	printf '#include "omx-contract/host_verbs.h"\n#include "c/verbs-fixture/host.h"\n#include "c/verbs-fixture/vocabulary.h"\nint main(void) { return omx_host_verb_level(OMX_VERB_CHAIN, OMX_HOST_VERB_HOST_PLUGIN_HOSTD) == OMX_HOST_VERB_REQUIRED && verbs_fixture_host_verb_find(OMX_VERB_PARAM_INFO) != NULL ? 0 : 1; }\n' > check-headers.c
	$(CC) -std=c11 -Wall -Wextra -Werror -Wno-unused-function -Itest/golden/verbs check-headers.c -o check-headers
	./check-headers
	rm -f check-headers check-headers.c

# The Python readers as the package omx_contract (omx-contract#28): catalog, scale and clap are the files share/omx-contract/
# holds, and the shapes' TypedDicts (docs/shapes.md) as omx_contract.shapes.<name>; all of them the files share/omx-contract/
# holds (one source), installed under PYTHONDIR, where this python3 keeps pure modules under PREFIX; a package build names
# its own (the spec's python3_sitelib, Debian's dist-packages)
PYTHONDIR = $(shell python3 -c 'import sysconfig; print(sysconfig.get_path("purelib", vars={"base": "$(PREFIX)"}))')

install-python:
	install -d $(DESTDIR)$(PYTHONDIR)/omx_contract
	install -m 0644 python/omx_contract/__init__.py $(DESTDIR)$(PYTHONDIR)/omx_contract/__init__.py
	install -m 0644 python/omx_contract/level.py $(DESTDIR)$(PYTHONDIR)/omx_contract/level.py
	install -m 0644 share/omx-contract/omx_contract_catalog.py $(DESTDIR)$(PYTHONDIR)/omx_contract/catalog.py
	install -m 0644 share/omx-contract/omx_contract_scale.py $(DESTDIR)$(PYTHONDIR)/omx_contract/scale.py
	install -d $(DESTDIR)$(PYTHONDIR)/omx_contract/shapes
	install -m 0644 python/omx_contract/shapes/__init__.py $(DESTDIR)$(PYTHONDIR)/omx_contract/shapes/__init__.py
	for f in share/omx-contract/omx_contract_*_shape.py; do n=$$(basename "$$f" _shape.py | sed 's/^omx_contract_//'); install -m 0644 "$$f" $(DESTDIR)$(PYTHONDIR)/omx_contract/shapes/$$n.py || exit 1; done

install: all
	install -d $(DESTDIR)$(INCLUDEDIR)/omx-contract $(DESTDIR)$(DATADIR)/omx-contract $(DESTDIR)$(PKGCONFIGDIR)
	install -m 0644 $(filter-out $(DOMAIN_HEADERS),$(wildcard include/omx-contract/*.h)) $(DESTDIR)$(INCLUDEDIR)/omx-contract/
	install -m 0644 share/omx-contract/omx-contract.json share/omx-contract/omx-vocabulary.schema.json share/omx-contract/omx_contract_catalog.py share/omx-contract/omx_contract_scale.py share/omx-contract/languages.json share/omx-contract/clap-kind-vectors.json schema/omx-contract.schema.json schema/domain.schema.json data/scale-vectors.json $(DESTDIR)$(DATADIR)/omx-contract/
	install -m 0755 tools/install-contract-dir.sh $(DESTDIR)$(DATADIR)/omx-contract/
	# the kernel recipe a consumer's contract tools read (omx-contract#227): <datadir>/omx-contract/recipes/, the .pc's recipesdir
	install -d $(DESTDIR)$(DATADIR)/omx-contract/recipes
	install -m 0644 recipes/*.json $(DESTDIR)$(DATADIR)/omx-contract/recipes/
	install -d $(DESTDIR)$(DATADIR)/omx-contract/shapes
	install -m 0644 shapes/*.schema.json $(DESTDIR)$(DATADIR)/omx-contract/shapes/
	install -d $(DESTDIR)$(DATADIR)/omx-contract/catalogs
	install -m 0644 catalogs/*.json $(DESTDIR)$(DATADIR)/omx-contract/catalogs/
	# data/ declares no item since its last two files moved to their owners (W12): omx-contract is a
	# package of domains only, its manifest naming them
	sh tools/install-contract-dir.sh --owner omx-contract $(VERSION) $(DESTDIR)$(CONTRACTDIR) contract param law term meter tempo rme graph oracle engine console
	sh tools/install-contract-dir.sh --domain contract.d/contract $(DESTDIR)$(CONTRACTDIR) omx-contract
	sh tools/install-contract-dir.sh --domain contract.d/param $(DESTDIR)$(CONTRACTDIR) omx-contract
	sh tools/install-contract-dir.sh --domain contract.d/law $(DESTDIR)$(CONTRACTDIR) omx-contract
	sh tools/install-contract-dir.sh --domain contract.d/term $(DESTDIR)$(CONTRACTDIR) omx-contract
	sh tools/install-contract-dir.sh --domain contract.d/meter $(DESTDIR)$(CONTRACTDIR) omx-contract
	sh tools/install-contract-dir.sh --domain contract.d/tempo $(DESTDIR)$(CONTRACTDIR) omx-contract
	sh tools/install-contract-dir.sh --domain contract.d/rme $(DESTDIR)$(CONTRACTDIR) omx-contract
	sh tools/install-contract-dir.sh --domain contract.d/graph $(DESTDIR)$(CONTRACTDIR) omx-contract
	sh tools/install-contract-dir.sh --domain contract.d/oracle $(DESTDIR)$(CONTRACTDIR) omx-contract
	sh tools/install-contract-dir.sh --domain contract.d/engine $(DESTDIR)$(CONTRACTDIR) omx-contract
	sh tools/install-contract-dir.sh --domain contract.d/console $(DESTDIR)$(CONTRACTDIR) omx-contract
	sed -e 's|@PREFIX@|$(PREFIX)|' -e 's|@INCLUDEDIR@|$(INCLUDEDIR)|' -e 's|@DATADIR@|$(DATADIR)|' -e 's|@VERSION@|$(VERSION)|' \
	  -e 's|@CONTRACTDIR@|$(CONTRACTDIR)|' -e 's|@CLIDIR@|$(CLIDIR)|' \
	  omx-contract.pc.in > $(DESTDIR)$(PKGCONFIGDIR)/omx-contract.pc
	chmod 0644 $(DESTDIR)$(PKGCONFIGDIR)/omx-contract.pc

# The RPM macro of the contract directory (packaging/macros.omx-contract.in): an owner's spec says
# %{omx_contract_dir}/<owner>/ for its package and %{omx_contract_dir}/<domain>/ for a domain: one directory, no major.
# The RPM build installs them into the devel package.
install-rpm-macros: all
	install -d $(DESTDIR)$(RPMMACRODIR)
	install -m 0644 packaging/macros.omx-contract.in $(DESTDIR)$(RPMMACRODIR)/macros.omx-contract

install-cli: all build-lib
	install -d $(DESTDIR)$(CLIDIR)/bin $(DESTDIR)$(CLIDIR)/lib $(DESTDIR)$(CLIDIR)/render/c $(DESTDIR)$(CLIDIR)/schema $(DESTDIR)$(CLIDIR)/tools \
	  $(DESTDIR)$(CLIDIR)/data $(DESTDIR)$(CLIDIR)/contract.d/contract $(DESTDIR)$(CLIDIR)/contract.d/param $(DESTDIR)$(CLIDIR)/contract.d/law $(DESTDIR)$(CLIDIR)/contract.d/term $(DESTDIR)$(CLIDIR)/contract.d/meter $(DESTDIR)$(CLIDIR)/contract.d/tempo $(DESTDIR)$(CLIDIR)/contract.d/rme $(DESTDIR)$(CLIDIR)/contract.d/graph $(DESTDIR)$(CLIDIR)/contract.d/oracle $(DESTDIR)$(CLIDIR)/contract.d/engine $(DESTDIR)$(CLIDIR)/contract.d/console $(DESTDIR)$(BINDIR) $(DESTDIR)$(MANDIR)/man1
	install -m 0755 bin/omx-contract.mjs $(DESTDIR)$(CLIDIR)/bin/
	install -m 0644 lib/*.mjs lib/*.d.mts $(DESTDIR)$(CLIDIR)/lib/
	install -m 0644 render/*.mjs $(DESTDIR)$(CLIDIR)/render/
	install -m 0644 render/c/*.mjs render/c/*.d.mts $(DESTDIR)$(CLIDIR)/render/c/
	# every module and declaration package.json exports ("types", "import"), for a TypeScript consumer whose node_modules
	# links <clidir> (TS7016): lib/*.d.mts beside lib/*.mjs, render/c/*.d.mts, and dist/ts/, which is the committed
	# test/golden/ts/ that `render --target ts --check` holds equal to the data (the npm tarball's prepack renders the same)
	install -d $(DESTDIR)$(CLIDIR)/dist/ts/shapes
	install -m 0644 test/golden/ts/omx-contract.d.ts test/golden/ts/omx-contract.js $(DESTDIR)$(CLIDIR)/dist/ts/
	install -m 0644 test/golden/ts/shapes/*.d.ts $(DESTDIR)$(CLIDIR)/dist/ts/shapes/
	# the recipe reader a consumer's completeness proof imports (omx-contract#227); run from here it reads <recipesdir>
	install -m 0755 tools/kernel-recipe.mjs $(DESTDIR)$(CLIDIR)/tools/
	# the one contract ratchet every OpenMixer repository's check runs (omx-contract-ratchet; docs/contract-ratchet.md)
	install -m 0755 tools/contract-ratchet.mjs $(DESTDIR)$(CLIDIR)/tools/
	# the one clone detector (omx-clone-detect; docs/clone-detect.md)
	install -m 0755 tools/clone-detect.mjs $(DESTDIR)$(CLIDIR)/tools/
	install -d $(DESTDIR)$(CLIDIR)/tools/clone-detect
	install -m 0644 tools/clone-detect/*.mjs $(DESTDIR)$(CLIDIR)/tools/clone-detect/
	install -m 0644 schema/omx-contract.schema.json schema/domain.schema.json $(DESTDIR)$(CLIDIR)/schema/
	# the naming standard's table (docs/naming.md), read by check-names beside the command
	install -D -m 0644 naming/modules.json $(DESTDIR)$(CLIDIR)/naming/modules.json
	install -D -m 0644 grammar/contract.abnf $(DESTDIR)$(CLIDIR)/grammar/contract.abnf
	cd data && find . -name '*.json' | LC_ALL=C sort | while read -r f; do install -D -m 0644 "$$f" "$(DESTDIR)$(CLIDIR)/data/$$f" || exit 1; done
	install -m 0644 contract.d/contract/contract.json $(DESTDIR)$(CLIDIR)/contract.d/contract/
	install -m 0644 contract.d/param/param.json $(DESTDIR)$(CLIDIR)/contract.d/param/
	install -m 0644 contract.d/law/law.json $(DESTDIR)$(CLIDIR)/contract.d/law/
	install -m 0644 contract.d/term/term.json $(DESTDIR)$(CLIDIR)/contract.d/term/
	install -m 0644 contract.d/meter/meter.json $(DESTDIR)$(CLIDIR)/contract.d/meter/
	install -m 0644 contract.d/tempo/tempo.json $(DESTDIR)$(CLIDIR)/contract.d/tempo/
	install -m 0644 contract.d/rme/rme.json $(DESTDIR)$(CLIDIR)/contract.d/rme/
	install -m 0644 contract.d/graph/graph.json $(DESTDIR)$(CLIDIR)/contract.d/graph/
	install -m 0644 contract.d/oracle/oracle.json $(DESTDIR)$(CLIDIR)/contract.d/oracle/
	install -m 0644 contract.d/engine/engine.json $(DESTDIR)$(CLIDIR)/contract.d/engine/
	install -m 0644 contract.d/console/console.json $(DESTDIR)$(CLIDIR)/contract.d/console/
	install -m 0644 package.json $(DESTDIR)$(CLIDIR)/
	# the example descriptors package.json exports (./examples/descriptors/*): a consumer's tests resolve them here
	install -d $(DESTDIR)$(CLIDIR)/examples/descriptors
	install -m 0644 examples/descriptors/*.json $(DESTDIR)$(CLIDIR)/examples/descriptors/
	for t in vendor/*.tgz; do \
	  m=$$(basename $$t .tgz | sed 's/-[0-9][^-]*$$//'); \
	  install -d $(DESTDIR)$(CLIDIR)/node_modules/$$m && tar -xzf $$t --no-same-owner --strip-components=1 -C $(DESTDIR)$(CLIDIR)/node_modules/$$m || exit 1; \
	  find $(DESTDIR)$(CLIDIR)/node_modules/$$m -mindepth 1 -maxdepth 1 \( -name '.*' -o -name test -o -name spec -o -name benchmark \
	    -o -name 'eslint.config.*' -o -name 'tsconfig*.json' \) -exec rm -rf {} + || exit 1; \
	  find $(DESTDIR)$(CLIDIR)/node_modules/$$m -type f -iname '*.md' -delete || exit 1; \
	done
	printf '#!/bin/sh\nexec node %s/bin/omx-contract.mjs "$$@"\n' '$(CLIDIR)' > $(DESTDIR)$(BINDIR)/omx-contract
	chmod 0755 $(DESTDIR)$(BINDIR)/omx-contract
	printf '#!/bin/sh\nexec node %s/tools/contract-ratchet.mjs "$$@"\n' '$(CLIDIR)' > $(DESTDIR)$(BINDIR)/omx-contract-ratchet
	chmod 0755 $(DESTDIR)$(BINDIR)/omx-contract-ratchet
	printf '#!/bin/sh\nexec node %s/tools/clone-detect.mjs "$$@"\n' '$(CLIDIR)' > $(DESTDIR)$(BINDIR)/omx-clone-detect
	chmod 0755 $(DESTDIR)$(BINDIR)/omx-clone-detect
	install -m 0644 man/omx-contract.1 $(DESTDIR)$(MANDIR)/man1/
	install -m 0644 man/omx-contract-ratchet.1 $(DESTDIR)$(MANDIR)/man1/
	install -m 0644 man/omx-clone-detect.1 $(DESTDIR)$(MANDIR)/man1/

test:
	npm test

# The C domain loader (docs/runtime-data.md "The C loader"): libomx-contract-domain, its header include/omx-contract/domain.h,
# and the command omx-domain, on the distribution's jansson. A start-up library, never linked into an audio thread.
# The library's exports are exactly abi/libomx-contract-domain.abi (abi/libomx-contract-domain.map is the linker's view of it); `make
# check-abi` compares them. `make test-c` builds it against the fixtures of test/fixtures/domain/ (as the installed
# directory) with the sanitizers, and runs test/c/. Needs a C compiler, jansson-devel and pkg-config.
LIBDIR ?= $(PREFIX)/lib
DOMAIN_SO = libomx-contract-domain.so.0
JANSSON_CFLAGS ?= $(shell pkg-config --cflags jansson)
JANSSON_LIBS ?= $(shell pkg-config --libs jansson)
# the format major the loader reads (docs/contract-dir.md, x-omx-contract): the schema's, compiled in as the directory is
CONTRACT_FORMAT_MAJOR := $(shell sed -n 's/^  "x-omx-schema-version": "\([0-9]*\)\..*",$$/\1/p' schema/omx-contract.schema.json)
DOMAIN_CFLAGS = -std=c11 -Wall -Wextra -Werror -Wpedantic -Iinclude $(JANSSON_CFLAGS)
CBUILD ?= build/c

$(CBUILD)/$(DOMAIN_SO): src/c/omx_domain.c include/omx-contract/domain.h abi/libomx-contract-domain.map
	@mkdir -p $(CBUILD)
	$(CC) $(DOMAIN_CFLAGS) $(CFLAGS) -O2 -fPIC -shared -Wl,-soname,$(DOMAIN_SO) -Wl,--version-script=abi/libomx-contract-domain.map $(LDFLAGS) \
	  -DOMX_CONTRACTDIR='"$(CONTRACTDIR)"' -DOMX_CONTRACT_FORMAT_MAJOR=$(CONTRACT_FORMAT_MAJOR) src/c/omx_domain.c -o $@ $(JANSSON_LIBS)

# CLI_RPATH is the test's way to find the library beside the command; an installed command is found by ldconfig.
CLI_RPATH ?=
$(CBUILD)/omx-domain: src/c/omx_domain_cli.c $(CBUILD)/$(DOMAIN_SO)
	$(CC) $(DOMAIN_CFLAGS) $(CFLAGS) -O2 src/c/omx_domain_cli.c -o $@ $(LDFLAGS) $(CLI_RPATH) $(CBUILD)/$(DOMAIN_SO)

build-c: $(CBUILD)/omx-domain

# The library, its symlink, its headers, its ABI list, omx-contract-domain.pc and the omx-domain command: the package of the C
# loader (an arch-dependent package, its -devel beside it), apart from `install`, which installs what needs no compiler.
# CONTRACTDIR is compiled into the library: the installed directory omx_domain_open reads. CFLAGS and LDFLAGS are the
# package build's own.
DOMAIN_HEADERS = include/omx-contract/domain.h include/omx-contract/codes.h
CPKGCONFIGDIR ?= $(LIBDIR)/pkgconfig
install-c: build-c
	install -d $(DESTDIR)$(LIBDIR) $(DESTDIR)$(BINDIR) $(DESTDIR)$(INCLUDEDIR)/omx-contract $(DESTDIR)$(CPKGCONFIGDIR) $(DESTDIR)$(DATADIR)/omx-contract/abi $(DESTDIR)$(MANDIR)/man1
	install -m 0755 $(CBUILD)/$(DOMAIN_SO) $(DESTDIR)$(LIBDIR)/
	ln -sf $(DOMAIN_SO) $(DESTDIR)$(LIBDIR)/libomx-contract-domain.so
	install -m 0755 $(CBUILD)/omx-domain $(DESTDIR)$(BINDIR)/
	install -m 0644 man/omx-domain.1 $(DESTDIR)$(MANDIR)/man1/
	install -m 0644 $(DOMAIN_HEADERS) $(DESTDIR)$(INCLUDEDIR)/omx-contract/
	install -m 0644 abi/libomx-contract-domain.abi $(DESTDIR)$(DATADIR)/omx-contract/abi/
	sed -e 's|@PREFIX@|$(PREFIX)|' -e 's|@LIBDIR@|$(LIBDIR)|' -e 's|@INCLUDEDIR@|$(INCLUDEDIR)|' -e 's|@DATADIR@|$(DATADIR)|' \
	  -e 's|@CONTRACTDIR@|$(CONTRACTDIR)|' -e 's|@VERSION@|$(VERSION)|' omx-contract-domain.pc.in > $(DESTDIR)$(CPKGCONFIGDIR)/omx-contract-domain.pc
	chmod 0644 $(DESTDIR)$(CPKGCONFIGDIR)/omx-contract-domain.pc

# Every exported symbol, a function (T, W) or a global variable (D, B, R, V): a data export is ABI as much as a function.
check-abi: $(CBUILD)/$(DOMAIN_SO)
	nm -D --defined-only $(CBUILD)/$(DOMAIN_SO) | awk '$$2 ~ /^[TWDBRV]$$/ { sub(/@@.*/, "", $$3); print $$3 }' | LC_ALL=C sort | diff -u abi/libomx-contract-domain.abi -

TESTC = build/test-c
# -fno-sanitize-recover=all: a UBSan finding stops the program (and so fails the suite) instead of printing and going on.
SANFLAGS = -g -fsanitize=address,undefined -fno-sanitize-recover=all -fno-omit-frame-pointer
test-c:
	rm -rf $(TESTC) && mkdir -p $(TESTC)
	$(MAKE) CBUILD=$(TESTC) CONTRACTDIR=$(CURDIR)/test/fixtures/domain CFLAGS='$(SANFLAGS)' check-abi
	sh test/c/abi_selftest.sh
	$(MAKE) CBUILD=$(TESTC) CONTRACTDIR=$(CURDIR)/test/fixtures/domain CFLAGS='$(SANFLAGS)' CLI_RPATH=-Wl,-rpath,$(CURDIR)/$(TESTC) build-c
	$(CC) $(DOMAIN_CFLAGS) $(SANFLAGS) -DFIXTURES='"$(CURDIR)/test/fixtures/domain"' \
	  -DCODES_JSON='"$(CURDIR)/contract.d/contract/contract.json"' -DCODES_GOLDEN='"$(CURDIR)/test/golden/contract-codes.tsv"' test/c/domain_test.c -o $(TESTC)/domain_test -L$(TESTC) -Wl,-rpath,$(CURDIR)/$(TESTC) \
	  $(TESTC)/$(DOMAIN_SO) $(JANSSON_LIBS) -ldl
	$(TESTC)/domain_test
	$(CC) $(DOMAIN_CFLAGS) $(SANFLAGS) -DCONFORMANCE='"$(CURDIR)/test/fixtures/conformance"' test/c/conformance_test.c -o $(TESTC)/conformance_test -L$(TESTC) \
	  -Wl,-rpath,$(CURDIR)/$(TESTC) $(TESTC)/$(DOMAIN_SO) $(JANSSON_LIBS)
	$(TESTC)/conformance_test
	sh test/c/cli_test.sh $(TESTC)/omx-domain $(CURDIR)/test/fixtures/domain
	sh test/c/install_domain_test.sh $(TESTC)/omx-domain $(CURDIR)/test/fixtures/domain $(CURDIR)/tools/install-contract-dir.sh
	$(MAKE) TESTC=$(TESTC) fuzz-replay

# The fuzz target of the loader (test/c/fuzz/): `fuzz-replay` replays every file of test/c/fuzz/corpus/ under the
# sanitizers with any C compiler (it is part of `test-c`, so CI runs it); `fuzz` is the libFuzzer run, needs clang
# (FUZZ_SECONDS bounds it, 30 by default). A crash input found is committed to the corpus with the fix.
FUZZ_SECONDS ?= 30
FUZZ_SRC = test/c/fuzz/fuzz_domain.c
FUZZ_DEFS = -DDEMO_DOC='"$(CURDIR)/test/fixtures/domain/demo/demo.json"'
fuzz-replay: $(TESTC)/$(DOMAIN_SO)
	$(CC) $(DOMAIN_CFLAGS) $(SANFLAGS) -DFUZZ_REPLAY $(FUZZ_DEFS) $(FUZZ_SRC) -o $(TESTC)/fuzz_domain_replay -L$(TESTC) \
	  -Wl,-rpath,$(CURDIR)/$(TESTC) $(TESTC)/$(DOMAIN_SO) $(JANSSON_LIBS)
	$(TESTC)/fuzz_domain_replay test/c/fuzz/corpus/*

fuzz:
	@command -v clang >/dev/null || { echo "make fuzz needs clang (libFuzzer); make fuzz-replay runs the corpus with any compiler" >&2; exit 2; }
	rm -rf build/fuzz && mkdir -p build/fuzz/work
	clang -std=c11 -g -O1 -fno-omit-frame-pointer -fsanitize=fuzzer,address,undefined -fno-sanitize-recover=all -Iinclude $(JANSSON_CFLAGS) \
	  -DOMX_CONTRACTDIR='"/nonexistent"' -DOMX_CONTRACT_FORMAT_MAJOR=$(CONTRACT_FORMAT_MAJOR) $(FUZZ_DEFS) $(FUZZ_SRC) src/c/omx_domain.c -o build/fuzz/fuzz_domain $(JANSSON_LIBS)
	cp test/c/fuzz/corpus/* build/fuzz/work/
	build/fuzz/fuzz_domain -dict=test/c/fuzz/domain.dict -max_total_time=$(FUZZ_SECONDS) -artifact_prefix=build/fuzz/ build/fuzz/work

# Every public declaration of the installed headers documented (docs/render.md "Documentation", omx-contract#64):
# doxygen's undocumented-member warnings held to docs/doxygen-baseline.txt, red on a new one and on a stale line. With
# The baseline is also held to DOXYGEN_BASE's (origin/main unless named): it only shrinks. An empty DOXYGEN_BASE is a
# refusal (no shrink check is never silent); a ref that is a commit here with no baseline yet (the commit that
# introduced the gate) holds it to nothing and says so; a ref git cannot read (not fetched, no checkout) is a refusal.
# make exits 2 on any failure, as it does for every recipe; the script's own exit tells a finding (1) from a gate that
# could not run (2).
DOXYGEN_BASE ?= origin/main
# The published reference: Open-Mixer/.github's docs-publish.yml runs this with DOCS_OUT, an empty absolute directory,
# then renders the Markdown and the man pages and, at a release tag, publishes the tree under
# https://www.openmixer.org/reference/omx-contract/<version>/. The base-free half of the documentation gate runs first
# (tools/doxygen-gate.sh: every declaration of the installed headers documented or in docs/doxygen-baseline.txt; the
# shrink against a base is doxygen-check's, in ci.yml), then only what the tree generates or keeps: the C API reference
# (api/), the contract's pages of docs/ (the gate's baseline left out), the man pages, README, BUILDING and LICENSE.
.PHONY: docs-site
docs-site: build-lib
	@case "$(DOCS_OUT)" in /*) ;; *) echo "docs-site: FAIL - DOCS_OUT '$(DOCS_OUT)' is not an absolute directory: name the directory the reference is written to" >&2; exit 1;; esac
	sh tools/doxygen-gate.sh
	rm -rf build/doxygen && mkdir -p build/doxygen
	doxygen Doxyfile >/dev/null
	@test -f build/doxygen/html/index.html || { echo "docs-site: FAIL - doxygen wrote no build/doxygen/html/index.html" >&2; exit 1; }
	mkdir -p $(DOCS_OUT)/api $(DOCS_OUT)/docs $(DOCS_OUT)/man
	cp -a build/doxygen/html/. $(DOCS_OUT)/api/
	cp README.md BUILDING.md LICENSE $(DOCS_OUT)/
	cp docs/*.md $(DOCS_OUT)/docs/
	cp man/*.1 $(DOCS_OUT)/man/
	node bin/omx-contract.mjs render --target md --out $(DOCS_OUT)/domains

doxygen-check:
	@if [ -z "$(DOXYGEN_BASE)" ]; then echo "doxygen-check: set DOXYGEN_BASE to the ref the baseline is held to (origin/main)" >&2; exit 2; \
	elif git cat-file -e "$(DOXYGEN_BASE):docs/doxygen-baseline.txt" 2>/dev/null; then \
	  git show "$(DOXYGEN_BASE):docs/doxygen-baseline.txt" > doxygen-baseline.base && sh tools/doxygen-gate.sh --base-baseline doxygen-baseline.base; s=$$?; rm -f doxygen-baseline.base; exit $$s; \
	elif git rev-parse --verify -q "$(DOXYGEN_BASE)^{commit}" >/dev/null 2>&1; then \
	  echo "doxygen-check: $(DOXYGEN_BASE) carries no docs/doxygen-baseline.txt; the shrink check starts at the next change"; sh tools/doxygen-gate.sh; \
	else echo "doxygen-check: $(DOXYGEN_BASE) is no commit git can read here; fetch it, the shrink check needs it" >&2; exit 2; fi

# Every word of data/ in the file its rule places it (docs/data-layout.md).
layout:
	node tools/data-layout.mjs

# Every item and word of data/ and the schemas owned here or moving out, what moves out only shrinking against
# OWNERSHIP_BASE (docs/contract-dir.md "What omx-contract owns"). The base is fetched first: a fetch that fails or a ref
# git cannot read is a refusal by name (exit 2), never a pass.
OWNERSHIP_REMOTE ?= origin
OWNERSHIP_BRANCH ?= main
OWNERSHIP_BASE ?= $(OWNERSHIP_REMOTE)/$(OWNERSHIP_BRANCH)
ownership:
	@git fetch --no-tags $(OWNERSHIP_REMOTE) $(OWNERSHIP_BRANCH) >/dev/null 2>&1 || { echo "ownership: fetching the base from $(OWNERSHIP_REMOTE) $(OWNERSHIP_BRANCH) failed; the shrink check needs it" >&2; exit 2; }
	node tools/check-ownership.mjs --base $(OWNERSHIP_BASE)

# No tracked file points into a private repository, branch, issue or path, with no exemption.
public-sources: private-refs

# Open-Mixer/.github's private-refs check, from a checkout of it (OPENMIXER_DOTGITHUB); CI
# runs it through the public-sources-check workflow.
OPENMIXER_DOTGITHUB ?=
.PHONY: private-refs
private-refs:
	@test -n "$(OPENMIXER_DOTGITHUB)" || { echo 'private-refs: set OPENMIXER_DOTGITHUB to a checkout of Open-Mixer/.github' >&2; exit 1; }
	$(OPENMIXER_DOTGITHUB)/.github/actions/private-refs-check/check.sh .

/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com> */
/**
 * @file omx_check.h
 * @brief The checked PRE and POST conditions of every OpenMixer C repository: one header, never a per-repository copy.
 *
 * The house rule (ruled 2026-07-30, restated 2026-12-01 and 2026-12-05): a function a change touches states its PRE
 * and POST in its doc comment and, where the condition can be checked outside the real-time path, checks it.
 * `omx-contract-ratchet c` holds a touched exported function to that.
 *
 * - OMXC_PRE(cond), OMXC_POST(cond): checked in EVERY build. A false condition prints
 *   `contract: PRE failed: <cond> (<file>:<line> <function>)` on stderr and aborts. For code outside the audio thread.
 * - OMXC_RT_PRE(cond), OMXC_RT_POST(cond): for the real-time path. Checked only in a debug build (NDEBUG undefined, the
 *   switch assert() uses); a release build compiles them to nothing and never evaluates `cond`, so the audio thread
 *   does no extra work.
 * - OMXC_CONTRACT_FAIL(kind, text, file, line, func): define it before including this header to replace the abort (a
 *   test that observes a violation). It is called with kind "PRE" or "POST" and the condition's text.
 *
 * A repository that already has a contract macro (omx-dsp's OMX_PRE, compiled by OMX_CONTRACTS) keeps it: the ratchet
 * accepts any assertion whose name carries a PRE, POST, ASSERT, REQUIRE or INVARIANT word.
 */
#ifndef OMXCONTRACT_OMX_CHECK_H
#define OMXCONTRACT_OMX_CHECK_H

#include <stdio.h>
#include <stdlib.h>

#ifndef OMXC_CONTRACT_FAIL
/**
 * @brief Report a broken condition and abort (the default OMXC_CONTRACT_FAIL).
 *
 * PRE: `kind`, `text`, `file` and `func` are NUL-terminated strings (the macros pass literals).
 * POST: does not return: one line on stderr, then abort().
 */
static inline void omxc_contract_fail(const char *kind, const char *text, const char *file, int line, const char *func)
{
    fprintf(stderr, "contract: %s failed: %s (%s:%d %s)\n", kind, text, file, line, func);
    abort();
}
#define OMXC_CONTRACT_FAIL(kind, text, file, line, func) omxc_contract_fail((kind), (text), (file), (line), (func))
#endif

/** @brief A precondition, checked in every build (never on the audio thread: use OMXC_RT_PRE there). */
#define OMXC_PRE(cond) \
    ((cond) ? (void)0 : OMXC_CONTRACT_FAIL("PRE", #cond, __FILE__, __LINE__, __func__))
/** @brief A postcondition, checked in every build (never on the audio thread: use OMXC_RT_POST there). */
#define OMXC_POST(cond) \
    ((cond) ? (void)0 : OMXC_CONTRACT_FAIL("POST", #cond, __FILE__, __LINE__, __func__))

#ifdef NDEBUG
/** @brief A real-time precondition: nothing at all in a release (NDEBUG) build; `cond` is not evaluated. */
#define OMXC_RT_PRE(cond) ((void)0)
/** @brief A real-time postcondition: nothing at all in a release (NDEBUG) build; `cond` is not evaluated. */
#define OMXC_RT_POST(cond) ((void)0)
#else
#define OMXC_RT_PRE(cond) OMXC_PRE(cond)
#define OMXC_RT_POST(cond) OMXC_POST(cond)
#endif

#endif /* OMXCONTRACT_OMX_CHECK_H */

/* SPDX-License-Identifier: GPL-3.0-or-later */
/*
 * This file is part of omx-contract.
 *
 * omx-contract is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * omx-contract is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with omx-contract.  If not, see <http://www.gnu.org/licenses/>.
 *
 * Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
 */

#ifndef OMX_CONTRACT_DOMAIN_H
#define OMX_CONTRACT_DOMAIN_H

/** @file
 * @brief The C loader of a contract domain: data is read at run time by functions (docs/runtime-data.md).
 *
 * A domain is the installed document `<contractdir>/<domain>/<last segment of domain>.json` and its `catalogs/<lang>.json`
 * (docs/contract-dir.md, "Domains"). omx_domain_open() reads and checks one, copies everything the lookups return into
 * storage of the handle's own, and releases the JSON library's document before it returns; the lookups then read
 * that storage and nothing else. The JSON is read with the distribution's jansson, the one parser; this header
 * includes none of it.
 *
 * START-UP ONLY. Opening allocates and parses; a lookup searches by string. Nothing here is called from an audio
 * thread, and a value an audio thread needs is copied into a plain struct of the program's before that thread starts.
 *
 * A word item is a `components.schemas` entry of `oneOf` words (`const`, `title`, `description`, `x-code`,
 * `x-text`); a range item is one whose `properties` are named parameters (`minimum`, `maximum`, `default`,
 * `x-unit`, `x-scale`); a scalar item (3.21.0) is one whose `x-kind` is `scalar`, a value (`x-value`, a number or true
 * or false) in a unit (`x-unit`). A word whose `x-text` names `{placeholders}` lists them as `x-args`, each once; a
 * document whose `x-args` disagree is refused. A translation is the catalog entry keyed `<ITEM>.<word>`.
 *
 * Every function returns 0, or the value of a code of CONTRACT_CODES (`OMX_CONTRACT_CODE_*`, omx-contract/codes.h) that
 * a program compares; omx_domain_code() gives the string of a value, for a message. A refused call returns no default value: its outputs are left as
 * they were.
 */

#include <omx-contract/codes.h>

#ifdef __cplusplus
extern "C" {
#endif

/** An opened, validated domain. Opaque; owns every string a lookup returns until omx_domain_close(). */
typedef struct omx_domain omx_domain;

/** A refused open: the code, and a message that names the domain, the place looked and the reason. */
typedef struct {
  const char *code;      /**< a code of CONTRACT_CODES, e.g. `contract.dir.absent`; a static string */
  char message[256];     /**< what was found, in English, for the program's own stderr */
} omx_domain_error;

/** The longest domain name omx_domain_open() accepts, in bytes (`dsp/kernels` is 11): a longer one is refused with
 *  OMX_CONTRACT_CODE_MANIFEST_INVALID. Chosen so `https://openmixer.org/contract/<name>` fits the loader's 512-byte
 *  `$id` buffer with room to spare; docs/runtime-data.md, "The C loader". */
#define OMX_DOMAIN_NAME_MAX 255

/** A word of a word item. The strings belong to the handle (see omx_domain_open()). */
typedef struct {
  const char *word;         /**< the word as written (`const`), any string */
  const char *title;        /**< its key, the name of the word's macro */
  const char *description;  /**< its one-line description; NULL when the word has none */
  int code;                 /**< its code (`x-code`) */
} omx_domain_word_info;

/** What a word takes as its parameter, its `x-param` (W4, since 0.30.0). */
typedef enum {
  OMX_DOMAIN_PARAM_NONE = 0,     /**< the word takes no parameter */
  OMX_DOMAIN_PARAM_INTEGER = 1,  /**< `{ "type": "integer" }`: a whole number */
  OMX_DOMAIN_PARAM_WORDS = 2     /**< `{ "$ref": ... }`: a word of the words item `item` names */
} omx_domain_param_kind;

/** A word's parameter. The string belongs to the handle. */
typedef struct {
  int kind;                 /**< an omx_domain_param_kind */
  const char *item;         /**< the words item a WORDS parameter is a word of (the $ref's item); NULL otherwise */
} omx_domain_param_info;

/** The range of a named parameter of a range item. The strings belong to the handle. */
typedef struct {
  double min;               /**< `minimum` */
  double max;               /**< `maximum` */
  double def;               /**< `default`; 0 when has_default is 0 */
  int has_default;          /**< 1 when the parameter declares a default */
  const char *unit;         /**< `x-unit`; the empty string when none */
  const char *scale;        /**< `x-scale`; the empty string when none */
} omx_domain_range_info;
/** The value and unit of a scalar item (since 3.21.0). The string belongs to the handle. */
typedef struct {
  double value;             /**< `x-value`; 1 or 0 for true or false */
  int is_bool;              /**< 1 when `x-value` is true or false */
  const char *unit;         /**< `x-unit`; the empty string when the value has none */
} omx_domain_scalar_info;

/**
 * Open a domain from the installed contract directory, the one this library was built for, and check it.
 *
 * Reads `<contractdir>/<domain>/<last segment>.json` (`<contractdir>/panel/panel.json`, `<contractdir>/dsp/kernels/kernels.json`) and the catalogs of `<contractdir>/<domain>/catalogs/`, checks that the document has the shape the
 * lookups read, that its `$id` and `info` name this domain, and that `info.version` is at least @p needs_version.
 * Reads no environment variable: a stray one in a service's environment cannot change which vocabulary it runs on.
 * A missing or invalid domain is refused, never replaced by a default; a program turns the refusal into its exit
 * (status 78, omx_domain_open_or_exit()).
 *
 * Everything a lookup returns is copied into the handle's own immutable storage, and the JSON document is released,
 * before this function returns.
 *
 * @param domain        the domain's name, a slash-separated path (`panel`, `dsp/kernels`): each segment lower-case letters and digits from a letter, words joined by one `-` (production domain-name, docs/grammar.md); the document is `<contractdir>/<domain>/<last segment>.json`
 * @param needs_version the floor `"x.y.z"` the consumer needs, or NULL for none
 * @param out           receives the handle on success; set to NULL on failure
 * @param err           receives the code and the message on failure; may be NULL
 * @return 0, or the OMX_CONTRACT_CODE_* value of the refusal
 * @pre none
 * @post on 0 @p out holds a handle, on a refusal NULL
 */
int omx_domain_open(const char *domain, const char *needs_version, omx_domain **out, omx_domain_error *err);

/**
 * Open a domain from `<dir>/<domain>/`: omx_domain_open() for a test and the omx-domain command, which pass
 * `OMX_CONTRACT_PATH` here. TEST AND DEVELOPMENT ONLY: a production program does not call it.
 *
 * @param dir           the directory holding `<domain>/<domain>.json`
 * @param domain        the domain's name
 * @param needs_version the floor `"x.y.z"`, or NULL for none
 * @param out           receives the handle on success; set to NULL on failure
 * @param err           receives the code and the message on failure; may be NULL
 * @return 0, or the OMX_CONTRACT_CODE_* value of the refusal
 * @pre none
 * @post on 0 @p out holds a handle, on a refusal NULL
 */
int omx_domain_open_at(const char *dir, const char *domain, const char *needs_version, omx_domain **out, omx_domain_error *err);

/**
 * Open a domain or exit: the start-up of a daemon. On a refusal prints the code and the message to stderr and
 * exits with status 78 (EX_CONFIG), the exit of every refused start-up of the project.
 *
 * @param domain        the domain's name
 * @param needs_version the floor `"x.y.z"`, or NULL for none
 * @return the handle; never NULL
 */
omx_domain *omx_domain_open_or_exit(const char *domain, const char *needs_version);

/**
 * Close a handle and free its storage. Every pointer a lookup returned from it is invalid afterwards. NULL is a no-op.
 *
 * @param d the handle, or NULL
 */
void omx_domain_close(omx_domain *d);

/**
 * The string of a CONTRACT_CODES value: the code a message prints.
 *
 * @param status a value of enum omx_contract_code
 * @return the code string, static; NULL for 0 and for a value that is no code
 */
const char *omx_domain_code(int status);

/**
 * A word of a word item, by the word as written.
 *
 * @param d    the handle
 * @param item the item's name, e.g. `PANEL_FAMILIES`
 * @param word the word as written
 * @param out  receives the word on success; untouched on failure
 * @return 0; OMX_CONTRACT_CODE_ITEM_UNKNOWN when the domain has no such item; OMX_CONTRACT_CODE_WORD_UNKNOWN when it has no such word (a range item has none)
 */
int omx_domain_word(const omx_domain *d, const char *item, const char *word, omx_domain_word_info *out);

/**
 * How many words a word item declares.
 *
 * @param d    the handle
 * @param item the item's name
 * @return the count, in declared order (0 for a range item); -1 when the domain has no such item
 */
int omx_domain_word_count(const omx_domain *d, const char *item);

/**
 * The word of a word item at an index, in declared order.
 *
 * @param d     the handle
 * @param item  the item's name
 * @param index 0 to the count minus 1
 * @param out   receives the word on success; untouched on failure
 * @return 0; OMX_CONTRACT_CODE_ITEM_UNKNOWN; OMX_CONTRACT_CODE_INDEX_RANGE for an index below 0 or at the count and above
 */
int omx_domain_word_at(const omx_domain *d, const char *item, int index, omx_domain_word_info *out);

/**
 * The version the domain document declares (`info.version`, `x.y.z`), as written.
 *
 * The version a program checked words against is what it records beside them (the qualification store's
 * `store_domain`), so a later reader opens the domain at that floor.
 *
 * @param d the handle, or NULL
 * @return the version, a string the handle owns; NULL for a NULL handle
 */
const char *omx_domain_version(const omx_domain *d);

/**
 * How many items the handle serves: its words, range and scalar items (a schema that is none of these is not served).
 *
 * @param d the handle, or NULL
 * @return the count; -1 for a NULL handle
 */
int omx_domain_item_count(const omx_domain *d);

/**
 * The name of an item at an index, in the order the document declares them.
 *
 * A program that takes every item of a family (all `HOSTING_<group>_CODES`) walks the names rather than restating them.
 *
 * @param d     the handle, or NULL
 * @param index 0 to the count minus 1
 * @return the item's name, a string the handle owns; NULL for a NULL handle or an index out of range
 */
const char *omx_domain_item_at(const omx_domain *d, int index);

/**
 * The range, unit and default of a named parameter of a range item.
 *
 * @param d    the handle
 * @param item the item's name, e.g. `DEMO_PARAMS`
 * @param name the parameter's name
 * @param out  receives the range on success; untouched on failure
 * @return 0; OMX_CONTRACT_CODE_ITEM_UNKNOWN; OMX_CONTRACT_CODE_WORD_UNKNOWN when the item has no such parameter (a word item has none)
 */
int omx_domain_range(const omx_domain *d, const char *item, const char *name, omx_domain_range_info *out);

/**
 * The value and unit of a scalar item (since 3.21.0).
 *
 * @param d    the handle
 * @param item the item's name, e.g. `DEMO_DIGEST_LEN`
 * @param out  receives the value on success; untouched on failure
 * @return 0; OMX_CONTRACT_CODE_ITEM_UNKNOWN; OMX_CONTRACT_CODE_WORD_UNKNOWN when the item is a word or range item (it has no value)
 */
int omx_domain_scalar(const omx_domain *d, const char *item, omx_domain_scalar_info *out);

/**
 * A word's group: the `x-group` of its `oneOf` entry, the const of a word of the schema its item's `x-groups` names
 * (since 3.21.0).
 *
 * @param d    the handle
 * @param item the item's name
 * @param word the word as written
 * @return the group word, owned by the handle; NULL when the word has no group, or the item or word is unknown
 *         (omx_domain_word() tells which)
 */
const char *omx_domain_word_group(const omx_domain *d, const char *item, const char *word);

/**
 * The unit a word's value is in: the `x-unit` of its `oneOf` entry, a PARAM_UNITS id (W4, since 0.30.0).
 *
 * @param d    the handle
 * @param item the item's name
 * @param word the word as written
 * @return the unit id, owned by the handle; NULL when the word states none, or the item or word is unknown
 * PRE: none (a NULL handle, item or word answers NULL).
 * POST: NULL or a non-empty unit id owned by the handle.
 */
const char *omx_domain_word_unit(const omx_domain *d, const char *item, const char *word);

/**
 * What a word takes as its parameter: the `x-param` of its `oneOf` entry (W4, since 0.30.0), so a reader tells
 * `resp-102` and `signal-SIGSEGV` from a bare word by the domain, never by a list of its own.
 *
 * @param d    the handle
 * @param item the item's name
 * @param word the word as written
 * @param out  receives the parameter: kind OMX_DOMAIN_PARAM_NONE for a word that takes none
 * @return 0, or OMX_CONTRACT_CODE_WORD_UNKNOWN for an unknown item or word (*out then kind NONE)
 * PRE: @p out is not NULL.
 * POST: out->item is set exactly when out->kind is OMX_DOMAIN_PARAM_WORDS.
 */
int omx_domain_word_param(const omx_domain *d, const char *item, const char *word, omx_domain_param_info *out);

/**
 * The sentence a person sees for a word, in a language, else the English source sentence.
 *
 * @param d    the handle
 * @param key  `<ITEM>.<word>`, the word as written
 * @param lang a language code such as `ca`, or NULL for English
 * @return the sentence, owned by the handle; NULL when the key is no word of the domain or the word has no sentence
 */
const char *omx_domain_text(const omx_domain *d, const char *key, const char *lang);

#ifdef __cplusplus
}
#endif

#endif /* OMX_CONTRACT_DOMAIN_H */

# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
"""The level of a linear amplitude in dB, for Python's proof and measurement tools (CSD-A6): one db().

    from omx_contract.level import db
    db(1.0)    # 0.0
    db(0.5)    # -6.0206
    db(0.0)    # -inf

The proof tools of openmixer, plugin-hostd and zynthian-ui each wrote their own, with three answers for silence
(-inf, -240 and -999). Silence is -inf: the logarithm of zero, a fact about the signal. A floor that draws or prints
silence as a number is a decision of whoever draws or prints it, made there (the console's spectrum declares its own,
CONSOLE_SPECTRUM silenceFloorDb), never inside the level.
"""
import math
import numbers


def db(amplitude):
    """The level of a linear amplitude in dB: 20 log10 |amplitude|.

    PRE: amplitude is a real number, a numpy scalar included (its sign is dropped: a sample's level is its
    magnitude's); a bool or anything else raises TypeError.
    POST: a float; -math.inf for 0, never a floor of its own; NaN in, NaN out.
    """
    if isinstance(amplitude, bool) or not isinstance(amplitude, numbers.Real):
        raise TypeError("db() takes a real amplitude, not %r" % (amplitude,))
    a = abs(float(amplitude))
    level = a if math.isnan(a) else 20 * math.log10(a) if a > 0 else -math.inf
    assert isinstance(level, float) and (a > 0 or level == -math.inf or math.isnan(level)), "POST: silence is -inf"
    return level

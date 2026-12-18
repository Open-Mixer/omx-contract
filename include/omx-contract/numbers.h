// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
#ifndef OMX_CONTRACT_NUMBERS_H
#define OMX_CONTRACT_NUMBERS_H
#include <math.h>
/*
 * GENERATED: DO NOT EDIT BY HAND.
 * Produced by `omx-contract render --target c` from Open-Mixer/omx-contract's data/, the declaration
 * as data (each item's reason is its `doc`). Change the data, never this file: a consumer builds
 * against the render of the omx-contract version it pins and commits none.
 *
 * A C contract (OMX_PRE/OMX_POST/OMX_INVARIANT) reads a limit from HERE, never a literal.
 */

/** @file
 * @brief The numbers of the contract: every declared limit, scalar, list and set as an OMX_ define or enum, and the
 * declared sample rates. */

/* Every scalar, sheet leaf and single travel's numbers, one block sorted by macro. An integer value
 * is an integer literal, any other a float literal AND its OMX_<macro>_DOUBLE spelling. */
/**
 * @name CONSOLE_AES67
 * The AES67 gateway's REAC framing: the samples one REAC frame carries per channel, at 48 and 96 kHz alike. Samples. (since 0.1.0)
 */
/// @{
/** The samples one REAC frame carries per channel. */
#define OMX_CONSOLE_AES67_REAC_FRAME_SAMPLES 12
/// @}
/**
 * @name CONSOLE_CLOCK_DRIFT
 * The clock-drift readout: the nominal rate a substream's ppm figure is read against, and the shortest span a figure is offered for. Hertz and seconds. (since 0.1.0)
 */
/// @{
/** The nominal rate a substream is read against when it names none. */
#define OMX_CONSOLE_CLOCK_DRIFT_NOMINAL_HZ 48000
/** The shortest measured span, in seconds, a drift figure is offered for. */
#define OMX_CONSOLE_CLOCK_DRIFT_SPAN_MIN_S 1
/// @}
/**
 * @name CONSOLE_DISPLAY_CADENCE
 * How often the console's web UI redraws or samples what it shows: the signal and operator render budgets, the safety sweep, the strip readout, the analyser panel's loop and the feedback trace's same-event window. Hz; 0 is every animation frame. (since 0.1.0)
 */
/// @{
/** The analyser panel's sampling loop (the wall-second tick, the offline demo wave): a timer, not an animation frame. */
#define OMX_CONSOLE_DISPLAY_CADENCE_ANALYZER_PANEL_LOOP_HZ 20
/** Two feedback detections within this many Hz of each other are one event (bin jitter, a slowly drifting tone), not a new row of the trace. */
#define OMX_CONSOLE_DISPLAY_CADENCE_FEEDBACK_TRACE_SAME_EVENT_HZ 3
/** The ceiling on redraws of a surface the operator is moving: 0, every animation frame, so a control never lags the hand. */
#define OMX_CONSOLE_DISPLAY_CADENCE_OPERATOR_RENDER_HZ 0
/** The rate the safety view samples the levels it judges: a sampler, not a subscription. */
#define OMX_CONSOLE_DISPLAY_CADENCE_SAFETY_SWEEP_HZ 10
/** The ceiling on redraws of a surface fed by signal (meters, curves, scopes): more than the eye follows costs frames the operator's own gestures need. */
#define OMX_CONSOLE_DISPLAY_CADENCE_SIGNAL_RENDER_HZ 30
/** The rate a processing strip's live readout (gain reduction, level) refreshes: a number the eye reads, not a picture. */
#define OMX_CONSOLE_DISPLAY_CADENCE_STRIP_READOUT_HZ 8
/// @}
/**
 * @name CONSOLE_DRIVER_RING
 * The driver ring policy's come-up values: the ALSA period count and the extra headroom periods. Periods. (since 0.1.0)
 */
/// @{
/** The extra headroom periods a driver ring comes up with. */
#define OMX_CONSOLE_DRIVER_RING_HEADROOM_DEFAULT 0
/** The period count a driver ring comes up with (the floor proven clean at quantum 512). */
#define OMX_CONSOLE_DRIVER_RING_PERIOD_NUM_DEFAULT 8
/// @}
/**
 * @name CONSOLE_LAYOUT
 * The console web UI's layout limits and steps: the fader bay's banks, the floating windows, the dock's splits, the strip head's chips, the default step of a pane splitter, an encoder row and a nudge field, and the EQ band an encoder bank selects first. Counts, fractions and steps. (since 0.1.0)
 */
/// @{
/** The most cycling banks the bay windows at once. */
#define OMX_CONSOLE_LAYOUT_BAY_BANKS_MAX 4
/** The fewest banks the bay's proposal keeps on screen by default (two banks of eight faders). */
#define OMX_CONSOLE_LAYOUT_BAY_BANKS_MIN_DEFAULT 2
/** The smallest share of a dock split a pane may be dragged down to. */
#define OMX_CONSOLE_LAYOUT_DOCK_SPLIT_MIN_FRACTION 0.05f
/** OMX_CONSOLE_LAYOUT_DOCK_SPLIT_MIN_FRACTION as a double literal. */
#define OMX_CONSOLE_LAYOUT_DOCK_SPLIT_MIN_FRACTION_DOUBLE 0.05
/** An encoder row's step when its control declares none. */
#define OMX_CONSOLE_LAYOUT_ENCODER_STEP_DEFAULT 1
/** The EQ band an encoder bank selects before the operator picks one: the first parametric band. */
#define OMX_CONSOLE_LAYOUT_EQ_SELECTED_BAND_DEFAULT 0
/** The membership chips a strip head draws before the rest fold into +n. */
#define OMX_CONSOLE_LAYOUT_MEMBERSHIP_CHIPS_MAX 2
/** A nudge field's step when its control declares none. */
#define OMX_CONSOLE_LAYOUT_NUDGE_STEP_DEFAULT 1
/** The share of the split one keyboard step of a pane splitter moves. */
#define OMX_CONSOLE_LAYOUT_PANE_SPLITTER_STEP 0.02f
/** OMX_CONSOLE_LAYOUT_PANE_SPLITTER_STEP as a double literal. */
#define OMX_CONSOLE_LAYOUT_PANE_SPLITTER_STEP_DOUBLE 0.02
/** The most pinned floating windows at once (console-windows R9). */
#define OMX_CONSOLE_LAYOUT_PINNED_FLOATS_MAX 2
/// @}
/**
 * @name CONSOLE_LEVEL
 * The level facts the console's web UI reads a dB value against. (since 0.1.0)
 */
/// @{
/** Unity gain in dB, on any curve: the wire's level for no change. */
#define OMX_CONSOLE_LEVEL_UNITY_DB 0
/// @}
/**
 * @name CONSOLE_MEASURE
 * The console server's measurement constants: the room sweep band, the spectrum tier blend, the offline harmonic floor, a silent print's reading and the xrun ladder's top quantum. Hertz, a ratio, a fraction, dBFS and frames. (since 0.1.0)
 */
/// @{
/** The share of a partial's sounding time it must ring before an offline render counts its excess. */
#define OMX_CONSOLE_MEASURE_HRP_RENDER_DUTY_MIN 0.1f
/** OMX_CONSOLE_MEASURE_HRP_RENDER_DUTY_MIN as a double literal. */
#define OMX_CONSOLE_MEASURE_HRP_RENDER_DUTY_MIN_DOUBLE 0.1
/** What a print with no signal in it reports, in dBFS, rather than an infinity. */
#define OMX_CONSOLE_MEASURE_PRINT_SILENT_DBFS -200
/** The room sweep's start frequency: every octave band RT60 reads lies above it. */
#define OMX_CONSOLE_MEASURE_ROOM_SWEEP_F0_HZ 80
/** The room sweep's end frequency: below Nyquist at every declared graph rate. */
#define OMX_CONSOLE_MEASURE_ROOM_SWEEP_F1_HZ 12000
/** The band-width ratio above which the spectrum reads the coarse tier rather than the zoom. */
#define OMX_CONSOLE_MEASURE_SPECTRUM_TIER_BLEND_RATIO 2.25f
/** OMX_CONSOLE_MEASURE_SPECTRUM_TIER_BLEND_RATIO as a double literal. */
#define OMX_CONSOLE_MEASURE_SPECTRUM_TIER_BLEND_RATIO_DOUBLE 2.25
/** The highest quantum a raise recommendation suggests, and the adaptive-quantum policy's ceiling. */
#define OMX_CONSOLE_MEASURE_XRUN_QUANTUM_CEILING 2048
/// @}
/**
 * @name CONSOLE_METER_SCALE
 * The spans the console's surfaces draw a meter or a readout across: the loudness bars and their on-target band, the gain-reduction meters' full scale, the room analyser's magnitude plot. LU, LUFS and dB. (since 0.1.0)
 */
/// @{
/** The compressor's gain-reduction meter at full scale: a compressor's working range sits well under it. */
#define OMX_CONSOLE_METER_SCALE_COMP_GR_FULL_SCALE_DB 24
/** The gate's gain-reduction meter at full scale: a closed gate's attenuation runs deeper than compression. */
#define OMX_CONSOLE_METER_SCALE_GATE_GR_FULL_SCALE_DB 60
/** The top of the loudness bars: digital full scale. */
#define OMX_CONSOLE_METER_SCALE_LUFS_BAR_MAX_LUFS 0
/** The quiet floor of the loudness bars. */
#define OMX_CONSOLE_METER_SCALE_LUFS_BAR_MIN_LUFS -40
/** The band either side of the loudness target that reads as on target (EBU R 128's own tolerance). */
#define OMX_CONSOLE_METER_SCALE_LUFS_TOLERANCE_LU 1
/** The ceiling of the room analyser's magnitude plot. */
#define OMX_CONSOLE_METER_SCALE_ROOM_MAG_CEIL_DB 12
/** The floor of the room analyser's magnitude plot. */
#define OMX_CONSOLE_METER_SCALE_ROOM_MAG_FLOOR_DB -30
/// @}
/**
 * @name CONSOLE_RENDER
 * How the console's web UI rasterises its GPU-drawn surfaces. Samples and a ratio. (since 0.1.0)
 */
/// @{
/** The miter limit a tessellated stroke joins with, the ratio Canvas2D uses by default, so both back ends draw one corner. */
#define OMX_CONSOLE_RENDER_MITER_LIMIT 10
/** The multisample count a GPU surface asks for (WebGPU takes it; WebGL2 reports what the browser gave). */
#define OMX_CONSOLE_RENDER_MSAA_SAMPLES 4
/// @}
/**
 * @name CONSOLE_REQUEST
 * What the console server accepts in one request or holds at once: list lengths, text lengths and counts. Counts and characters. (since 0.1.0)
 */
/// @{
/** The longest channel list one request names. */
#define OMX_CONSOLE_REQUEST_CHANNEL_LIST_MAX 1024
/** The destinations one mix may hold (a second output is what a matrix is for). */
#define OMX_CONSOLE_REQUEST_PATCH_LEGS_MAX 1
/** The highest network port a desk address may name. */
#define OMX_CONSOLE_REQUEST_PORT_MAX 65535
/** The lowest network port a desk address may name. */
#define OMX_CONSOLE_REQUEST_PORT_MIN 1
/** The longest key, plugin id or timestamp a preset library text field carries. */
#define OMX_CONSOLE_REQUEST_PRESET_TEXT_MAX 1024
/** The most rider plans held at once; a full store refuses rather than evicts. */
#define OMX_CONSOLE_REQUEST_RIDER_PLANS_MAX 8
/** The fewest screens a desk holds: its own desk screen. */
#define OMX_CONSOLE_REQUEST_SCREENS_MIN 1
/** The most spectrum bands one request asks for (the analyser's FFT has 4096 bins). */
#define OMX_CONSOLE_REQUEST_SPECTRUM_BANDS_MAX 1024
/// @}
/**
 * @name CONSOLE_SPECTRUM
 * How the console's web UI draws a spectrum: the bar counts a panel may ask for, the level it draws as silence and the fall that reads as the whole trace dropping. Bars and dB. (since 0.1.0)
 */
/// @{
/** The most bars a spectrum panel draws: the ceiling the stream is asked for before any panel narrows it. */
#define OMX_CONSOLE_SPECTRUM_BARS_MAX 640
/** The fewest bars a spectrum panel draws. */
#define OMX_CONSOLE_SPECTRUM_BARS_MIN 128
/** The level a spectrum draws as silence: a drawing decision, not a fact about the audio. */
#define OMX_CONSOLE_SPECTRUM_SILENCE_FLOOR_DB -140
/** How far the mean of a frame's bands must fall under its held level to read as the whole trace dropping. */
#define OMX_CONSOLE_SPECTRUM_TRACE_DROP_DB 3
/// @}
/**
 * @name CONSOLE_STRIP_COMP_RESET
 * The values a processing strip's compressor controls return to on reset: a working starting point for the strip's compressor, not the row's fresh state. dB, a ratio, ms and percent. (since 0.1.0)
 */
/// @{
/** The compressor attack a reset sets. */
#define OMX_CONSOLE_STRIP_COMP_RESET_ATTACK_MS 10
/** The compressor knee a reset sets. */
#define OMX_CONSOLE_STRIP_COMP_RESET_KNEE_DB 6
/** The compressor makeup gain a reset sets. */
#define OMX_CONSOLE_STRIP_COMP_RESET_MAKEUP_DB 0
/** The compressor's wet share a reset sets: fully compressed. */
#define OMX_CONSOLE_STRIP_COMP_RESET_MIX_PCT 100
/** The compressor ratio a reset sets. */
#define OMX_CONSOLE_STRIP_COMP_RESET_RATIO 3
/** The compressor release a reset sets. */
#define OMX_CONSOLE_STRIP_COMP_RESET_RELEASE_MS 120
/** The compressor threshold a reset sets. */
#define OMX_CONSOLE_STRIP_COMP_RESET_THRESHOLD_DB -18
/// @}
/**
 * @name CONSOLE_STRIP_GATE_RESET
 * The values a processing strip's gate controls return to on reset: a working starting point for the strip's gate, not the row's fresh state (a fresh gate is off and open). dB and ms. (since 0.1.0)
 */
/// @{
/** The gate attack a reset sets. */
#define OMX_CONSOLE_STRIP_GATE_RESET_ATTACK_MS 1
/** The gate hold a reset sets. */
#define OMX_CONSOLE_STRIP_GATE_RESET_HOLD_MS 10
/** The gate hysteresis a reset sets. */
#define OMX_CONSOLE_STRIP_GATE_RESET_HYSTERESIS_DB 3
/** The gate release a reset sets. */
#define OMX_CONSOLE_STRIP_GATE_RESET_RELEASE_MS 100
/** The gate threshold a reset sets. */
#define OMX_CONSOLE_STRIP_GATE_RESET_THRESHOLD_DB -40
/// @}
/**
 * @name CONSOLE_WARN
 * The thresholds at which the console's web UI warns: a feedback notch too broad, a channel carrying signal. Q and a linear meter level. (since 0.1.0)
 */
/// @{
/** A feedback notch under this Q cuts wide enough to dent the mix: the panel warns. */
#define OMX_CONSOLE_WARN_NOTCH_WARN_BELOW_Q 4
/** The linear meter level above which a channel counts as carrying signal (about -34 dBFS). */
#define OMX_CONSOLE_WARN_SIGNAL_PRESENT_LEVEL 0.02f
/** OMX_CONSOLE_WARN_SIGNAL_PRESENT_LEVEL as a double literal. */
#define OMX_CONSOLE_WARN_SIGNAL_PRESENT_LEVEL_DOUBLE 0.02
/// @}
/**
 * @name CONSOLE_WATCH
 * The console server's watch cadences: how often each watcher measures when its caller names no rate, and the highest rate a resource stream may be asked for. Hertz. (since 0.1.0)
 */
/// @{
/** The delay-align watcher's measurement cadence. */
#define OMX_CONSOLE_WATCH_ALIGN_HZ 2
/** The feedback watcher's cadence, the one its detector gates were tuned at. */
#define OMX_CONSOLE_WATCH_FEEDBACK_HZ 10
/** The harmonic-resonance corrector's analysis cadence, the RTA's own. */
#define OMX_CONSOLE_WATCH_HRP_HZ 10
/** How often the plugin qualification spool is re-read while a client holds the plugin roster. */
#define OMX_CONSOLE_WATCH_QUALIFICATION_SPOOL_HZ 0.5f
/** OMX_CONSOLE_WATCH_QUALIFICATION_SPOOL_HZ as a double literal. */
#define OMX_CONSOLE_WATCH_QUALIFICATION_SPOOL_HZ_DOUBLE 0.5
/** The room watcher's measurement cadence, the one its paired watchers poll at. */
#define OMX_CONSOLE_WATCH_ROOM_HZ 2
/** The speaker-align watcher's measurement cadence: fast enough to watch coherence rise. */
#define OMX_CONSOLE_WATCH_SPEAKER_ALIGN_HZ 2
/** The highest rate a client may ask a resource stream for; beyond it the client is asking for the pump's rate. */
#define OMX_CONSOLE_WATCH_STREAM_RATE_MAX_HZ 240
/** The telemetry tick: the period every store it feeds judges its own reading against. */
#define OMX_CONSOLE_WATCH_TELEMETRY_HZ 4
/// @}
/**
 * @name ENGINE_ALSA_CTL
 * What the engine's ALSA control door accepts: the highest card index it opens (the kernel numbers at most 256 cards, SNDRV_CARDS with the extended range). A card index. (since 0.1.0)
 */
/// @{
/** The highest card index the door opens; a higher one is refused. */
#define OMX_ENGINE_ALSA_CTL_CARD_MAX 255
/// @}
/**
 * @name ENGINE_HOSTING
 * The engine's plugin-hosting table sizes: how many LV2 features a host hands an adapter, how many racked instances a status detail names (the rest are counted), and how many meters one racked plugin's row carries. Counts; each sizes a C array. (since 0.1.0)
 */
/// @{
/** The meters one racked plugin's row carries. */
#define OMX_ENGINE_HOSTING_CLAP_METERS_MAX 16
/** The LV2 features one configure hands the adapter; a longer list is refused. */
#define OMX_ENGINE_HOSTING_FEATURES_MAX 32
/** The racked instances a status detail names; the rest are counted, not named. */
#define OMX_ENGINE_HOSTING_RACKED_NAMED_MAX 32
/// @}
/**
 * @name ENGINE_MAIN_METER
 * The MAIN meter's publishing cadence: how many readings a second of audio publishes. Hertz. (since 0.1.0)
 */
/// @{
/** Readings published per second of audio. */
#define OMX_ENGINE_MAIN_METER_PUBLISH_HZ 10
/// @}
/**
 * @name ENGINE_WAV_READ
 * What the engine's WAV and RF64 reader accepts in a file's format chunk: the channel count and the sample rate travels. Channels and hertz. (since 0.1.0)
 */
/// @{
/** The most channels a file the reader opens holds. */
#define OMX_ENGINE_WAV_READ_CHANNELS_MAX 64
/** The fewest channels a file the reader opens holds. */
#define OMX_ENGINE_WAV_READ_CHANNELS_MIN 1
/** The highest sample rate a file the reader opens states. */
#define OMX_ENGINE_WAV_READ_RATE_MAX 768000
/** The lowest sample rate a file the reader opens states. */
#define OMX_ENGINE_WAV_READ_RATE_MIN 1
/// @}
/**
 * @name GRAPH_PROFILE
 * One profile of the audio graph: the window a profile read measures over, as pw-top's iteration gap measures its second batch block. Milliseconds. (since 0.1.0)
 */
/// @{
/** How long one profile window lasts, in milliseconds. */
#define OMX_GRAPH_PROFILE_WINDOW_MS 1000
/// @}
/**
 * @name ORACLE_TONE
 * The sine a hosted-plugin oracle proof plays through a plugin and measures at its output. Hertz. (since 0.1.0)
 */
/// @{
/** The frequency of the proof tone, in hertz. */
#define OMX_ORACLE_TONE_HZ 1000
/// @}
/**
 * @name RME_TOTALMIX
 * The linear scale of a TotalMix crosspoint and Main-Out control as the kernel driver reads it: 0 is -inf, `unity` is 0 dB and `max` is the ceiling, +6 dB (a doubling of unity); raw = round(unity * 10^(dB/20)), clamped to max. Raw control values. (since 0.1.0)
 */
/// @{
/** The raw ceiling, +6 dB: a gain above it is clamped to it. */
#define OMX_RME_TOTALMIX_MAX 65536
/** The raw value of 0 dB. */
#define OMX_RME_TOTALMIX_UNITY 32768
/// @}
/**
 * @name TEMPO_CLOCK
 * The one console BPM clock: the travel every writer of the BPM is clamped to (a tap, a PATCH of bpm, a MIDI clock) and the tempo it comes up at, how long a pause starts a fresh tap count, and how a MIDI clock's estimate is published (a hysteresis and a rounding step). BPM, milliseconds, BPM and BPM. (since 0.1.0)
 */
/// @{
/** The BPM the console clock comes up at (x-since 0.1.0). */
#define OMX_TEMPO_CLOCK_BPM_DEFAULT 120
/** The highest BPM the console clock accepts; a higher one is clamped to it. */
#define OMX_TEMPO_CLOCK_BPM_MAX 300
/** The lowest BPM the console clock accepts; a lower one is clamped to it. */
#define OMX_TEMPO_CLOCK_BPM_MIN 30
/** A MIDI-clock-sourced BPM is published rounded to this step. */
#define OMX_TEMPO_CLOCK_MIDI_CLOCK_BPM_STEP 0.1f
/** OMX_TEMPO_CLOCK_MIDI_CLOCK_BPM_STEP as a double literal. */
#define OMX_TEMPO_CLOCK_MIDI_CLOCK_BPM_STEP_DOUBLE 0.1
/** A MIDI clock's published BPM moves only when its windowed estimate differs from it by at least this. */
#define OMX_TEMPO_CLOCK_MIDI_CLOCK_HYSTERESIS_BPM 0.5f
/** OMX_TEMPO_CLOCK_MIDI_CLOCK_HYSTERESIS_BPM as a double literal. */
#define OMX_TEMPO_CLOCK_MIDI_CLOCK_HYSTERESIS_BPM_DOUBLE 0.5
/** A tap arriving more than this many milliseconds after the previous one starts a fresh count. */
#define OMX_TEMPO_CLOCK_TAP_RESET_MS 2000
/// @}

/* Every list rendered to C, sorted by list: OMX_<LIST>_COUNT and OMX_<LIST>_INIT { a, b, … }. */
/** The number of values of STANDARD_QUANTA, the length of OMX_STANDARD_QUANTA_INIT. */
#define OMX_STANDARD_QUANTA_COUNT 6u
/** The quanta (buffer sizes, in frames, a count with no unit of its own) the console offers: the set a measurement grid or a probe takes its quanta from, beside the rates STANDARD_SAMPLE_RATES lists. A consumer that measures at fewer quanta takes a subset of this list and states it; it never keeps a list of its own. What the operator is OFFERED is still the engine's own choice, this is the ceiling a request is refused by. The values in declaration order, an initialiser. (none; since 3.5.0) */
#define OMX_STANDARD_QUANTA_INIT { 32, 64, 128, 256, 512, 1024 }
/** The number of values of STANDARD_SAMPLE_RATES, the length of OMX_STANDARD_SAMPLE_RATES_INIT. */
#define OMX_STANDARD_SAMPLE_RATES_COUNT 6u
/** The standard sample rates (Hz) the desk recognises, the pro-audio superset. One source of truth for the clock controller's `clock.allowed-rates` seed, the force row's validation ceiling and the device-rate probe fallback. What the operator is OFFERED is always the DEVICE's own `supportedRates`; this is the ceiling a write is refused by, never a menu. The values in declaration order, an initialiser. (Hz) */
#define OMX_STANDARD_SAMPLE_RATES_INIT { 44100, 48000, 88200, 96000, 176400, 192000 }

/* Every set rendered to C, sorted by set: an enum of the ids (a named id's position, or a numeric id's number), `OMX_<SET>_COUNT` and,
 * where the set names a default, `OMX_<SET>_DEFAULT`. */
/** How a host draws a parameter: linear, logarithmic (a frequency, a time) or in discrete steps. The words omx-plugins' declarations and plugin-hostd's protocol use; a travel names its own with `scale`. (since 0.1.0) A named id's value is its position. */
enum omx_param_scales {
  OMX_PARAM_SCALES_LINEAR = 0, ///< The id `linear`.
  OMX_PARAM_SCALES_LOG = 1, ///< The id `log`.
  OMX_PARAM_SCALES_STEPPED = 2, ///< The id `stepped`.
};
/** The number of ids of PARAM_SCALES. */
#define OMX_PARAM_SCALES_COUNT 3u
/** The id PARAM_SCALES names as its default. */
#define OMX_PARAM_SCALES_DEFAULT OMX_PARAM_SCALES_LINEAR

#endif /* OMX_CONTRACT_NUMBERS_H */

/* The standard sample rates (STANDARD_SAMPLE_RATES, declared in omx-contract's rates.json): the set
 * a rate is checked against and the grid a native tool iterates. Guarded on its own, outside the
 * include guard, so a tool built against an older copy of this header can include this one after
 * it and gain the rates without mixing the two copies' limits. */
#ifndef OMX_DECLARED_RATE_COUNT
/** The number of declared sample rates, the length of OMX_DECLARED_RATES. */
#define OMX_DECLARED_RATE_COUNT 6u
/** The declared sample rates (Hz) in declaration order, as floats: the set a rate is checked against and the grid a tool iterates. */
static const float OMX_DECLARED_RATES[OMX_DECLARED_RATE_COUNT] = { 44100.0f, 48000.0f, 88200.0f, 96000.0f, 176400.0f, 192000.0f };
/**
 * The declared rates that are whole multiples of `base` (a tool's default grid: the 48 kHz family), in declaration
 * order, at most `cap` of them.
 * @param base the rate (Hz) every written rate is a whole multiple of; 0 is undefined behaviour (a division by zero)
 * @param out the caller's array of at least `cap` ints, filled from its start; the caller owns it
 * @param cap the most rates written; 0 or less writes none
 * @return how many rates were written to `out`, 0 to `cap`
 */
static inline int omx_declared_rates_multiple_of(unsigned base, int *out, int cap) {
  int n = 0;
  for (unsigned k = 0; k < OMX_DECLARED_RATE_COUNT && n < cap; k++)
    if ((unsigned)OMX_DECLARED_RATES[k] % base == 0) out[n++] = (int)OMX_DECLARED_RATES[k];
  return n;
}
#endif

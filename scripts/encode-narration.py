#!/usr/bin/env python3
"""Narration MP3 encode + loudness gate (Run U).

Run G encoded TTS audio with @breezystack/lamejs at 24000 Hz, which emits
valid MP3 frames of digital silence (proven: a full-scale sine round-trips
loud at 44100/16000 Hz but silent at 24000 Hz). This sidecar replaces that
step with real libmp3lame (pip `lameenc`) and gates every file on decoded
loudness (pip `miniaudio`), so a silent file can never ship again.

Modes:
  encode --pcm IN.s16 --rate N --mp3 OUT.mp3 [--bitrate 32] [--min-rms 0.02]
      Encode headerless s16le mono PCM, decode the MP3 back, print a JSON
      loudness report. Exit 3 when decoded RMS is below --min-rms.
  verify FILE.mp3 [--min-rms 0.02]
      Decode an existing MP3 and print the same JSON report. Exit 3 when
      the file fails the loudness gate (or is undecodable).

The JSON report is printed on stdout in all cases (even gate failure) so
callers can log the measurement: bytes, duration_s, sample_rate, rms,
peak, rms_db, peak_db. Exit 2 = usage/tool error.
"""

import json
import math
import os
import sys

MIN_RMS_DEFAULT = 0.02

_MPEG_RATES = {
    3: (44100, 48000, 32000),
    2: (22050, 24000, 16000),
    0: (11025, 12000, 8000),
}


def mp3_native_rate(path):
    """Scan for the first MP3 frame sync and return its sample rate."""
    with open(path, "rb") as f:
        head = f.read(64 * 1024)
    for i in range(len(head) - 4):
        if head[i] != 0xFF or head[i + 1] & 0xE0 != 0xE0:
            continue
        ver = (head[i + 1] >> 3) & 0x03
        layer = (head[i + 1] >> 1) & 0x03
        sr_idx = (head[i + 2] >> 2) & 0x03
        if ver == 1 or layer != 1 or sr_idx == 3:
            continue
        return _MPEG_RATES[ver][sr_idx]
    return 24000


def loudness_report(mp3_path):
    import miniaudio

    rate = mp3_native_rate(mp3_path)
    try:
        dec = miniaudio.decode_file(
            mp3_path,
            output_format=miniaudio.SampleFormat.SIGNED16,
            nchannels=1,
            sample_rate=rate,
        )
    except Exception as e:
        return None, f"mp3 decode failed: {e}"
    pcm = dec.samples  # already array('h') for SIGNED16 output
    n = len(pcm)
    if n == 0:
        return None, "mp3 decoded to zero samples"
    s = math.fsum(float(v) * float(v) for v in pcm)
    rms = math.sqrt(s / n) / 32768.0
    peak = max(0, max(pcm), -min(pcm)) / 32768.0
    db = lambda x: (20.0 * math.log10(x)) if x > 0 else -999.0
    return {
        "bytes": os.path.getsize(mp3_path),
        "duration_s": round(n / float(dec.sample_rate), 2),
        "sample_rate": dec.sample_rate,
        "rms": round(rms, 6),
        "peak": round(peak, 6),
        "rms_db": round(db(rms), 1),
        "peak_db": round(db(peak), 1),
    }, None


def cmd_encode(args):
    import lameenc

    pcm_path = args["--pcm"]
    rate = int(args["--rate"])
    mp3_path = args["--mp3"]
    bitrate = int(args.get("--bitrate", 32))
    min_rms = float(args.get("--min-rms", MIN_RMS_DEFAULT))
    with open(pcm_path, "rb") as f:
        pcm = f.read()
    if len(pcm) == 0 or len(pcm) % 2 != 0:
        return 2, None, "pcm input is empty or odd-length"
    enc = lameenc.Encoder()
    enc.set_bit_rate(bitrate)
    enc.set_in_sample_rate(rate)
    # Mandatory: without an explicit out rate, 24000 Hz input is written
    # into frames labeled 22050 Hz and plays ~9% fast and sharp.
    enc.set_out_sample_rate(rate)
    enc.set_channels(1)
    enc.set_quality(2)
    mp3 = enc.encode(pcm) + enc.flush()
    if not mp3:
        return 2, None, "lameenc produced zero bytes"
    with open(mp3_path, "wb") as f:
        f.write(mp3)
    rep, err = loudness_report(mp3_path)
    if err:
        return 2, None, err
    if rep["rms"] < min_rms:
        return 3, rep, (
            f"loudness gate failed: rms {rep['rms']} "
            f"({rep['rms_db']} dB) < {min_rms}"
        )
    return 0, rep, None


def cmd_verify(args):
    mp3_path = args["FILE"]
    min_rms = float(args.get("--min-rms", MIN_RMS_DEFAULT))
    rep, err = loudness_report(mp3_path)
    if err:
        return 2, rep, err
    if rep["rms"] < min_rms:
        return 3, rep, (
            f"loudness gate failed: rms {rep['rms']} "
            f"({rep['rms_db']} dB) < {min_rms}"
        )
    return 0, rep, None


def parse_argv(argv):
    if len(argv) < 2 or argv[1] not in ("encode", "verify"):
        return None, None
    mode = argv[1]
    args = {}
    positional = []
    i = 2
    while i < len(argv):
        a = argv[i]
        if a.startswith("--") and i + 1 < len(argv) and not argv[i + 1].startswith("--"):
            args[a] = argv[i + 1]
            i += 2
        elif a.startswith("--"):
            args[a] = True
            i += 1
        else:
            positional.append(a)
            i += 1
    if positional:
        args["FILE"] = positional[0]
    return mode, args


def main(argv):
    mode, args = parse_argv(argv)
    if mode == "encode" and all(k in args for k in ("--pcm", "--rate", "--mp3")):
        code, rep, err = cmd_encode(args)
    elif mode == "verify" and "FILE" in args:
        code, rep, err = cmd_verify(args)
    else:
        sys.stderr.write(__doc__ + "\n")
        return 2
    if rep is not None:
        sys.stdout.write(json.dumps(rep) + "\n")
    if err:
        sys.stderr.write(err + "\n")
    return code


if __name__ == "__main__":
    sys.exit(main(sys.argv))

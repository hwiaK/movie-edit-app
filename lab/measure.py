"""Adds Whisper round trip (character error), pitch, pitch movement and pace to log*.json. usage: measure.py <dir>"""
import sys, json, glob, re, os
import numpy as np, librosa
from faster_whisper import WhisperModel
d = sys.argv[1]
norm = lambda s: re.sub(r"[^가-힣a-zA-Z0-9]", "", s)
def cer(a, b):
    a, b = norm(a), norm(b); p = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        q = [i]
        for j, y in enumerate(b, 1): q.append(min(p[j] + 1, q[-1] + 1, p[j-1] + (x != y)))
        p = q
    return p[-1] / max(1, len(a))
W = WhisperModel("large-v3-turbo", compute_type="int8")
for f in sorted(glob.glob(d + "/log*.json")):
    L = json.load(open(f))
    for r in L:
        w = f"{d}/{r['name']}.wav"
        if r.get("code") or not os.path.exists(w): continue
        y, sr = librosa.load(w, sr=16000)
        h = "".join(s.text for s in W.transcribe(y, language="ko", beam_size=5)[0])
        f0 = librosa.pyin(y, fmin=60, fmax=600, sr=sr)[0]; r["voiced"] = round(float(np.mean(~np.isnan(f0))), 2); f0 = f0[~np.isnan(f0)]
        r.update(heard=h.strip(), cer=round(cer(r["text"], h), 3), cps=round(len(norm(r["text"])) / max(.1, r["sec"]), 2))
        if len(f0): r.update(f0=round(float(np.median(f0))), f0_move=round(float(np.std(12 * np.log2(f0 / np.median(f0)))), 2))
        print(r, flush=True)
    json.dump(L, open(f, "w"), ensure_ascii=False, indent=1)

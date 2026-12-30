"""Voice lab: an American narrator reading Korean, four takes each.
usage: accent.py <shard> <shards> <bin dir> <models dir> <out dir>"""
import subprocess, sys, os, json, time, wave
shard, shards = int(sys.argv[1]), int(sys.argv[2]); bind, models, out = sys.argv[3:6]
VD, CV = "qwen-talker-1.7b-voicedesign-Q8_0.gguf", "qwen-talker-1.7b-customvoice-Q8_0.gguf"
T1 = "이 남자는 라면을 끓이다가, 인생이 바뀌었습니다. 아내가 말했죠. 여보, 그거 내 거야. 남자는, 도망쳤습니다."
T2 = "우리 집 고양이는, 밥 줄 때만 저를 사랑합니다. 진짜입니다. 밥그릇이 비면, 갑자기 천사가 됩니다. 무섭습니다."
# no pitch processing: English speakers reading Korean, with the model told it is English, or told how a trailer voice sounds
D1 = "Deep American male movie-trailer narrator who does not speak Korean, reading it confidently with English stress and intonation, punchy, deadpan"
D2 = "Middle-aged American man, deep gravelly bass voice, dominant and firm, reading Korean with a thick American accent, English sentence melody, serious tone about silly things"
V = []
for t, T in (("1", T1), ("2", T2)):
    V += [
     (f"k_ryan_en{t}", CV, "", T, ["--speaker", "ryan", "--LANG", "english"]),
     (f"k_aiden_en{t}", CV, "", T, ["--speaker", "aiden", "--LANG", "english"]),
     (f"k_trailer{t}", VD, D1, T, ["--LANG", "english"]),
     (f"k_bass{t}", VD, D2, T, ["--LANG", "korean"]),
     (f"k_bass_en{t}", VD, D2, T, ["--LANG", "english"]),
    ]
os.makedirs(out, exist_ok=True); log = []
for i, (n, model, d, t, extra) in enumerate(V):
    if i % shards != shard: continue
    for seed in (11, 22, 33, 44):
        name = f"{n}-{seed}"; wav = f"{out}/{name}.wav"; t0 = time.time(); r = {"name": name, "text": t}
        try:
            p = subprocess.run([f"{bind}/qwen-tts", "--model", f"{models}/{model}", "--codec", f"{models}/qwen-tokenizer-12hz-Q8_0.gguf",
                "-o", wav, "--lang", (extra[extra.index("--LANG") + 1] if "--LANG" in extra else "korean"), "--max-new", "300", "--seed", str(seed), *(["--instruct", d] if d else []), *[x for i, x in enumerate(extra) if x != "--LANG" and (i == 0 or extra[i - 1] != "--LANG")]],
                input=t.encode(), capture_output=True, timeout=1200)
            r["code"] = p.returncode
            if p.returncode: r["err"] = p.stderr.decode(errors="replace")[-1500:]
            else:
                with wave.open(wav) as w: r["sec"] = round(w.getnframes() / w.getframerate(), 2)
        except Exception as e: r["code"] = -1; r["err"] = str(e)[-500:]
        r["took"] = round(time.time() - t0, 1); log.append(r); print(r, flush=True)
        json.dump(log, open(f"{out}/logk{shard}.json", "w"), ensure_ascii=False, indent=1)

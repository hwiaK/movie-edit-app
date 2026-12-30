"""Voice lab: the sly American narrator, talking fast, four takes each.
usage: fast.py <shard> <shards> <bin dir> <models dir> <out dir>"""
import subprocess, sys, os, json, time, wave
shard, shards = int(sys.argv[1]), int(sys.argv[2]); bind, models, out = sys.argv[3:6]
VD, CV = "qwen-talker-1.7b-voicedesign-Q8_0.gguf", "qwen-talker-1.7b-customvoice-Q8_0.gguf"
T1 = "오늘의 주인공은, 바로 이 남자! 월급날에는 왕이었는데요, 삼 일 만에, 거지가 되었습니다! 어떻게 된 걸까요?"
T2 = "이 남자는 라면을 끓이다가 인생이 바뀌었습니다. 아내가 말했죠. 여보, 그거 내 거야. 남자는 그대로 도망쳤습니다."
F = "Speaks very fast, rapid-fire, with no pauses between sentences. "
# the take the user liked was speaker ryan with the comic direction below; same speaker and direction, now quick
SW = "Pitch swings up and down playfully, exaggerated intonation, sudden jumps, comic timing. "
V = []
for t, T in (("1", T1), ("2", T2)):
    V += [
     (f"r_fast{t}", CV, F, T, ["--speaker", "ryan"]),
     (f"r_sly{t}", CV, F + SW + "Sly, cheeky and smooth.", T, ["--speaker", "ryan"]),
     (f"r_hype{t}", CV, F + SW + "Hyped shorts narrator, energetic, hooks the listener in the first second.", T, ["--speaker", "ryan"]),
     (f"r_dead{t}", CV, F + "Completely serious, confident, deadpan, natural and conversational.", T, ["--speaker", "ryan"]),
     (f"r_en{t}", CV, F + SW + "Sly, cheeky and smooth.", T, ["--speaker", "ryan", "--LANG", "english"]),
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
        json.dump(log, open(f"{out}/logr{shard}.json", "w"), ensure_ascii=False, indent=1)

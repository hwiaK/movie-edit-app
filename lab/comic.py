"""Voice lab: comic voices whose pitch swings up and down, four takes each.
usage: comic.py <shard> <shards> <bin dir> <models dir> <out dir>"""
import subprocess, sys, os, json, time, wave
shard, shards = int(sys.argv[1]), int(sys.argv[2]); bind, models, out = sys.argv[3:6]
VD, CV = "qwen-talker-1.7b-voicedesign-Q8_0.gguf", "qwen-talker-1.7b-customvoice-Q8_0.gguf"
SW = "Pitch swings wildly from very low to very high and back within every sentence, exaggerated sing-song intonation, stretched vowels, sudden jumps, playful comic timing. "
T1 = "자, 여러분! 이게 뭔지 아세요? 바로, 냉장고에 삼 년 동안 있던 김치입니다! 먹어도 될까요? 네, 안 됩니다!"
T2 = "우리 집 고양이는요, 밥 줄 때만 저를 사랑합니다. 진짜예요! 밥그릇이 비면, 갑자기 천사가 돼요. 아이고, 무서워라!"
T3 = "오늘의 주인공은, 바로 이 남자! 월급날에는 왕이었는데요, 삼 일 만에, 거지가 되었습니다! 어떻게 된 걸까요?"
V = [
 ("j_foreign_m", VD, SW + "American man speaking Korean with a funny foreign accent, confident deep voice, absurdly over-dramatic", T1, []),
 ("j_foreign2_m", VD, SW + "Cheerful foreign man reading Korean like a movie trailer, heavy English accent, silly and theatrical", T3, []),
 ("j_aiden", CV, SW, T1, ["--speaker", "aiden"]),
 ("j_ryan", CV, SW, T3, ["--speaker", "ryan"]),
 ("j_comic_m", VD, SW + "Korean male comedian in his thirties, mischievous, hilarious cartoonish storyteller", T3, []),
 ("j_comic_f", VD, SW + "Korean female comedian in her thirties, mischievous, hilarious, cartoonish storyteller", T2, []),
 ("j_pitch_m", VD, SW + "Korean home-shopping showman, fast-talking, slick and ridiculous, over-the-top enthusiasm", T1, []),
 ("j_villain_m", VD, SW + "Goofy cartoon villain, Korean man, nasal, scheming, sneaky low murmurs bursting into high squeals", T2, []),
 ("j_kidshow_m", VD, SW + "Korean children's show host, silly wobbly voice, giggly, bouncing between deep and squeaky", T2, []),
 ("j_byunsa_m", VD, SW + "Old-time Korean silent film narrator, flamboyant, humorous, rolling dramatic delivery", T3, []),
]
os.makedirs(out, exist_ok=True); log = []
for i, (n, model, d, t, extra) in enumerate(V):
    if i % shards != shard: continue
    for seed in (11, 22, 33, 44):
        name = f"{n}-{seed}"; wav = f"{out}/{name}.wav"; t0 = time.time(); r = {"name": name, "text": t}
        try:
            p = subprocess.run([f"{bind}/qwen-tts", "--model", f"{models}/{model}", "--codec", f"{models}/qwen-tokenizer-12hz-Q8_0.gguf",
                "-o", wav, "--lang", "korean", "--max-new", "300", "--seed", str(seed), *(["--instruct", d] if d else []), *extra],
                input=t.encode(), capture_output=True, timeout=1200)
            r["code"] = p.returncode
            if p.returncode: r["err"] = p.stderr.decode(errors="replace")[-1500:]
            else:
                with wave.open(wav) as w: r["sec"] = round(w.getnframes() / w.getframerate(), 2)
        except Exception as e: r["code"] = -1; r["err"] = str(e)[-500:]
        r["took"] = round(time.time() - t0, 1); log.append(r); print(r, flush=True)
        json.dump(log, open(f"{out}/logj{shard}.json", "w"), ensure_ascii=False, indent=1)

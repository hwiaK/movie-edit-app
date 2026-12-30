"""Voice lab: whispering (ASMR) voices and the kinds of voice popular in Korean shorts, three takes each.
usage: trend.py <shard> <shards> <bin dir> <models dir> <out dir>"""
import subprocess, sys, os, json, time, wave
shard, shards = int(sys.argv[1]), int(sys.argv[2]); bind, models, out = sys.argv[3:6]
VD, CV = "qwen-talker-1.7b-voicedesign-Q8_0.gguf", "qwen-talker-1.7b-customvoice-Q8_0.gguf"
A1 = "쉿, 조용히 들어 보세요. 오늘은 귀가 편안해지는 소리를 준비했어요. 눈을 감고, 천천히 숨을 쉬어 보세요."
A2 = "오늘 하루 많이 힘들었죠. 이제 괜찮아요. 아무 생각도 하지 말고, 그냥 편하게 누워 있으면 돼요."
F = "이거 모르면 진짜 손해예요. 한국 사람들은 라면에 치즈를 넣습니다. 처음에는 이상했어요. 그런데 먹어 보니까, 와, 미쳤습니다."
V = [
 ("a_whisper_f", VD, "Young Korean woman whispering ASMR very close to the microphone, entirely unvoiced whisper, breathy, extremely quiet, slow and gentle", A1, []),
 ("a_whisper_m", VD, "Young Korean man whispering ASMR very close to the microphone, entirely unvoiced whisper, breathy, extremely quiet, slow and gentle", A1, []),
 ("a_sleep_f", VD, "Korean woman in her twenties, very soft breathy half-whisper, close to the microphone, sleepy and tender, slow pace with long pauses", A2, []),
 ("a_sleep_m", VD, "Korean man in his late twenties, very soft low breathy half-whisper, close to the microphone, sleepy and comforting, slow pace", A2, []),
 ("t_foreign_m", VD, "American man speaking Korean with a strong English accent, slightly awkward but very confident, deep punchy voice, deadpan comedic narration", F, []),
 ("t_ryan", CV, "", F, ["--speaker", "ryan"]),
 ("t_aiden", CV, "", F, ["--speaker", "aiden"]),
 ("t_tip_f", VD, "Korean woman in her twenties, bubbly bouncy bright voice, fast upbeat life-hack and shopping recommendation shorts narration", "다이소 가면 이건 무조건 사세요! 천 원짜리인데 성능이 미쳤어요. 저는 벌써 세 개째 쓰고 있답니다.", []),
 ("t_fast_m", VD, "Korean man in his thirties, very fast but crisp and precise information shorts narration, energetic, no hesitation", "냉장고에 이걸 넣으면 전기 요금이 줄어듭니다. 방법은 딱 세 가지인데요, 첫 번째만 따라 해도 바로 차이가 납니다.", []),
 ("t_dead_f", VD, "Korean woman in her twenties, deadpan flat dry monotone voice, bored and unimpressed, unintentionally funny", "네, 오늘도 출근했습니다. 일하기 싫네요. 그래도 월급은 받아야 하니까, 일단 앉아 있겠습니다.", []),
 ("t_food_m", VD, "Korean man in his fifties, hearty exaggerated food television show narrator, delighted, rich booming voice, dramatic emphasis", "이야, 이 국물 좀 보십시오! 열두 시간을 푹 고아 낸 진한 맛! 한 숟갈 뜨는 순간, 감탄이 절로 나옵니다.", []),
 ("t_story_f", VD, "Korean woman in her late twenties, telling juicy gossip to a friend, very expressive, suspenseful, conversational", "아니, 내 얘기 좀 들어 봐. 어제 친구 결혼식에 갔는데, 글쎄 거기서 누굴 만났는지 알아? 진짜 소름 돋았잖아.", []),
 ("t_horror_m", VD, "Korean man in his thirties, low eerie hushed voice, horror story narrator, tense, slow, ominous", "그날 밤, 분명히 혼자 있었는데, 누군가 내 이름을 불렀습니다. 뒤를 돌아보니, 문이 조금씩 열리고 있었어요.", []),
 ("t_busan_m", VD, "Korean man in his forties from Busan speaking with a strong Gyeongsang dialect intonation, gruff but friendly", "마, 니 밥은 묵었나? 여 와서 이거 한번 무 봐라. 진짜 억수로 맛있데이. 내가 거짓말하는 거 봤나.", []),
]
os.makedirs(out, exist_ok=True); log = []
for i, (n, model, d, t, extra) in enumerate(V):
    if i % shards != shard: continue
    for seed in (11, 22, 33):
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
        json.dump(log, open(f"{out}/logt{shard}.json", "w"), ensure_ascii=False, indent=1)

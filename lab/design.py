"""Voice lab: invent Korean voices with Qwen3-TTS VoiceDesign, three takes each.
usage: design.py <shard> <shards> <bin dir> <models dir> <out dir>"""
import subprocess, sys, os, json, time, wave
shard, shards = int(sys.argv[1]), int(sys.argv[2])
bind, models, out = sys.argv[3:6]
V = [
 ("f_bright","Korean female in her early twenties, bright cheerful and lively vlogger, natural conversational tone, clear Seoul accent, smiling voice","안녕하세요 여러분! 오늘은 제가 정말 좋아하는 카페에 왔어요. 분위기도 좋고 커피도 진짜 맛있어서, 꼭 소개해 드리고 싶었거든요."),
 ("f_calm","Korean female in her thirties, calm warm narrator, soft and intimate, unhurried, natural breathing, standard Seoul accent","가만히 창밖을 보고 있으면, 마음이 조금씩 편안해집니다. 바쁜 하루였지만, 지금 이 순간만큼은 천천히 쉬어 가도 괜찮아요."),
 ("f_news","Korean female news anchor in her thirties, confident, precise articulation, neutral professional tone, steady pace","오늘 오후부터 전국 대부분 지역에 비가 내리겠습니다. 기온은 어제보다 조금 낮겠고, 바람도 강하게 불 것으로 보입니다."),
 ("f_teacher","Korean female teacher in her thirties, friendly and clear lecturer, explains patiently, warm encouraging intonation","자, 그럼 여기서 중요한 부분을 같이 볼까요? 처음에는 어려워 보여도, 하나씩 따라 하면 누구나 할 수 있어요."),
 ("f_young","Korean female in her early twenties, playful, energetic, high-pitched youthful voice, casual and excited","와, 이거 진짜 대박이에요! 저 어제 처음 봤는데, 너무 귀여워서 하루 종일 이 생각만 했어요."),
 ("f_mature","Korean female in her fifties, warm mature low-pitched voice, gentle storyteller, rich timbre","옛날 어느 마을에, 마음씨 고운 할머니가 살고 있었어요. 할머니는 매일 아침 일찍 일어나서 따뜻한 밥을 지었답니다."),
 ("f_cool","Korean female in her late twenties, low husky cool voice, stylish and relaxed, advertising narration","단순하지만, 오래 기억에 남는 디자인. 매일 쓰는 물건일수록, 조금 더 좋은 걸 고르세요."),
 ("m_docu","Korean male in his forties, deep resonant documentary narrator, serious and calm, slow measured pace","깊은 바닷속에는, 우리가 아직 알지 못하는 세계가 있습니다. 빛이 닿지 않는 그곳에서도, 생명은 조용히 살아갑니다."),
 ("m_friendly","Korean male in his early thirties, friendly casual youtuber, natural conversational speech, medium pitch, relaxed","안녕하세요, 반갑습니다. 오늘은 제가 직접 써 보고 느낀 점을 솔직하게 말씀드릴게요. 생각보다 괜찮더라고요."),
 ("m_news","Korean male news anchor in his forties, authoritative, crisp articulation, neutral professional tone","내일은 전국이 대체로 맑겠습니다. 다만 아침 기온이 크게 떨어지면서, 도로가 얼어붙는 곳이 많겠습니다."),
 ("m_teacher","Korean male lecturer in his thirties, clear and engaging, explains step by step, confident and kind","이 문제는 순서만 알면 아주 쉽습니다. 먼저 조건을 정리하고, 그다음에 하나씩 대입해 보면 됩니다."),
 ("m_young","Korean male in his early twenties, energetic, upbeat, excited sports and game commentary style, bright tone","자, 드디어 시작합니다! 다들 준비되셨나요? 오늘은 정말 역대급 영상이 될 것 같은데요, 바로 가 보시죠!"),
 ("m_soft","Korean male in his late twenties, soft gentle low voice, late-night radio host","오늘 하루도 정말 수고 많으셨어요. 잠들기 전에, 좋은 노래 한 곡 들으면서 편안하게 쉬어 가세요."),
 ("m_senior","Korean male in his sixties, warm wise elderly voice, slightly raspy, slow storyteller","내가 젊었을 때는 말이야, 이 길이 전부 논밭이었어. 세월이 참 빠르지. 그래도 그때 그 시절이 가끔 그립단다."),
 ("c_cute","cute cartoon squirrel character, very high-pitched, playful and adorable voice, speaking Korean","안녕! 나는 숲속에 사는 꼬마 다람쥐야. 오늘은 도토리를 아주 많이 모았어. 우리 같이 놀래?"),
]
os.makedirs(out, exist_ok=True)
log = []
for i, (n, d, t) in enumerate(V):
    if i % shards != shard: continue
    for seed in (11, 22, 33):
        name = f"{n}-{seed}"; wav = f"{out}/{name}.wav"; t0 = time.time()
        r = {"name": name, "text": t}
        try:
            p = subprocess.run([f"{bind}/qwen-tts", "--model", f"{models}/qwen-talker-1.7b-voicedesign-Q8_0.gguf",
                "--codec", f"{models}/qwen-tokenizer-12hz-Q8_0.gguf", "-o", wav, "--lang", "korean", "--max-new", "300",
                "--instruct", d, "--seed", str(seed)], input=t.encode(), capture_output=True, timeout=1500)
            r["code"] = p.returncode
            if p.returncode: r["err"] = p.stderr.decode(errors="replace")[-1500:]
            else:
                with wave.open(wav) as w: r["sec"] = round(w.getnframes() / w.getframerate(), 2)
        except Exception as e: r["code"] = -1; r["err"] = str(e)[-500:]
        r["took"] = round(time.time() - t0, 1)
        log.append(r); print(r, flush=True)
        json.dump(log, open(f"{out}/log{shard}.json", "w"), ensure_ascii=False, indent=1)

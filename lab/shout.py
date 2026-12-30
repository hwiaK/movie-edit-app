"""Voice lab: angry, shouting and strongly projected voices, three takes each.
usage: shout.py <shard> <shards> <bin dir> <models dir> <out dir>"""
import subprocess, sys, os, json, time, wave
shard, shards = int(sys.argv[1]), int(sys.argv[2]); bind, models, out = sys.argv[3:6]
VD, CV = "qwen-talker-1.7b-voicedesign-Q8_0.gguf", "qwen-talker-1.7b-customvoice-Q8_0.gguf"
V = [
 ("s_angry_m", VD, "Korean man in his thirties, furious, shouting at the top of his lungs, explosive anger, loud strained voice", "야! 내가 몇 번을 말했어! 하지 말라고 했잖아! 도대체 왜 사람 말을 안 듣는 거야!", []),
 ("s_angry_f", VD, "Korean woman in her thirties, furious, yelling loudly, sharp piercing angry voice, out of patience", "아니, 지금 장난해요? 제가 분명히 안 된다고 했잖아요! 당장 책임자 나오라고 하세요!", []),
 ("s_scold_m", VD, "Korean man in his sixties, thunderous scolding, booming angry voice from the chest, stern patriarch", "이놈들! 여기가 어디라고 함부로 떠들어! 썩 나가지 못할까! 다시는 내 눈앞에 나타나지 마라!", []),
 ("s_drill_m", VD, "Korean military drill instructor, barking orders, extremely loud, clipped, every syllable punched out", "정신 똑바로 차립니다! 목소리가 작습니다! 지금부터 십 초 안에, 전원 집합합니다! 알겠습니까!", []),
 ("s_orator_m", VD, "Korean man in his forties, powerful orator speaking to a large crowd without a microphone, strong projection from the diaphragm, resonant, every syllable articulated clearly", "여러분! 포기하지 마십시오! 오늘의 이 한 걸음이, 반드시 내일을 바꿉니다! 저는, 끝까지, 믿습니다!", []),
 ("s_orator_f", VD, "Korean woman in her forties, powerful speaker addressing a large hall, strong projection from the diaphragm, resonant, every syllable articulated clearly", "여러분! 포기하지 마십시오! 오늘의 이 한 걸음이, 반드시 내일을 바꿉니다! 저는, 끝까지, 믿습니다!", []),
 ("s_stage_m", VD, "Korean male theatre actor on stage, classical vocal projection, dramatic, deep ringing voice, crisp exaggerated diction", "그대는 정녕 나를 잊었단 말인가! 천 번을 불러도, 만 번을 불러도, 돌아오지 않는 이름이여!", []),
 ("s_stage_f", VD, "Korean female theatre actress on stage, classical vocal projection, dramatic and intense, ringing voice, crisp exaggerated diction", "나를 막을 수 있을 것 같으냐! 이 성문이 무너지는 날까지, 나는 단 한 걸음도 물러서지 않겠다!", []),
 ("s_punch_m", VD, "Korean man in his thirties, loud intense motivational shorts narration, hard-hitting, clearly enunciated word by word, commanding", "딱 잘라 말합니다. 당신이 실패하는 이유는, 재능이 아닙니다. 핑계입니다! 지금 당장, 일어나서, 움직이세요!", []),
 ("s_caster_m", VD, "Korean male sports commentator screaming with excitement at a last-second goal, voice at maximum intensity", "슛! 골! 골입니다! 믿을 수가 없습니다! 마지막 일 초를 남기고, 경기를 뒤집었습니다!", []),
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
        json.dump(log, open(f"{out}/logs{shard}.json", "w"), ensure_ascii=False, indent=1)

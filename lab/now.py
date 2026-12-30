"""Today's voices (Supertonic 3) read the same sentences, plus one neutral clip per voice as a tone reference. usage: now.py <shard> <shards> <out>"""
import sys, json, time
from supertonic import TTS
shard, shards, out = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3]
REF = "안녕하세요. 오늘은 여러분께 들려드리고 싶은 이야기가 하나 있어요. 천천히 들어 보시고, 마음에 드셨다면 다음에도 꼭 다시 찾아와 주세요."
t = TTS(model="supertonic-3"); log = []
for i, v in enumerate(json.load(open("lab/voices.json"))):
    if i % shards != shard: continue
    st = t.get_voice_style(v["now"])
    for name, text in ((f"now-{v['id']}", v["text"]), (f"ref-{v['now']}", REF)):
        t0 = time.time(); w, d = t.synthesize(text, voice_style=st, lang="ko"); t.save_audio(w, f"{out}/{name}.wav")
        log.append({"name": name, "text": text, "sec": round(float(d[0]), 2), "took": round(time.time() - t0, 1), "code": 0}); print(log[-1], flush=True)
json.dump(log, open(f"{out}/logn{shard}.json", "w"), ensure_ascii=False, indent=1)

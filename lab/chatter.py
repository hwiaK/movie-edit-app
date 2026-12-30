"""Voice lab, second model: Chatterbox Multilingual reads the 15 trial sentences.
s-* copies the tone of today's Supertonic voice, q-* the tone of the Qwen take, d-* is Chatterbox's own voice.
usage: chatter.py <shard> <shards> <dir with now-*.wav, ref-*.wav> <Qwen takes dir> <out dir>"""
import sys, os, json, time, inspect, glob, random
import torch, soundfile as sf
from chatterbox.mtl_tts import ChatterboxMultilingualTTS as C
shard, shards = int(sys.argv[1]), int(sys.argv[2]); refs, takes, out = sys.argv[3:6]
P = json.load(open("lab/voices.json"))
torch.set_num_threads(os.cpu_count())
kw = {"t3_model": "v3"} if "t3_model" in inspect.signature(C.from_pretrained).parameters else {}
m = C.from_pretrained(device="cpu", **kw)
log = []
def gen(name, text, ref, seed):
    r = {"name": name, "text": text, "model": kw.get("t3_model", "v2"), "code": 0}; t = time.time()
    try:
        torch.manual_seed(seed); random.seed(seed)
        w = m.generate(text, language_id="ko", **({"audio_prompt_path": ref} if ref else {}))
        sf.write(f"{out}/{name}.wav", w.squeeze().cpu().numpy(), m.sr); r["sec"] = round(w.shape[-1] / m.sr, 2)
    except Exception as e: r["code"] = -1; r["err"] = repr(e)[-800:]
    r["took"] = round(time.time() - t, 1); log.append(r); print(r, flush=True)
    json.dump(log, open(f"{out}/logc{shard}.json", "w"), ensure_ascii=False, indent=1)
for i, v in enumerate(P):
    if i % shards != shard: continue
    gen(f"d-{v['id']}", v["text"], None, 1)   # one per shard, first, while the built-in voice is still loaded
    break
for i, v in enumerate(P):
    if i % shards != shard: continue
    for seed in (1, 2):
        gen(f"s-{v['id']}-{seed}", v["text"], f"{refs}/ref-{v['now']}.wav", seed)
        gen(f"q-{v['id']}-{seed}", v["text"], f"{takes}/{v['id']}-{v['take']}.flac", seed)

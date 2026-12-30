"""Voice lab, third model: VoxCPM2 (Apache 2.0). Voices made from a description, plus two that start from our own Qwen take.
usage: vox.py <shard> <shards> <model dir> <out dir>"""
import sys, os, json, time, random
import numpy as np, torch, soundfile as sf
from voxcpm import VoxCPM
shard, shards = int(sys.argv[1]), int(sys.argv[2]); mdir, out = sys.argv[3:5]
T1 = "오늘의 주인공은, 바로 이 남자! 월급날에는 왕이었는데요, 삼 일 만에, 거지가 되었습니다! 어떻게 된 걸까요?"
T2 = "이 남자는 라면을 끓이다가 인생이 바뀌었습니다. 아내가 말했죠. 여보, 그거 내 거야. 남자는 그대로 도망쳤습니다."
T3 = "여러분, 이거 진짜 저만 알고 싶었는데요. 딱 한 번만 써 보면, 절대 예전으로 못 돌아갑니다."
T4 = "그날 밤, 아무도 없는 집에서 전화가 울렸습니다. 그런데 화면에 뜬 이름은, 바로 제 이름이었습니다."
REF = "lab/out5/j_ryan-22.flac"
V = [
 ("v_sly", "A middle-aged American man with a deep raspy voice, sly and playful, pitch dropping low then jumping high, fast comic storytelling", T1, None),
 ("v_trailer", "A man with a very deep resonant voice, over-dramatic movie trailer narrator telling a silly story, tongue in cheek, brisk", T1, None),
 ("v_cartoon", "A lively cartoon narrator, middle-aged man, elastic voice, big ups and downs, mischievous, fast", T1, None),
 ("v_showman", "A charismatic circus showman, male, booming and theatrical, teasing the audience", T1, None),
 ("v_uncle", "A funny Korean man in his forties, husky warm voice, telling gossip with a grin, quick and natural", T2, None),
 ("v_dry", "A dry-witted man, low relaxed voice, nature documentary narrator being sarcastic, natural pace", T2, None),
 ("v_giggle", "A young man barely holding back his laughter, bright and cheeky, fast conversational", T2, None),
 ("v_granny", "A witty old woman with a crackly voice, telling a funny story, full of character", T2, None),
 ("v_sultry", "A woman in her thirties with a low husky alluring voice, relaxed and confident, close to the microphone", T3, None),
 ("v_host", "A stylish woman in her twenties, bright clear voice with a smile, natural vlog talk, quick", T3, None),
 ("v_warm", "A man in his thirties with a deep velvety voice, warm and intimate, calm radio host", T3, None),
 ("v_seller", "An excited home shopping host, male, energetic and persuasive, fast", T3, None),
 ("v_ghost", "A man with a low breathy voice, slow suspenseful ghost story teller, almost whispering", T4, None),
 ("v_noir", "A gravelly film noir detective, male, tired, low and cool", T4, None),
 ("v_like42", "fast, sly, playful, pitch swinging low and high", T1, REF),
 ("v_like42b", "fast, sly, playful, pitch swinging low and high", T2, REF),
]
os.makedirs(out, exist_ok=True); torch.set_num_threads(os.cpu_count()); log = []
m = VoxCPM.from_pretrained(mdir, load_denoiser=False, optimize=False, device="cpu")
sr = m.tts_model.sample_rate
mine = V[shard::shards]
for seed in (11, 22, 33):   # every voice once before second takes, so a timeout still leaves one of each
    for n, d, t, ref in mine:
        name = f"{n}-{seed}"; r = {"name": name, "text": t, "code": 0}; t0 = time.time()
        try:
            torch.manual_seed(seed); random.seed(seed); np.random.seed(seed)
            w = m.generate(text=f"({d}){t}", reference_wav_path=ref, cfg_value=2.0, inference_timesteps=10, max_len=200, retry_badcase=False)
            sf.write(f"{out}/{name}.wav", w, sr); r["sec"] = round(len(w) / sr, 2)
        except Exception as e: r["code"] = -1; r["err"] = repr(e)[-800:]
        r["took"] = round(time.time() - t0, 1); log.append(r); print(r, flush=True)
        json.dump(log, open(f"{out}/logv{shard}.json", "w"), ensure_ascii=False, indent=1)

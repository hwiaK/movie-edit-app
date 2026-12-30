"""Picks 3D stickers from Microsoft's Fluent Emoji (MIT licence, npm @lobehub/fluent-emoji-3d) and writes
src/renderer/model/stickers3d.json: [{id, ch, name, group, data}] with the pictures inside as base64 WebP
(so exporting never hits "tainted canvas" and templates need no extra files).
Run: python3 scripts/fetch-stickers.py"""
import base64, io, json, os, tarfile, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIST = {
 '하트': '💖 반짝 하트,💗 커지는 하트,💓 두근 하트,💕 하트 두 개,💞 도는 하트,💘 화살 하트,💝 리본 하트,💟 하트 표시,❤️ 빨간 하트,🩷 분홍 하트,🧡 주황 하트,💛 노란 하트,💚 초록 하트,🩵 하늘 하트,💙 파란 하트,💜 보라 하트,🖤 검은 하트,🤍 흰 하트,🤎 갈색 하트,💔 깨진 하트,❤️‍🔥 불타는 하트,❤️‍🩹 반창고 하트,💌 러브레터,💋 입술,🫶 손하트,😻 하트 고양이,🥰 사랑 가득,😍 하트 눈,😘 뽀뽀',
 '표정': '😀 활짝,😁 히죽,😂 웃겨서 눈물,🤣 데굴데굴,😊 흐뭇,😇 천사,🙂 미소,🙃 거꾸로,😉 윙크,😋 맛있어,😜 메롱,🤪 정신없음,🤩 별 눈,🥳 파티,😎 멋짐,🤓 공부벌레,🧐 돋보기 눈,🤔 고민,🤨 의심,😏 씨익,😒 못마땅,🙄 눈 굴림,😬 이런,🤭 어머,🤫 쉿,🫣 살짝 보기,🫢 헉,😮 오,😲 깜짝,😱 비명,🤯 머리 펑,😳 당황,🥺 간절,🥹 울컥,😢 눈물,😭 펑펑,😤 흥,😡 화남,🤬 욕,😵‍💫 어질,🥴 헤롱,😴 쿨쿨,🤤 침,🤢 울렁,🤮 우웩,🤧 재채기,😷 마스크,🥵 더워,🥶 추워,🫠 녹는 중,🫡 경례,🤗 포옹,🤑 돈 눈,🤠 카우보이,😈 장난 악마,👻 유령,💀 해골,👽 외계인,🤖 로봇,💩 똥,🤡 광대,🙈 못 봐,🙉 못 들어,🙊 말 못 해',
 '손': '👍 최고,👎 별로,👏 박수,🙌 만세,🙏 부탁,👋 안녕,✌️ 브이,🤞 행운,🤟 사랑해,🤘 록,👌 오케이,🤌 꼬집,🫰 손가락 하트,☝️ 하나,👆 위로,👇 아래로,👉 오른쪽,👈 왼쪽,🫵 너,✋ 멈춤,👊 주먹,✊ 불끈,🤝 악수,💪 힘,✍️ 쓰기,👀 눈,👂 귀,🧠 두뇌',
 '강조': '✨ 반짝반짝,⭐ 별,🌟 빛나는 별,💫 도는 별,🔥 불,💥 쾅,💯 백점,💢 짜증,💦 땀,💨 슝,💤 졸려,❗ 느낌표,❓ 물음표,‼️ 느낌표 둘,⁉️ 느낌 물음,✅ 체크,❌ 엑스,⭕ 동그라미,⚠️ 주의,🚫 금지,🚨 사이렌,📢 확성기,🔔 종,💡 전구,🎯 과녁,📌 압정,📍 위치,🔍 돋보기,🔑 열쇠,🔒 자물쇠,⏰ 알람,⏳ 모래시계,💬 말풍선,💭 생각,🗯️ 외침,➡️ 오른쪽 화살,⬅️ 왼쪽 화살,⬆️ 위 화살,⬇️ 아래 화살,🔄 새로고침,🆕 새것,🆗 오케이,🥇 금메달,🥈 은메달,🥉 동메달,🏆 트로피,👑 왕관,💎 보석,💰 돈주머니,💵 지폐,💸 날아가는 돈,🪙 동전,📈 오름,📉 내림',
 '공부·일': '📚 책더미,📖 펼친 책,📝 메모,✏️ 연필,🖊️ 펜,📎 클립,📅 달력,📊 막대그래프,📋 클립보드,📁 폴더,💻 노트북,🖥️ 컴퓨터,⌨️ 자판,🖱️ 마우스,📱 휴대폰,📞 전화,📧 메일,🎓 학사모,🏫 학교,🧪 시험관,🔬 현미경,🔧 렌치,🔨 망치,⚙️ 톱니,🧩 퍼즐,📷 카메라,📸 찰칵,🎥 촬영기,🎬 슬레이트,🎤 마이크,🎧 헤드폰',
 '음악·놀이': '🎵 음표,🎶 음표들,🎸 기타,🎹 피아노,🥁 드럼,🎻 바이올린,🎺 트럼펫,🎷 색소폰,📻 라디오,🎮 게임기,🎲 주사위,🎨 팔레트,⚽ 축구,🏀 농구,⚾ 야구,🎾 테니스,🏋️ 역도,🚴 자전거,🏊 수영,🎉 폭죽,🎊 박 터짐,🎈 풍선,🎁 선물,🎂 케이크,🎀 리본,🎄 트리,🎃 호박,🎆 불꽃놀이,🪩 미러볼',
 '음식': '🍔 햄버거,🍕 피자,🍟 감자튀김,🌭 핫도그,🍜 라면,🍚 밥,🍣 초밥,🍗 닭다리,🥩 고기,🍳 계란 프라이,🥐 크루아상,🍞 식빵,🥗 샐러드,🍓 딸기,🍑 복숭아,🍎 사과,🍌 바나나,🍇 포도,🍉 수박,🍋 레몬,🥑 아보카도,🍒 체리,🍰 조각 케이크,🧁 컵케이크,🍩 도넛,🍪 쿠키,🍫 초콜릿,🍬 사탕,🍭 막대사탕,🍦 아이스크림,🍿 팝콘,☕ 커피,🧋 버블티,🥤 음료,🍺 맥주,🍷 와인,🥂 건배',
 '동물·자연': '🐶 강아지,🐱 고양이,🐰 토끼,🐻 곰,🐼 판다,🐨 코알라,🐯 호랑이,🦁 사자,🐷 돼지,🐸 개구리,🐵 원숭이,🐥 병아리,🐧 펭귄,🦊 여우,🐹 햄스터,🦄 유니콘,🐳 고래,🐬 돌고래,🐢 거북이,🦋 나비,🐝 꿀벌,🐾 발자국,🌸 벚꽃,🌹 장미,🌻 해바라기,🌷 튤립,💐 꽃다발,🍀 네잎클로버,🌿 풀잎,🍁 단풍,🌴 야자수,🌵 선인장,🌈 무지개,☀️ 해,🌙 달,☁️ 구름,⚡ 번개,❄️ 눈송이,☔ 우산,🌊 파도,🌍 지구',
 '여행·탈것': '✈️ 비행기,🚗 자동차,🚕 택시,🚌 버스,🚲 자전거,🛵 스쿠터,🚀 로켓,🛸 비행접시,⛵ 돛단배,🚢 배,🚄 고속열차,🏠 집,🏢 빌딩,🏖️ 해변,⛺ 텐트,🏔️ 산,🗺️ 지도,🧳 여행 가방,🎒 배낭,🕶️ 선글라스,👒 모자,👟 운동화,👜 가방,💄 립스틱,💍 반지',
}
meta = json.load(urllib.request.urlopen('https://registry.npmjs.org/@lobehub%2Ffluent-emoji-3d/1.1.0'))
assert meta['license'] == 'MIT'
tar = tarfile.open(fileobj=io.BytesIO(urllib.request.urlopen(meta['dist']['tarball']).read()))
names = {os.path.basename(m.name)[:-5]: m for m in tar.getmembers() if m.name.endswith('.webp')}
out, seen = [], set()
for group, items in LIST.items():
    for it in items.split(','):
        ch, name = it.split(' ', 1)
        code = '-'.join(f'{ord(c):x}' for c in ch)
        key = next((k for k in (code, code.replace('-fe0f', ''), code + '-fe0f') if k in names), None)
        if not key:
            print('no picture for', ch, name, code); continue
        if key in seen:
            print('twice', ch, name); continue
        seen.add(key)
        out.append({'id': '3d-' + key, 'ch': ch, 'name': name, 'group': group, 'data': base64.b64encode(tar.extractfile(names[key]).read()).decode()})
with open(os.path.join(ROOT, 'src/renderer/model/stickers3d.json'), 'w') as fh:
    fh.write('[\n' + ',\n'.join(json.dumps(o, ensure_ascii=False) for o in out) + '\n]\n')
print(len(out), 'stickers', os.path.getsize(os.path.join(ROOT, 'src/renderer/model/stickers3d.json')) // 1024, 'KB')

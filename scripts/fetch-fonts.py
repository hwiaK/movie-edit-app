"""Downloads the bundled free (SIL Open Font License) fonts from Google Fonts,
converts them to woff2 and writes src/renderer/public/fonts + fonts.css + model/fontList.ts.
Run: python3 scripts/fetch-fonts.py  (needs: pip install fonttools brotli)"""
import json, os, re, tarfile, urllib.request, urllib.parse, io
from fontTools.ttLib import TTFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'src/renderer/public/fonts')
os.makedirs(OUT, exist_ok=True)

# (family, weights, label, group, fallback)
FONTS = [
  # Korean
  ('Noto Sans KR', [400, 700, 900], '노토 산스 (고딕)', 'ko', 'sans-serif'),
  ('Noto Serif KR', [400, 700], '노토 세리프 (명조)', 'ko', 'serif'),
  ('Nanum Gothic', [400, 800], '나눔고딕', 'ko', 'sans-serif'),
  ('Nanum Myeongjo', [400, 800], '나눔명조', 'ko', 'serif'),
  ('Gothic A1', [400, 700, 900], '고딕 A1', 'ko', 'sans-serif'),
  ('IBM Plex Sans KR', [400, 700], 'IBM 플렉스 산스', 'ko', 'sans-serif'),
  ('Gowun Dodum', [400], '고운돋움', 'ko', 'sans-serif'),
  ('Gowun Batang', [400, 700], '고운바탕', 'ko', 'serif'),
  ('Song Myung', [400], '송명', 'ko', 'serif'),
  ('Black Han Sans', [400], '검은고딕', 'ko', 'sans-serif'),
  ('Do Hyeon', [400], '도현', 'ko', 'sans-serif'),
  ('Jua', [400], '주아', 'ko', 'sans-serif'),
  ('Sunflower', [300, 700], '해바라기', 'ko', 'sans-serif'),
  ('Dongle', [400, 700], '동글', 'ko', 'sans-serif'),
  ('Orbit', [400], '오르빗', 'ko', 'sans-serif'),
  ('Gugi', [400], '구기', 'ko', 'sans-serif'),
  ('Stylish', [400], '스타일리시', 'ko', 'sans-serif'),
  ('Yeon Sung', [400], '연성', 'ko', 'cursive'),
  ('Nanum Pen Script', [400], '나눔손글씨 펜', 'ko', 'cursive'),
  ('Nanum Brush Script', [400], '나눔손글씨 붓', 'ko', 'cursive'),
  ('Gaegu', [400, 700], '개구', 'ko', 'cursive'),
  ('Gamja Flower', [400], '감자꽃', 'ko', 'cursive'),
  ('Poor Story', [400], '푸어 스토리', 'ko', 'cursive'),
  ('Hi Melody', [400], '하이멜로디', 'ko', 'cursive'),
  ('Single Day', [400], '싱글데이', 'ko', 'cursive'),
  ('Cute Font', [400], '귀여운 글꼴', 'ko', 'cursive'),
  ('East Sea Dokdo', [400], '동해독도', 'ko', 'cursive'),
  ('Dokdo', [400], '독도', 'ko', 'cursive'),
  ('Kirang Haerang', [400], '기랑해랑', 'ko', 'cursive'),
  ('Black And White Picture', [400], '흑백사진', 'ko', 'sans-serif'),
  ('Bagel Fat One', [400], '베이글', 'ko', 'sans-serif'),
  ('Nanum Gothic Coding', [400, 700], '나눔고딕코딩', 'ko', 'monospace'),
  ('Asta Sans', [400, 800], '아스타 산스', 'ko', 'sans-serif'),
  ('Hahmlet', [400, 800], '함렛', 'ko', 'serif'),
  ('Diphylleia', [400], '산하엽', 'ko', 'serif'),
  ('Grandiflora One', [400], '큰꽃', 'ko', 'serif'),
  ('Gasoek One', [400], '가석', 'ko', 'sans-serif'),
  ('Moirai One', [400], '모이라이 (줄무늬)', 'ko', 'sans-serif'),
  # Latin
  ('Bebas Neue', [400], 'Bebas Neue', 'en', 'sans-serif'),
  ('Anton', [400], 'Anton', 'en', 'sans-serif'),
  ('Oswald', [400, 700], 'Oswald', 'en', 'sans-serif'),
  ('Montserrat', [400, 800], 'Montserrat', 'en', 'sans-serif'),
  ('Poppins', [400, 700], 'Poppins', 'en', 'sans-serif'),
  ('Archivo Black', [400], 'Archivo Black', 'en', 'sans-serif'),
  ('Lilita One', [400], 'Lilita One', 'en', 'sans-serif'),
  ('Fredoka', [400, 700], 'Fredoka', 'en', 'sans-serif'),
  ('Righteous', [400], 'Righteous', 'en', 'sans-serif'),
  ('Bungee', [400], 'Bungee', 'en', 'sans-serif'),
  ('Bangers', [400], 'Bangers', 'en', 'cursive'),
  ('Rubik Mono One', [400], 'Rubik Mono One', 'en', 'sans-serif'),
  ('Monoton', [400], 'Monoton', 'en', 'cursive'),
  ('Press Start 2P', [400], 'Press Start 2P', 'en', 'monospace'),
  ('Playfair Display', [400, 700], 'Playfair Display', 'en', 'serif'),
  ('Abril Fatface', [400], 'Abril Fatface', 'en', 'serif'),
  ('Cinzel', [400, 700], 'Cinzel', 'en', 'serif'),
  ('Lobster', [400], 'Lobster', 'en', 'cursive'),
  ('Pacifico', [400], 'Pacifico', 'en', 'cursive'),
  ('Dancing Script', [400, 700], 'Dancing Script', 'en', 'cursive'),
  ('Great Vibes', [400], 'Great Vibes', 'en', 'cursive'),
  ('Caveat', [400, 700], 'Caveat', 'en', 'cursive'),
  ('Permanent Marker', [400], 'Permanent Marker', 'en', 'cursive'),
  ('Shadows Into Light', [400], 'Shadows Into Light', 'en', 'cursive'),
  ('Luckiest Guy', [400], 'Luckiest Guy', 'en', 'sans-serif'),
  ('Titan One', [400], 'Titan One', 'en', 'sans-serif'),
  ('Chango', [400], 'Chango', 'en', 'sans-serif'),
  ('Baloo 2', [700], 'Baloo 2', 'en', 'sans-serif'),
  ('Alfa Slab One', [400], 'Alfa Slab One', 'en', 'sans-serif'),
  ('Black Ops One', [400], 'Black Ops One', 'en', 'sans-serif'),
  ('Russo One', [400], 'Russo One', 'en', 'sans-serif'),
  ('Audiowide', [400], 'Audiowide', 'en', 'sans-serif'),
  ('Orbitron', [700], 'Orbitron', 'en', 'sans-serif'),
  ('Satisfy', [400], 'Satisfy', 'en', 'cursive'),
  ('Sacramento', [400], 'Sacramento', 'en', 'cursive'),
  ('Allura', [400], 'Allura', 'en', 'cursive'),
  ('Kaushan Script', [400], 'Kaushan Script', 'en', 'cursive'),
  ('Yellowtail', [400], 'Yellowtail', 'en', 'cursive'),
  ('Cookie', [400], 'Cookie', 'en', 'cursive'),
  ('Amatic SC', [700], 'Amatic SC', 'en', 'cursive'),
  ('Indie Flower', [400], 'Indie Flower', 'en', 'cursive'),
  ('Gloria Hallelujah', [400], 'Gloria Hallelujah', 'en', 'cursive'),
  ('Creepster', [400], 'Creepster', 'en', 'sans-serif'),
  ('Special Elite', [400], 'Special Elite', 'en', 'sans-serif'),
  ('VT323', [400], 'VT323', 'en', 'sans-serif'),
  ('Silkscreen', [400], 'Silkscreen', 'en', 'sans-serif'),
  ('Shrikhand', [400], 'Shrikhand', 'en', 'sans-serif'),
  ('Fugaz One', [400], 'Fugaz One', 'en', 'sans-serif'),
  ('Sigmar One', [400], 'Sigmar One', 'en', 'sans-serif'),
  ('Unbounded', [800], 'Unbounded', 'en', 'sans-serif'),
  ('DM Serif Display', [400], 'DM Serif Display', 'en', 'serif'),
  ('Cormorant Garamond', [600], 'Cormorant Garamond', 'en', 'serif'),
  ('Italiana', [400], 'Italiana', 'en', 'serif'),
  ('Rubik Bubbles', [400], 'Rubik Bubbles', 'en', 'sans-serif'),
  ('Rubik Wet Paint', [400], 'Rubik Wet Paint', 'en', 'sans-serif'),
  ('Bungee Shade', [400], 'Bungee Shade', 'en', 'sans-serif'),
  ('Climate Crisis', [400], 'Climate Crisis', 'en', 'sans-serif'),
  ('Limelight', [400], 'Limelight', 'en', 'sans-serif'),
  ('Rye', [400], 'Rye', 'en', 'serif'),
  ('Faster One', [400], 'Faster One', 'en', 'sans-serif'),
  ('Knewave', [400], 'Knewave', 'en', 'cursive'),
  ('Mansalva', [400], 'Mansalva', 'en', 'cursive'),
]

# Free Korean fonts that are not on Google Fonts, from npm. All SIL OFL 1.1 (checked in each package's licence field):
# KERIS 학교안심 (copyright.keris.or.kr), 우아한형제들 (woowahan.com/fonts), NAVER (hangeul.naver.com), LINE Seed, KCC, RIDI, 대화제약, Neo둥근모, Pretendard, Wanted Sans, Galmuri.
# (npm package, css family, label, fallback, {weight: file})
K = 'package/'
def keris(pkg, label, fb='sans-serif', **w):
    en = pkg.capitalize()
    return ('@kfonts/hakgyoansim-' + pkg, 'Hakgyoansim ' + en, '학교안심 ' + label, fb,
            {int(k[1:]): f'{K}Hakgyoansim{en}{v}.woff2' for k, v in w.items()})
NPM = [
  ('pretendard', 'Moa Pretendard', '프리텐다드', 'sans-serif', {400: K + 'dist/web/static/woff2/Pretendard-Regular.woff2', 800: K + 'dist/web/static/woff2/Pretendard-ExtraBold.woff2'}),
  ('wanted-sans', 'Wanted Sans', '원티드 산스', 'sans-serif', {800: K + 'fonts/webfonts/static/complete/woff2/WantedSans-ExtraBold.woff2'}),
  ('@kfonts/line-seed-sans-kr', 'LINE Seed Sans KR', '라인 씨드', 'sans-serif', {400: K + 'LINESeedKR-Rg.woff2', 700: K + 'LINESeedKR-Bd.woff2'}),
  ('@kfonts/nanum-square', 'NanumSquare', '나눔스퀘어', 'sans-serif', {400: K + 'NanumSquareR.woff2', 800: K + 'NanumSquareEB.woff2'}),
  ('@kfonts/nanum-square-round', 'NanumSquareRound', '나눔스퀘어 라운드', 'sans-serif', {400: K + 'NanumSquareRoundR.woff2', 800: K + 'NanumSquareRoundEB.woff2'}),
  ('@kfonts/nanum-barun-pen', 'NanumBarunpen', '나눔바른펜', 'cursive', {700: K + 'NanumBarunpenB.woff2'}),
  ('@kfonts/maruburi', 'MaruBuri', '마루 부리', 'serif', {400: K + 'MaruBuri-Regular.woff2', 700: K + 'MaruBuri-Bold.woff2'}),
  ('@kfonts/ridi-batang', 'RIDIBatang', '리디바탕', 'serif', {400: K + 'RIDIBatang.woff2'}),
  ('@kfonts/kcc-hanbit', 'KCC-Hanbit', 'KCC 한빛', 'sans-serif', {400: K + 'KCC-Hanbit.woff2'}),
  ('@kfonts/bm-euljiro', 'BM EULJIRO', '을지로', 'sans-serif', {400: K + 'BMEULJIROTTF.woff2'}),
  ('@kfonts/bm-euljiro-10years-later', 'BM Euljiro 10 years later', '을지로 10년후 (낡은 글씨)', 'sans-serif', {400: K + 'BMEuljiro10yearslater.woff2'}),
  ('@kfonts/bm-hanna-pro', 'BM HANNA Pro', '한나 Pro', 'sans-serif', {400: K + 'BMHANNAPro.woff2'}),
  ('@kfonts/bm-hanna-11yrs', 'BM HANNA 11yrs old', '한나는 열한살', 'sans-serif', {400: K + 'BMHANNA_11yrs_ttf.woff2'}),
  ('@kfonts/bm-hanna-air', 'BM HANNA Air', '한나 Air (얇은)', 'sans-serif', {400: K + 'BMHANNAAir_ttf.woff2'}),
  ('@kfonts/daehwa-nanum', 'Daehwa Nanum', '대화나눔', 'sans-serif', {400: K + 'daehwa-nanum-regular.woff2', 700: K + 'daehwa-nanum-bold.woff2'}),
  ('@kfonts/neodgm', 'NeoDunggeunmo', '둥근모 (도트)', 'monospace', {400: K + 'neodgm.woff2'}),
  ('galmuri', 'Galmuri11', '갈무리 (도트)', 'monospace', {400: K + 'dist/Galmuri11.woff2', 700: K + 'dist/Galmuri11-Bold.woff2'}),
  keris('bareonbatang', '바른바탕', 'serif', w400='R', w700='B'),
  keris('bareondotum', '바른돋움', w400='R', w700='B'),
  keris('santteutbatang', '산뜻바탕', 'serif', w400='M'),
  keris('santteutdotum', '산뜻돋움', w400='M'),
  keris('godeunjemok', '곧은제목', w400='M', w700='B'),
  keris('bombanghak', '봄방학', 'cursive', w400='R'),
  keris('bunpil', '분필', 'cursive', w400='R'),
  keris('butpen', '붓펜', 'cursive', w400='M', w700='B'),
  keris('doldam', '돌담', 'cursive', w400='M', w700='B'),
  keris('dotbogi', '돋보기', w400='R'),
  keris('eunhasu', '은하수', 'cursive', w400='R'),
  keris('gaeulsopung', '가을소풍', 'cursive', w400='L', w700='B'),
  keris('ggooreogi', '꾸러기', 'cursive', w400='R'),
  keris('jeomsimsigan', '점심시간', w400='B'),
  keris('jiugae', '지우개', w400='R'),
  keris('kkokkoma', '꼬꼬마', 'cursive', w400='R'),
  keris('kkwabaegi', '꽈배기', w400='R'),
  keris('kossuyeom', '콧수염', w400='R'),
  keris('mabeopsa', '마법사', w400='R'),
  keris('malgeunnal', '맑은날', w400='M', w700='B'),
  keris('moheomga', '모험가', w400='R', w700='B'),
  keris('monggeulmonggeul', '몽글몽글', w400='R'),
  keris('mulgyeol', '물결', w400='R', w700='B'),
  keris('namu', '나무', w400='R'),
  keris('rikodeo', '리코더', w400='R'),
  keris('samulham', '사물함', w400='R'),
  keris('sonagi', '소나기', w400='R'),
  keris('ttwimteul', '뜀틀', w400='R'),
  keris('tuho', '투호', 'cursive', w400='R'),
  keris('undongjang', '운동장', w400='L'),
  keris('usan', '우산', 'cursive', w400='R'),
  keris('wooju', '우주', w400='R'),
  keris('yeohaeng', '여행', w400='R'),
]

# kinds shown as filters in the font picker (Korean fonts)
CATS = {
  'title': 'Black Han Sans|Do Hyeon|Gugi|Black And White Picture|Bagel Fat One|Gasoek One|Moirai One|BM EULJIRO|BM Euljiro 10 years later|BM HANNA Pro|BM HANNA 11yrs old|Daehwa Nanum|KCC-Hanbit|Dokdo|East Sea Dokdo|Hakgyoansim Godeunjemok|Hakgyoansim Dotbogi|Hakgyoansim Jiugae|Hakgyoansim Kossuyeom|Hakgyoansim Moheomga|Hakgyoansim Mulgyeol|Hakgyoansim Namu|Hakgyoansim Rikodeo|Hakgyoansim Samulham|Hakgyoansim Sonagi|Hakgyoansim Ttwimteul|Hakgyoansim Undongjang|Hakgyoansim Yeohaeng|Hakgyoansim Kkwabaegi|NeoDunggeunmo|Galmuri11',
  'cute': 'Jua|Dongle|Stylish|Yeon Sung|Single Day|Cute Font|Kirang Haerang|Poor Story|Gaegu|Sunflower|NanumSquareRound|Hakgyoansim Bombanghak|Hakgyoansim Jeomsimsigan|Hakgyoansim Mabeopsa|Hakgyoansim Malgeunnal|Hakgyoansim Monggeulmonggeul|Hakgyoansim Wooju|Orbit',
  'hand': 'Nanum Pen Script|Nanum Brush Script|Gamja Flower|Hi Melody|NanumBarunpen|Hakgyoansim Bunpil|Hakgyoansim Butpen|Hakgyoansim Doldam|Hakgyoansim Eunhasu|Hakgyoansim Gaeulsopung|Hakgyoansim Ggooreogi|Hakgyoansim Kkokkoma|Hakgyoansim Tuho|Hakgyoansim Usan',
  'serif': 'Noto Serif KR|Nanum Myeongjo|Gowun Batang|Song Myung|Hahmlet|Diphylleia|Grandiflora One|MaruBuri|RIDIBatang|Hakgyoansim Bareonbatang|Hakgyoansim Santteutbatang',
}
CAT = {f: c for c, l in CATS.items() for f in l.split('|')}
FEATURED = ['Moa Pretendard', 'Wanted Sans', 'LINE Seed Sans KR', 'NanumSquare']

css = []
entries = []
for fam, weights, label, group, fb in FONTS:
    q = urllib.parse.quote_plus(fam) + ':wght@' + ';'.join(str(w) for w in weights)
    url = 'https://fonts.googleapis.com/css2?family=' + q
    txt = urllib.request.urlopen(url).read().decode()
    faces = re.findall(r"font-weight: (\d+);\s*src: url\((\S+?)\) format\('truetype'\)", txt)
    if not faces:  # Google stopped serving static files for this family: keep the copies we already have
        slug0 = re.sub(r'[^a-z0-9]+', '-', fam.lower()).strip('-')
        faces = [(str(w), '') for w in weights if os.path.exists(os.path.join(OUT, f'{slug0}-{w}.woff2'))]
    if not faces:
        print('!! no faces for', fam); continue
    for w, furl in faces:
        slug = re.sub(r'[^a-z0-9]+', '-', fam.lower()).strip('-') + f'-{w}'
        dst = os.path.join(OUT, slug + '.woff2')
        if not os.path.exists(dst):
            data = urllib.request.urlopen(furl).read()
            f = TTFont(io.BytesIO(data))
            f.flavor = 'woff2'
            f.save(dst)
        css.append(f"@font-face {{ font-family: '{fam}'; font-weight: {w}; font-style: normal; font-display: block; src: url('./fonts/{slug}.woff2') format('woff2'); }}")
    entries.append({'name': label, 'family': fam, 'value': f'"{fam}", {fb}', 'group': group})
    print('ok', fam, [w for w, _ in faces])

for pkg, fam, label, fb, files in NPM:
    tar = None
    for w, inner in files.items():
        slug = re.sub(r'[^a-z0-9]+', '-', fam.lower()).strip('-') + f'-{w}'
        dst = os.path.join(OUT, slug + '.woff2')
        if not os.path.exists(dst):
            if tar is None:
                meta = json.load(urllib.request.urlopen('https://registry.npmjs.org/' + pkg.replace('/', '%2F') + '/latest'))
                assert 'OFL' in str(meta.get('license')), (pkg, meta.get('license'))
                tar = tarfile.open(fileobj=io.BytesIO(urllib.request.urlopen(meta['dist']['tarball']).read()))
            with open(dst, 'wb') as fh:
                fh.write(tar.extractfile(inner).read())
        css.append(f"@font-face {{ font-family: '{fam}'; font-weight: {w}; font-style: normal; font-display: block; src: url('./fonts/{slug}.woff2') format('woff2'); }}")
    entries.append({'name': label, 'family': fam, 'value': f'"{fam}", {fb}', 'group': 'ko'})
    print('ok', fam, list(files))
for e in entries:
    if e['group'] == 'ko':
        e['cat'] = CAT.get(e['family'], 'gothic')
entries.sort(key=lambda e: (e['group'] != 'ko', FEATURED.index(e['family']) if e['family'] in FEATURED else 99))

with open(os.path.join(ROOT, 'src/renderer/public/fonts.css'), 'w') as fh:
    fh.write('/* generated by scripts/fetch-fonts.py — fonts under the SIL Open Font License */\n' + '\n'.join(css) + '\n')
with open(os.path.join(ROOT, 'src/renderer/model/fontList.ts'), 'w') as fh:
    fh.write('// generated by scripts/fetch-fonts.py\nexport const BUNDLED_FONTS: { name: string; family: string; value: string; group: "ko" | "en"; cat?: string }[] = '
             + json.dumps(entries, ensure_ascii=False, indent=1) + ';\n')

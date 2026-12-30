# Third-party software

Movie Edit App bundles the following software:

- **FFmpeg** (https://ffmpeg.org), via the `ffmpeg-static` package. The bundled build is licensed under the
  GNU General Public License v3 (it includes libx264). Source code is available at https://ffmpeg.org/download.html
  and https://github.com/eugeneware/ffmpeg-static.
- **Electron** (MIT), **React** (MIT), **Zustand** (MIT), **Anthropic TypeScript SDK** (`@anthropic-ai/sdk`, MIT; only used when the user adds their own Claude API key for "Claude로 고르기").

All text looks, icons, filters, transitions, effects, starter templates and the hand-drawn stickers in Movie Edit App
are original work made for this project.

## 3D stickers

The 3D stickers (`src/renderer/model/stickers3d.json`) are pictures from **Fluent Emoji**
(https://github.com/microsoft/fluentui-emoji), taken from the npm package `@lobehub/fluent-emoji-3d`:

> MIT License. Copyright (c) Microsoft Corporation.
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
> documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
> rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
> persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
> Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
> WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
> COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
> OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Bundled fonts

The fonts in `src/renderer/public/fonts` (Noto Sans/Serif KR, Nanum, Gowun, Jua, Do Hyeon, Black Han Sans,
Bebas Neue, Montserrat, Poppins, Playfair Display, and the others listed in `src/renderer/model/fontList.ts`)
are distributed under the SIL Open Font License 1.1 (`src/renderer/public/fonts/OFL.txt`,
https://openfontlicense.org), except Permanent Marker, Luckiest Guy, Satisfy, Special Elite and Yellowtail, which are under the Apache License 2.0. They are downloaded from Google Fonts by
`scripts/fetch-fonts.py` and converted to WOFF2 without other changes.

Korean fonts that are not on Google Fonts come unchanged from npm packages marked OFL-1.1 (`@kfonts/*`, `pretendard`,
`wanted-sans`, `galmuri`): 학교안심 fonts (© KERIS), BM EULJIRO / HANNA (© Woowa Brothers Corp.), NanumSquare,
NanumSquareRound, NanumBarunpen, MaruBuri (© NAVER Corp.), LINE Seed Sans KR (© LY Corporation), KCC-Hanbit (© Korea
Copyright Commission), RIDIBatang (© RIDI & Sandoll), 대화나눔 (© Dae Hwa Pharmaceutical), NeoDunggeunmo (neodgm),
Pretendard (© Kil Hyung-jin), Wanted Sans (© Wanted Lab), Galmuri (© Lee Minseo).

## On-device AI

- **MediaPipe Tasks Vision** (Apache License 2.0, Google), bundled in `src/renderer/public/mediapipe`, and the
  **Selfie multiclass segmentation model** (`selfie_multiclass_256x256.tflite`, Apache License 2.0), used for
  background removal and background blur.
- **Transformers.js** (`@huggingface/transformers`, Apache License 2.0) and **ONNX Runtime Web** (MIT), used to run
  speech recognition for automatic captions.
- **Whisper** speech recognition models (OpenAI, MIT License), ONNX versions from the `onnx-community` organisation
  on Hugging Face. They are not bundled: they are downloaded once, on first use of automatic captions, and kept in
  the app's cache.
- Stabilization uses FFmpeg's `vid.stab` filters (GPL) when the bundled FFmpeg build includes them, otherwise
  FFmpeg's `deshake` filter.

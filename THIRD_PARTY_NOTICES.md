# Third-party software

Movie Edit App bundles the following software:

- **FFmpeg** (https://ffmpeg.org), via the `ffmpeg-static` package. The bundled build is licensed under the
  GNU General Public License v3 (it includes libx264). Source code is available at https://ffmpeg.org/download.html
  and https://github.com/eugeneware/ffmpeg-static.
- **Electron** (MIT), **React** (MIT), **Zustand** (MIT), **Anthropic TypeScript SDK** (`@anthropic-ai/sdk`, MIT; only used when the user adds their own Claude API key for "Claude로 고르기").

All stickers, icons, filters, transitions, effects and starter templates in Movie Edit App are original work
made for this project.

## Bundled fonts

The fonts in `src/renderer/public/fonts` (Noto Sans/Serif KR, Nanum, Gowun, Jua, Do Hyeon, Black Han Sans,
Bebas Neue, Montserrat, Poppins, Playfair Display, and the others listed in `src/renderer/model/fontList.ts`)
are distributed under the SIL Open Font License 1.1 (https://openfontlicense.org), except Permanent Marker,
which is under the Apache License 2.0. They are downloaded from Google Fonts by
`scripts/fetch-fonts.py` and converted to WOFF2 without other changes.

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

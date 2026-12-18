# TelMic Studio

**Turn your Android phone (or PC/USB mic) into a low-latency broadcast studio microphone for Windows — complete with DeepFilterNet3 48 kHz AI noise suppression, a VoiceMeeter-style multi-bus mixer, an 11-module pro DSP rack, a multi-track DAW audio editor, and an MP4/format toolbox.**

100% free, local, offline, and open source. No subscriptions, no watermarks, no cloud audio uploads.

---

## Highlights

- **DeepFilterNet3 48 kHz AI Noise Suppression (WASM SIMD)** — Eliminates loud PC fans, room hum, and sharp mouse/keyboard clicks (even mid-sentence) while keeping a warm, realistic, face-to-face natural voice. Includes a selectable **Phase-Exact RNNoise** mode for ultra-low-latency live monitoring and an optional **Lookahead Band-Split De-Clicker**.
- **Native Android Companion App (Kotlin)** — Streams raw 48 kHz PCM audio over **USB (ADB)** or **Wi-Fi LAN** (with UDP auto-discovery), Foreground Service screen-off streaming, Mono/Stereo switch, hardware mic source selector (`VOICE_RECOGNITION`, `MIC`, `CAMCORDER`, `UNPROCESSED`), live VU meter, live input gain trim, Mute, and Keep Screen On.
- **Zero-Setup Bundled ADB & FFmpeg** — The Windows installer bundles standalone Android `platform-tools` (`adb.exe`), the Android companion APK, and `FFmpeg` (`librubberband`, `libmp3lame`, `libopus`, `libvorbis`, `flac`, `aac`, `loudnorm`) out of the box.
- **VoiceMeeter-Style 4-Channel Studio Mixer** — Mix `Phone Mic`, `PC / External Mic` (supports built-in stereo arrays, USB condensers, and headsets), `System Audio` (Windows WASAPI loopback), and `Soundboard` across independent output buses:
  - **B1 — Virtual Microphone** (auto-binds to `CABLE Input` -> **VB-CABLE / VoiceMeeter / Discord / OBS / Games**)
  - **A1 — Headphone Monitor** (direct low-latency output to default headphones or any selected output device)
  - **REC — Dual Recording Bus** (simultaneous Raw + Processed capture)
- **Live Dual Studio Recorder (11 Selectable Formats)** — Record directly from the sleek Top Bar or Audio Editor in **WAV (24/16/32-bit)**, **FLAC**, **MP3**, **M4A (AAC)**, **OGG**, **OPUS**, **AIFF**, **WMA**, or **WebM**, with optional **Dual Recording (Raw + Processed simultaneously)**.
- **Pro Multi-Track DAW Audio Editor & Mastering Suite** — Multi-track timeline with per-track Mute/Solo/Volume/Pan, live **Waveform & FFT Spectrogram** views, drag/trim/split/region selection, visual cosine Fade-In/Out handles, 25-step Undo/Redo, offline **DeepFilterNet3 AI Clean**, **Apply Live DSP Rack**, **Smart Auto Silence Remover**, **YouTube -14 / Podcast -16 LUFS & Peak Normalize**, **Rubberband Formant-Preserved Speed & Pitch Shift**, and vocal/creative FX.
- **Video & Format Toolbox (MP4 / Batch Converter)** —
  - **Extract Audio from Video** (`MP4 / MKV / MOV / AVI / WebM` -> any of 11 audio formats, or load straight into the Multi-Track Editor for AI cleanup)
  - **Add / Replace / Mix Audio into Video (`MP4`)** — Replace soundtrack or mix voiceover/music over original video audio with independent volume sliders & offset, preserving original video quality losslessly (`-c:v copy`)
  - **Universal Batch Format Converter** — Convert single or multiple audio/video files across 11+ formats with custom bitrate, sample rate (`44.1 / 48 / 96 kHz`), Mono/Stereo, and EBU R128 loudness normalization.
- **Background System Tray Mode** — Closing the window minimizes TelMic Studio cleanly into the Windows System Tray so your phone mic, AI denoiser, and routing stay active while gaming or streaming.
- **Reorderable 11-Module Studio DSP Rack + Easy/Pro Modes (EN / TR)** — AI Noise + De-Click, Noise Gate, 10-Band Parametric EQ with live Pre/Post 2048-pt FFT spectrum, 31-Band Graphic EQ, De-Esser, Soft-Knee Compressor, AGC, Pitch & Formant Shifter, Stereo Freeverb & Ping-Pong Delay, Stereo Width/Pan, and True-Peak Lookahead Limiter — with interactive 2-level beginner tooltips (`Shift` for engineering details).

---

## Quick Start (Prebuilt Release)

1. Download the latest release from **[Releases](https://github.com/fawpie/telmic-studio/releases)**:
   - **`TelMic-Studio-Setup-1.1.0.exe`** — Windows x64 Setup Installer (English & Turkish wizard; includes DeepFilterNet3 AI, RNNoise, bundled ADB, bundled FFmpeg, and Android APK)
   - **`TelMicStudio-v1.1.0.apk`** — standalone Android companion APK (also bundled inside the Windows installer for 1-click USB install)
2. Run **`TelMic-Studio-Setup-1.1.0.exe`** and launch **TelMic Studio**.
3. **(Optional, for Discord / OBS / Games / VoiceMeeter):** Install the free **[VB-CABLE Virtual Audio Device](https://vb-audio.com/Cable/)**. TelMic Studio automatically binds Bus **B1** to `CABLE Input` — select **`CABLE Output`** (or **`Voicemeeter Out B1`** if routed via VoiceMeeter) as your microphone in Discord, OBS, or games.
4. **Connect your Android phone:**
   - **USB (Recommended — lowest latency):** Enable *USB Debugging* on Android, plug in via USB, open the **Phone Connect** tab, and click **Install & Launch APK**.
   - **Wi-Fi LAN:** Open **TelMic Studio** on your phone, switch to **Wi-Fi LAN**, tap **Find PC**, and tap **Start Microphone**.
5. For spoken-word **YouTube / Podcast** recording, keep **Mono + Crystal Speech (`VOICE_RECOGNITION`)** on Android and **`YouTube / Podcast Natural` (`DeepFilterNet3 AI`)** on Windows.

---

## Building from Source

### Prerequisites
- **Node.js 20+** and **npm** (Windows x64)
- *(Optional, for Windows `.exe` installer)* **Inno Setup 6** (`winget install JRSoftware.InnoSetup`)
- *(Optional, for Android APK)* **JDK 17–25**, **Android SDK (API 35)**, and **Gradle 9**

### Desktop App (Windows)
```bash
git clone https://github.com/fawpie/telmic-studio.git
cd telmic-studio
npm install
npm run build
npm start
```

### Package Windows Setup Installer (`.exe`) & Portable Build
```bash
# Optionally place Android platform-tools (adb.exe, AdbWinApi.dll, AdbWinUsbApi.dll)
# in resources/platform-tools/, ffmpeg.exe in resources/ffmpeg/, and built APK in dist-apk/TelMicStudio.apk.
npm run package:win        # Portable folder
npm run package:installer  # Windows Setup .exe (Inno Setup 6)
```

### Android Companion APK
```bash
cd android
gradle assembleDebug
```

---

## Architecture Overview

| Component | Path | Role |
|---|---|---|
| Electron Main, Tray & IPC | `electron/main.ts`, `electron/preload.ts` | Window lifecycle, System Tray background mode, WASAPI loopback, worklet/WASM loader |
| FFmpeg Pro Media Engine | `electron/ffmpegManager.ts` | Wide-format PCM decode/encode (11+ formats), MP4 audio extract & lossless muxing, Rubberband FX |
| Phone Audio Server | `electron/phoneServer.ts` | USB HTTP/WS (`47821`), Wi-Fi HTTPS/WS (`47822`), Binary TCP PCM (`47823`, TMIC v1), UDP LAN discovery (`47824`) |
| ADB Manager | `electron/adbManager.ts` | Bundled `adb.exe` resolver, auto reverse port-forwarding, one-click APK install & launch |
| Audio Engine & Dual Recorder | `src/audio/audioEngine.ts`, `src/audio/offlineDsp.ts` | 4-strip mixer, direct A1 monitor & B1 VB-CABLE routing, Dual Worklet recorder, offline DF3/DSP |
| Real-Time DSP Worklet | `public/worklets/studio-dsp-processor.js` | Lock-free ASRC jitter buffer + 11-module stereo DSP rack + DeepFilterNet3 & RNNoise + Recorder Tap |
| Multi-Track DAW & AV Toolbox | `src/components/AudioEditorPanel.tsx`, `src/components/AvToolboxPanel.tsx` | High-DPI Waveform/Spectrogram DAW timeline, mastering dock, MP4 tools & batch converter |
| Native Android App | `android/app/src/main/java/com/telmic/studio/` | Foreground Service (`FOREGROUND_SERVICE_TYPE_MICROPHONE` + wake lock), 480-frame 48 kHz PCM streamer |

---

## Roadmap

- [x] **Phase 1:** Windows PC Core, 4-Strip Multi-Bus Mixer, 11-Module DSP Rack, DeepFilterNet3 48 kHz AI + RNNoise + De-Click, VB-CABLE Wizard, EN/TR UI with 2-level interactive tooltips
- [x] **Phase 2:** Native Kotlin Android Companion APK (USB ADB + Wi-Fi LAN discovery, Foreground Service, Stereo/Mono, Mute, Keep Screen On, Input Gain Trim) + Bundled ADB
- [x] **Phase 3:** Multi-Track Studio Audio Editor (DAW) with Waveform/Spectrogram, Live Dual Recorder (11 selectable formats), Offline DeepFilterNet3 & DSP Apply, Auto Silence Remover, MP4 Extract/Mux & Batch Format Converter, Background System Tray Mode
- [ ] **Phase 4:** Soundboard Pads & Global Hotkeys

---

## Credits & Open-Source Libraries

- [DeepFilterNet3](https://github.com/Rikorose/DeepFilterNet) / [`@lofcz/deepfilternet-web`](https://github.com/lofcz/DeepFilterNet) (MIT / Apache-2.0) — 48 kHz neural speech enhancement
- [RNNoise](https://github.com/xiph/rnnoise) / [`@jitsi/rnnoise-wasm`](https://github.com/jitsi/rnnoise-wasm) — Low-latency neural noise suppression
- [FFmpeg](https://ffmpeg.org/) & [Rubber Band](https://breakfastquay.com/rubberband/) — Media decoding, wide-format encoding, video muxing, and time/pitch processing
- [Electron](https://www.electronjs.org/), [React](https://react.dev/), [Vite](https://vite.dev/), [Lucide Icons](https://lucide.dev/)

## License

Licensed under the [MIT License](./LICENSE).

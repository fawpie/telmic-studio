# TelMic Studio

**Turn your Android phone into a low-latency studio microphone for Windows — with real-time DeepFilterNet3 48 kHz AI noise suppression, a VoiceMeeter-style multi-bus mixer, and an 11-module pro DSP rack.**

100% free, local, offline, and open source. No subscriptions, no watermarks, no cloud audio uploads.

---

## Highlights

- **DeepFilterNet3 48 kHz AI Noise Suppression (WASM SIMD)** — Eliminates loud PC fans, room hum, and sharp mouse/keyboard clicks (even mid-sentence) while keeping a warm, realistic, face-to-face natural voice. Includes a selectable **Phase-Exact RNNoise** mode for ultra-low-latency live monitoring and an optional **Lookahead Band-Split De-Clicker**.
- **Native Android Companion App (Kotlin)** — Streams raw 48 kHz PCM audio over **USB (ADB)** or **Wi-Fi LAN** with UDP auto-discovery, Foreground Service screen-off streaming, Mono/Stereo switch, hardware mic source selector (`VOICE_RECOGNITION`, `MIC`, `CAMCORDER`, `UNPROCESSED`), live VU meter, live input gain trim, Mute, and Keep Screen On.
- **Zero-Setup Bundled ADB** — Windows portable releases bundle Android `platform-tools` (`adb.exe`) and the companion APK, enabling automatic USB reverse port-forwarding and one-click APK installation onto your phone with no SDK setup required.
- **VoiceMeeter-Style 4-Channel Studio Mixer** — Mix `Phone Mic`, `PC / External Mic`, `System Audio` (Windows WASAPI loopback), and `Soundboard` independently across three output buses:
  - **B1 — Virtual Microphone** (routes to **VB-CABLE** so Discord, OBS, Zoom, and games see TelMic Studio as a real microphone)
  - **A1 — Headphone Monitor** (zero-hassle live self-monitoring)
  - **REC — Internal Recording Bus** (wired for upcoming Multi-Track Recorder)
- **Reorderable 11-Module Real-Time DSP Rack (AudioWorklet)** — Drag and drop to reorder live:
  1. **AI Noise Suppression & De-Click** (`DeepFilterNet3 48 kHz` / `RNNoise` + Rumble HPF + Lookahead De-Click)
  2. **Noise Gate / Downward Expander** (Hysteresis, Attack, Hold, Release, Floor Range)
  3. **10-Band Parametric EQ** (Interactive Pro-Q-style canvas with live Pre/Post 2048-pt FFT RTA spectrum)
  4. **31-Band ISO Graphic EQ** (Click-and-drag curve drawing)
  5. **De-Esser** (Split-band dynamic sibilance control + Solo Sibilance listen)
  6. **Studio Soft-Knee Compressor** (Threshold, Ratio, Knee, Attack, Release, Makeup Gain + live GR meter)
  7. **Auto Gain Control (AGC)** (Silence-guarded LUFS leveler)
  8. **Pitch & Formant Shifter** (Real-time voice changer)
  9. **Stereo Freeverb & Ping-Pong Delay**
  10. **Stereo Width & Constant-Power Pan**
  11. **True-Peak Lookahead Limiter** (Brickwall safety ceiling + soft-clip output guard)
- **Beginner-Friendly & Pro Modes (EN / TR)** — Switch between **Easy** (6 musical macro controls) and **Pro** (every DSP parameter & chain order), compare settings with **A/B slots**, load built-in presets (*YouTube / Podcast Natural*, *Crystal Pure*, *Podcast Warm SM7B*, *Gaming & Discord*, *Radio DJ*, *Studio Vocal*), and hover over any control for plain-language explanations (hold `Shift` for engineering details).

---

## Quick Start (Prebuilt Release)

1. Download the latest release from **[Releases](https://github.com/fawpie/telmic-studio/releases)**:
   - **`TelMic-Studio-Setup-1.0.0.exe`** — Windows x64 Setup Installer (recommended — includes bundled ADB, DeepFilterNet3 AI, RNNoise, and Android APK; installs Start Menu & Desktop shortcuts)
   - **`TelMicStudio-v1.0.0.apk`** — standalone Android companion APK (also bundled inside the Windows installer for 1-click USB install)
2. Run **`TelMic-Studio-Setup-1.0.0.exe`** and launch **TelMic Studio**.
3. **(Optional, for Discord / OBS / Games):** Install the free **[VB-CABLE Virtual Audio Device](https://vb-audio.com/Cable/)**. TelMic Studio automatically detects `CABLE Input` for Bus **B1** — then select **`CABLE Output`** as your microphone inside Discord, OBS, or games.
4. **Connect your Android phone:**
   - **USB (Recommended — lowest latency):** Enable *USB Debugging* on your Android phone, plug in via USB, open the **Phone Connect** tab in TelMic Studio, and click **Install & Launch APK** (or sideload `TelMicStudio-v1.0.0.apk`).
   - **Wi-Fi LAN:** Open **TelMic Studio** on your phone, switch to **Wi-Fi LAN**, tap **Find PC**, and tap **Start Microphone**.
5. For spoken-word **YouTube / Podcast** recording, keep **Mono + Crystal Speech (`VOICE_RECOGNITION`)** on the phone and **`YouTube / Podcast Natural` + `DeepFilterNet3 AI`** on PC.

---

## Building from Source

### Prerequisites
- **Node.js 20+** and **npm** (Windows x64)
- *(Optional, to compile Android APK)* **JDK 17–25**, **Android SDK (API 35)**, and **Gradle 9**

### Desktop App (Windows)
```bash
git clone https://github.com/fawpie/telmic-studio.git
cd telmic-studio
npm install
npm run build
npm start
```

> `npm run build` automatically compiles Electron (`dist-electron/`), bundles the React + Vite frontend (`dist/`), and copies the `DeepFilterNet3` (`df_bg.wasm`) and `RNNoise` (`rnnoise.wasm`) WebAssembly engines from `node_modules` into `public/worklets/` and `dist/worklets/`.

### Package Windows Installer (`.exe`) & Portable Build
```bash
# Optionally place Android platform-tools (adb.exe, AdbWinApi.dll, AdbWinUsbApi.dll)
# in resources/platform-tools/ and built APK in dist-apk/TelMicStudio.apk first.
npm run package:win        # Portable folder
npm run package:installer  # Windows Setup .exe (requires Inno Setup 6)
```

### Android Companion APK
```bash
cd android
gradle assembleDebug
# Output: android/app/build/outputs/apk/debug/app-debug.apk
```

---

## Architecture Overview

| Component | Path | Role |
|---|---|---|
| Electron Main & IPC | `electron/main.ts`, `electron/preload.ts` | Window lifecycle, WASAPI desktop audio loopback, worklet/WASM asset loader |
| Phone Audio Server | `electron/phoneServer.ts` | USB HTTP/WS (`47821`), Wi-Fi HTTPS/WS (`47822`), Native Binary TCP PCM (`47823`, TMIC v1), UDP LAN discovery (`47824`) |
| ADB Manager | `electron/adbManager.ts` | Bundled `adb.exe` resolver, auto reverse port-forwarding, one-click APK install & launch |
| Audio Engine | `src/audio/audioEngine.ts` | 4-strip mixer, independent `B1` / `A1` / `REC` buses via `setSinkId`, 2048-pt Pre/Post FFT analysers |
| Real-Time DSP Worklet | `public/worklets/studio-dsp-processor.js` | Lock-free ASRC jitter ring buffer + 11-module stereo DSP rack + DeepFilterNet3 & RNNoise WASM |
| Native Android App | `android/app/src/main/java/com/telmic/studio/` | Foreground Service (`FOREGROUND_SERVICE_TYPE_MICROPHONE` + wake lock), 480-frame 48 kHz Int16LE PCM streamer |

---

## Roadmap

- [x] **Phase 1:** Windows PC Core, 4-Strip Multi-Bus Mixer, 11-Module DSP Rack, DeepFilterNet3 48 kHz AI + RNNoise + De-Click, VB-CABLE Wizard, EN/TR UI with 2-level interactive tooltips
- [x] **Phase 2:** Native Kotlin Android Companion APK (USB ADB + Wi-Fi LAN discovery, Foreground Service, Stereo/Mono, Mute, Keep Screen On, Input Gain Trim) + Bundled ADB
- [ ] **Phase 3:** Multi-Track Studio Audio Editor & Dual Recorder (simultaneous Raw + Processed recording, waveform/spectrogram timeline, offline DSP apply, WAV/MP3/FLAC/OGG export)
- [ ] **Phase 4:** Soundboard Pads, Global Hotkeys, System Tray Minimize, Windows Installer

---

## Credits & Open-Source Libraries

- [DeepFilterNet3](https://github.com/Rikorose/DeepFilterNet) / [`@lofcz/deepfilternet-web`](https://github.com/lofcz/DeepFilterNet) (MIT / Apache-2.0) — 48 kHz neural speech enhancement
- [RNNoise](https://github.com/xiph/rnnoise) / [`@jitsi/rnnoise-wasm`](https://github.com/jitsi/rnnoise-wasm) — Low-latency neural noise suppression
- [Electron](https://www.electronjs.org/), [React](https://react.dev/), [Vite](https://vite.dev/), [Lucide Icons](https://lucide.dev/)

## License

Licensed under the [MIT License](./LICENSE).

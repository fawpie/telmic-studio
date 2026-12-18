export function buildPhoneClientHtml(): string {
  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <meta name="theme-color" content="#0b0d12" />
  <title>TelMic Studio — Mobile Mic</title>
  <style>
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    html, body {
      margin: 0; padding: 0; height: 100%; width: 100%;
      background: radial-gradient(circle at top, #151b28 0%, #0a0c11 65%);
      color: #eef2ff;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      display: flex; flex-direction: column; align-items: center; justify-content: center;
    }
    .card {
      width: min(92vw, 410px);
      background: rgba(18, 22, 31, 0.92);
      border: 1px solid rgba(56, 189, 248, 0.22);
      border-radius: 22px;
      padding: 24px 20px;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
      display: flex; flex-direction: column; gap: 18px;
    }
    .head { display: flex; align-items: center; justify-content: space-between; }
    .brand { display: flex; align-items: center; gap: 10px; }
    .dot {
      width: 12px; height: 12px; border-radius: 999px; background: #475569;
      box-shadow: 0 0 10px rgba(71, 85, 105, 0.6); transition: all 0.2s;
    }
    .dot.live { background: #10b981; box-shadow: 0 0 14px rgba(16, 185, 129, 0.9); }
    .dot.muted { background: #f59e0b; box-shadow: 0 0 14px rgba(245, 158, 11, 0.9); }
    .dot.err { background: #ef4444; box-shadow: 0 0 14px rgba(239, 68, 68, 0.9); }
    h1 { font-size: 18px; margin: 0; font-weight: 700; letter-spacing: 0.2px; }
    .badge {
      font-size: 11px; padding: 4px 10px; border-radius: 999px;
      background: rgba(56, 189, 248, 0.14); color: #7dd3fc; border: 1px solid rgba(56, 189, 248, 0.3);
      font-weight: 600;
    }
    .meter-wrap {
      background: #0b0e15; border: 1px solid #1f2737; border-radius: 14px; padding: 14px;
    }
    .meter-label {
      display: flex; justify-content: space-between; font-size: 12px; color: #94a3b8; margin-bottom: 8px;
    }
    .meter-bar {
      width: 100%; height: 14px; border-radius: 8px; background: #161c29; overflow: hidden;
    }
    .meter-fill {
      height: 100%; width: 0%;
      background: linear-gradient(90deg, #10b981 0%, #38bdf8 65%, #f59e0b 86%, #ef4444 100%);
      transition: width 40ms linear;
    }
    .stats {
      display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px;
    }
    .stat {
      background: #0d111a; border: 1px solid #1e2636; border-radius: 12px; padding: 10px 8px; text-align: center;
    }
    .stat-k { font-size: 10px; color: #64748b; text-transform: uppercase; letter-spacing: 0.6px; }
    .stat-v { font-size: 14px; font-weight: 700; color: #e2e8f0; margin-top: 3px; font-variant-numeric: tabular-nums; }
    .btn-main {
      width: 100%; padding: 16px; border: none; border-radius: 14px; font-size: 16px; font-weight: 700;
      cursor: pointer; transition: transform 0.1s, opacity 0.2s;
      background: linear-gradient(135deg, #0ea5e9, #10b981); color: #041016;
    }
    .btn-main.stop { background: linear-gradient(135deg, #ef4444, #dc2626); color: #fff; }
    .btn-main:active { transform: scale(0.98); }
    .row { display: flex; gap: 10px; }
    .btn-sub {
      flex: 1; padding: 12px; border-radius: 12px; border: 1px solid #263147;
      background: #131926; color: #cbd5e1; font-size: 13px; font-weight: 600; cursor: pointer;
    }
    .btn-sub.active { background: rgba(245, 158, 11, 0.18); border-color: #f59e0b; color: #fde68a; }
    .opts {
      display: flex; flex-direction: column; gap: 8px; font-size: 12px; color: #94a3b8;
      background: #0d111a; border: 1px solid #1e2636; border-radius: 12px; padding: 12px;
    }
    label.chk { display: flex; align-items: center; justify-content: space-between; cursor: pointer; }
    .hint { font-size: 11px; color: #64748b; line-height: 1.45; text-align: center; }
    .error-box {
      display: none; background: rgba(239,68,68,0.14); border: 1px solid rgba(239,68,68,0.4);
      color: #fca5a5; padding: 10px 12px; border-radius: 10px; font-size: 12px; line-height: 1.4;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="head">
      <div class="brand">
        <div id="dot" class="dot"></div>
        <h1>TelMic Studio</h1>
      </div>
      <div id="modeBadge" class="badge">Hazır</div>
    </div>

    <div class="meter-wrap">
      <div class="meter-label">
        <span>Mikrofon Seviyesi</span>
        <span id="dbText">-∞ dB</span>
      </div>
      <div class="meter-bar"><div id="meterFill" class="meter-fill"></div></div>
    </div>

    <div class="stats">
      <div class="stat"><div class="stat-k">Gecikme</div><div id="pingVal" class="stat-v">-- ms</div></div>
      <div class="stat"><div class="stat-k">Örnekleme</div><div id="srVal" class="stat-v">48 kHz</div></div>
      <div class="stat"><div class="stat-k">Paket/sn</div><div id="ppsVal" class="stat-v">0</div></div>
    </div>

    <div class="opts">
      <label class="chk">
        <span>Ham Stüdyo Sesi (Telefon DSP Kapalı)</span>
        <input id="rawToggle" type="checkbox" checked />
      </label>
      <label class="chk">
        <span>Ekranı Uyanık Tut (WakeLock)</span>
        <input id="wakeToggle" type="checkbox" checked />
      </label>
    </div>

    <div id="errBox" class="error-box"></div>

    <button id="btnStart" class="btn-main">Mikrofonu Başlat</button>

    <div class="row">
      <button id="btnMute" class="btn-sub" disabled>Sessize Al (Mute)</button>
    </div>

    <div class="hint" id="hintText">
      USB kablo (ADB) ile en düşük gecikmeyi alırsın. PC tarafındaki tüm EQ ve efektler canlı uygulanır.
    </div>
  </div>

  <script>
    const dot = document.getElementById('dot');
    const modeBadge = document.getElementById('modeBadge');
    const dbText = document.getElementById('dbText');
    const meterFill = document.getElementById('meterFill');
    const pingVal = document.getElementById('pingVal');
    const srVal = document.getElementById('srVal');
    const ppsVal = document.getElementById('ppsVal');
    const rawToggle = document.getElementById('rawToggle');
    const wakeToggle = document.getElementById('wakeToggle');
    const errBox = document.getElementById('errBox');
    const btnStart = document.getElementById('btnStart');
    const btnMute = document.getElementById('btnMute');

    const isUsbLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    modeBadge.textContent = isUsbLocal ? 'USB ADB (Ultra Düşük)' : 'Wi-Fi LAN';

    let ws = null;
    let audioCtx = null;
    let stream = null;
    let workletNode = null;
    let scriptNode = null;
    let running = false;
    let muted = false;
    let wakeLock = null;
    let pingTimer = null;
    let packetsSent = 0;
    let lastPpsTime = performance.now();

    function showErr(msg) {
      errBox.style.display = msg ? 'block' : 'none';
      errBox.textContent = msg || '';
    }

    function updateUiState() {
      if (!running) {
        dot.className = 'dot';
        btnStart.textContent = 'Mikrofonu Başlat';
        btnStart.classList.remove('stop');
        btnMute.disabled = true;
        btnMute.classList.remove('active');
        btnMute.textContent = 'Sessize Al (Mute)';
        meterFill.style.width = '0%';
        dbText.textContent = '-∞ dB';
      } else {
        dot.className = muted ? 'dot muted' : 'dot live';
        btnStart.textContent = 'Bağlantıyı Kes';
        btnStart.classList.add('stop');
        btnMute.disabled = false;
        btnMute.classList.toggle('active', muted);
        btnMute.textContent = muted ? 'Sesi Aç (Muted)' : 'Sessize Al (Mute)';
      }
    }

    async function requestWakeLock() {
      if (!wakeToggle.checked || !('wakeLock' in navigator)) return;
      try {
        wakeLock = await navigator.wakeLock.request('screen');
      } catch (_) {}
    }

    function releaseWakeLock() {
      if (wakeLock) {
        try { wakeLock.release(); } catch (_) {}
        wakeLock = null;
      }
    }

    function sendPcmChunk(floatSamples) {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      let peak = 0;
      const len = floatSamples.length;
      const int16 = new Int16Array(len);
      for (let i = 0; i < len; i++) {
        const s = muted ? 0 : Math.max(-1, Math.min(1, floatSamples[i]));
        const a = Math.abs(s);
        if (a > peak) peak = a;
        int16[i] = s < 0 ? s * 32768 : s * 32767;
      }
      ws.send(int16.buffer);
      packetsSent++;

      const now = performance.now();
      if (now - lastPpsTime >= 1000) {
        ppsVal.textContent = String(packetsSent);
        packetsSent = 0;
        lastPpsTime = now;
      }
      const db = peak > 1e-5 ? 20 * Math.log10(peak) : -60;
      const pct = Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
      meterFill.style.width = pct.toFixed(1) + '%';
      dbText.textContent = peak > 1e-5 ? db.toFixed(1) + ' dB' : '-∞ dB';
    }

    async function startMic() {
      showErr('');
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        showErr('Tarayıcı mikrofon izni desteklemiyor. Wi-Fi üzerinden HTTPS bağlantısını onayladığından emin ol veya USB (ADB) modunu kullan.');
        return;
      }

      try {
        const raw = rawToggle.checked;
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            sampleRate: 48000,
            echoCancellation: !raw,
            noiseSuppression: !raw,
            autoGainControl: !raw,
          },
          video: false,
        });

        audioCtx = new (window.AudioContext || window.webkitAudioContext)({
          sampleRate: 48000,
          latencyHint: 'interactive',
        });
        if (audioCtx.state === 'suspended') await audioCtx.resume();
        srVal.textContent = (audioCtx.sampleRate / 1000).toFixed(1) + ' kHz';

        const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(wsProto + '//' + location.host + '/ws');
        ws.binaryType = 'arraybuffer';

        ws.onopen = async () => {
          ws.send(JSON.stringify({
            type: 'hello',
            clientName: navigator.userAgent.includes('Android') ? 'Android Browser' : 'Mobile Browser',
            transport: isUsbLocal ? 'usb-adb' : 'wifi-ws',
            sampleRate: audioCtx.sampleRate,
            channels: 1,
          }));

          const source = audioCtx.createMediaStreamSource(stream);

          if (audioCtx.audioWorklet) {
            const workletCode = \`
              class CaptureWorklet extends AudioWorkletProcessor {
                constructor() {
                  super();
                  this.buf = new Float32Array(256);
                  this.offset = 0;
                }
                process(inputs) {
                  const input = inputs[0];
                  if (input && input[0]) {
                    const ch = input[0];
                    for (let i = 0; i < ch.length; i++) {
                      this.buf[this.offset++] = ch[i];
                      if (this.offset >= this.buf.length) {
                        const out = this.buf.slice(0);
                        this.port.postMessage(out, [out.buffer]);
                        this.offset = 0;
                      }
                    }
                  }
                  return true;
                }
              }
              registerProcessor('telmic-capture', CaptureWorklet);
            \`;
            const blob = new Blob([workletCode], { type: 'application/javascript' });
            const url = URL.createObjectURL(blob);
            await audioCtx.audioWorklet.addModule(url);
            URL.revokeObjectURL(url);
            workletNode = new AudioWorkletNode(audioCtx, 'telmic-capture');
            workletNode.port.onmessage = (ev) => sendPcmChunk(ev.data);
            source.connect(workletNode);
          } else {
            scriptNode = audioCtx.createScriptProcessor(256, 1, 1);
            scriptNode.onaudioprocess = (ev) => {
              sendPcmChunk(ev.inputBuffer.getChannelData(0));
            };
            source.connect(scriptNode);
            scriptNode.connect(audioCtx.destination);
          }

          pingTimer = setInterval(() => {
            if (ws && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'ping', t: Date.now() }));
            }
          }, 1500);

          await requestWakeLock();
          running = true;
          muted = false;
          updateUiState();
        };

        ws.onmessage = (ev) => {
          if (typeof ev.data === 'string') {
            try {
              const msg = JSON.parse(ev.data);
              if (msg.type === 'pong' && typeof msg.t === 'number') {
                const rtt = Math.max(1, Math.round((Date.now() - msg.t) / 2));
                pingVal.textContent = rtt + ' ms';
                ws.send(JSON.stringify({ type: 'latency', ms: rtt }));
              }
            } catch (_) {}
          }
        };

        ws.onerror = () => {
          dot.className = 'dot err';
          showErr('PC sunucusuna WebSocket bağlantısı kurulamadı. Aynı ağda olduğundan veya USB ADB bağlantısından emin ol.');
        };

        ws.onclose = () => {
          if (running) stopMic();
        };
      } catch (err) {
        dot.className = 'dot err';
        showErr('Mikrofon başlatılamadı: ' + (err && err.message ? err.message : String(err)));
        stopMic();
      }
    }

    function stopMic() {
      running = false;
      muted = false;
      if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
      if (workletNode) { try { workletNode.disconnect(); } catch (_) {} workletNode = null; }
      if (scriptNode) { try { scriptNode.disconnect(); } catch (_) {} scriptNode = null; }
      if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
      if (audioCtx) { try { audioCtx.close(); } catch (_) {} audioCtx = null; }
      if (ws) { try { ws.close(); } catch (_) {} ws = null; }
      releaseWakeLock();
      ppsVal.textContent = '0';
      pingVal.textContent = '-- ms';
      updateUiState();
    }

    btnStart.addEventListener('click', () => {
      if (running) stopMic();
      else startMic();
    });

    btnMute.addEventListener('click', () => {
      if (!running) return;
      muted = !muted;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'mute', muted }));
      }
      updateUiState();
    });

    updateUiState();
  </script>
</body>
</html>`;
}

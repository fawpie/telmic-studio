import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import dgram from 'node:dgram';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import QRCode from 'qrcode';
import selfsigned from 'selfsigned';
import { buildPhoneClientHtml } from './phoneClientHtml';
import type { AdbDevice, PhoneConnectionStatus } from '../src/types/audio';

export const USB_HTTP_PORT = 47821;
export const WIFI_HTTPS_PORT = 47822;
export const NATIVE_TCP_PORT = 47823;
export const DISCOVERY_UDP_PORT = 47824;

export interface PhoneServerCallbacks {
  onStatus: (status: PhoneConnectionStatus) => void;
  onPcmAudio: (int16Buffer: Buffer, sampleRate: number, channels: 1 | 2) => void;
}

export function resolveApkPath(): string | null {
  const resPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  const candidates = [
    ...(resPath ? [path.join(resPath, 'apk', 'TelMicStudio.apk')] : []),
    path.join(__dirname, '../dist-apk/TelMicStudio.apk'),
    path.join(__dirname, '../android/app/build/outputs/apk/debug/app-debug.apk'),
    path.resolve('dist-apk/TelMicStudio.apk'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export class PhoneAudioServer {
  private httpServer: http.Server | null = null;
  private httpsServer: https.Server | null = null;
  private tcpServer: net.Server | null = null;
  private udpServer: dgram.Socket | null = null;
  private wssHttp: WebSocketServer | null = null;
  private wssHttps: WebSocketServer | null = null;
  private activeWs: WebSocket | null = null;
  private activeTcp: net.Socket | null = null;

  private callbacks: PhoneServerCallbacks;
  private status: PhoneConnectionStatus;
  private packetsCount = 0;
  private ppsTimer: NodeJS.Timeout | null = null;

  constructor(callbacks: PhoneServerCallbacks) {
    this.callbacks = callbacks;
    const lanIps = this.getLanIps();
    const primaryIp = lanIps[0] || '127.0.0.1';
    const apkAvailable = Boolean(resolveApkPath());
    this.status = {
      connected: false,
      transport: 'none',
      clientName: '',
      clientIp: '',
      sampleRate: 48000,
      channels: 1,
      audioSourceLabel: '',
      latencyMs: 0,
      packetsPerSec: 0,
      phoneMuted: false,
      usbPort: USB_HTTP_PORT,
      wifiPort: WIFI_HTTPS_PORT,
      tcpPort: NATIVE_TCP_PORT,
      lanIps,
      usbUrl: `http://localhost:${USB_HTTP_PORT}`,
      wifiUrl: `https://${primaryIp}:${WIFI_HTTPS_PORT}`,
      apkDownloadUrl: `http://${primaryIp}:${USB_HTTP_PORT}/apk`,
      apkAvailable,
      qrDataUrl: '',
      adbAvailable: false,
      adbBundled: false,
      adbError: '',
      adbDevices: [],
    };
  }

  public getStatus(): PhoneConnectionStatus {
    this.status.apkAvailable = Boolean(resolveApkPath());
    return { ...this.status };
  }

  public updateAdbState(info: { available: boolean; bundled: boolean; devices: AdbDevice[]; error: string }) {
    this.status.adbAvailable = info.available;
    this.status.adbBundled = info.bundled;
    this.status.adbError = info.error;
    this.status.adbDevices = info.devices;
    this.status.apkAvailable = Boolean(resolveApkPath());
    this.emitStatus();
  }

  private emitStatus() {
    this.callbacks.onStatus({ ...this.status });
  }

  private getLanIps(): string[] {
    const nets = os.networkInterfaces();
    const ips: string[] = [];
    for (const name of Object.keys(nets)) {
      const list = nets[name] || [];
      for (const iface of list) {
        if (iface.family === 'IPv4' && !iface.internal) {
          ips.push(iface.address);
        }
      }
    }
    ips.sort((a, b) => {
      const score = (ip: string) =>
        ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : ip.startsWith('172.') ? 2 : 3;
      return score(a) - score(b);
    });
    return ips;
  }

  private handleHttpRequest(req: http.IncomingMessage, res: http.ServerResponse, html: string, tls: boolean) {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, app: 'TelMic Studio', tls }));
      return;
    }
    if (req.url === '/apk' || req.url === '/TelMicStudio.apk') {
      const apkPath = resolveApkPath();
      if (!apkPath) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('TelMicStudio.apk not built yet.');
        return;
      }
      const stat = fs.statSync(apkPath);
      res.writeHead(200, {
        'Content-Type': 'application/vnd.android.package-archive',
        'Content-Disposition': 'attachment; filename="TelMicStudio.apk"',
        'Content-Length': stat.size,
      });
      fs.createReadStream(apkPath).pipe(res);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  }

  public async start(): Promise<PhoneConnectionStatus> {
    const html = buildPhoneClientHtml();

    // 1) HTTP server (USB ADB reverse + direct LAN APK download)
    this.httpServer = http.createServer((req, res) => this.handleHttpRequest(req, res, html, false));
    this.wssHttp = new WebSocketServer({ server: this.httpServer, path: '/ws' });
    this.wssHttp.on('connection', (ws, req) => this.handleWsConnection(ws, req, 'usb-adb'));

    await new Promise<void>((resolve, reject) => {
      this.httpServer!.once('error', reject);
      this.httpServer!.listen(USB_HTTP_PORT, '0.0.0.0', () => resolve());
    });

    // 2) Self-signed HTTPS server (Wi-Fi Browser Mode Secure Context)
    const lanIps = this.getLanIps();
    this.status.lanIps = lanIps;
    const primaryIp = lanIps[0] || '127.0.0.1';
    this.status.wifiUrl = `https://${primaryIp}:${WIFI_HTTPS_PORT}`;
    this.status.apkDownloadUrl = `http://${primaryIp}:${USB_HTTP_PORT}/apk`;

    try {
      const altNames = [
        { type: 2 as const, value: 'localhost' },
        { type: 7 as const, ip: '127.0.0.1' },
        ...lanIps.map((ip) => ({ type: 7 as const, ip })),
      ];
      const pems = await selfsigned.generate(
        [{ name: 'commonName', value: 'TelMic Studio Local' }],
        {
          keySize: 2048,
          algorithm: 'sha256',
          extensions: [{ name: 'subjectAltName', altNames }],
        }
      );

      this.httpsServer = https.createServer(
        { key: pems.private, cert: pems.cert },
        (req, res) => this.handleHttpRequest(req, res, html, true)
      );

      this.wssHttps = new WebSocketServer({ server: this.httpsServer, path: '/ws' });
      this.wssHttps.on('connection', (ws, req) => this.handleWsConnection(ws, req, 'wifi-ws'));

      await new Promise<void>((resolve, reject) => {
        this.httpsServer!.once('error', reject);
        this.httpsServer!.listen(WIFI_HTTPS_PORT, '0.0.0.0', () => resolve());
      });
    } catch (err) {
      console.error('[PhoneAudioServer] HTTPS setup failed:', err);
    }

    // 3) Framed Binary TCP Server for Native Android APK (Stereo + Mono + Control)
    this.tcpServer = net.createServer((socket) => this.handleTcpConnection(socket));
    await new Promise<void>((resolve) => {
      this.tcpServer!.listen(NATIVE_TCP_PORT, '0.0.0.0', () => resolve());
    });

    // 4) UDP LAN Discovery Responder for Native Android APK auto-find
    try {
      this.udpServer = dgram.createSocket('udp4');
      this.udpServer.on('message', (msg, rinfo) => {
        const text = msg.toString('utf8').trim();
        if (text === 'TELMIC_DISCOVER') {
          const payload = Buffer.from(
            JSON.stringify({
              app: 'TelMic Studio',
              host: os.hostname(),
              tcpPort: NATIVE_TCP_PORT,
              ips: this.getLanIps(),
            })
          );
          this.udpServer?.send(payload, rinfo.port, rinfo.address);
        }
      });
      this.udpServer.on('error', (err) => console.warn('[UDP Discovery]', err.message));
      this.udpServer.bind(DISCOVERY_UDP_PORT);
    } catch (err) {
      console.warn('[PhoneAudioServer] UDP discovery bind skipped:', err);
    }

    // Generate QR code for Wi-Fi URL
    try {
      this.status.qrDataUrl = await QRCode.toDataURL(this.status.wifiUrl, {
        width: 220,
        margin: 1,
        color: { dark: '#e2e8f0', light: '#0f1420' },
      });
    } catch (err) {
      console.error('[PhoneAudioServer] QR error:', err);
    }

    this.ppsTimer = setInterval(() => {
      if (this.status.connected) {
        this.status.packetsPerSec = this.packetsCount;
        this.packetsCount = 0;
        this.emitStatus();
      } else {
        this.packetsCount = 0;
      }
    }, 1000);

    this.emitStatus();
    return this.getStatus();
  }

  private handleWsConnection(
    ws: WebSocket,
    req: http.IncomingMessage,
    defaultTransport: 'usb-adb' | 'wifi-ws'
  ) {
    if (this.activeWs && this.activeWs !== ws) {
      try { this.activeWs.close(); } catch { /* ignore */ }
    }
    this.activeWs = ws;

    const remoteIp = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
    const isLoopback = remoteIp === '127.0.0.1' || remoteIp === '::1';

    this.status.connected = true;
    this.status.transport = isLoopback ? 'usb-adb' : defaultTransport;
    this.status.clientName = isLoopback ? 'Android USB Browser' : 'Wi-Fi Phone Browser';
    this.status.clientIp = remoteIp || 'localhost';
    this.status.phoneMuted = false;
    this.status.sampleRate = 48000;
    this.status.channels = 1;
    this.status.audioSourceLabel = 'WebAudio';
    this.emitStatus();

    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        const buf = Buffer.isBuffer(data)
          ? data
          : Array.isArray(data)
            ? Buffer.concat(data)
            : Buffer.from(data);
        if (buf.byteLength >= 2) {
          this.packetsCount++;
          this.callbacks.onPcmAudio(buf, this.status.sampleRate, this.status.channels);
        }
        return;
      }

      try {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'hello') {
          if (msg.clientName) this.status.clientName = String(msg.clientName);
          if (msg.transport === 'usb-adb' || msg.transport === 'wifi-ws') {
            this.status.transport = msg.transport;
          }
          if (typeof msg.sampleRate === 'number' && msg.sampleRate >= 8000) {
            this.status.sampleRate = msg.sampleRate;
          }
          if (msg.channels === 2) this.status.channels = 2;
          else this.status.channels = 1;
          this.emitStatus();
        } else if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', t: msg.t }));
        } else if (msg.type === 'latency' && typeof msg.ms === 'number') {
          this.status.latencyMs = msg.ms;
          this.emitStatus();
        } else if (msg.type === 'mute') {
          this.status.phoneMuted = Boolean(msg.muted);
          this.emitStatus();
        }
      } catch {
        // Ignore malformed JSON
      }
    });

    ws.on('close', () => {
      if (this.activeWs === ws) {
        this.activeWs = null;
        if (!this.activeTcp) {
          this.status.connected = false;
          this.status.transport = 'none';
          this.status.packetsPerSec = 0;
          this.status.latencyMs = 0;
          this.status.phoneMuted = false;
          this.emitStatus();
        }
      }
    });
  }

  private sendTcpFrame(socket: net.Socket, type: number, payload: Buffer) {
    if (socket.destroyed) return;
    const header = Buffer.allocUnsafe(5);
    header.writeUInt8(type, 0);
    header.writeUInt32LE(payload.length, 1);
    socket.write(Buffer.concat([header, payload]));
  }

  private handleTcpConnection(socket: net.Socket) {
    if (this.activeTcp && this.activeTcp !== socket) {
      try { this.activeTcp.destroy(); } catch { /* ignore */ }
    }
    this.activeTcp = socket;
    socket.setNoDelay(true);

    const remoteIp = (socket.remoteAddress || '').replace(/^::ffff:/, '');
    const isLoopback = remoteIp === '127.0.0.1' || remoteIp === '::1';

    this.status.connected = true;
    this.status.transport = 'tcp-native';
    this.status.clientName = isLoopback ? 'Android Native (USB)' : 'Android Native (Wi-Fi)';
    this.status.clientIp = remoteIp || 'USB';
    this.status.sampleRate = 48000;
    this.status.channels = 1;
    this.status.audioSourceLabel = 'Native PCM';
    this.status.latencyMs = isLoopback ? 3 : 8;
    this.status.phoneMuted = false;
    this.emitStatus();

    let rxBuf: Buffer = Buffer.alloc(0);
    let handshakeDone = false;

    socket.on('data', (chunk: Buffer) => {
      rxBuf = rxBuf.length > 0 ? Buffer.concat([rxBuf, chunk]) : chunk;

      // 1) Parse 12-byte + name handshake ("TMIC" + ver + ch + sr + nameLen + name)
      if (!handshakeDone) {
        if (rxBuf.length < 4) return;
        const magic = rxBuf.subarray(0, 4).toString('ascii');
        if (magic === 'TMIC') {
          if (rxBuf.length < 12) return;
          const ch = rxBuf.readUInt8(5) === 2 ? 2 : 1;
          const sr = rxBuf.readUInt32LE(6);
          const nameLen = rxBuf.readUInt16LE(10);
          if (rxBuf.length < 12 + nameLen) return;
          const devName = rxBuf.subarray(12, 12 + nameLen).toString('utf8').trim();
          rxBuf = rxBuf.subarray(12 + nameLen);
          handshakeDone = true;

          this.status.channels = ch;
          this.status.sampleRate = sr >= 8000 && sr <= 192000 ? sr : 48000;
          if (devName) {
            this.status.clientName = `${devName} (${isLoopback ? 'USB' : 'Wi-Fi'})`;
          }
          this.emitStatus();
          this.sendTcpFrame(socket, 0x03, Buffer.from(JSON.stringify({ type: 'ack', ok: true })));
        } else {
          // Legacy unframed raw Int16 PCM fallback
          handshakeDone = true;
        }
      }

      // 2) Parse framed packets: [type:1B][length:4B LE][payload]
      while (rxBuf.length >= 5) {
        const frameType = rxBuf.readUInt8(0);
        const frameLen = rxBuf.readUInt32LE(1);

        // Sanity guard against corrupted stream
        if (frameLen > 262144 || (frameType !== 0x01 && frameType !== 0x02)) {
          rxBuf = Buffer.alloc(0);
          break;
        }
        if (rxBuf.length < 5 + frameLen) break;

        const payload = rxBuf.subarray(5, 5 + frameLen);
        rxBuf = rxBuf.subarray(5 + frameLen);

        if (frameType === 0x01) {
          // Raw Int16LE PCM audio frame (mono or interleaved stereo)
          const align = this.status.channels === 2 ? 4 : 2;
          const validLen = payload.length - (payload.length % align);
          if (validLen > 0) {
            this.packetsCount++;
            this.callbacks.onPcmAudio(
              payload.subarray(0, validLen),
              this.status.sampleRate,
              this.status.channels
            );
          }
        } else if (frameType === 0x02) {
          // JSON control packet
          try {
            const msg = JSON.parse(payload.toString('utf8'));
            if (msg.type === 'ping') {
              this.sendTcpFrame(socket, 0x03, Buffer.from(JSON.stringify({ type: 'pong', t: msg.t })));
            } else if (msg.type === 'latency' && typeof msg.ms === 'number') {
              this.status.latencyMs = Math.max(1, Math.round(msg.ms));
              this.emitStatus();
            } else if (msg.type === 'mute') {
              this.status.phoneMuted = Boolean(msg.muted);
              this.emitStatus();
            } else if (msg.type === 'config') {
              if (msg.channels === 2 || msg.channels === 1) this.status.channels = msg.channels;
              if (typeof msg.sampleRate === 'number') this.status.sampleRate = msg.sampleRate;
              if (typeof msg.source === 'string') this.status.audioSourceLabel = msg.source;
              this.emitStatus();
            }
          } catch { /* ignore */ }
        }
      }
    });

    const cleanup = () => {
      if (this.activeTcp === socket) {
        this.activeTcp = null;
        if (!this.activeWs) {
          this.status.connected = false;
          this.status.transport = 'none';
          this.status.packetsPerSec = 0;
          this.status.latencyMs = 0;
          this.status.phoneMuted = false;
          this.emitStatus();
        }
      }
    };
    socket.on('close', cleanup);
    socket.on('error', cleanup);
  }

  public stop() {
    if (this.ppsTimer) clearInterval(this.ppsTimer);
    try { this.activeWs?.close(); } catch { /* ignore */ }
    try { this.activeTcp?.destroy(); } catch { /* ignore */ }
    try { this.wssHttp?.close(); } catch { /* ignore */ }
    try { this.wssHttps?.close(); } catch { /* ignore */ }
    try { this.httpServer?.close(); } catch { /* ignore */ }
    try { this.httpsServer?.close(); } catch { /* ignore */ }
    try { this.tcpServer?.close(); } catch { /* ignore */ }
    try { this.udpServer?.close(); } catch { /* ignore */ }
  }
}

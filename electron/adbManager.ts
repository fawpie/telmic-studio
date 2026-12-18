import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import type { AdbDevice } from '../src/types/audio';

const execFileAsync = promisify(execFile);

export class AdbManager {
  private adbPath: string = 'adb';
  private bundled: boolean = false;
  private available: boolean = false;
  private devices: AdbDevice[] = [];
  private reversePorts: number[] = [];
  private reversedSerials = new Set<string>();
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  private isPolling = false;
  private recoveredOnce = false;
  private lastError: string = '';
  private onChange: ((info: { available: boolean; bundled: boolean; devices: AdbDevice[]; error: string }) => void) | null = null;

  constructor(portsToReverse: number[]) {
    this.reversePorts = portsToReverse;
    this.resolveAdbBinary();
  }

  private resolveAdbBinary() {
    const candidates: Array<{ p: string; bundled: boolean }> = [];

    // 1. Packaged Electron resources/platform-tools/adb.exe
    const resPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
    if (resPath) {
      candidates.push({ p: path.join(resPath, 'platform-tools', 'adb.exe'), bundled: true });
    }
    // 2. Project bundled resources/platform-tools/adb.exe
    candidates.push({ p: path.join(__dirname, '../resources/platform-tools/adb.exe'), bundled: true });
    candidates.push({ p: path.resolve('resources/platform-tools/adb.exe'), bundled: true });

    // 3. System Android SDK fallback
    if (process.env.ANDROID_HOME) {
      candidates.push({ p: path.join(process.env.ANDROID_HOME, 'platform-tools', 'adb.exe'), bundled: false });
    }
    if (process.env.LOCALAPPDATA) {
      candidates.push({
        p: path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', 'adb.exe'),
        bundled: false,
      });
    }

    for (const c of candidates) {
      if (fs.existsSync(c.p)) {
        this.adbPath = c.p;
        this.bundled = c.bundled;
        this.available = true;
        return;
      }
    }

    this.adbPath = 'adb';
    this.bundled = false;
  }

  public start(
    onChange: (info: { available: boolean; bundled: boolean; devices: AdbDevice[]; error: string }) => void
  ) {
    this.onChange = onChange;
    this.stopped = false;
    this.schedulePoll(200);
  }

  public stop() {
    this.stopped = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  public getState() {
    return {
      available: this.available,
      bundled: this.bundled,
      devices: this.devices,
      error: this.lastError,
    };
  }

  private schedulePoll(delayMs: number) {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(async () => {
      await this.poll();
      this.schedulePoll(3000);
    }, delayMs);
  }

  private async runAdb(args: string[], timeoutMs = 10000): Promise<string> {
    const { stdout } = await execFileAsync(this.adbPath, args, {
      timeout: timeoutMs,
      windowsHide: true,
      env: {
        ...process.env,
        ADB_MDNS_AUTO_CONNECT: '0',
      },
    });
    return stdout;
  }

  public async restartServer(): Promise<AdbDevice[]> {
    this.reversedSerials.clear();
    this.lastError = '';
    try {
      await this.runAdb(['kill-server'], 6000);
    } catch { /* ignore */ }
    try {
      await this.runAdb(['start-server'], 15000);
    } catch (err: unknown) {
      this.lastError = err instanceof Error ? err.message : String(err);
    }
    return this.poll(true);
  }

  public async poll(forceEmit = false): Promise<AdbDevice[]> {
    if (this.isPolling) return this.devices;
    this.isPolling = true;
    try {
      let out = '';
      try {
        out = await this.runAdb(['devices', '-l'], 12000);
        this.available = true;
        this.lastError = '';
        this.recoveredOnce = false;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        // Auto-recover once if daemon socket had protocol fault or connection reset
        if (!this.recoveredOnce && /protocol fault|connection reset|cannot connect|daemon/i.test(msg)) {
          this.recoveredOnce = true;
          try { await this.runAdb(['kill-server'], 5000); } catch { /* ignore */ }
          try { await this.runAdb(['start-server'], 15000); } catch { /* ignore */ }
          out = await this.runAdb(['devices', '-l'], 12000);
          this.available = true;
          this.lastError = '';
        } else {
          throw err;
        }
      }

      const lines = out
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('List of devices') && !l.startsWith('*'));

      const parsed: AdbDevice[] = [];
      const activeSerials = new Set<string>();

      for (const line of lines) {
        const parts = line.split(/\s+/);
        if (parts.length < 2) continue;
        const serial = parts[0];
        const state = parts[1];
        const modelMatch = line.match(/model:([^\s]+)/);
        const model = modelMatch ? modelMatch[1].replace(/_/g, ' ') : undefined;

        activeSerials.add(serial);
        let reverseReady = this.reversedSerials.has(serial);

        if (state === 'device' && !reverseReady) {
          reverseReady = await this.ensureReverse(serial);
          if (reverseReady) this.reversedSerials.add(serial);
        }
        parsed.push({ serial, state, model, reverseReady });
      }

      // Prune disconnected serials from reverse cache
      for (const s of Array.from(this.reversedSerials)) {
        if (!activeSerials.has(s)) this.reversedSerials.delete(s);
      }

      const changed = forceEmit || JSON.stringify(parsed) !== JSON.stringify(this.devices);
      this.devices = parsed;
      if (changed && this.onChange) {
        this.onChange(this.getState());
      }
      return parsed;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.lastError = msg;
      this.available = fs.existsSync(this.adbPath);
      this.devices = [];
      this.onChange?.(this.getState());
      return [];
    } finally {
      this.isPolling = false;
    }
  }

  public async ensureReverse(serial: string): Promise<boolean> {
    try {
      for (const port of this.reversePorts) {
        await this.runAdb(['-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`], 6000);
      }
      return true;
    } catch {
      return false;
    }
  }

  public async openBrowserOnPhone(url: string, serial?: string): Promise<{ ok: boolean; error?: string }> {
    const target = serial || this.devices.find((d) => d.state === 'device')?.serial;
    if (!target) {
      return { ok: false, error: 'USB ile bağlı yetkili Android cihaz bulunamadı.' };
    }
    try {
      await this.ensureReverse(target);
      await this.runAdb(
        ['-s', target, 'shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', url],
        8000
      );
      return { ok: true };
    } catch (err: unknown) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  public async installAndLaunchApk(
    apkPath: string,
    serial?: string
  ): Promise<{ ok: boolean; error?: string; message?: string }> {
    const target = serial || this.devices.find((d) => d.state === 'device')?.serial;
    if (!target) {
      return { ok: false, error: 'USB ile bağlı yetkili Android cihaz bulunamadı.' };
    }
    try {
      await this.ensureReverse(target);
      try {
        await this.runAdb(['-s', target, 'install', '-r', '-d', apkPath], 60000);
      } catch (installErr: unknown) {
        const msg = installErr instanceof Error ? installErr.message : String(installErr);
        if (/DOWNGRADE|UPDATE_INCOMPATIBLE|SIGNATURE/i.test(msg)) {
          try { await this.runAdb(['-s', target, 'uninstall', 'com.telmic.studio'], 15000); } catch { /* ignore */ }
          await this.runAdb(['-s', target, 'install', apkPath], 60000);
        } else {
          throw installErr;
        }
      }
      await this.runAdb(
        ['-s', target, 'shell', 'am', 'start', '-n', 'com.telmic.studio/.MainActivity'],
        8000
      );
      return { ok: true, message: 'TelMic Studio APK kuruldu ve telefonda açıldı.' };
    } catch (err: unknown) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
}

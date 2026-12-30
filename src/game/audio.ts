/**
 * 声音播放管理类（基于 Web Audio API）。
 *
 * 能力：
 * - 多音轨：按用途划分独立音量总线（sfx 音效 / bgm 背景音乐 / ui 界面音），
 *   每条音轨有独立 GainNode，可单独调节音量，互不影响；最终汇总到 master 主音量。
 * - 多声部叠加：同一音效可以同时播放多次（每次创建独立的 AudioBufferSourceNode），
 *   互不打断；通过 maxVoices 限制同一音效的最大同时发声数，超出时停止最早的一个。
 * - 循环播放：注册时设置 loop: true 可用于背景音乐 / 持续音效，用 stop(key) 停止。
 * - 预加载与自动解锁：先 fetch 原始音频，首次用户交互（unlock）后创建 / 恢复 AudioContext 并解码；
 *   浏览器自动播放策略要求必须在用户手势中恢复 AudioContext，否则会静音。
 *
 * 用法示例：
 *   const audio = new SoundManager({ masterVolume: 0.8, trackVolumes: { bgm: 0.5 } });
 *   audio.register('fire', { url: SOUND_FIRE, track: 'sfx', volume: 0.8, maxVoices: 6 });
 *   audio.register('bgm', { url: SOUND_BGM, track: 'bgm', loop: true, volume: 0.6 });
 *   void audio.preloadAll();
 *   window.addEventListener('pointerdown', () => audio.unlock());
 *   audio.play('fire');
 */

export const SOUND_TRACKS = ['sfx', 'bgm', 'ui'] as const;
export type SoundTrack = (typeof SOUND_TRACKS)[number];

export interface SoundManagerOptions {
  /** 主音量 0~1，默认 1 */
  masterVolume?: number;
  /** 各音轨初始音量 0~1，默认 sfx=1、bgm=0.7、ui=0.8 */
  trackVolumes?: Partial<Record<SoundTrack, number>>;
}

export interface SoundRegisterOptions {
  /** 音频文件 URL（由 resources.ts 统一提供） */
  url: string;
  /** 所属音轨（音量总线），默认 'sfx' */
  track?: SoundTrack;
  /** 单音效音量倍率 0~1，默认 1 */
  volume?: number;
  /** 同一音效最大同时发声数（多声部叠加上限），默认 4；循环音默认 1 */
  maxVoices?: number;
  /** 是否循环播放，默认 false */
  loop?: boolean;
}

export interface SoundPlayOptions {
  /** 本次播放的音量倍率（与注册音量相乘），默认 1 */
  volume?: number;
  /** 本次播放的播放速率，默认 1（0.25~4） */
  playbackRate?: number;
}

interface SoundEntry {
  url: string;
  track: SoundTrack;
  volume: number;
  maxVoices: number;
  loop: boolean;
  buffer: AudioBuffer | null;
  failed: boolean;
}

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

type AudioContextCtor = new (options?: AudioContextOptions) => AudioContext;

const DEFAULT_TRACK_VOLUMES: Record<SoundTrack, number> = {
  sfx: 1,
  bgm: 0.7,
  ui: 0.8,
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const scope = window as typeof window & {
    webkitAudioContext?: AudioContextCtor;
  };
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
}

export class SoundManager {
  private readonly sounds = new Map<string, SoundEntry>();
  /** 预加载得到、尚未解码的原始音频数据 */
  private readonly rawBuffers = new Map<string, ArrayBuffer>();
  private readonly fetchPromises = new Map<string, Promise<void>>();
  private readonly decodePromises = new Map<string, Promise<AudioBuffer | null>>();
  /** 每个音效当前正在发声的声部列表（按创建顺序，最早的在前） */
  private readonly activeVoices = new Map<string, Voice[]>();

  private context: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private readonly trackGains = new Map<SoundTrack, GainNode>();
  private masterVolume: number;
  private readonly trackVolumes: Record<SoundTrack, number>;

  constructor(options: SoundManagerOptions = {}) {
    this.masterVolume = clamp(options.masterVolume ?? 1, 0, 1);
    this.trackVolumes = {
      sfx: clamp(options.trackVolumes?.sfx ?? DEFAULT_TRACK_VOLUMES.sfx, 0, 1),
      bgm: clamp(options.trackVolumes?.bgm ?? DEFAULT_TRACK_VOLUMES.bgm, 0, 1),
      ui: clamp(options.trackVolumes?.ui ?? DEFAULT_TRACK_VOLUMES.ui, 0, 1),
    };
  }

  /** 注册（或覆盖）一个音效 */
  register(key: string, options: SoundRegisterOptions): void {
    const loop = options.loop ?? false;
    this.sounds.set(key, {
      url: options.url,
      track: options.track ?? 'sfx',
      volume: clamp(options.volume ?? 1, 0, 1),
      maxVoices: Math.max(1, Math.floor(options.maxVoices ?? (loop ? 1 : 4))),
      loop,
      buffer: null,
      failed: false,
    });
    this.rawBuffers.delete(key);
    this.fetchPromises.delete(key);
    this.decodePromises.delete(key);
  }

  /** 在用户手势中调用：创建 / 恢复 AudioContext 并解码已加载的音频 */
  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    if (ctx.state !== 'running' && ctx.state !== 'closed') {
      void ctx.resume().catch(() => {
        /* 某些环境不支持 / 被策略拒绝，保持静默 */
      });
    }
    void this.decodePending();
  }

  /** 预加载全部已注册音效（只 fetch 原始数据；解码在 unlock 或首次播放时进行） */
  async preloadAll(): Promise<void> {
    const keys = [...this.sounds.keys()];
    await Promise.all(keys.map((key) => this.fetchSound(key)));
    if (this.context) {
      await this.decodePending();
    }
  }

  /** 播放一个音效；同一声部可多次调用形成叠加（受 maxVoices 限制） */
  play(key: string, options: SoundPlayOptions = {}): void {
    const entry = this.sounds.get(key);
    if (!entry || entry.failed) {
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    if (ctx.state !== 'running' && ctx.state !== 'closed') {
      void ctx.resume().catch(() => {});
    }
    if (!entry.buffer) {
      // 还没解码完成：先加载 / 解码，完成后再补播这一声（首次交互后的第一发可能延迟几十毫秒）
      if (this.rawBuffers.has(key)) {
        void this.decodeKey(key).then((buffer) => {
          if (buffer) {
            this.startVoice(key, entry, options);
          }
        });
      } else {
        void this.fetchSound(key)
          .then(() => this.decodeKey(key))
          .then((buffer) => {
            if (buffer) {
              this.startVoice(key, entry, options);
            }
          });
      }
      return;
    }
    this.startVoice(key, entry, options);
  }

  /** 停止某个音效的所有发声（含循环音） */
  stop(key: string): void {
    const voices = this.activeVoices.get(key);
    if (!voices) {
      return;
    }
    for (const voice of [...voices]) {
      try {
        voice.source.stop();
      } catch {
        /* 已停止 */
      }
    }
  }

  /** 停止所有音效 */
  stopAll(): void {
    for (const key of [...this.activeVoices.keys()]) {
      this.stop(key);
    }
  }

  /** 设置主音量 0~1 */
  setMasterVolume(volume: number): void {
    this.masterVolume = clamp(volume, 0, 1);
    if (this.masterGain && this.context) {
      this.masterGain.gain.setTargetAtTime(
        this.masterVolume,
        this.context.currentTime,
        0.02,
      );
    }
  }

  /** 设置某条音轨的音量 0~1 */
  setTrackVolume(track: SoundTrack, volume: number): void {
    this.trackVolumes[track] = clamp(volume, 0, 1);
    const gain = this.trackGains.get(track);
    if (gain && this.context) {
      gain.gain.setTargetAtTime(this.trackVolumes[track], this.context.currentTime, 0.02);
    }
  }

  getMasterVolume(): number {
    return this.masterVolume;
  }

  getTrackVolume(track: SoundTrack): number {
    return this.trackVolumes[track];
  }

  /** 某个音效是否已解码完成、可以立即播放 */
  isLoaded(key: string): boolean {
    return Boolean(this.sounds.get(key)?.buffer);
  }

  /** 某个音效当前正在发声的声部数量 */
  getActiveVoices(key: string): number {
    return this.activeVoices.get(key)?.length ?? 0;
  }

  /** AudioContext 当前状态（未创建时为 'uninitialized'） */
  getContextState(): AudioContextState | 'uninitialized' {
    return this.context ? this.context.state : 'uninitialized';
  }

  // ---------- 内部实现 ----------

  private ensureContext(): AudioContext | null {
    if (this.context) {
      return this.context;
    }
    const Ctor = getAudioContextCtor();
    if (!Ctor) {
      return null;
    }
    try {
      this.context = new Ctor({ latencyHint: 'interactive' });
    } catch (error) {
      console.warn('[audio] AudioContext 创建失败：', error);
      return null;
    }
    this.masterGain = this.context.createGain();
    this.masterGain.gain.value = this.masterVolume;
    this.masterGain.connect(this.context.destination);
    for (const track of SOUND_TRACKS) {
      this.getTrackGain(track);
    }
    return this.context;
  }

  private getTrackGain(track: SoundTrack): GainNode | null {
    if (!this.context || !this.masterGain) {
      return null;
    }
    let gain = this.trackGains.get(track);
    if (!gain) {
      gain = this.context.createGain();
      gain.gain.value = this.trackVolumes[track];
      gain.connect(this.masterGain);
      this.trackGains.set(track, gain);
    }
    return gain;
  }

  private fetchSound(key: string): Promise<void> {
    const entry = this.sounds.get(key);
    if (!entry || entry.buffer || this.rawBuffers.has(key)) {
      return Promise.resolve();
    }
    const inFlight = this.fetchPromises.get(key);
    if (inFlight) {
      return inFlight;
    }
    const promise = fetch(entry.url)
      .then((response) => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        return response.arrayBuffer();
      })
      .then((raw) => {
        if (this.sounds.get(key) === entry) {
          this.rawBuffers.set(key, raw);
        }
      })
      .catch((error: unknown) => {
        if (this.sounds.get(key) === entry) {
          entry.failed = true;
        }
        console.warn(`[audio] 音效加载失败 ${key} (${entry.url})：`, error);
      })
      .finally(() => {
        this.fetchPromises.delete(key);
      });
    this.fetchPromises.set(key, promise);
    return promise;
  }

  private async decodePending(): Promise<void> {
    if (!this.context) {
      return;
    }
    const keys = [...this.rawBuffers.keys()];
    await Promise.all(keys.map((key) => this.decodeKey(key)));
  }

  /** 把原始音频数据解码为 AudioBuffer（同一 key 不会重复解码） */
  private decodeKey(key: string): Promise<AudioBuffer | null> {
    const entry = this.sounds.get(key);
    if (!entry) {
      return Promise.resolve(null);
    }
    if (entry.buffer) {
      return Promise.resolve(entry.buffer);
    }
    const inFlight = this.decodePromises.get(key);
    if (inFlight) {
      return inFlight;
    }
    const raw = this.rawBuffers.get(key);
    const ctx = this.context;
    if (!raw || !ctx) {
      return Promise.resolve(null);
    }
    const promise = ctx
      .decodeAudioData(raw)
      .then((buffer) => {
        const current = this.sounds.get(key);
        if (current === entry) {
          current.buffer = buffer;
        }
        this.rawBuffers.delete(key);
        return buffer;
      })
      .catch((error: unknown) => {
        entry.failed = true;
        console.warn(`[audio] 音频解码失败 ${key}：`, error);
        return null;
      })
      .finally(() => {
        this.decodePromises.delete(key);
      });
    this.decodePromises.set(key, promise);
    return promise;
  }

  private startVoice(key: string, entry: SoundEntry, options: SoundPlayOptions): void {
    const ctx = this.context;
    const trackGain = this.getTrackGain(entry.track);
    if (!ctx || !trackGain || !entry.buffer) {
      return;
    }
    let voices = this.activeVoices.get(key);
    if (!voices) {
      voices = [];
      this.activeVoices.set(key, voices);
    }
    // 超过同音效最大同时发声数时，停止最早的发声，保证可叠加又不会无限膨胀
    while (voices.length >= entry.maxVoices) {
      const oldest = voices.shift();
      if (oldest) {
        try {
          oldest.source.stop();
        } catch {
          /* 已停止 */
        }
      }
    }

    const source = ctx.createBufferSource();
    source.buffer = entry.buffer;
    source.loop = entry.loop;
    source.playbackRate.value = clamp(options.playbackRate ?? 1, 0.25, 4);

    const gain = ctx.createGain();
    gain.gain.value = clamp(entry.volume * (options.volume ?? 1), 0, 2);
    source.connect(gain);
    gain.connect(trackGain);

    const voice: Voice = { source, gain };
    voices.push(voice);
    source.onended = () => {
      const list = this.activeVoices.get(key);
      if (list) {
        const index = list.indexOf(voice);
        if (index >= 0) {
          list.splice(index, 1);
        }
        if (list.length === 0) {
          this.activeVoices.delete(key);
        }
      }
      source.disconnect();
      gain.disconnect();
    };
    source.start();
  }
}

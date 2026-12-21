import { clamp } from '@shared/format';

export interface AudioEngineCallbacks {
  onTime: (time: number) => void;
  onDuration: (duration: number) => void;
  onEnded: () => void;
  onError: (message: string) => void;
  onPlay: () => void;
  onPause: () => void;
}

function mediaErrorMessage(audio: HTMLAudioElement): string {
  const code = audio.error?.code;
  if (code === 2) return 'Не удалось прочитать файл — возможно, он на съёмном диске или перемещён';
  if (code === 3) return 'Не удалось декодировать файл';
  if (code === 4) return 'Формат файла не поддерживается или файл недоступен';
  return 'Не удалось воспроизвести трек';
}

/**
 * Thin wrapper around a single HTMLAudioElement. Local files are served by the
 * main process through the volna-media:// protocol (with Range support).
 */
export class AudioEngine {
  private audio: HTMLAudioElement | null = null;
  private loadedTrackId: string | null = null;
  private callbacks: AudioEngineCallbacks = {
    onTime: () => undefined,
    onDuration: () => undefined,
    onEnded: () => undefined,
    onError: () => undefined,
    onPlay: () => undefined,
    onPause: () => undefined
  };
  private pendingSeek: number | null = null;
  private volumeValue = 0.8;
  private mutedValue = false;

  configure(callbacks: AudioEngineCallbacks): void {
    this.callbacks = callbacks;
  }

  init(volume: number, muted: boolean): void {
    this.volumeValue = clamp(volume, 0, 1);
    this.mutedValue = muted;
    if (this.audio) {
      this.audio.volume = this.volumeValue;
      this.audio.muted = this.mutedValue;
      return;
    }

    const audio = new Audio();
    audio.preload = 'auto';
    audio.volume = this.volumeValue;
    audio.muted = this.mutedValue;

    audio.addEventListener('timeupdate', () => {
      this.callbacks.onTime(audio.currentTime);
    });
    audio.addEventListener('durationchange', () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        this.callbacks.onDuration(audio.duration);
      }
    });
    audio.addEventListener('loadedmetadata', () => {
      if (this.pendingSeek != null) {
        const target = this.pendingSeek;
        this.pendingSeek = null;
        try {
          audio.currentTime = target;
          this.callbacks.onTime(audio.currentTime);
        } catch {
          // ignore seek errors before metadata
        }
      }
    });
    audio.addEventListener('ended', () => {
      this.callbacks.onEnded();
    });
    audio.addEventListener('play', () => {
      this.callbacks.onPlay();
    });
    audio.addEventListener('pause', () => {
      this.callbacks.onPause();
    });
    audio.addEventListener('error', () => {
      if (!audio.error || audio.error.code === 1) return;
      this.callbacks.onError(mediaErrorMessage(audio));
    });

    this.audio = audio;
  }

  private ensureInit(): HTMLAudioElement {
    if (!this.audio) this.init(this.volumeValue, this.mutedValue);
    return this.audio as HTMLAudioElement;
  }

  getLoadedTrackId(): string | null {
    return this.loadedTrackId;
  }

  isLoaded(trackId: string): boolean {
    return this.loadedTrackId === trackId;
  }

  isPlaying(): boolean {
    return Boolean(this.audio && !this.audio.paused && !this.audio.ended);
  }

  /**
   * Loads a track and optionally starts playback. Calling it for the already
   * loaded track restarts that track from the beginning (used when the user
   * clicks the current track again); plain resume goes through play().
   */
  load(trackId: string, autoplay: boolean): void {
    const audio = this.ensureInit();
    if (this.loadedTrackId !== trackId) {
      this.loadedTrackId = trackId;
      this.pendingSeek = null;
      audio.src = `volna-media://track/${encodeURIComponent(trackId)}`;
      audio.load();
    } else {
      this.pendingSeek = null;
      if (audio.readyState >= 1) {
        try {
          audio.currentTime = 0;
        } catch {
          this.pendingSeek = 0;
        }
      } else {
        this.pendingSeek = 0;
      }
      this.callbacks.onTime(0);
    }
    if (autoplay) this.play();
  }

  play(): void {
    const audio = this.ensureInit();
    if (!this.loadedTrackId) return;
    try {
      const promise = audio.play();
      if (promise) {
        promise.catch((error: unknown) => {
          const name = error instanceof Error ? error.name : '';
          if (name === 'AbortError') return;
          this.callbacks.onError('Не удалось запустить воспроизведение');
        });
      }
    } catch {
      this.callbacks.onError('Не удалось запустить воспроизведение');
    }
  }

  pause(): void {
    this.audio?.pause();
  }

  stop(): void {
    if (!this.audio) return;
    this.loadedTrackId = null;
    this.pendingSeek = null;
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
  }

  seek(seconds: number): void {
    const audio = this.audio;
    if (!audio || !this.loadedTrackId) return;
    if (audio.readyState < 1) {
      this.pendingSeek = seconds;
      return;
    }
    try {
      audio.currentTime = seconds;
      this.callbacks.onTime(audio.currentTime);
    } catch {
      this.pendingSeek = seconds;
    }
  }

  setVolume(volume: number): void {
    this.volumeValue = clamp(volume, 0, 1);
    if (this.audio) this.audio.volume = this.volumeValue;
  }

  setMuted(muted: boolean): void {
    this.mutedValue = muted;
    if (this.audio) this.audio.muted = this.mutedValue;
  }

  getCurrentTime(): number {
    return this.audio?.currentTime ?? 0;
  }

  /** For diagnostics/tests. */
  getAudioElement(): HTMLAudioElement | null {
    return this.audio;
  }
}

export const audioEngine = new AudioEngine();

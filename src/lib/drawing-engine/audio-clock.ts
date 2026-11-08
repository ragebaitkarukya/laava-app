/**
 * Laava SlipPad 2D: AudioClock Interface & Fixed-Schedule Provider (Section 5)
 * 
 * Synchronizes caption streaming and visual animation beats with speech audio.
 * In Phase 1, runs on a deterministic fixed words-per-second schedule (2.6 wps)
 * without requiring network-bound TTS providers.
 */

import { SLIPPAD_CONFIG } from './config.ts';

export interface AudioClock {
  start(narrationText: string, beat?: number): void;
  pause(): void;
  resume(): void;
  stop(): void;
  getCurrentTime(): number; // in seconds
  getDuration(): number;   // estimated or exact duration in seconds
  getCurrentWordIndex(): number;
  getWords(): string[];
  isPlaying(): boolean;
  onWord(cb: (word: string, index: number) => void): () => void;
  onComplete(cb: () => void): () => void;
}

export class WordScheduleAudioClock implements AudioClock {
  private wordsPerSecond: number;
  private words: string[] = [];
  private startTime: number = 0;
  private pauseTime: number = 0;
  private elapsedBeforePause: number = 0;
  private playing: boolean = false;
  private timerId: any = null;
  private lastReportedWordIndex: number = -1;
  private wordListeners: Set<(word: string, index: number) => void> = new Set();
  private completeListeners: Set<() => void> = new Set();

  constructor(wordsPerSecond: number = SLIPPAD_CONFIG.audio.wordsPerSecond) {
    this.wordsPerSecond = wordsPerSecond;
    console.log(`[AudioClock] Phase 1 active: running captions on fixed ${this.wordsPerSecond} words/sec schedule (no TTS wired)`);
  }

  public start(narrationText: string, _beat?: number): void {
    this.stop();
    this.words = narrationText.trim().split(/\s+/).filter(Boolean);
    if (this.words.length === 0) return;

    this.playing = true;
    this.elapsedBeforePause = 0;
    this.startTime = performance.now();
    this.lastReportedWordIndex = -1;

    this.tick = this.tick.bind(this);
    this.timerId = requestAnimationFrame(this.tick);
  }

  private tick(): void {
    if (!this.playing) return;
    const now = performance.now();
    const currentSeconds = (now - this.startTime + this.elapsedBeforePause) / 1000;
    const totalDuration = this.getDuration();

    // Calculate current word index
    const expectedWordIndex = Math.min(
      this.words.length - 1,
      Math.floor(currentSeconds * this.wordsPerSecond)
    );

    if (expectedWordIndex > this.lastReportedWordIndex && expectedWordIndex < this.words.length) {
      for (let i = this.lastReportedWordIndex + 1; i <= expectedWordIndex; i++) {
        const word = this.words[i];
        for (const cb of this.wordListeners) {
          cb(word, i);
        }
      }
      this.lastReportedWordIndex = expectedWordIndex;
    }

    if (currentSeconds >= totalDuration) {
      this.playing = false;
      for (const cb of this.completeListeners) {
        cb();
      }
      return;
    }

    this.timerId = requestAnimationFrame(this.tick);
  }

  public pause(): void {
    if (!this.playing) return;
    this.playing = false;
    this.pauseTime = performance.now();
    this.elapsedBeforePause += (this.pauseTime - this.startTime);
    if (this.timerId) {
      cancelAnimationFrame(this.timerId);
      this.timerId = null;
    }
  }

  public resume(): void {
    if (this.playing || this.words.length === 0) return;
    this.playing = true;
    this.startTime = performance.now();
    this.timerId = requestAnimationFrame(this.tick);
  }

  public stop(): void {
    this.playing = false;
    if (this.timerId) {
      cancelAnimationFrame(this.timerId);
      this.timerId = null;
    }
    this.words = [];
    this.lastReportedWordIndex = -1;
  }

  public getCurrentTime(): number {
    if (!this.playing) return this.elapsedBeforePause / 1000;
    return (performance.now() - this.startTime + this.elapsedBeforePause) / 1000;
  }

  public getDuration(): number {
    if (this.words.length === 0) return 0;
    return this.words.length / this.wordsPerSecond;
  }

  public getCurrentWordIndex(): number {
    return this.lastReportedWordIndex;
  }

  public getWords(): string[] {
    return [...this.words];
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public onWord(cb: (word: string, index: number) => void): () => void {
    this.wordListeners.add(cb);
    return () => this.wordListeners.delete(cb);
  }

  public onComplete(cb: () => void): () => void {
    this.completeListeners.add(cb);
    return () => this.completeListeners.delete(cb);
  }
}

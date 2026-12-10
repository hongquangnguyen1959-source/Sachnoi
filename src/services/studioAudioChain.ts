import type { VoiceGender } from "../types";

/**
 * Subtle real-time broadcast audiobook mastering chain using Web Audio API:
 * - Cleans sub-bass rumble (65Hz highpass)
 * - Adds close-mic human chest warmth (175Hz low-shelf)
 * - Softens robotic digital sibilance (5.8kHz de-esser dip)
 * - Gently lifts storytelling presence (2.7kHz peaking)
 * - Smooths dynamics so quiet emotional lines feel intimate and close
 *
 * Gracefully no-ops if Web Audio API is unavailable; native <audio> playback always works.
 */
export class StudioAudioChain {
  private ctx: AudioContext | null = null;
  private warmthFilter: BiquadFilterNode | null = null;
  private attachedElements = new WeakSet<HTMLAudioElement>();
  private inputBus: GainNode | null = null;
  private currentVoice: VoiceGender = "male";

  private ensureContext(): boolean {
    if (this.ctx) return true;
    if (typeof window === "undefined") return false;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      const ctx = new AudioCtx();
      const inputBus = ctx.createGain();
      inputBus.gain.value = 1.0;

      // 1. Clean low-end rumble
      const highpass = ctx.createBiquadFilter();
      highpass.type = "highpass";
      highpass.frequency.value = 65;
      highpass.Q.value = 0.7;

      // 2. Intimate close-mic chest warmth
      const warmth = ctx.createBiquadFilter();
      warmth.type = "lowshelf";
      warmth.frequency.value = 180;
      warmth.gain.value = this.currentVoice === "male" ? 2.8 : 1.6;

      // 3. Soft vocal presence for clear storytelling articulation
      const presence = ctx.createBiquadFilter();
      presence.type = "peaking";
      presence.frequency.value = 2700;
      presence.Q.value = 0.9;
      presence.gain.value = 1.4;

      // 4. Gentle de-esser to remove metallic TTS harshness
      const deEsser = ctx.createBiquadFilter();
      deEsser.type = "peaking";
      deEsser.frequency.value = 5800;
      deEsser.Q.value = 1.5;
      deEsser.gain.value = -2.8;

      // 5. Soft studio broadcast leveling
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -19;
      compressor.knee.value = 18;
      compressor.ratio.value = 2.4;
      compressor.attack.value = 0.008;
      compressor.release.value = 0.18;

      inputBus
        .connect(highpass)
        .connect(warmth)
        .connect(presence)
        .connect(deEsser)
        .connect(compressor)
        .connect(ctx.destination);

      this.ctx = ctx;
      this.inputBus = inputBus;
      this.warmthFilter = warmth;
      return true;
    } catch {
      return false;
    }
  }

  attachAudioElement(audio: HTMLAudioElement): void {
    if (this.attachedElements.has(audio)) return;
    if (!this.ensureContext() || !this.ctx || !this.inputBus) return;
    try {
      const source = this.ctx.createMediaElementSource(audio);
      source.connect(this.inputBus);
      this.attachedElements.add(audio);
    } catch {
      // Ignore if element cannot be attached; native output stays active
    }
  }

  setVoiceProfile(voice: VoiceGender): void {
    this.currentVoice = voice;
    if (this.warmthFilter && this.ctx) {
      this.warmthFilter.gain.setTargetAtTime(
        voice === "male" ? 2.8 : 1.6,
        this.ctx.currentTime,
        0.05,
      );
    }
  }

  resumeIfSuspended(): void {
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {
        // Ignore resume rejection outside user gesture
      });
    }
  }

  dispose(): void {
    if (this.ctx && this.ctx.state !== "closed") {
      this.ctx.close().catch(() => {
        // Ignore
      });
    }
    this.ctx = null;
    this.inputBus = null;
    this.warmthFilter = null;
  }
}

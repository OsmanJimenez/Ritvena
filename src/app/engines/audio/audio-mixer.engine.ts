import { Injectable } from '@angular/core';
import { MusicOperationParams } from '../../domain/operations/operation.models';

@Injectable({ providedIn: 'root' })
export class AudioMixerEngine {
  /**
   * Decodes any browser-supported audio/video file's audio track into an AudioBuffer.
   * Returns null if the file has no audio track or cannot be decoded as audio.
   */
  async decodeFileAudio(file: File): Promise<AudioBuffer | null> {
    const arrayBuffer = await file.arrayBuffer();
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    try {
      return await ctx.decodeAudioData(arrayBuffer.slice(0));
    } catch {
      return null;
    } finally {
      await ctx.close().catch(() => undefined);
    }
  }

  /**
   * Renders the mixed soundtrack offline using OfflineAudioContext.
   * Supports CA-05 (videoStartSec + musicStartSec) and CA-06 (independent volumes + fades + loop).
   */
  async renderMusicMix(
    videoFile: File,
    videoDurationSec: number,
    musicFile: File,
    params: MusicOperationParams,
  ): Promise<AudioBuffer> {
    const sampleRate = 48000;
    const channels = 2;
    const safeDuration = Math.max(0.2, videoDurationSec);
    const totalFrames = Math.max(1, Math.ceil(safeDuration * sampleRate));

    const offline = new OfflineAudioContext(channels, totalFrames, sampleRate);

    // 1. Original video audio (only if mixMode === 'mix' and originalVolume > 0)
    if (params.mixMode === 'mix' && params.originalVolume > 0.001) {
      const originalBuf = await this.decodeFileAudio(videoFile);
      if (originalBuf) {
        const origSource = offline.createBufferSource();
        origSource.buffer = originalBuf;
        const origGain = offline.createGain();
        origGain.gain.setValueAtTime(params.originalVolume, 0);
        origSource.connect(origGain);
        origGain.connect(offline.destination);
        origSource.start(0, 0, safeDuration);
      }
    }

    // 2. Imported music track
    const musicBuf = await this.decodeFileAudio(musicFile);
    if (!musicBuf) {
      throw new Error('No se pudo decodificar el archivo de música seleccionado.');
    }

    const startInVideo = Math.max(0, Math.min(params.videoStartSec, safeDuration));
    const availableInVideo = Math.max(0, safeDuration - startInVideo);
    const musicOffset = Math.max(0, Math.min(params.musicStartSec, Math.max(0, musicBuf.duration - 0.05)));
    const remainingInSong = Math.max(0.05, musicBuf.duration - musicOffset);

    let playDuration: number;
    if (params.musicDurationSec && params.musicDurationSec > 0) {
      playDuration = params.trimToVideoEnd
        ? Math.min(params.musicDurationSec, availableInVideo)
        : params.musicDurationSec;
    } else {
      playDuration = params.loopMusic
        ? availableInVideo
        : Math.min(remainingInSong, availableInVideo);
    }

    if (playDuration > 0.02 && params.musicVolume > 0.001) {
      const musicGain = offline.createGain();
      const targetVol = params.musicVolume;
      const fadeIn = Math.max(0, Math.min(params.fadeInSec, playDuration / 2));
      const fadeOut = Math.max(0, Math.min(params.fadeOutSec, playDuration / 2));
      const endInVideo = startInVideo + playDuration;

      if (fadeIn > 0.01) {
        musicGain.gain.setValueAtTime(0.0001, startInVideo);
        musicGain.gain.linearRampToValueAtTime(targetVol, startInVideo + fadeIn);
      } else {
        musicGain.gain.setValueAtTime(targetVol, startInVideo);
      }

      if (fadeOut > 0.01) {
        const fadeOutStart = Math.max(startInVideo + fadeIn, endInVideo - fadeOut);
        musicGain.gain.setValueAtTime(targetVol, fadeOutStart);
        musicGain.gain.linearRampToValueAtTime(0.0001, endInVideo);
      }

      musicGain.connect(offline.destination);

      if (params.loopMusic) {
        // Schedule looped chunks cleanly from musicOffset
        let scheduled = 0;
        let firstChunk = true;
        while (scheduled < playDuration - 0.01) {
          const offset = firstChunk ? musicOffset : 0;
          const chunkDur = Math.min(musicBuf.duration - offset, playDuration - scheduled);
          if (chunkDur <= 0.01) {
            break;
          }
          const src = offline.createBufferSource();
          src.buffer = musicBuf;
          src.connect(musicGain);
          src.start(startInVideo + scheduled, offset, chunkDur);
          scheduled += chunkDur;
          firstChunk = false;
        }
      } else {
        const src = offline.createBufferSource();
        src.buffer = musicBuf;
        src.connect(musicGain);
        src.start(startInVideo, musicOffset, Math.min(playDuration, remainingInSong));
      }
    }

    return offline.startRendering();
  }

  /**
   * Renders a single file's audio with a volume multiplier.
   */
  async renderAdjustedVolume(file: File, volume: number): Promise<AudioBuffer> {
    const decoded = await this.decodeFileAudio(file);
    if (!decoded) {
      throw new Error('El archivo no contiene una pista de audio decodificable.');
    }
    const offline = new OfflineAudioContext(
      decoded.numberOfChannels,
      decoded.length,
      decoded.sampleRate,
    );
    const src = offline.createBufferSource();
    src.buffer = decoded;
    const gain = offline.createGain();
    gain.gain.setValueAtTime(Math.max(0, volume), 0);
    src.connect(gain);
    gain.connect(offline.destination);
    src.start(0);
    return offline.startRendering();
  }

  /**
   * Concatenates audio slices from multiple video clips for merge operations.
   */
  async renderMergedAudio(
    clips: Array<{ file: File; startSec: number; endSec: number }>,
  ): Promise<AudioBuffer | null> {
    const sampleRate = 48000;
    const channels = 2;
    const totalDuration = clips.reduce((acc, c) => acc + Math.max(0, c.endSec - c.startSec), 0);
    if (totalDuration <= 0.05) {
      return null;
    }

    const decodedList = await Promise.all(clips.map((c) => this.decodeFileAudio(c.file)));
    if (decodedList.every((b) => b === null)) {
      return null;
    }

    const totalFrames = Math.max(1, Math.ceil(totalDuration * sampleRate));
    const offline = new OfflineAudioContext(channels, totalFrames, sampleRate);
    let cursor = 0;

    for (let i = 0; i < clips.length; i++) {
      const clip = clips[i];
      const dur = Math.max(0, clip.endSec - clip.startSec);
      const buf = decodedList[i];
      if (buf && dur > 0.01) {
        const src = offline.createBufferSource();
        src.buffer = buf;
        src.connect(offline.destination);
        const safeOffset = Math.max(0, Math.min(clip.startSec, Math.max(0, buf.duration - 0.01)));
        const safePlay = Math.min(dur, Math.max(0, buf.duration - safeOffset));
        if (safePlay > 0.01) {
          src.start(cursor, safeOffset, safePlay);
        }
      }
      cursor += dur;
    }

    return offline.startRendering();
  }
}

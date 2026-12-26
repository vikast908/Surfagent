// One AudioContext is reused, because browsers only allow a few per page.
let audio: AudioContext | null = null;

function playTone(frequency: number, volume: number, seconds: number) {
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.connect(gain).connect(audio.destination);
    oscillator.frequency.value = frequency;
    gain.gain.value = volume;
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + seconds);
    oscillator.start();
    oscillator.stop(audio.currentTime + seconds);
  } catch { /* sound is optional */ }
}

export const playDone = () => playTone(800, 0.08, 0.3);
export const playTick = () => playTone(1200, 0.02, 0.05);

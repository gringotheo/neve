// Vibration + a short sound when your stop is
// next, app open only. iPhone Safari has no `navigator.vibrate`: the sound alone there. Safari
// only lets a page play sound after a tap, so the sound is unlocked on the "Démarrer" tap.

type AudioCtor = typeof AudioContext;
let ctx: AudioContext | null = null;

/** Call from the "Démarrer" tap: lets the sound play later. */
export function unlockSound() {
  const Ctor = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext) as AudioCtor | undefined;
  if (!Ctor) return;
  try {
    ctx ??= new Ctor();
    void ctx.resume();
  } catch {
    ctx = null;
  }
}

/** Two short tones and a double buzz. Silent where the device can't. */
export function getOffAlert() {
  navigator.vibrate?.([200, 100, 200]);
  if (!ctx) return;
  const t0 = ctx.currentTime;
  for (const [at, hz] of [[0, 880], [0.22, 1175]] as const) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = hz;
    gain.gain.setValueAtTime(0.0001, t0 + at);
    gain.gain.exponentialRampToValueAtTime(0.3, t0 + at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.18);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t0 + at);
    osc.stop(t0 + at + 0.2);
  }
}

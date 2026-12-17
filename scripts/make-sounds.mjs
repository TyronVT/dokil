// Writes the three notes of the touch scene. No packages needed.
//   node scripts/make-sounds.mjs
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';

const RATE = 44100;
const N = Math.round(RATE * 0.35);
const ATTACK = RATE * 0.01;

// G4 and B4 play on two phones at once and make a chord. D5 comes later, quieter.
const notes = { g4: [392.0, 0.6], b4: [493.88, 0.6], d5: [587.33, 0.3] };

for (const [name, [hz, level]] of Object.entries(notes)) {
  const wav = Buffer.alloc(44 + N * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + N * 2, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // mono
  wav.writeUInt32LE(RATE, 24);
  wav.writeUInt32LE(RATE * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(N * 2, 40);

  let peak = 0;
  let step = 0;
  let last = 0;
  for (let i = 0; i < N; i++) {
    // Both ends are cosine curves with no corner, because a corner is heard as a click.
    const rise = i < ATTACK ? (1 - Math.cos((Math.PI * i) / ATTACK)) / 2 : 1;
    const fall = i < ATTACK ? 1 : ((1 + Math.cos((Math.PI * (i - ATTACK)) / (N - 1 - ATTACK))) / 2) ** 1.5;
    const v = Math.round(Math.sin((2 * Math.PI * hz * i) / RATE) * rise * fall * level * 32767);
    wav.writeInt16LE(v, 44 + i * 2);
    peak = Math.max(peak, Math.abs(v));
    step = Math.max(step, Math.abs(v - last));
    last = v;
  }

  const tail = Math.max(...Array.from({ length: 100 }, (_, i) => Math.abs(wav.readInt16LE(44 + (N - 1 - i) * 2))));
  assert.ok(peak > level * 32767 * 0.9 && peak <= level * 32767);
  assert.ok(wav.readInt16LE(44) === 0 && tail <= 2, `${name} does not end in silence`);
  assert.ok(step <= (2 * Math.PI * hz * level * 32767) / RATE + 2, `${name} has a jump`);
  writeFileSync(new URL(`../assets/sounds/${name}.wav`, import.meta.url), wav);
  console.log(`${name}.wav  ${hz} Hz  peak ${(peak / 32767).toFixed(3)} (${(20 * Math.log10(peak / 32767)).toFixed(1)} dBFS)  loudest of the last 100 samples ${tail}`);
}

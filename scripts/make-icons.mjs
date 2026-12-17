// Cuts the app's PNGs from assets/icon.svg. Run it again after changing the drawing.
//   node scripts/make-icons.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const assets = fileURLToPath(new URL('../assets/', import.meta.url));
const icon = readFileSync(join(assets, 'icon.svg'), 'utf8');
const blend = icon.match(/<linearGradient[\s\S]*<\/linearGradient>/)[0];
const mark = icon.match(/<path id="mark"[^>]*>/)[0];
// Android tints the themed icon with one colour, so the other person becomes the lighter half.
const tint = blend.replace(/<stop[\s\S]*\/>/, '<stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset="1" stop-color="#fff"/>');

const alone = (scale, paint) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><defs>${paint}</defs><g transform="translate(512 506) scale(${scale})">${mark}</g></svg>`;

// The mark is 856 tall before scaling. Android shows the middle 66% of the two adaptive images, often cut to a circle.
const files = {
  'icon.png': icon,
  'android-icon-foreground.png': alone(0.6, blend),
  'android-icon-monochrome.png': alone(0.6, tint),
  'splash-icon.png': alone(1.1, blend),
};

const dir = mkdtempSync(join(tmpdir(), 'dokil-icons-'));
for (const [name, svg] of Object.entries(files)) {
  writeFileSync(join(dir, 'in.svg'), svg);
  execFileSync('npx', ['-y', '@resvg/resvg-js-cli@2.6.2-beta.1', '--fit-width', '1024', 'in.svg', 'out.png'], { cwd: dir });
  writeFileSync(join(assets, name), readFileSync(join(dir, 'out.png')));
  console.log(name);
}
rmSync(dir, { recursive: true, force: true });

import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const role = process.env.APP_ROLE;
const allowed = new Set(['customer', 'store', 'driver', 'admin']);
if (!allowed.has(role)) throw new Error('APP_ROLE must be customer, store, driver, or admin');

const root = process.cwd();
const source = path.resolve(root, `../../apps/${role}/public/icons/icon-512.png`);
if (!fs.existsSync(source)) throw new Error(`App icon not found: ${source}`);

const res = path.resolve(root, 'android/app/src/main/res');
const densities = [
  ['mipmap-mdpi', 48],
  ['mipmap-hdpi', 72],
  ['mipmap-xhdpi', 96],
  ['mipmap-xxhdpi', 144],
  ['mipmap-xxxhdpi', 192]
];

for (const [folder, size] of densities) {
  const targetDir = path.join(res, folder);
  fs.mkdirSync(targetDir, { recursive: true });
  const output = await sharp(source).resize(size, size, { fit: 'contain' }).png().toBuffer();
  await fs.promises.writeFile(path.join(targetDir, 'ic_launcher.png'), output);
  await fs.promises.writeFile(path.join(targetDir, 'ic_launcher_round.png'), output);
}

// Use the per-app raster icons consistently on Android versions that support adaptive icons too.
for (const file of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
  const adaptive = path.join(res, 'mipmap-anydpi-v26', file);
  if (fs.existsSync(adaptive)) fs.unlinkSync(adaptive);
}
console.log(`Applied ${role} launcher icon from ${source}`);

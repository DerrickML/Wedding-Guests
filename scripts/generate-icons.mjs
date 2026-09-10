import { createRequire } from 'node:module';
import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const sharp = createRequire(require.resolve('next/package.json'))('sharp');
const source = await readFile(new URL('../public/icon.svg', import.meta.url));
await mkdir(new URL('../public/icons/', import.meta.url), { recursive: true });
for (const [name, size] of [['icon-192',192],['icon-512',512],['apple-touch-icon',180]]) {
  await sharp(source).resize(size,size).png().toFile(fileURLToPath(new URL(`../public/icons/${name}.png`, import.meta.url)));
}
console.log('PWA icons generated from the vector brand mark.');

// Renders public/icons/icon.svg into the PNG icons the manifest and iPad need.
// Uses Playwright's Chromium (already a dev dependency). Run: npm run icons
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';

const svg = readFileSync('public/icons/icon.svg', 'utf8');
const sizes = [
  ['icon-192.png', 192, 1],
  ['icon-512.png', 512, 1],
  ['apple-touch-icon.png', 180, 1],
  ['maskable-512.png', 512, 0.7], // extra padding so round/squircle masks don't clip the cube
];

const browser = await chromium.launch();
for (const [name, size, scale] of sizes) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  const inner = Math.round(size * scale);
  const offset = Math.round((size - inner) / 2);
  const dataUrl = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
  await page.setContent(
    `<body style="margin:0;background:#eef6ff"><img src="${dataUrl}" style="position:absolute;left:${offset}px;top:${offset}px;width:${inner}px;height:${inner}px"></body>`,
  );
  writeFileSync(`public/icons/${name}`, await page.screenshot());
  await page.close();
}
await browser.close();
console.log('icons written');

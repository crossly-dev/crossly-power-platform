#!/usr/bin/env node
/**
 * Renders certified-connectors/Crossly/icon.png: Crossly's crossed-strokes mark on a square plate in the brand
 * color (emerald #10B981, the iconBrandColor in apiProperties.json).
 *
 * Microsoft's icon rules (certification-submission, "Design an icon"): PNG, 1:1, 100 to 230 px, no rounded
 * corners, a non-transparent background that matches iconBrandColor (never #ffffff or #007ee5), and the mark
 * within 70% of the height and width. The mark here spans 52%.
 *
 * The mark is packages/web/public/icon.svg of the Crossly app (one white stroke, one emerald stroke on near black),
 * recolored for an emerald plate: white and near black (#0A0A0B).
 */
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Resvg } from '@resvg/resvg-js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'certified-connectors', 'Crossly', 'icon.png');

export const BRAND = '#10B981';
const SIZE = 230;
// The app icon draws the mark on a 22 unit box with 6 unit round-capped strokes (28 units overall, caps included).
const MARK = 0.52 * SIZE; // overall span, caps included
const unit = MARK / 28;
const inset = (SIZE - 22 * unit) / 2;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">
  <rect width="${SIZE}" height="${SIZE}" fill="${BRAND}"/>
  <g transform="translate(${inset}, ${inset}) scale(${unit})" stroke-width="6" stroke-linecap="round" fill="none">
    <line x1="0" y1="0" x2="22" y2="22" stroke="#FFFFFF"/>
    <line x1="22" y1="0" x2="0" y2="22" stroke="#0A0A0B"/>
  </g>
</svg>`;

const png = new Resvg(svg, { fitTo: { mode: 'original' }, background: BRAND }).render().asPng();
await writeFile(OUT, png);
console.log(`wrote ${OUT} (${SIZE}x${SIZE}, ${png.length} bytes)`);

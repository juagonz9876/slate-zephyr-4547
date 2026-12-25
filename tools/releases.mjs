// The made-up data every released version saved, oldest version first. Sorted as numbers, so 1.10.0 comes after 1.9.0.
import { readFileSync, readdirSync } from 'node:fs';

const saved = new URL('../tests/saved/', import.meta.url);
export const byVersion = (a, b) => a.localeCompare(b, 'en', { numeric: true });
export const releases = readdirSync(saved).sort(byVersion).map((file) => JSON.parse(readFileSync(new URL(file, saved), 'utf8')));

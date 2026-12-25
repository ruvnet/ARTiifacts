// Shared build and test constants (no heavy imports here).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const THREE_VERSION = '0.187.0';
export const CDN_PREFIX = `https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}/`;

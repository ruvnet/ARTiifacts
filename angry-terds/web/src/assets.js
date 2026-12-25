// The sprite art. META maps a sprite name to its pixel size and anchor points; URLS maps it to an address: a blob in
// memory once its group has been loaded (web/boot.js), until then the file next to the page.
import { META } from 'terd-assets';
export { META };
export const URLS = new Proxy({}, { get: (_, name) => (typeof name === 'string' ? globalThis.terdBoot.url(`art/${name}.webp`) : undefined) });

// The soundtrack and effects, rendered by Pulse Studio (tools/audio). The recordings are files next to the page and
// are fetched when they are first wanted, never before the game itself has arrived.
import { MANIFEST } from 'terd-audio';

export const SOUNDTRACK = MANIFEST ? { manifest: MANIFEST, read: async (name) => (await globalThis.terdBoot.file(`audio/${name}.mp3`, true)).arrayBuffer() } : null;

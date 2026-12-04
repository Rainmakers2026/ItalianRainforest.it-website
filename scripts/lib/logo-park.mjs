// Only logos of public players stay in public/logos/players: the others (startups, renamed or
// removed organisations) are moved to data/logos/unpublished/ and come back when a public player
// uses them again. Shared by scripts/import-irf-csv.mjs and scripts/data-sync.mts.
import { existsSync } from 'node:fs';
import { mkdir, readdir, rename } from 'node:fs/promises';
import path from 'node:path';

/**
 * @param {string} root repository root
 * @param {Iterable<{ src?: string | null, onLight?: string | null } | null | undefined>} logos logos of the public players
 * @returns {Promise<{ restored: number, unpublished: number }>}
 */
export async function parkUnusedLogos(root, logos) {
  const pubDir = path.join(root, 'public/logos/players');
  const parkDir = path.join(root, 'data/logos/unpublished');
  await mkdir(parkDir, { recursive: true });
  const used = new Set(
    [...logos].flatMap((l) => [l?.src, l?.onLight]).filter((s) => typeof s === 'string' && s.startsWith('/logos/players/')).map((s) => path.basename(s)),
  );
  let restored = 0;
  let unpublished = 0;
  for (const f of await readdir(parkDir)) if (used.has(f) && !existsSync(path.join(pubDir, f))) await rename(path.join(parkDir, f), path.join(pubDir, f)), restored++;
  for (const f of await readdir(pubDir)) if (!used.has(f)) await rename(path.join(pubDir, f), path.join(parkDir, f)), unpublished++;
  return { restored, unpublished };
}

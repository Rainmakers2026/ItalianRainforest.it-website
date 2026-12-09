/**
 * Writes the importable GTM container (src/lib/gtm-container.ts) to docs/gtm/:
 *   npm run gtm:container                      → placeholder GA4 ID (G-XXXXXXXXXX)
 *   npm run gtm:container -- G-ABCDEF1234      → with the GA4 Measurement ID
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { ANALYTICS_EVENTS } from '../src/lib/analytics.ts';
import { buildContainer, CONTAINER_PATH, GA4_PLACEHOLDER } from '../src/lib/gtm-container.ts';

const id = process.argv[2]?.trim().toUpperCase() || GA4_PLACEHOLDER;
mkdirSync('docs/gtm', { recursive: true });
writeFileSync(CONTAINER_PATH, JSON.stringify(buildContainer(id), null, 2) + '\n');
console.log(`${CONTAINER_PATH} written (GA4 ${id === GA4_PLACEHOLDER ? 'placeholder' : id}, ${ANALYTICS_EVENTS.length} events).`);

/**
 * Writes the importable GTM container (src/lib/gtm-container.ts) to docs/gtm/:
 *   npm run gtm:container                      → GA4 G-ZS4QVSFVG6 (GA4_MEASUREMENT_ID, the default)
 *   npm run gtm:container -- G-ABC123DEF4      → explicit override with another Measurement ID
 * The ID is validated first (assertMeasurementId): an invalid or placeholder ID writes nothing, exit 1.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { ANALYTICS_EVENTS } from '../src/lib/analytics.ts';
import { assertMeasurementId, buildContainer, CONTAINER_PATH, GA4_MEASUREMENT_ID } from '../src/lib/gtm-container.ts';

const arg = process.argv[2]?.trim().toUpperCase();
const id = arg || GA4_MEASUREMENT_ID;
let json: string;
try {
  assertMeasurementId(id);
  json = JSON.stringify(buildContainer(id), null, 2) + '\n';
} catch (e) {
  console.error(`${(e as Error).message}. Nothing written.`);
  process.exit(1);
}
mkdirSync('docs/gtm', { recursive: true });
writeFileSync(CONTAINER_PATH, json);
console.log(
  `${CONTAINER_PATH} written (GA4 ${id}${id === GA4_MEASUREMENT_ID ? ', default' : ', OVERRIDE of the default ' + GA4_MEASUREMENT_ID}, ${ANALYTICS_EVENTS.length} events).`,
);

import { canonicalRequest, sha256, signRequest } from '../src/shared/signing.js';
import { writeFileSync, mkdirSync } from 'node:fs';
// Public calculation fixture, never accepted as a service credential.
const key = Buffer.alloc(32, 0x0b);
const request = { method: 'POST', path: '/reservations', timestamp: '1735689600000', nonce: 'example-nonce', rawBody: '{"sku":"SKU-RED-CHAIR","quantity":1}' };
const example = { key_description: 'Public fixture: 32 bytes each equal to 0x0b. NOT a runtime secret.', request, body_sha256: sha256(request.rawBody), canonical_utf8: canonicalRequest(request), signature_base64url: signRequest(request, key) };
mkdirSync('reports', { recursive: true });
writeFileSync('reports/hmac-example.json', JSON.stringify(example, null, 2) + '\n');
console.log(JSON.stringify(example, null, 2));

import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
const value = `INTERNAL_HMAC_SECRET=${randomBytes(32).toString('hex')}\nJWT_SECRET=${randomBytes(32).toString('hex')}\nORDER_PORT=3000\nINVENTORY_PORT=3001\nDEMO_CONTROLS=false\n`;
try { writeFileSync('.env', value, { flag: 'wx', mode: 0o600 }); console.log('Created .env with two independent random 256-bit secrets. Values are not printed.'); }
catch (error) { if (error.code !== 'EEXIST') throw error; console.error('.env already exists; preserved without changes.'); process.exitCode = 1; }

import { spawn } from 'node:child_process';
const inherit = { stdio: 'inherit', env: process.env };
spawn(process.execPath, ['src/inventory/server.js'], inherit);
spawn(process.execPath, ['src/order/server.js'], inherit);

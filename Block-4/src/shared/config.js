import 'dotenv/config';

const required = (name) => {
  const value = process.env[name];
  if (!value || value.includes('replace-with')) throw new Error(`Missing safe value for ${name}`);
  return value;
};

export const config = {
  orderPort: Number(process.env.ORDER_PORT ?? 3000),
  inventoryPort: Number(process.env.INVENTORY_PORT ?? 3001),
  inventoryUrl: process.env.INVENTORY_URL ?? `http://127.0.0.1:${process.env.INVENTORY_PORT ?? 3001}`,
  hmacSecret: required('INTERNAL_HMAC_SECRET'),
  jwtSecret: required('JWT_SECRET'),
  issuer: 'block4-order-api',
  audience: 'block4-browser',
  accessTtlSeconds: Number(process.env.ACCESS_TTL_SECONDS ?? 120),
  refreshTtlSeconds: Number(process.env.REFRESH_TTL_SECONDS ?? 60 * 60 * 24),
  timestampWindowMs: Number(process.env.TIMESTAMP_WINDOW_MS ?? 60_000),
  nonceTtlMs: Number(process.env.NONCE_TTL_MS ?? 120_000),
  requireSignature: process.env.INVENTORY_REQUIRE_SIGNATURE !== 'false',
  demoControls: process.env.DEMO_CONTROLS === 'true'
};

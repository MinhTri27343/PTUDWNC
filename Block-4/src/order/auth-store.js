import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcrypt';
import { randomToken, sha256 } from '../shared/signing.js';
import { config } from '../shared/config.js';

const users = [{ id: 'u-demo', username: 'demo', passwordHash: null }];
const dataPath = process.env.REFRESH_STORE_PATH ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data/refresh_tokens.json');
const loadRows = () => { try { return JSON.parse(fs.readFileSync(dataPath, 'utf8')); } catch (error) { if (error.code === 'ENOENT') return []; throw error; } };
const refreshTokens = loadRows();
const saveRows = () => { fs.mkdirSync(path.dirname(dataPath), { recursive: true }); fs.writeFileSync(dataPath, JSON.stringify(refreshTokens, null, 2)); };
export const initializeUsers = async () => { if (!users[0].passwordHash) users[0].passwordHash = await bcrypt.hash('demo-password', 12); };
export const findUser = (username) => users.find((user) => user.username === username);
export const verifyPassword = (user, password) => bcrypt.compare(password, user?.passwordHash ?? '$2b$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinva');
export const issueRefreshToken = (userId, familyId = crypto.randomUUID()) => {
  const raw = randomToken();
  refreshTokens.push({ hash: sha256(raw), user_id: userId, family_id: familyId, expires_at: Date.now() + config.refreshTtlSeconds * 1000, revoked_at: null, replaced_by: null });
  saveRows();
  return { raw, familyId };
};
export const rotateRefreshToken = (raw) => {
  if (typeof raw !== 'string') return { ok: false, reason: 'missing refresh cookie' };
  const token = refreshTokens.find((row) => row.hash === sha256(raw));
  if (!token || token.expires_at <= Date.now()) return { ok: false, reason: 'unknown or expired refresh token' };
  const family = refreshTokens.filter((row) => row.family_id === token.family_id);
  if (token.revoked_at) { family.forEach((row) => { row.revoked_at ??= Date.now(); }); saveRows(); return { ok: false, reason: 'revoked token presented; family revoked' }; }
  const next = issueRefreshToken(token.user_id, token.family_id);
  token.revoked_at = Date.now(); token.replaced_by = sha256(next.raw); saveRows();
  return { ok: true, userId: token.user_id, raw: next.raw };
};
export const revokeFamily = (raw) => {
  if (typeof raw !== 'string') return;
  const token = refreshTokens.find((row) => row.hash === sha256(raw));
  if (!token) return;
  refreshTokens.filter((row) => row.family_id === token.family_id).forEach((row) => { row.revoked_at ??= Date.now(); }); saveRows();
};
export const resetAuthStore = () => { refreshTokens.length = 0; saveRows(); };

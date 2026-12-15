import crypto from 'node:crypto';

export const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
export const randomToken = () => crypto.randomBytes(32).toString('base64url');
export const canonicalRequest = ({ method, path, timestamp, nonce, rawBody }) =>
  [method.toUpperCase(), path, timestamp, nonce, sha256(rawBody ?? '')].join('\n');

export const signRequest = (request, secret) =>
  crypto.createHmac('sha256', secret).update(canonicalRequest(request)).digest('base64url');

export const sameSignature = (provided, expected) => {
  if (typeof provided !== 'string') return false;
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
};

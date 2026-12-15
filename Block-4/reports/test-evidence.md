# Actual integration evidence

Generated: 2026-10-15T05:41:03.183Z

Result: PASS; Node v22.16.0

| Case | Expected | Actual | Reservations | Server log | JWT exp |
|---|---|---|---|---|---|
| baseline_unsigned_bypass | 201 | 201 | 0 → 1 |  | — |
| missing_signature | 401 | 401 | 0 → 0 | [inventory] rejected internal request: missing signing header | — |
| wrong_signature | 401 | 401 | 0 → 0 | [inventory] rejected internal request: invalid signature | — |
| body_tampered_after_signing | 401 | 401 | 0 → 0 | [inventory] rejected internal request: invalid signature | — |
| timestamp_outside_window | 401 | 401 | 0 → 0 | [inventory] rejected internal request: timestamp outside window | — |
| valid_signed_once | 201 | 201 | 0 → 1 |  | — |
| replay_same_signed_request | 401 | 401 | 1 → 1 | [inventory] rejected internal request: replayed nonce | — |
| missing_jwt | 401 | 401 | 1 → 1 | [order] rejected access JWT: missing bearer token | — |
| wrong_password | 401 | 401 | 1 → 1 | [order] login rejected: invalid credentials | — |
| unknown_user | 401 | 401 | 1 → 1 | [order] login rejected: invalid credentials | — |
| login | 200 | 200 | 1 → 1 |  | 1792042979 |
| order_enough_stock | 201 | 201 | 1 → 2 |  | 1792042979 |
| order_insufficient_stock | 409 | 409 | 2 → 2 | [inventory] reservation rejected: insufficient stock | 1792042979 |
| jwt_wrong_signature | 401 | 401 | 2 → 2 | [order] rejected access JWT: invalid signature | 1792042979 |
| jwt_alg_none | 401 | 401 | 2 → 2 | [order] rejected access JWT: jwt signature is required | 1792042979 |
| wrong_issuer | 401 | 401 | 2 → 2 | [order] rejected access JWT: jwt issuer invalid. expected: block4-order-api | 1792042979 |
| wrong_audience | 401 | 401 | 2 → 2 | [order] rejected access JWT: jwt audience invalid. expected: block4-browser | 1792042979 |
| refresh_rotation | 200 | 200 | 2 → 2 |  | 1792042979 |
| refresh_reuse_A | 401 | 401 | 2 → 2 | [order] refresh rejected: revoked token presented; family revoked | — |
| refresh_family_B_revoked | 401 | 401 | 2 → 2 | [order] refresh rejected: revoked token presented; family revoked | — |
| new_login_before_logout | 200 | 200 | 2 → 2 |  | 1792042980 |
| logout | 204 | 204 | 2 → 2 |  | — |
| refresh_after_logout | 401 | 401 | 2 → 2 | [order] refresh rejected: revoked token presented; family revoked | — |
| unexpired_access_after_logout_still_accepted | 201 | 201 | 2 → 3 |  | 1792042980 |
| refresh_without_cookie | 401 | 401 | 3 → 3 | [order] refresh rejected: missing refresh cookie | — |
| login_short_ttl_hook | 200 | 200 | 3 → 3 |  | 1792042863 |
| expired_issued_access_token | 401 | 401 | 3 → 3 | [order] rejected access JWT: jwt expired | 1792042863 |

Full redacted requests, response bodies, UTC times and installed library versions: [test-evidence.json](test-evidence.json).

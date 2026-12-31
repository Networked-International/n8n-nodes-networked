import { createHmac, timingSafeEqual } from 'crypto';

const TOLERANCE_SECONDS = 300;

/**
 * Checks `x-networked-signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`.
 * While a secret is rotating the header carries two v1 values; either one may match.
 */
export function verifySignature(header: string | undefined, rawBody: string, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
	if (!header || !secret) return false;
	const parts = header.split(',').map((p) => p.trim().split('='));
	const t = Number((parts.find(([k]) => k === 't') || [])[1]);
	if (!Number.isFinite(t) || Math.abs(nowSeconds - t) > TOLERANCE_SECONDS) return false;
	const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest();
	return parts
		.filter(([k, v]) => k === 'v1' && /^[0-9a-f]{64}$/i.test(v || ''))
		.some(([, v]) => timingSafeEqual(Buffer.from(v, 'hex'), expected));
}

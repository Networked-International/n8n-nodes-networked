const { test } = require('node:test');
const assert = require('node:assert');
const { createHmac } = require('crypto');
const { verifySignature } = require('../dist/nodes/NetworkedTrigger/signature');

const secret = 'whsec_test';
const raw = '{"id":"evt_1","event":"post.created","data":{"postId":"p1"}}';
const sign = (t, body = raw, key = secret) => createHmac('sha256', key).update(`${t}.${body}`).digest('hex');
const now = 1_800_000_000;

test('accepts a fresh, correctly signed body', () => {
	assert.ok(verifySignature(`t=${now},v1=${sign(now)}`, raw, secret, now));
});

test('refuses a wrong secret, a changed body and a missing header', () => {
	assert.ok(!verifySignature(`t=${now},v1=${sign(now, raw, 'other')}`, raw, secret, now));
	assert.ok(!verifySignature(`t=${now},v1=${sign(now)}`, raw.replace('p1', 'p2'), secret, now));
	assert.ok(!verifySignature(undefined, raw, secret, now));
	assert.ok(!verifySignature(`t=${now},v1=${sign(now)}`, raw, '', now));
});

test('refuses a timestamp older than five minutes', () => {
	const old = now - 301;
	assert.ok(!verifySignature(`t=${old},v1=${sign(old)}`, raw, secret, now));
});

test('accepts either v1 while the secret is rotating', () => {
	assert.ok(verifySignature(`t=${now},v1=${sign(now, raw, 'previous')},v1=${sign(now)}`, raw, secret, now));
});

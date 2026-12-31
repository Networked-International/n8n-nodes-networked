const { test } = require('node:test');
const assert = require('node:assert');
const { OPERATIONS, properties } = require('../dist/nodes/Networked/spec');
const { Networked } = require('../dist/nodes/Networked/Networked.node');
const { NetworkedTrigger } = require('../dist/nodes/NetworkedTrigger/NetworkedTrigger.node');

test('every operation option maps to exactly one generated operation', () => {
	const opProps = properties.filter((p) => p.name === 'operation');
	const values = opProps.flatMap((p) => p.options.map((o) => `${p.displayOptions.show.resource[0]}/${o.value}`));
	assert.strictEqual(new Set(values).size, values.length, 'operation values are unique per resource');
	assert.strictEqual(values.length, OPERATIONS.length);
	for (const v of values) assert.ok(OPERATIONS.some((o) => `${o.resource}/${o.value}` === v), v);
});

test('no password, secret or token fields reach the node', () => {
	for (const op of OPERATIONS) for (const f of op.fields) assert.ok(!/password|secret|token/i.test(f.name), `${op.value}: ${f.name}`);
});

test('required fields sit at the top, optional ones in Additional Fields', () => {
	for (const p of properties.filter((x) => !['resource', 'operation', 'additionalFields'].includes(x.name))) assert.strictEqual(p.required, true, p.name);
});

test('trigger lists every catalog event', () => {
	const events = new NetworkedTrigger().description.properties[0].options;
	assert.strictEqual(events.length, 105);
});

// Fake n8n context: records the request instead of sending it.
const run = async (params, additional, answer = { statusCode: 200, body: { data: { postId: 'o1' } } }) => {
	const calls = [];
	const ctx = {
		getInputData: () => [{ json: {} }],
		getNodeParameter: (name, i, fallback) => (name === 'additionalFields' ? additional : name in params ? params[name] : fallback),
		getNode: () => ({ name: 'Networked', type: 'networked', typeVersion: 1, parameters: {} }),
		getCredentials: async () => ({ baseUrl: 'https://api.example.com', apiKey: 'k' }),
		continueOnFail: () => false,
		helpers: {
			httpRequestWithAuthentication: async (cred, opts) => {
				calls.push({ cred, ...opts });
				return answer;
			},
		},
	};
	const out = await new Networked().execute.call(ctx);
	return { calls, out };
};

test('builds path, header and JSON body for Update Offer', async () => {
	const op = OPERATIONS.find((o) => o.method === 'PUT' && o.path === '/api/v1/global/offers/{offerId}');
	const { calls, out } = await run(
		{ resource: op.resource, operation: op.value, path_offerId: 'o1' },
		{ header_spaceid: 's1', body_name: 'New name', body_price_number: 12 },
	);
	assert.strictEqual(calls[0].cred, 'networkedApi');
	assert.strictEqual(calls[0].method, 'PUT');
	assert.strictEqual(calls[0].url, 'https://api.example.com/api/v1/global/offers/o1');
	assert.deepStrictEqual(calls[0].headers, { spaceid: 's1' });
	assert.deepStrictEqual(calls[0].body, { name: 'New name', price: 12 });
	assert.deepStrictEqual(out[0][0].json, { postId: 'o1' });
});

test('shows our error message on a 403', async () => {
	const op = OPERATIONS.find((o) => o.method === 'GET' && o.path === '/api/v1/global/offers/{offerId}');
	await assert.rejects(
		run({ resource: op.resource, operation: op.value, path_offerId: 'o1' }, {}, { statusCode: 403, body: { message: 'This API key cannot do that' } }),
		/This API key cannot do that/,
	);
});

test('a path ID of . or .. is refused before any request', async () => {
	const op = OPERATIONS.find((o) => o.method === 'GET' && o.path === '/api/v1/global/offers/{offerId}');
	await assert.rejects(run({ resource: op.resource, operation: op.value, path_offerId: '..' }, {}), /not a valid ID/);
});

// Fake hook context for the trigger's checkExists.
const checkExists = async (statusCode) => {
	const data = { webhookId: 'w1', secret: 's' };
	const ctx = {
		getWorkflowStaticData: () => data,
		getNode: () => ({ name: 'Networked Trigger', type: 'networkedTrigger', typeVersion: 1, parameters: {} }),
		getCredentials: async () => ({ apiKey: 'k' }),
		helpers: { httpRequestWithAuthentication: async () => ({ statusCode, body: { message: 'x' } }) },
	};
	const result = await new NetworkedTrigger().webhookMethods.default.checkExists.call(ctx).catch(() => 'threw');
	return { result, data };
};

test('trigger forgets its webhook only on a 404', async () => {
	assert.deepStrictEqual(await checkExists(404), { result: false, data: {} });
	assert.deepStrictEqual(await checkExists(500), { result: 'threw', data: { webhookId: 'w1', secret: 's' } });
});

test('credential shows only the API key and calls the Networked API', async () => {
	const { NetworkedApi } = require('../dist/credentials/NetworkedApi.credentials');
	const visible = new NetworkedApi().properties.filter((p) => p.type !== 'hidden').map((p) => p.name);
	assert.deepStrictEqual(visible, ['apiKey']);
	const op = OPERATIONS.find((o) => o.method === 'GET' && o.path === '/api/v1/global/offers/{offerId}');
	const calls = [];
	const ctx = {
		getInputData: () => [{ json: {} }],
		getNodeParameter: (name, i, fallback) => ({ resource: op.resource, operation: op.value, path_offerId: 'o1' })[name] ?? fallback,
		getNode: () => ({ name: 'Networked', type: 'networked', typeVersion: 1, parameters: {} }),
		getCredentials: async () => ({ apiKey: 'k' }),
		continueOnFail: () => false,
		helpers: { httpRequestWithAuthentication: async (cred, opts) => (calls.push(opts), { statusCode: 200, body: { data: {} } }) },
	};
	await new Networked().execute.call(ctx);
	assert.strictEqual(calls[0].url, 'https://backend.networked.co/api/v1/global/offers/o1');
});

test('trigger runs a delivery once, even when it is replayed', async () => {
	const crypto = require('node:crypto');
	const data = { secret: 'whsec' };
	const raw = JSON.stringify({ id: 'evt_1', event: 'post.created', occurredAt: 'x', data: {} });
	const deliver = async () => {
		const t = Math.floor(Date.now() / 1000);
		const v1 = crypto.createHmac('sha256', 'whsec').update(`${t}.${raw}`).digest('hex');
		let status = 200;
		const ctx = {
			getRequestObject: () => ({ rawBody: Buffer.from(raw), body: JSON.parse(raw) }),
			getWorkflowStaticData: () => data,
			getHeaderData: () => ({ 'x-networked-signature': `t=${t},v1=${v1}` }),
			getResponseObject: () => ({ status: (s) => ((status = s), { send: () => {} }) }),
			getBodyData: () => JSON.parse(raw),
			helpers: { returnJsonArray: (x) => [{ json: x }] },
		};
		const res = await new NetworkedTrigger().webhook.call(ctx);
		return { started: !!res.workflowData, status };
	};
	assert.deepStrictEqual(await deliver(), { started: true, status: 200 });
	assert.deepStrictEqual(await deliver(), { started: false, status: 200 });
});

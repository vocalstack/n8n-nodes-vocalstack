'use strict';

const BASE = 'https://api.example.test';

function makeServer(routes) {
	const calls = [];
	async function handle(credentialType, req) {
		calls.push({ credentialType, ...req });
		const url = new URL(req.url);
		const key = `${req.method} ${url.pathname}`;
		const route = routes[key];
		if (!route) throw new Error(`Unexpected request ${key}`);
		const out = typeof route === 'function' ? await route(req, calls) : route;
		return {
			statusCode: out.status ?? 200,
			headers: out.headers ?? { 'content-type': 'application/json' },
			body: out.body,
		};
	}
	return { calls, handle };
}

function executeContext({ params, items, routes, binary }) {
	const server = makeServer(routes);
	const prepared = [];
	const ctx = {
		getInputData: () => items ?? [{ json: {}, binary }],
		getNodeParameter(name, i, fallback) {
			const p = Array.isArray(params) ? params[i] : params;
			if (name in p) return p[name];
			if (fallback !== undefined) return fallback;
			throw new Error(`Missing parameter ${name}`);
		},
		getNode: () => ({ id: '1', name: 'VocalStack', type: 'n8n-nodes-vocalstack.vocalStack', typeVersion: 1, position: [0, 0], parameters: {} }),
		getCredentials: async () => ({ apiKey: 'test-key', baseUrl: `${BASE}/` }),
		continueOnFail: () => false,
		helpers: {
			httpRequestWithAuthentication: (type, req) => server.handle(type, req),
			assertBinaryData: (i, prop) => {
				const b = (items ?? [{ binary }])[i].binary?.[prop];
				if (!b) throw new Error(`No binary ${prop}`);
				return b;
			},
			getBinaryDataBuffer: async (i, prop) => Buffer.from((items ?? [{ binary }])[i].binary[prop].data, 'base64'),
			prepareBinaryData: async (buffer, fileName, mimeType) => {
				const d = { data: buffer.toString('base64'), fileName, mimeType };
				prepared.push(d);
				return d;
			},
		},
	};
	return { ctx, calls: server.calls, prepared };
}

function pollContext({ params, routes, staticData, mode }) {
	const server = makeServer(routes);
	const ctx = {
		getNodeParameter(name, fallback) {
			if (name in params) return params[name];
			return fallback;
		},
		getNode: () => ({ id: '2', name: 'VocalStack Trigger', type: 'n8n-nodes-vocalstack.vocalStackTrigger', typeVersion: 1, position: [0, 0], parameters: {} }),
		getCredentials: async () => ({ apiKey: 'test-key', baseUrl: BASE }),
		getWorkflowStaticData: () => staticData,
		getMode: () => mode ?? 'trigger',
		helpers: {
			httpRequestWithAuthentication: (type, req) => server.handle(type, req),
		},
	};
	return { ctx, calls: server.calls };
}

module.exports = { BASE, executeContext, pollContext };

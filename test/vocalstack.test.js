'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { NodeApiError } = require('n8n-workflow');

const { VocalStack } = require('../dist/nodes/VocalStack/VocalStack.node.js');
const { VocalStackApi } = require('../dist/credentials/VocalStackApi.credentials.js');
const { BASE, executeContext } = require('./helpers');

const node = new VocalStack();
const run = (ctx) => node.execute.call(ctx);

const job = (state, extra = {}) => ({
	transcriptionId: 't1',
	state,
	progress: { pct: state === 'done' ? 100 : 40, processedS: 10, segmentsDone: 3 },
	attempts: 1,
	createdAt: '2026-11-20T10:00:00Z',
	hasAudio: state === 'done',
	source: { kind: 'link', name: 'example.com/a.mp3', durationS: 120 },
	...extra,
});

const transcription = (state, extra = {}) => ({
	id: 't1',
	name: 'Interview',
	kind: 'transcription',
	state: 'idle',
	lifecycle: 'active',
	createdAt: '2026-11-20T10:00:00Z',
	spokenLanguage: 'en',
	settings: { speakerLabels: 'auto' },
	job: job(state, state === 'done' ? { finishedAt: '2026-11-20T10:02:00Z' } : {}),
	...extra,
});

const snapshot = {
	transcriptionId: 't1',
	state: 'finalized',
	lastSeq: 3,
	speakerLabels: 'auto',
	speakers: [
		{ speaker: 0, number: 1, name: 'Ana' },
		{ speaker: 1, number: 2, name: '' },
	],
	segments: [
		{ start: 0.5, end: 3, speaker: 0, text: ' Hello there. ', language: 'en', words: [{ text: 'Hello', start: 0.5, end: 1 }] },
		{ start: 65, end: 70, speaker: 1, text: 'Hi Ana.', language: 'en', words: [] },
	],
	sentences: [
		{ sentenceId: 10, start: 0.5, end: 3, speaker: 0, text: 'Hello there.', language: 'en', status: 'final', translations: { fr: 'Bonjour.' } },
		{ sentenceId: 11, start: 65, end: 70, speaker: 1, text: 'Hi Ana.', language: 'en', status: 'final', translations: {} },
	],
	spans: [],
};

test('credential sends a bearer key and tests GET /v1/me', () => {
	const c = new VocalStackApi();
	assert.equal(c.name, 'vocalStackApi');
	assert.equal(c.authenticate.properties.headers.Authorization, '=Bearer {{$credentials.apiKey}}');
	assert.equal(c.test.request.url, '/v1/me');
	assert.equal(c.properties.find((p) => p.name === 'baseUrl').default, 'https://api.vocalstack.com');
	assert.equal(c.properties.find((p) => p.name === 'apiKey').typeOptions.password, true);
});

test('create posts the link with its settings', async () => {
	const { ctx, calls } = executeContext({
		params: {
			operation: 'create',
			url: ' https://example.com/a.mp3 ',
			createOptions: { name: 'Interview', spokenLanguage: 'en', speakerLabels: 'on', summary: true },
		},
		routes: { 'POST /v1/transcriptions': { status: 201, body: transcription('queued') } },
	});
	const [[out]] = await run(ctx);
	assert.equal(calls.length, 1);
	assert.equal(calls[0].credentialType, 'vocalStackOAuth2Api', 'Connect is the default');
	assert.equal(calls[0].url, `${BASE}/v1/transcriptions`);
	assert.deepEqual(calls[0].body, {
		url: 'https://example.com/a.mp3',
		name: 'Interview',
		settings: { speakerLabels: 'on', spokenLanguage: 'en', summary: true, title: true, summaryTranslations: true },
	});
	assert.equal(out.json.id, 't1');
	assert.equal(out.json.state, 'queued');
	assert.equal(out.json.kind, 'file');
	assert.deepEqual(out.pairedItem, { item: 0 });
});

test('create waits until the job is done', async () => {
	let gets = 0;
	const { ctx } = executeContext({
		params: { operation: 'create', url: 'https://example.com/a.mp3', createOptions: { waitForCompletion: true, waitTimeout: 1 } },
		routes: {
			'POST /v1/transcriptions': { status: 201, body: transcription('transcribing') },
			'GET /v1/transcriptions/t1': () => {
				gets++;
				return { body: transcription('done') };
			},
			'GET /v1/transcriptions/t1/summary': { body: { state: 'not_requested' } },
		},
	});
	const [[out]] = await run(ctx);
	assert.equal(gets, 1);
	assert.equal(out.json.state, 'done');
	assert.equal(out.json.timedOut, false);
	assert.equal(out.json.finishedAt, '2026-11-20T10:02:00Z');
});

test('create waits through a pending summary and returns title, summary and key points', async () => {
	let summaryGets = 0;
	const { ctx, calls } = executeContext({
		params: { operation: 'create', url: 'https://example.com/a.mp3', createOptions: { waitForCompletion: true, waitTimeout: 1 } },
		routes: {
			'POST /v1/transcriptions': { status: 201, body: transcription('done') },
			'GET /v1/transcriptions/t1/summary': () => {
				summaryGets++;
				if (summaryGets === 1) return { body: { state: 'pending' } };
				return { body: { state: 'ready', title: 'A chat', summary: 'Two people greet.', keyPoints: ['Ana says hello', ' '] } };
			},
		},
	});
	const [[out]] = await run(ctx);
	assert.equal(summaryGets, 2);
	assert.equal(calls.filter((c) => c.url.endsWith('/summary')).length, 2);
	assert.equal(out.json.state, 'done');
	assert.equal(out.json.timedOut, false);
	assert.equal(out.json.title, 'A chat');
	assert.equal(out.json.summary, 'Two people greet.');
	assert.deepEqual(out.json.keyPoints, ['Ana says hello']);
});

test('create from file waits for the summary too; no key points is fine', async () => {
	const { ctx } = executeContext({
		params: { operation: 'createFromFile', binaryPropertyName: 'data', createOptions: { waitForCompletion: true, waitTimeout: 1 } },
		binary: { data: { data: Buffer.from('RIFF').toString('base64'), fileName: 'a.wav', mimeType: 'audio/wav' } },
		routes: {
			'POST /v1/transcriptions': { status: 201, body: transcription('done') },
			'GET /v1/transcriptions/t1/summary': { body: { state: 'ready', title: 'A chat', summary: 'Two people greet.' } },
		},
	});
	const [[out]] = await run(ctx);
	assert.equal(out.json.title, 'A chat');
	assert.equal(out.json.summary, 'Two people greet.');
	assert.equal('keyPoints' in out.json, false);
});

test('create does not wait for a summary when Summary or Wait for Completion is off', async () => {
	for (const createOptions of [{ waitForCompletion: true, waitTimeout: 1, summary: false }, { summary: true }]) {
		const { ctx, calls } = executeContext({
			params: { operation: 'create', url: 'https://example.com/a.mp3', createOptions },
			routes: { 'POST /v1/transcriptions': { status: 201, body: transcription('done') } },
		});
		const [[out]] = await run(ctx);
		assert.equal(calls.length, 1);
		assert.equal(out.json.state, 'done');
		assert.equal('title' in out.json, false);
	}
});

test('create does not wait for the summary of a recording under a minute', async () => {
	const short = transcription('done');
	short.job.source.durationS = 42;
	const { ctx, calls } = executeContext({
		params: { operation: 'create', url: 'https://example.com/a.mp3', createOptions: { waitForCompletion: true, waitTimeout: 1 } },
		routes: { 'POST /v1/transcriptions': { status: 201, body: short } },
	});
	const [[out]] = await run(ctx);
	assert.equal(calls.length, 1);
	assert.equal(out.json.state, 'done');
});

test('create returns without an error when the summary is still pending at the timeout', async () => {
	const started = Date.now();
	const { ctx } = executeContext({
		params: { operation: 'create', url: 'https://example.com/a.mp3', createOptions: { waitForCompletion: true, waitTimeout: 1 } },
		routes: {
			'POST /v1/transcriptions': { status: 201, body: transcription('done') },
			'GET /v1/transcriptions/t1/summary': { body: { state: 'pending' } },
		},
	});
	const [[out]] = await run(ctx);
	assert.ok(Date.now() - started < 3000);
	assert.equal(out.json.state, 'done');
	assert.equal(out.json.timedOut, false);
	assert.equal('summary' in out.json, false);
});

test('create returns the transcription when the summary is unavailable', async () => {
	const { ctx } = executeContext({
		params: { operation: 'create', url: 'https://example.com/a.mp3', createOptions: { waitForCompletion: true, waitTimeout: 1 } },
		routes: {
			'POST /v1/transcriptions': { status: 201, body: transcription('done') },
			'GET /v1/transcriptions/t1/summary': { body: { state: 'unavailable' } },
		},
	});
	const [[out]] = await run(ctx);
	assert.equal(out.json.state, 'done');
	assert.equal('summary' in out.json, false);
});

test('get summary and get pass key points through when the API returns them', async () => {
	const { ctx } = executeContext({
		params: [
			{ operation: 'getSummary', transcriptionId: 't1' },
			{ operation: 'get', transcriptionId: 't1', output: 'none' },
		],
		items: [{ json: {} }, { json: {} }],
		routes: {
			'GET /v1/transcriptions/t1': {
				body: transcription('done', { title: 'A chat', summary: 'Two people greet.', keyPoints: ['Ana says hello'] }),
			},
			'GET /v1/transcriptions/t1/summary': {
				body: { state: 'ready', title: 'A chat', summary: 'Two people greet.', keyPoints: ['Ana says hello', 'Hi Ana'] },
			},
		},
	});
	const [[summary, got]] = await run(ctx);
	assert.deepEqual(summary.json.keyPoints, ['Ana says hello', 'Hi Ana']);
	assert.deepEqual(got.json.keyPoints, ['Ana says hello']);
});

test('create from file uploads multipart with options and the file bytes', async () => {
	const bytes = Buffer.from('RIFF....WAVEfmt fake audio');
	const { ctx, calls } = executeContext({
		params: { operation: 'createFromFile', binaryPropertyName: 'data', createOptions: { summary: false } },
		binary: { data: { data: bytes.toString('base64'), mimeType: 'audio/wav', fileName: 'meeting "1".wav' } },
		routes: { 'POST /v1/transcriptions': { status: 201, body: JSON.stringify(transcription('queued')) } },
	});
	const [[out]] = await run(ctx);
	const req = calls[0];
	const type = req.headers['content-type'];
	assert.match(type, /^multipart\/form-data; boundary=/);
	const boundary = type.split('boundary=')[1];
	const body = req.body.toString('latin1');
	assert.ok(body.startsWith(`--${boundary}\r\nContent-Disposition: form-data; name="options"\r\n\r\n{"settings":{"speakerLabels":"auto","summary":false,"title":false,"summaryTranslations":false}}\r\n`));
	assert.ok(body.includes('Content-Disposition: form-data; name="file"; filename="meeting %221%22.wav"\r\nContent-Type: audio/wav\r\n\r\nRIFF....WAVEfmt fake audio\r\n'));
	assert.ok(body.endsWith(`--${boundary}--\r\n`));
	assert.equal(req.json, undefined);
	assert.equal(out.json.id, 't1');
});

test('get returns labelled text', async () => {
	const { ctx } = executeContext({
		params: { operation: 'get', transcriptionId: 't1', output: 'text', getOptions: {} },
		routes: {
			'GET /v1/transcriptions/t1': { body: transcription('done') },
			'GET /v1/transcriptions/t1/transcript': { body: snapshot },
		},
	});
	const [[out]] = await run(ctx);
	assert.equal(out.json.text, '[00:00] Ana: Hello there.\n[01:05] Speaker 2: Hi Ana.');
	assert.equal(out.json.segmentCount, 2);
	assert.equal(out.json.partial, undefined);
});

test('get returns segments with words', async () => {
	const { ctx } = executeContext({
		params: { operation: 'get', transcriptionId: 't1', output: 'segments', getOptions: { includeWords: true } },
		routes: {
			'GET /v1/transcriptions/t1': { body: transcription('done') },
			'GET /v1/transcriptions/t1/transcript': { body: snapshot },
		},
	});
	const [[out]] = await run(ctx);
	assert.deepEqual(out.json.segments[0], {
		start: 0.5,
		end: 3,
		text: 'Hello there.',
		speaker: 0,
		speakerNumber: 1,
		speakerName: 'Ana',
		language: 'en',
		words: [{ text: 'Hello', start: 0.5, end: 1 }],
	});
});

test('get translates the sentences that are not translated yet', async () => {
	const { ctx, calls } = executeContext({
		params: { operation: 'get', transcriptionId: 't1', output: 'text', getOptions: { lang: 'FR' } },
		routes: {
			'GET /v1/transcriptions/t1': { body: transcription('done') },
			'GET /v1/transcriptions/t1/transcript': { body: snapshot },
			'GET /v1/transcriptions/t1/translation': { body: { lang: 'fr', translations: { 11: 'Salut Ana.' } } },
		},
	});
	const [[out]] = await run(ctx);
	const tr = calls.find((c) => c.url.endsWith('/translation'));
	assert.deepEqual(tr.qs, { lang: 'fr', sentences: '11' });
	assert.equal(out.json.text, '[00:00] Ana: Bonjour.\n[01:05] Speaker 2: Salut Ana.');
	assert.equal(out.json.translated, true);
	assert.equal(out.json.lang, 'fr');
});

test('get refuses to translate a running transcription', async () => {
	const { ctx } = executeContext({
		params: { operation: 'get', transcriptionId: 't1', output: 'text', getOptions: { lang: 'fr' } },
		routes: { 'GET /v1/transcriptions/t1': { body: transcription('transcribing') } },
	});
	await assert.rejects(run(ctx), /it can be translated once it is done/);
});

test('get summary writes one when asked and none exists', async () => {
	const { ctx, calls } = executeContext({
		params: { operation: 'getSummary', transcriptionId: 't1', summaryOptions: { writeIfMissing: true } },
		routes: {
			'GET /v1/transcriptions/t1': { body: transcription('done', { durationS: 120 }) },
			'GET /v1/transcriptions/t1/summary': { body: { state: 'not_requested' } },
			'POST /v1/transcriptions/t1/summarize': {
				body: { state: 'ready', title: 'A chat', summary: 'Two people greet.', keyPoints: ['Ana says hello'] },
			},
		},
	});
	const [[out]] = await run(ctx);
	assert.equal(calls.length, 3);
	assert.deepEqual(out.json, {
		id: 't1',
		name: 'Interview',
		state: 'ready',
		title: 'A chat',
		summary: 'Two people greet.',
		keyPoints: ['Ana says hello'],
	});
});

test('export returns the file as binary with its name and type', async () => {
	const pdf = Buffer.from('%PDF-1.7 fake');
	const { ctx, calls } = executeContext({
		params: { operation: 'export', transcriptionId: 't1', format: 'pdf', binaryPropertyName: 'file', exportOptions: { lang: 'de', summary: true, speakerLabels: '' } },
		routes: {
			'GET /v1/transcriptions/t1/export': {
				headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': "attachment; filename=\"x.pdf\"; filename*=UTF-8''Interview%20(Deutsch).pdf" },
				body: pdf,
			},
		},
	});
	const [[out]] = await run(ctx);
	assert.equal(calls[0].encoding, 'arraybuffer');
	assert.deepEqual(calls[0].qs, { format: 'pdf', lang: 'de', summary: true });
	assert.equal(out.json.fileName, 'Interview (Deutsch).pdf');
	assert.equal(out.json.mimeType, 'application/pdf');
	assert.equal(Buffer.from(out.binary.file.data, 'base64').toString(), '%PDF-1.7 fake');
});

test('export falls back to the format mime type', async () => {
	const { ctx } = executeContext({
		params: { operation: 'export', transcriptionId: 't1', format: 'srt', binaryPropertyName: 'data', exportOptions: {} },
		routes: { 'GET /v1/transcriptions/t1/export': { headers: {}, body: new TextEncoder().encode('1\n00:00:00,500 --> 00:00:03,000\nHello\n').buffer } },
	});
	const [[out]] = await run(ctx);
	assert.equal(out.json.fileName, 'transcript.srt');
	assert.equal(out.json.mimeType, 'application/x-subrip');
	assert.match(Buffer.from(out.binary.data.data, 'base64').toString(), /Hello/);
});

test('get many follows cursors until the limit', async () => {
	const page = (ids, nextCursor) => ({ transcriptions: ids.map((id) => ({ ...transcription('done'), id })), nextCursor });
	const { ctx, calls } = executeContext({
		params: { operation: 'getAll', returnAll: false, limit: 3, simplify: true, filters: { lifecycle: 'all', createdAfter: '2026-11-01T00:00:00.000Z' } },
		routes: {
			'GET /v1/transcriptions': (req) => (req.qs.cursor ? { body: page(['c', 'd'], 'n2') } : { body: page(['a', 'b'], 'n1') }),
		},
	});
	const [out] = await run(ctx);
	assert.deepEqual(out.map((o) => o.json.id), ['a', 'b', 'c']);
	assert.equal(calls.length, 2);
	assert.deepEqual(calls[0].qs, { lifecycle: 'all', createdAfter: '2026-11-01T00:00:00.000Z', limit: 3 });
	assert.equal(calls[1].qs.cursor, 'n1');
	assert.equal(calls[1].qs.limit, 1);
});

const feed = 'https://feeds.example.test/show.xml';
const episodes = (from, n) => Array.from({ length: n }, (_, k) => ({ url: `https://cdn.example.test/e${from + k}.mp3`, title: `Episode ${from + k}`, kind: 'file' }));

test('find recordings lists a feed’s episodes newest first, one item each, up to the limit', async () => {
	const { ctx, calls } = executeContext({
		params: { operation: 'findRecordings', url: ` ${feed} `, returnAll: false, limit: 12 },
		routes: {
			'GET /v1/transcriptions/probe': (req) =>
				req.qs.cursor === '10'
					? { body: { kind: 'unknown', source: 'radio', ok: false, reason: 'unknown', media: episodes(10, 10), nextCursor: '20' } }
					: { body: { kind: 'unknown', source: 'radio', ok: false, reason: 'unknown', problem: 'A list', media: [...episodes(0, 9), { url: 'https://cdn.example.test/e9.mp3', kind: 'file', title: null }], nextCursor: '10' } },
		},
	});
	const [out] = await run(ctx);
	assert.equal(calls.length, 2);
	assert.deepEqual(calls[0].qs, { url: feed });
	assert.deepEqual(calls[1].qs, { url: feed, cursor: '10' });
	assert.equal(out.length, 12);
	assert.deepEqual(out[0].json, { url: 'https://cdn.example.test/e0.mp3', kind: 'file', title: 'Episode 0' });
	assert.deepEqual(out[9].json, { url: 'https://cdn.example.test/e9.mp3', kind: 'file' });
	assert.equal(out[11].json.title, 'Episode 11');
});

test('find recordings with Return All follows every cursor and stops on a repeated one', async () => {
	const { ctx, calls } = executeContext({
		params: { operation: 'findRecordings', url: feed, returnAll: true },
		routes: {
			'GET /v1/transcriptions/probe': (req) =>
				!req.qs.cursor
					? { body: { kind: 'unknown', source: 'radio', ok: false, media: episodes(0, 10), nextCursor: '10' } }
					: { body: { kind: 'unknown', source: 'radio', ok: false, media: episodes(10, 3), nextCursor: '10' } },
		},
	});
	const [out] = await run(ctx);
	assert.equal(calls.length, 2);
	assert.equal(out.length, 13);
});

test('find recordings of a link to one recording returns that link', async () => {
	const { ctx } = executeContext({
		params: { operation: 'findRecordings', url: 'https://example.com/a.mp3', returnAll: false, limit: 50 },
		routes: { 'GET /v1/transcriptions/probe': { body: { kind: 'file', source: 'radio', ok: true, title: 'A talk', durationS: 61.5 } } },
	});
	const [out] = await run(ctx);
	assert.deepEqual(out.map((o) => o.json), [{ url: 'https://example.com/a.mp3', kind: 'file', title: 'A talk', durationS: 61.5 }]);
});

test('find recordings fails with the API’s sentence when a link has none', async () => {
	const { ctx } = executeContext({
		params: { operation: 'findRecordings', url: 'https://example.com/missing', returnAll: false, limit: 50 },
		routes: { 'GET /v1/transcriptions/probe': { body: { kind: 'unknown', source: 'radio', ok: false, reason: 'not_found', problem: 'Nothing is at that address.' } } },
	});
	await assert.rejects(run(ctx), (e) => e.message === 'Nothing is at that address.' && e.description === 'Reason: not_found');
});

test('search returns one item per hit', async () => {
	const { ctx, calls } = executeContext({
		params: { operation: 'search', query: 'budget', limit: 5, searchOptions: { transcriptionId: 't1' } },
		routes: {
			'GET /v1/search': {
				body: { query: 'budget', queryEn: 'budget', hits: [{ transcriptionId: 't1', linkName: 'Interview', sentenceId: 4, mediaStart: 12.5, speaker: 0, text: 'The budget is set.', score: 0.9, live: false }] },
			},
		},
	});
	const [out] = await run(ctx);
	assert.deepEqual(calls[0].qs, { q: 'budget', limit: 5, transcription: 't1' });
	assert.equal(out.length, 1);
	assert.equal(out[0].json.transcriptionName, 'Interview');
	assert.equal(out[0].json.text, 'The budget is set.');
});

test('update renames and delete archives', async () => {
	const { ctx, calls } = executeContext({
		params: [
			{ operation: 'update', transcriptionId: 't1', updateFields: { name: ' New name ' } },
			{ operation: 'delete', transcriptionId: 't1' },
		],
		items: [{ json: {} }, { json: {} }],
		routes: {
			'PATCH /v1/transcriptions/t1': { body: transcription('done', { name: 'New name' }) },
			'POST /v1/transcriptions/t1/archive': { body: transcription('done', { lifecycle: 'archived', archivedAt: '2026-11-20T11:00:00Z', purgeAfter: '2026-12-20T11:00:00Z' }) },
		},
	});
	const [out] = await run(ctx);
	assert.deepEqual(calls[0].body, { name: 'New name' });
	assert.equal(out[0].json.name, 'New name');
	assert.deepEqual(out[1].json, { id: 't1', name: 'Interview', deleted: true, deletedAt: '2026-11-20T11:00:00Z', restorableUntil: '2026-12-20T11:00:00Z' });
});

test('API errors surface the message from the response', async () => {
	const { ctx } = executeContext({
		params: { operation: 'get', transcriptionId: 'nope', output: 'none', getOptions: {} },
		routes: {
			'GET /v1/transcriptions/nope': { status: 404, body: { code: 'not_found', message: 'No transcription with that id.', data: {} } },
		},
	});
	await assert.rejects(run(ctx), (e) => {
		assert.ok(e instanceof NodeApiError);
		assert.equal(e.message, 'No transcription with that id.');
		assert.equal(e.httpCode, '404');
		assert.match(e.description, /not_found/);
		return true;
	});
});

test('continue on fail turns an error into an item', async () => {
	const { ctx } = executeContext({
		params: { operation: 'get', transcriptionId: 'x', output: 'none', getOptions: {} },
		routes: { 'GET /v1/transcriptions/x': { status: 402, body: Buffer.from(JSON.stringify({ code: 'insufficient_credit', message: 'Add credit to continue.' })) } },
	});
	ctx.continueOnFail = () => true;
	const [[out]] = await run(ctx);
	assert.equal(out.json.error, 'Add credit to continue.');
});

test('a validation error is a NodeOperationError', async () => {
	const { ctx, calls } = executeContext({
		params: { operation: 'search', query: 'a', limit: 5, searchOptions: {} },
		routes: {},
	});
	await assert.rejects(run(ctx), /2 to 200 characters/);
	assert.equal(calls.length, 0);
});

test('the Connect credential is OAuth 2.0 with PKCE against VocalStack Connect', () => {
	const { VocalStackOAuth2Api } = require('../dist/credentials/VocalStackOAuth2Api.credentials.js');
	const c = new VocalStackOAuth2Api();
	const v = (n) => c.properties.find((p) => p.name === n);
	assert.equal(c.name, 'vocalStackOAuth2Api');
	assert.deepEqual(c.extends, ['oAuth2Api']);
	assert.equal(v('grantType').default, 'pkce');
	assert.equal(v('authUrl').default, 'https://app.vocalstack.com/connect');
	assert.equal(v('accessTokenUrl').default, 'https://api.vocalstack.com/v1/connect/token');
	assert.equal(v('clientId').default, 'n8n');
	assert.equal(v('scope').default, 'read write');
	assert.equal(v('authQueryParameters').default, 'client_name=n8n&reach=account');
	assert.equal(v('authentication').default, 'body');
	for (const p of c.properties) assert.equal(p.type, 'hidden', p.name);
});

test('both nodes offer Connect first and the API key as the other choice', () => {
	const { VocalStack } = require('../dist/nodes/VocalStack/VocalStack.node.js');
	const { VocalStackTrigger } = require('../dist/nodes/VocalStackTrigger/VocalStackTrigger.node.js');
	for (const Node of [VocalStack, VocalStackTrigger]) {
		const d = new Node().description;
		const auth = d.properties.find((p) => p.name === 'authentication');
		assert.equal(auth.default, 'oAuth2');
		assert.deepEqual(auth.options.map((o) => o.value).sort(), ['apiKey', 'oAuth2']);
		assert.deepEqual(
			d.credentials.map((c) => [c.name, c.displayOptions.show.authentication[0]]),
			[['vocalStackOAuth2Api', 'oAuth2'], ['vocalStackApi', 'apiKey']],
		);
	}
});

test('the API key choice sends requests with the API key credential', async () => {
	const { ctx, calls } = executeContext({
		params: { authentication: 'apiKey', operation: 'create', url: 'https://example.com/a.mp3', createOptions: {} },
		routes: { 'POST /v1/transcriptions': { status: 201, body: transcription('queued') } },
	});
	await run(ctx);
	assert.equal(calls[0].credentialType, 'vocalStackApi');
});

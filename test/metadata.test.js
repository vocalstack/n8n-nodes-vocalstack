'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { NodeApiError } = require('n8n-workflow');

const { VocalStack } = require('../dist/nodes/VocalStack/VocalStack.node.js');
const { VocalStackTrigger } = require('../dist/nodes/VocalStackTrigger/VocalStackTrigger.node.js');
const { executeContext, pollContext } = require('./helpers');

const node = new VocalStack();
const run = (ctx) => node.execute.call(ctx);

const transcription = (extra = {}) => ({
	id: 't1',
	name: 'Sermon',
	kind: 'transcription',
	state: 'idle',
	lifecycle: 'active',
	createdAt: '2026-11-20T10:00:00Z',
	job: {
		transcriptionId: 't1',
		state: 'queued',
		progress: { pct: 0 },
		createdAt: '2026-11-20T10:00:00Z',
		source: { kind: 'link', name: 'a.mp3' },
	},
	tags: [],
	metadata: {},
	...extra,
});

const fields = {
	fields: [
		{ id: 'series', key: 'series', label: 'Series', type: 'text', public: true, system: false, position: 10, options: [] },
		{ id: 'location', key: 'location', label: 'Location', type: 'text', public: false, system: true, position: 1, options: [] },
		{ id: 'u1', key: 'part', label: 'Part', type: 'number', public: false, system: false, position: 11, options: [] },
		{ id: 'u2', key: 'topics', label: 'Topics', type: 'multi_choice', public: false, system: false, position: 12, options: ['Grace', 'Hope'] },
		{ id: 'u3', key: 'live', label: 'Live', type: 'boolean', public: false, system: false, position: 13, options: [] },
	],
};

test('create sends metadata with typed custom fields and tags the transcription', async () => {
	const { ctx, calls } = executeContext({
		params: {
			operation: 'create',
			url: 'https://example.com/a.mp3',
			createOptions: { tags: 'Sermons, new one, sermons' },
			metadata: {
				location: ' Berlin ',
				recordedAt: '2026-03-14',
				episode: 12,
				externalId: 'post-7',
				customFields: {
					field: [
						{ key: 'Part', value: '3' },
						{ key: 'topics', value: 'Grace, Hope' },
						{ key: 'live', value: 'yes' },
						{ key: 'speaker', value: 'Ana' },
					],
				},
				metadataJson: '{"license": "CC-BY", "custom": {"series": "Spring"}}',
			},
		},
		routes: {
			'GET /v1/metadata-fields': { body: fields },
			'POST /v1/transcriptions': (req) => ({ status: 201, body: transcription({ metadata: req.body.metadata }) }),
			'GET /v1/transcriptions/t1/job': { body: transcription().job },
			'GET /v1/tags': { body: { tags: [{ id: 'g1', name: 'sermons', color: 'teal', createdAt: '2026-01-01T00:00:00Z' }] } },
			'POST /v1/tags': (req) => ({ status: 201, body: { id: 'g2', name: req.body.name, color: 'blue', createdAt: '2026-01-01T00:00:00Z' } }),
			'POST /v1/tags/g1/transcriptions': { body: { id: 'g1', name: 'sermons', color: 'teal' } },
			'POST /v1/tags/g2/transcriptions': { body: { id: 'g2', name: 'new one', color: 'blue' } },
		},
	});
	const [[out]] = await run(ctx);
	const post = calls.find((c) => c.method === 'POST' && c.url.endsWith('/v1/transcriptions'));
	assert.deepEqual(post.body.settings, { speakerLabels: 'auto', summary: true, title: true, summaryTranslations: true });
	assert.deepEqual(post.body.metadata, {
		license: 'CC-BY',
		location: 'Berlin',
		recordedAt: '2026-03-14',
		episode: 12,
		externalId: 'post-7',
		custom: { series: 'Spring', part: 3, topics: ['Grace', 'Hope'], live: true, speaker: 'Ana' },
	});
	const tagCalls = calls.filter((c) => /\/v1\/tags\/g\d\/transcriptions$/.test(c.url));
	assert.deepEqual(tagCalls.map((c) => c.body), [{ add: ['t1'] }, { add: ['t1'] }]);
	assert.deepEqual(calls.find((c) => c.method === 'POST' && c.url.endsWith('/v1/tags')).body, { name: 'new one' });
	assert.deepEqual(out.json.tags, ['sermons', 'new one']);
	assert.equal(out.json.metadata.location, 'Berlin');
	assert.equal(out.json.metadata.custom.series, 'Spring');
});

test('create from file puts metadata in the options part and reads no fields without custom keys', async () => {
	const { ctx, calls } = executeContext({
		params: {
			operation: 'createFromFile',
			binaryPropertyName: 'data',
			createOptions: {},
			metadata: { event: 'Conference', recordedAt: '2026-03-14T10:30:00+02:00' },
		},
		binary: { data: { data: Buffer.from('abc').toString('base64'), fileName: 'a.mp3', mimeType: 'audio/mpeg' } },
		routes: {
			'POST /v1/transcriptions': { status: 201, body: transcription() },
			'GET /v1/transcriptions/t1/job': { body: transcription().job },
		},
	});
	await run(ctx);
	assert.equal(calls.some((c) => c.url.includes('metadata-fields')), false);
	const body = calls[0].body.toString('utf8');
	const options = JSON.parse(body.split('name="options"\r\n\r\n')[1].split('\r\n')[0]);
	assert.deepEqual(options.metadata, { event: 'Conference', recordedAt: '2026-03-14T08:30:00.000Z' });
});

test('update patches metadata, clears an emptied field and swaps tags', async () => {
	const { ctx, calls } = executeContext({
		params: {
			operation: 'update',
			transcriptionId: 't1',
			updateFields: {},
			metadata: { location: '', metadataJson: { externalUrl: null } },
			tagOptions: { addTags: 'Done', removeTags: 'draft, missing' },
		},
		routes: {
			'PATCH /v1/transcriptions/t1': (req) =>
				({ body: transcription({ tags: [{ id: 'g9', name: 'Draft', color: 'pink' }], metadata: { event: 'Kept' }, patched: req.body }) }),
			'GET /v1/tags': (req) =>
				req.qs.cursor
					? { body: { tags: [{ id: 'g9', name: 'Draft', color: 'pink', createdAt: 'x' }] } }
					: { body: { tags: [{ id: 'g1', name: 'done', color: 'teal', createdAt: 'x' }], nextCursor: 'c2' } },
			'POST /v1/tags/g1/transcriptions': { body: { id: 'g1', name: 'done' } },
			'POST /v1/tags/g9/transcriptions': { body: { id: 'g9', name: 'Draft' } },
		},
	});
	const [[out]] = await run(ctx);
	assert.deepEqual(calls[0].body, { metadata: { externalUrl: null, location: null } });
	assert.deepEqual(
		calls.filter((c) => c.url.includes('/transcriptions') && c.url.includes('/tags/')).map((c) => [c.url.split('/tags/')[1], c.body]),
		[
			['g1/transcriptions', { add: ['t1'] }],
			['g9/transcriptions', { remove: ['t1'] }],
		],
	);
	assert.deepEqual(out.json.tags, ['done']);
	assert.deepEqual(out.json.metadata, { event: 'Kept' });
});

test('update with only tags reads the transcription instead of patching', async () => {
	const { ctx, calls } = executeContext({
		params: { operation: 'update', transcriptionId: 't1', updateFields: { name: '' }, metadata: {}, tagOptions: { addTags: 'x' } },
		routes: {
			'GET /v1/transcriptions/t1': { body: transcription() },
			'GET /v1/tags': { body: { tags: [{ id: 'g1', name: 'X', color: 'teal', createdAt: 'x' }] } },
			'POST /v1/tags/g1/transcriptions': { body: { id: 'g1', name: 'X' } },
		},
	});
	const [[out]] = await run(ctx);
	assert.equal(calls.some((c) => c.method === 'PATCH'), false);
	assert.deepEqual(out.json.tags, ['X']);
});

test('update with nothing to change is refused before any request', async () => {
	const { ctx, calls } = executeContext({
		params: { operation: 'update', transcriptionId: 't1', updateFields: { name: ' ' }, metadata: {}, tagOptions: {} },
		routes: {},
	});
	await assert.rejects(run(ctx), /Nothing to update/);
	assert.equal(calls.length, 0);
});

test('a bad typed custom value or JSON is refused before the write', async () => {
	for (const metadata of [
		{ customFields: { field: [{ key: 'part', value: 'three' }] } },
		{ metadataJson: '{nope' },
		{ metadataJson: '[1]' },
		{ recordedAt: 'someday' },
	]) {
		const { ctx, calls } = executeContext({
			params: { operation: 'update', transcriptionId: 't1', updateFields: { name: 'x' }, metadata, tagOptions: {} },
			routes: { 'GET /v1/metadata-fields': { body: fields } },
		});
		await assert.rejects(run(ctx));
		assert.equal(calls.some((c) => c.method === 'PATCH'), false);
	}
});

test('an externalId clash surfaces the API conflict', async () => {
	const { ctx } = executeContext({
		params: { operation: 'update', transcriptionId: 't1', updateFields: { name: '' }, metadata: { externalId: 'dup' }, tagOptions: {} },
		routes: {
			'PATCH /v1/transcriptions/t1': {
				status: 409,
				body: { code: 'conflict', message: 'Another transcription of this workspace has that externalId.' },
			},
		},
	});
	await assert.rejects(run(ctx), (e) => {
		assert.ok(e instanceof NodeApiError);
		assert.equal(e.httpCode, '409');
		assert.match(e.message, /externalId/);
		return true;
	});
});

test('get many sends metadata filters as metadata[key] and keeps the tag filter', async () => {
	const { ctx, calls } = executeContext({
		params: {
			operation: 'getAll',
			returnAll: false,
			limit: 5,
			simplify: true,
			filters: {
				tag: 'Sermons',
				metadata: { filter: [{ key: 'series', value: 'Spring' }, { key: 'recordedAt', value: '2026-03' }, { key: ' ', value: 'x' }] },
			},
		},
		routes: {
			'GET /v1/transcriptions': {
				body: { transcriptions: [transcription({ metadata: { custom: { series: 'Spring' } }, tags: [{ id: 'g', name: 'Sermons' }] })] },
			},
		},
	});
	const [[out]] = await run(ctx);
	assert.deepEqual(calls[0].qs, { tag: 'Sermons', 'metadata[series]': 'Spring', 'metadata[recordedAt]': '2026-03', limit: 5 });
	assert.deepEqual(out.json.metadata, { custom: { series: 'Spring' } });
	assert.deepEqual(out.json.tags, ['Sermons']);
});

test('more than ten metadata filters are refused', async () => {
	const filter = Array.from({ length: 11 }, (_, n) => ({ key: `k${n}`, value: 'v' }));
	const { ctx, calls } = executeContext({
		params: { operation: 'getAll', returnAll: true, simplify: true, filters: { metadata: { filter } } },
		routes: {},
	});
	await assert.rejects(run(ctx), /At most 10/);
	assert.equal(calls.length, 0);
});

test('metadata field get many lists fields in order, custom only on request', async () => {
	const { ctx } = executeContext({
		params: [
			{ resource: 'metadataField', operation: 'getAll', options: {} },
			{ resource: 'metadataField', operation: 'getAll', options: { customOnly: true } },
		],
		items: [{ json: {} }, { json: {} }],
		routes: { 'GET /v1/metadata-fields': { body: fields } },
	});
	const [out] = await run(ctx);
	const first = out.filter((o) => o.pairedItem.item === 0).map((o) => o.json.key);
	const second = out.filter((o) => o.pairedItem.item === 1).map((o) => o.json.key);
	assert.deepEqual(first, ['location', 'series', 'part', 'topics', 'live']);
	assert.deepEqual(second, ['series', 'part', 'topics', 'live']);
	assert.deepEqual(out[3].json.options, ['Grace', 'Hope']);
});

test('load options list custom keys and every key', async () => {
	const { ctx } = executeContext({ params: {}, routes: { 'GET /v1/metadata-fields': { body: fields } } });
	const custom = await node.methods.loadOptions.getCustomMetadataKeys.call(ctx);
	assert.deepEqual(custom.map((o) => o.value), ['series', 'part', 'topics', 'live']);
	const all = await node.methods.loadOptions.getMetadataKeys.call(ctx);
	assert.equal(all[0].value, 'location');
	assert.match(all[0].description, /System/);
});

test('the trigger outputs metadata and tags', async () => {
	const trigger = new VocalStackTrigger();
	const done = transcription({
		job: { transcriptionId: 't1', state: 'done', progress: { pct: 100 }, createdAt: '2026-11-20T10:00:00Z', finishedAt: '2026-11-20T10:05:00Z' },
		metadata: { externalId: 'post-7', custom: { series: 'Spring' } },
		tags: [{ id: 'g', name: 'Sermons' }],
	});
	const { ctx } = pollContext({
		params: { options: {} },
		staticData: {},
		mode: 'manual',
		routes: { 'GET /v1/transcriptions': { body: { transcriptions: [done] } } },
	});
	const res = await trigger.poll.call(ctx);
	assert.ok(res, 'the trigger emitted');
	const [[item]] = res;
	assert.deepEqual(item.json.metadata, { externalId: 'post-7', custom: { series: 'Spring' } });
	assert.deepEqual(item.json.tags, ['Sermons']);
});

'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { VocalStackTrigger } = require('../dist/nodes/VocalStackTrigger/VocalStackTrigger.node.js');
const { pollContext } = require('./helpers');

const trigger = new VocalStackTrigger();

const minutesAgo = (m) => new Date(Date.now() - m * 60_000).toISOString();

function file(id, state, createdMin, finishedMin) {
	return {
		id,
		name: `File ${id}`,
		state: 'idle',
		createdAt: minutesAgo(createdMin),
		job: { state, progress: { pct: 0 }, finishedAt: finishedMin === undefined ? null : minutesAgo(finishedMin) },
	};
}

function live(id, state, createdMin, finalizedMin) {
	return { id, name: `Live ${id}`, state, live: true, createdAt: minutesAgo(createdMin), finalizedAt: finalizedMin === undefined ? null : minutesAgo(finalizedMin) };
}

function routesFor(list) {
	return { 'GET /v1/transcriptions': () => ({ body: { transcriptions: list() } }) };
}

test('first poll records a baseline and emits nothing', async () => {
	const staticData = {};
	const { ctx } = pollContext({ params: { options: {} }, staticData, routes: routesFor(() => [file('old', 'done', 30, 20)]) });
	assert.equal(await trigger.poll.call(ctx), null);
	assert.ok(staticData.since);
	assert.deepEqual(staticData.seen, ['old']);
});

test('later polls emit each newly finished transcription once', async () => {
	const staticData = {};
	let list = [file('a', 'transcribing', 5), file('old', 'done', 30, 20), live('l', 'live', 6)];
	const { ctx } = pollContext({ params: { options: {} }, staticData, routes: routesFor(() => list) });
	assert.equal(await trigger.poll.call(ctx), null);

	list = [file('b', 'queued', 1), file('a', 'done', 5, 0), file('old', 'done', 30, 20), live('l', 'finalized', 6, 0)];
	staticData.since = minutesAgo(1);
	const first = await trigger.poll.call(ctx);
	assert.deepEqual(first[0].map((i) => i.json.id).sort(), ['a', 'l']);
	const a = first[0].find((i) => i.json.id === 'a').json;
	assert.equal(a.state, 'done');
	assert.equal(a.kind, 'file');
	assert.equal(first[0].find((i) => i.json.id === 'l').json.state, 'done');

	assert.equal(await trigger.poll.call(ctx), null);
});

test('failed transcriptions are emitted only when asked', async () => {
	const staticData = {};
	let list = [file('f', 'fetching', 3)];
	const { ctx } = pollContext({ params: { options: { includeFailed: true } }, staticData, routes: routesFor(() => list) });
	await trigger.poll.call(ctx);
	staticData.since = minutesAgo(1);
	list = [file('f', 'failed', 3, 0)];
	const out = await trigger.poll.call(ctx);
	assert.equal(out[0][0].json.state, 'failed');

	const other = {};
	let list2 = [file('g', 'fetching', 3)];
	const { ctx: ctx2 } = pollContext({ params: { options: {} }, staticData: other, routes: routesFor(() => list2) });
	await trigger.poll.call(ctx2);
	other.since = minutesAgo(1);
	list2 = [file('g', 'failed', 3, 0)];
	assert.equal(await trigger.poll.call(ctx2), null);
});

test('include text adds the transcript', async () => {
	const staticData = {};
	let list = [file('a', 'transcribing', 3)];
	const { ctx } = pollContext({
		params: { options: { includeText: true } },
		staticData,
		routes: {
			...routesFor(() => list),
			'GET /v1/transcriptions/a/transcript': {
				body: { speakers: [], segments: [{ start: 1, end: 2, speaker: 0, text: 'Only one voice.' }], sentences: [] },
			},
		},
	});
	await trigger.poll.call(ctx);
	staticData.since = minutesAgo(1);
	list = [file('a', 'done', 3, 0)];
	const out = await trigger.poll.call(ctx);
	assert.equal(out[0][0].json.text, '[00:01] Only one voice.');
});

test('a failed poll does not mark items as seen', async () => {
	const staticData = {};
	let list = [file('a', 'transcribing', 3)];
	let fail = false;
	const { ctx } = pollContext({
		params: { options: { includeText: true } },
		staticData,
		routes: {
			...routesFor(() => list),
			'GET /v1/transcriptions/a/transcript': () =>
				fail ? { status: 503, body: { code: 'unavailable', message: 'Try again.' } } : { body: { segments: [], sentences: [], speakers: [] } },
		},
	});
	await trigger.poll.call(ctx);
	staticData.since = minutesAgo(1);
	list = [file('a', 'done', 3, 0)];
	fail = true;
	await assert.rejects(trigger.poll.call(ctx), /Try again/);
	fail = false;
	const out = await trigger.poll.call(ctx);
	assert.equal(out[0][0].json.id, 'a');
});

test('manual mode returns the newest finished transcription', async () => {
	const { ctx } = pollContext({
		params: { options: {} },
		staticData: {},
		mode: 'manual',
		routes: routesFor(() => [file('run', 'transcribing', 1), file('x', 'done', 5, 2), file('y', 'done', 9, 8)]),
	});
	const out = await trigger.poll.call(ctx);
	assert.deepEqual(out[0].map((i) => i.json.id), ['x']);
});

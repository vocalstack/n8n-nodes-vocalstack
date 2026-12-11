import { randomBytes } from 'node:crypto';
import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	INodeProperties,
	INodePropertyOptions,
	IPollFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, sleep } from 'n8n-workflow';

import type {
	ApiErrorBody,
	ApiLanguages,
	ApiMetadata,
	ApiMetadataField,
	ApiMetadataFieldList,
	ApiMetadataValue,
	ApiTag,
	ApiTagList,
	ApiTagRef,
	ApiSentence,
	ApiSnapshot,
	ApiSummary,
	ApiTranscription,
	ApiTranslation,
	ApiWord,
} from './types';

export type VocalStackContext = IExecuteFunctions | IPollFunctions | ILoadOptionsFunctions;

export const DEFAULT_BASE_URL = 'https://api.vocalstack.com';
export const CREDENTIAL = 'vocalStackApi';
export const CONNECT_CREDENTIAL_TYPE = 'vocalStackOAuth2Api';

export const authenticationProperty: INodeProperties = {
	displayName: 'Authentication',
	name: 'authentication',
	type: 'options',
	options: [
		{ name: 'API Key', value: 'apiKey' },
		{ name: 'Connect (One Click)', value: 'oAuth2' },
	],
	default: 'oAuth2',
};

export const credentialsFor = [
	{ name: CONNECT_CREDENTIAL_TYPE, required: true, displayOptions: { show: { authentication: ['oAuth2'] } } },
	{ name: CREDENTIAL, required: true, displayOptions: { show: { authentication: ['apiKey'] } } },
];

function credentialName(this: VocalStackContext): string {
	let auth: unknown;
	try {
		auth =
			'getInputData' in this
				? this.getNodeParameter('authentication', 0, 'oAuth2')
				: (this.getNodeParameter as (name: string, fallback: unknown) => unknown)('authentication', 'oAuth2');
	} catch {
		auth = 'oAuth2';
	}
	return auth === 'apiKey' ? CREDENTIAL : CONNECT_CREDENTIAL_TYPE;
}
const DEFAULT_TIMEOUT_MS = 120_000;
export const UPLOAD_TIMEOUT_MS = 15 * 60_000;
const TRANSLATION_BATCH = 40;
export const TERMINAL_JOB_STATES = new Set(['done', 'failed', 'stopped']);
const OPEN_LIVE_STATES = new Set(['pending', 'live', 'paused', 'processing']);

export interface RequestOptions {
	qs?: IDataObject;
	json?: IDataObject;
	body?: Buffer;
	headers?: IDataObject;
	binary?: boolean;
	timeout?: number;
	itemIndex?: number;
}

export interface VocalStackResponse {
	body: unknown;
	headers: IDataObject;
	statusCode: number;
}

function cleanQuery(qs: IDataObject | undefined): IDataObject | undefined {
	if (!qs) return undefined;
	const out: IDataObject = {};
	for (const [k, v] of Object.entries(qs)) {
		if (v !== undefined && v !== null && v !== '') out[k] = v;
	}
	return out;
}

function parseBody(body: unknown): unknown {
	if (body === undefined || body === null) return undefined;
	let value = body;
	if (Buffer.isBuffer(value)) value = value.toString('utf8');
	else if (value instanceof ArrayBuffer) value = Buffer.from(value).toString('utf8');
	if (typeof value === 'string') {
		if (!value) return undefined;
		try {
			return JSON.parse(value) as unknown;
		} catch {
			return value;
		}
	}
	return value;
}

function toBuffer(body: unknown): Buffer {
	if (Buffer.isBuffer(body)) return body;
	if (body instanceof ArrayBuffer) return Buffer.from(body);
	if (ArrayBuffer.isView(body)) return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
	if (typeof body === 'string') return Buffer.from(body, 'utf8');
	return Buffer.from(JSON.stringify(body ?? ''), 'utf8');
}

function header(headers: IDataObject, name: string): string | undefined {
	const want = name.toLowerCase();
	for (const [k, v] of Object.entries(headers ?? {})) {
		if (k.toLowerCase() === want) return Array.isArray(v) ? String(v[0]) : String(v);
	}
	return undefined;
}

export function readHeader(res: VocalStackResponse, name: string): string | undefined {
	return header(res.headers, name);
}

export function pathOf(...parts: string[]): string {
	return parts.map((p, i) => (i % 2 ? encodeURIComponent(p) : p)).join('');
}

export async function vocalStackRequest(
	this: VocalStackContext,
	method: IHttpRequestMethods,
	path: string,
	opts: RequestOptions = {},
): Promise<VocalStackResponse> {
	const credential = credentialName.call(this);
	const credentials = await this.getCredentials(credential);
	const base = String(credentials.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
	const request: IHttpRequestOptions = {
		method,
		url: base + path,
		qs: cleanQuery(opts.qs),
		headers: { accept: 'application/json', ...(opts.headers ?? {}) },
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
		timeout: opts.timeout ?? DEFAULT_TIMEOUT_MS,
	};
	if (opts.json !== undefined) request.body = opts.json;
	else if (opts.body !== undefined) request.body = opts.body;
	if (opts.binary) request.encoding = 'arraybuffer';
	else if (opts.body === undefined) request.json = true;

	let res: { body?: unknown; headers?: IDataObject; statusCode?: number };
	try {
		res = (await this.helpers.httpRequestWithAuthentication.call(this, credential, request)) as typeof res;
	} catch (error) {
		const why = error instanceof Error ? error.message : String(error);
		throw new NodeApiError(this.getNode(), { message: why } as JsonObject, {
			message: `Could not reach VocalStack (${why})`,
			itemIndex: opts.itemIndex,
		});
	}
	const statusCode = Number(res.statusCode ?? 0);
	const headers = res.headers ?? {};
	if (statusCode >= 400 || statusCode === 0) {
		const parsed = parseBody(res.body);
		const obj: ApiErrorBody = parsed && typeof parsed === 'object' ? (parsed as ApiErrorBody) : {};
		const message =
			typeof obj.message === 'string' && obj.message
				? obj.message
				: `VocalStack answered HTTP ${statusCode}`;
		const retryAfter = obj.data?.details?.retryAfterS ?? header(headers, 'retry-after');
		const description = [
			typeof obj.code === 'string' ? `Error code: ${obj.code}` : undefined,
			retryAfter !== undefined ? `Retry after ${retryAfter} s` : undefined,
		]
			.filter(Boolean)
			.join('. ');
		throw new NodeApiError(this.getNode(), obj as JsonObject, {
			message,
			description: description || undefined,
			httpCode: String(statusCode),
			itemIndex: opts.itemIndex,
		});
	}
	const body = opts.binary ? toBuffer(res.body) : parseBody(res.body);
	return { body, headers, statusCode };
}

export async function vocalStackGet(
	this: VocalStackContext,
	path: string,
	qs?: IDataObject,
	itemIndex?: number,
): Promise<unknown> {
	return (await vocalStackRequest.call(this, 'GET', path, { qs, itemIndex })).body;
}

export function put(o: IDataObject, k: string, v: unknown): void {
	if (v !== undefined && v !== null) o[k] = v as IDataObject[string];
}

function liveState(state: string): string {
	switch (state) {
		case 'processing':
		case 'ended':
			return 'finishing';
		case 'finalized':
			return 'done';
		default:
			return state;
	}
}

export function isFinished(t: ApiTranscription, includeFailed: boolean): boolean {
	if (t.job) {
		if (t.job.state === 'done') return true;
		return includeFailed && (t.job.state === 'failed' || t.job.state === 'stopped');
	}
	return t.state === 'finalized';
}

export function finishedAt(t: ApiTranscription): string | undefined {
	if (t.job) return t.job.finishedAt ?? undefined;
	return t.finalizedAt ?? t.endedAt ?? undefined;
}

export function isRunning(t: ApiTranscription): boolean {
	if (t.job) return !TERMINAL_JOB_STATES.has(t.job.state);
	return OPEN_LIVE_STATES.has(t.state);
}

export function simplifyTranscription(t: ApiTranscription): IDataObject {
	const s: IDataObject = { id: t.id, name: t.name };
	if (t.job) {
		const job = t.job;
		s.kind = 'file';
		s.state = job.state;
		s.progressPct = job.progress?.pct ?? 0;
		put(s, 'error', job.error);
		put(s, 'errorCode', job.errorCode);
		put(s, 'durationS', job.source?.durationS ?? job.progress?.totalS ?? t.durationS);
		if (job.source) {
			const src: IDataObject = {};
			put(src, 'kind', job.source.kind);
			put(src, 'name', job.source.name);
			put(src, 'url', job.source.url);
			put(src, 'site', job.source.site);
			put(src, 'format', job.source.format);
			s.source = src;
		}
	} else {
		s.kind = 'live';
		s.state = liveState(t.state);
		put(s, 'durationS', t.durationS);
	}
	put(s, 'spokenLanguage', t.spokenLanguage);
	put(s, 'speakerCount', t.speakerCount);
	put(s, 'title', t.title);
	put(s, 'summary', t.summary);
	putKeyPoints(s, t.keyPoints);
	put(s, 'lifecycle', t.lifecycle);
	put(s, 'createdAt', t.createdAt);
	put(s, 'finishedAt', finishedAt(t));
	if (Array.isArray(t.tags) && t.tags.length) s.tags = t.tags.map((x) => String(x.name ?? ''));
	const metadata = metadataOutput(t.metadata);
	if (metadata) s.metadata = metadata;
	return s;
}

export function putKeyPoints(out: IDataObject, v: unknown): void {
	if (!Array.isArray(v)) return;
	const points = v.filter((x): x is string => typeof x === 'string' && x.trim() !== '');
	if (points.length) out.keyPoints = points;
}

export function metadataOutput(m: ApiMetadata | null | undefined): IDataObject | undefined {
	if (!m || typeof m !== 'object') return undefined;
	const out: IDataObject = {};
	for (const k of SYSTEM_METADATA_KEYS) put(out, k, m[k]);
	if (m.custom && typeof m.custom === 'object' && Object.keys(m.custom).length) out.custom = { ...m.custom } as IDataObject;
	return Object.keys(out).length ? out : undefined;
}

export const SYSTEM_METADATA_KEYS = [
	'recordedAt',
	'location',
	'event',
	'description',
	'externalId',
	'externalUrl',
	'episode',
	'license',
] as const;

const SYSTEM_KEY_SET = new Set<string>(SYSTEM_METADATA_KEYS);
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_METADATA_FILTERS = 10;

export function recordedAtValue(v: unknown): string | null {
	if (v === null || v === undefined) return null;
	const raw = String(v).trim();
	if (!raw) return null;
	if (DATE_ONLY.test(raw)) return raw;
	const d = new Date(raw);
	if (Number.isNaN(d.getTime())) throw new Error(`Recorded At "${raw}" is not a date (YYYY-MM-DD) or a date and time`);
	return d.toISOString();
}

function customValue(raw: unknown, field: ApiMetadataField | undefined): ApiMetadataValue {
	if (raw === null || raw === undefined) return null;
	if (typeof raw !== 'string') return raw as ApiMetadataValue;
	const text = raw.trim();
	if (!field) return text;
	switch (field.type) {
		case 'number': {
			if (!text) return null;
			const n = Number(text);
			if (!Number.isFinite(n)) throw new Error(`The metadata field "${field.key}" takes a number, not "${text}"`);
			return n;
		}
		case 'boolean': {
			if (!text) return null;
			const lower = text.toLowerCase();
			if (['true', 'yes', '1'].includes(lower)) return true;
			if (['false', 'no', '0'].includes(lower)) return false;
			throw new Error(`The metadata field "${field.key}" takes true or false, not "${text}"`);
		}
		case 'multi_choice':
			return text
				.split(',')
				.map((x) => x.trim())
				.filter(Boolean);
		case 'date':
		case 'datetime':
			return text ? recordedAtValue(text) : null;
		default:
			return text;
	}
}

export interface MetadataInput {
	system: IDataObject;
	custom: Array<{ key: string; value: unknown }>;
	json?: unknown;
}

export function readMetadataInput(params: IDataObject): MetadataInput {
	const system: IDataObject = {};
	for (const k of SYSTEM_METADATA_KEYS) if (k in params) system[k] = params[k];
	const rows = ((params.customFields as IDataObject | undefined)?.field ?? []) as IDataObject[];
	const custom = rows
		.map((r) => ({ key: String(r.key ?? '').trim(), value: r.value }))
		.filter((r) => r.key);
	return { system, custom, json: params.metadataJson };
}

function jsonOrUndefined(text: string): unknown {
	try {
		return JSON.parse(text) as unknown;
	} catch {
		return undefined;
	}
}

function parseJsonObject(v: unknown): IDataObject | undefined {
	if (v === undefined || v === null || v === '') return undefined;
	const parsed: unknown = typeof v === 'string' ? jsonOrUndefined(v) : v;
	if (parsed === undefined) throw new Error('Metadata (JSON) is not valid JSON');
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
		throw new Error('Metadata (JSON) must be an object, like {"location": "Berlin", "custom": {"series": "Spring"}}');
	}
	return parsed as IDataObject;
}

export async function buildMetadata(
	this: VocalStackContext,
	input: MetadataInput,
	itemIndex?: number,
): Promise<IDataObject | undefined> {
	const out: IDataObject = {};
	const custom: IDataObject = {};
	const fromJson = parseJsonObject(input.json);
	if (fromJson) {
		for (const [k, v] of Object.entries(fromJson)) {
			if (k === 'custom') {
				if (v && typeof v === 'object' && !Array.isArray(v)) Object.assign(custom, v as IDataObject);
				else if (v !== null) throw new Error('Metadata (JSON): custom must be an object');
			} else if (SYSTEM_KEY_SET.has(k)) out[k] = v as IDataObject[string];
			else custom[k] = v as IDataObject[string];
		}
	}
	for (const [k, v] of Object.entries(input.system)) {
		if (k === 'recordedAt') out[k] = recordedAtValue(v);
		else if (k === 'episode') out[k] = v === '' || v === null || v === undefined ? null : Number(v);
		else out[k] = typeof v === 'string' ? (v.trim() === '' ? null : v.trim()) : v;
	}
	if (input.custom.length) {
		const fields = await metadataFields.call(this, itemIndex);
		const byKey = new Map(fields.map((f) => [f.key.toLowerCase(), f]));
		for (const { key, value } of input.custom) {
			if (SYSTEM_KEY_SET.has(key)) {
				out[key] = key === 'recordedAt' ? recordedAtValue(value) : (value as IDataObject[string]);
				continue;
			}
			const field = byKey.get(key.toLowerCase());
			custom[field?.key ?? key] = customValue(value, field) as IDataObject[string];
		}
	}
	if (Object.keys(custom).length) out.custom = custom;
	return Object.keys(out).length ? out : undefined;
}

export async function metadataFields(this: VocalStackContext, itemIndex?: number): Promise<ApiMetadataField[]> {
	const r = ((await vocalStackGet.call(this, '/v1/metadata-fields', undefined, itemIndex)) ?? {}) as ApiMetadataFieldList;
	return (r.fields ?? []).slice().sort((a, b) => a.position - b.position);
}

export function simplifyMetadataField(f: ApiMetadataField): IDataObject {
	const out: IDataObject = {
		id: f.id,
		key: f.key,
		label: f.label,
		type: f.type,
		public: f.public,
		system: f.system,
		position: f.position,
	};
	if (f.options && f.options.length) out.options = f.options;
	return out;
}

export function tagNames(v: unknown): string[] {
	const list = Array.isArray(v) ? v.map((x) => String(x)) : String(v ?? '').split(',');
	const seen = new Set<string>();
	const out: string[] = [];
	for (const raw of list) {
		const name = raw.trim();
		if (!name || seen.has(name.toLowerCase())) continue;
		seen.add(name.toLowerCase());
		out.push(name);
	}
	return out;
}

async function allTags(this: VocalStackContext, itemIndex?: number): Promise<ApiTag[]> {
	const out: ApiTag[] = [];
	let cursor: string | undefined;
	do {
		const page = ((await vocalStackGet.call(this, '/v1/tags', { cursor }, itemIndex)) ?? {}) as ApiTagList;
		out.push(...(page.tags ?? []));
		cursor = page.nextCursor ?? undefined;
	} while (cursor);
	return out;
}

export async function applyTags(
	this: VocalStackContext,
	transcriptionId: string,
	add: string[],
	remove: string[],
	itemIndex?: number,
): Promise<ApiTagRef[]> {
	if (!add.length && !remove.length) return [];
	const known = new Map((await allTags.call(this, itemIndex)).map((t) => [t.name.toLowerCase(), t]));
	const added: ApiTagRef[] = [];
	for (const name of add) {
		let tag = known.get(name.toLowerCase());
		if (!tag) {
			tag = (await vocalStackRequest.call(this, 'POST', '/v1/tags', { json: { name }, itemIndex })).body as ApiTag;
			known.set(name.toLowerCase(), tag);
		}
		await vocalStackRequest.call(this, 'POST', pathOf('/v1/tags/', tag.id, '/transcriptions'), {
			json: { add: [transcriptionId] },
			itemIndex,
		});
		added.push({ id: tag.id, name: tag.name, color: tag.color });
	}
	for (const name of remove) {
		if (add.some((a) => a.toLowerCase() === name.toLowerCase())) continue;
		const tag = known.get(name.toLowerCase());
		if (!tag) continue;
		await vocalStackRequest.call(this, 'POST', pathOf('/v1/tags/', tag.id, '/transcriptions'), {
			json: { remove: [transcriptionId] },
			itemIndex,
		});
	}
	return added;
}

export function mergeTags(current: ApiTagRef[] | undefined, added: ApiTagRef[], removed: string[]): ApiTagRef[] {
	const gone = new Set(removed.map((r) => r.toLowerCase()));
	const out = (current ?? []).filter((t) => !gone.has(String(t.name ?? '').toLowerCase()));
	for (const t of added) {
		if (!out.some((x) => String(x.name ?? '').toLowerCase() === String(t.name ?? '').toLowerCase())) out.push(t);
	}
	return out;
}

export function metadataQuery(rows: IDataObject[] | undefined): IDataObject {
	const qs: IDataObject = {};
	const list = (rows ?? []).filter((r) => String(r.key ?? '').trim());
	if (list.length > MAX_METADATA_FILTERS) {
		throw new Error(`At most ${MAX_METADATA_FILTERS} metadata filters`);
	}
	for (const r of list) qs[`metadata[${String(r.key).trim()}]`] = String(r.value ?? '');
	return qs;
}

export async function getTranscription(
	this: VocalStackContext,
	id: string,
	itemIndex?: number,
): Promise<ApiTranscription> {
	return (await vocalStackGet.call(this, pathOf('/v1/transcriptions/', id), undefined, itemIndex)) as ApiTranscription;
}

export async function waitForTranscription(
	this: IExecuteFunctions,
	id: string,
	first: ApiTranscription,
	deadline: number,
	pollS: number,
	itemIndex: number,
): Promise<{ transcription: ApiTranscription; timedOut: boolean }> {
	let t = first;
	while (isRunning(t)) {
		const left = deadline - Date.now();
		if (left <= 0) return { transcription: t, timedOut: true };
		await sleep(Math.min(pollS * 1000, left));
		t = await getTranscription.call(this, id, itemIndex);
	}
	return { transcription: t, timedOut: false };
}

export function durationOf(t: ApiTranscription): number | undefined {
	const d = t.job?.source?.durationS ?? t.job?.progress?.totalS ?? t.durationS;
	return typeof d === 'number' ? d : undefined;
}

export async function waitForSummary(
	this: IExecuteFunctions,
	id: string,
	t: ApiTranscription,
	deadline: number,
	pollS: number,
	itemIndex: number,
): Promise<ApiSummary | undefined> {
	if (isRunning(t) || (t.job && t.job.state !== 'done')) return undefined;
	const length = durationOf(t);
	if (length !== undefined && length < 60) return undefined;
	for (;;) {
		const s = ((await vocalStackGet.call(
			this,
			pathOf('/v1/transcriptions/', id, '/summary'),
			undefined,
			itemIndex,
		)) ?? {}) as ApiSummary;
		if (s.state === 'ready') return s;
		if (s.state !== 'pending') return undefined;
		const left = deadline - Date.now();
		if (left <= 0) return undefined;
		await sleep(Math.min(pollS * 1000, left));
	}
}

export function mmss(s: number): string {
	const t = Math.floor(Math.max(0, s));
	const two = (n: number) => String(n).padStart(2, '0');
	if (t >= 3600) return `${Math.floor(t / 3600)}:${two(Math.floor(t / 60) % 60)}:${two(t % 60)}`;
	return `${two(Math.floor(t / 60))}:${two(t % 60)}`;
}

function genericName(n: string): boolean {
	const w = n.trim().split(/\s+/);
	return w.length === 2 && w[0].toLowerCase() === 'speaker' && /^\d*$/.test(w[1]);
}

interface RawLine {
	start: number;
	end: number;
	speaker: number;
	text: string;
	language?: string | null;
	words?: ApiWord[];
}

export interface Line extends RawLine {
	speakerName: string;
	speakerNumber?: number;
}

function firstOrder(lines: Array<{ speaker: number; start: number }>): Map<number, number> {
	const first = new Map<number, number>();
	for (const l of lines) {
		if (l.speaker < 0) continue;
		const at = first.get(l.speaker);
		if (at === undefined || l.start < at) first.set(l.speaker, l.start);
	}
	const order = [...first.entries()].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
	return new Map(order.map(([spk], i) => [spk, i + 1]));
}

function numbering(lines: Array<{ speaker: number; start: number }>, snapshot: ApiSnapshot): Map<number, number> {
	const server = new Map<number, number>();
	for (const a of snapshot.speakers ?? []) {
		if (typeof a.number === 'number') server.set(a.speaker, a.number);
	}
	const order = firstOrder(lines);
	const numbers = new Map(server);
	if (server.size === 0) for (const [k, v] of order) numbers.set(k, v);
	else {
		let top = Math.max(...server.values());
		const rest = [...order.entries()].filter(([s]) => !server.has(s)).sort((a, b) => a[1] - b[1]);
		for (const [s] of rest) numbers.set(s, ++top);
	}
	return numbers;
}

function labelled(raw: RawLine[], snapshot: ApiSnapshot, t: ApiTranscription): Line[] {
	const mode: string = snapshot.speakerLabels ?? t.settings?.speakerLabels ?? 'auto';
	const off = mode === 'off';
	const lines = raw.map((l) => ({ ...l, speaker: off ? -1 : l.speaker }));
	const heard = new Set(raw.map((l) => l.speaker).filter((s) => s >= 0)).size;
	const shown = mode === 'on' || (mode === 'auto' && heard > 1);
	const names = new Map<number, string>();
	for (const a of snapshot.speakers ?? []) {
		if (typeof a.name === 'string') names.set(a.speaker, a.name);
	}
	const numbers = numbering(lines, snapshot);
	return lines.map((l) => {
		let speakerName = '';
		if (shown) {
			if (l.speaker < 0) speakerName = 'Unknown speaker';
			else {
				const given = names.get(l.speaker)?.trim();
				speakerName = given && !genericName(given) ? given : `Speaker ${numbers.get(l.speaker) ?? 0}`;
			}
		}
		const speakerNumber = l.speaker >= 0 ? numbers.get(l.speaker) : undefined;
		return { ...l, speakerName, speakerNumber };
	});
}

function spokenSegments(snap: ApiSnapshot): RawLine[] {
	return (snap.segments ?? [])
		.filter((s) => typeof s.text === 'string' && s.text.trim())
		.map((s) => ({
			start: s.start,
			end: s.end,
			speaker: s.speaker ?? -1,
			text: s.text,
			language: s.language,
			words: s.words ?? [],
		}));
}

export function segmentLines(snap: ApiSnapshot, t: ApiTranscription): Line[] {
	return labelled(spokenSegments(snap), snap, t);
}

function family(l: string): string {
	return l.split(/[_-]/)[0].toLowerCase();
}

export function sameLanguage(a: string | null | undefined, b: string): boolean {
	return typeof a === 'string' && family(a) === family(b);
}

export async function translatedLines(
	this: VocalStackContext,
	id: string,
	snap: ApiSnapshot,
	t: ApiTranscription,
	lang: string,
	itemIndex?: number,
): Promise<Line[]> {
	const spoken = t.spokenLanguage ?? undefined;
	const sentences: ApiSentence[] = (snap.sentences ?? [])
		.filter((s) => s.status !== 'dropped' && typeof s.text === 'string' && s.text.trim())
		.sort((x, y) => x.start - y.start || x.sentenceId - y.sentenceId);
	const lines = labelled(
		sentences.map((s) => ({
			start: s.start,
			end: s.end,
			speaker: s.speaker ?? -1,
			text: s.text,
			language: s.language,
		})),
		snap,
		t,
	);
	const have = new Map<number, string>();
	const missing: number[] = [];
	for (const s of sentences) {
		const done = s.translations?.[lang];
		if (typeof done === 'string') have.set(s.sentenceId, done);
		else if (!sameLanguage(s.language, lang)) missing.push(s.sentenceId);
	}
	for (let i = 0; i < missing.length; i += TRANSLATION_BATCH) {
		const r = (await vocalStackGet.call(
			this,
			pathOf('/v1/transcriptions/', id, '/translation'),
			{ lang, sentences: missing.slice(i, i + TRANSLATION_BATCH).join(',') },
			itemIndex,
		)) as ApiTranslation;
		for (const [k, v] of Object.entries(r?.translations ?? {})) {
			if (typeof v === 'string') have.set(Number(k), v);
		}
	}
	sentences.forEach((s, i) => {
		const done = have.get(s.sentenceId);
		if (done !== undefined) {
			lines[i].text = done;
			lines[i].language = lang;
		} else if (!sameLanguage(s.language, lang)) {
			lines[i].language = s.language ?? spoken ?? null;
		}
	});
	return lines;
}

export function linesToText(lines: Line[]): string {
	return lines
		.map((l) => {
			const n = l.speakerName.trim();
			return n ? `[${mmss(l.start)}] ${n}: ${l.text.trim()}` : `[${mmss(l.start)}] ${l.text.trim()}`;
		})
		.join('\n');
}

export function linesToSegments(lines: Line[], words: boolean): IDataObject[] {
	return lines.map((l) => {
		const s: IDataObject = { start: l.start, end: l.end, text: l.text.trim() };
		if (l.speaker >= 0) {
			s.speaker = l.speaker;
			put(s, 'speakerNumber', l.speakerNumber);
		}
		const name = l.speakerName.trim() || (l.speaker >= 0 ? `Speaker ${l.speakerNumber ?? l.speaker + 1}` : '');
		if (name) s.speakerName = name;
		put(s, 'language', l.language);
		if (words) s.words = (l.words ?? []).map((w) => ({ text: w.text, start: w.start, end: w.end }));
		return s;
	});
}

export async function readTranscript(
	this: VocalStackContext,
	id: string,
	t: ApiTranscription,
	format: 'text' | 'segments',
	lang: string | undefined,
	includeWords: boolean,
	itemIndex?: number,
): Promise<IDataObject> {
	const snap = ((await vocalStackGet.call(
		this,
		pathOf('/v1/transcriptions/', id, '/transcript'),
		undefined,
		itemIndex,
	)) ?? {}) as ApiSnapshot;
	const out: IDataObject = {};
	let lines: Line[];
	if (lang) {
		const same = sameLanguage(t.spokenLanguage, lang);
		lines = same ? segmentLines(snap, t) : await translatedLines.call(this, id, snap, t, lang, itemIndex);
		out.lang = lang;
		out.translated = !same;
	} else {
		lines = segmentLines(snap, t);
	}
	out.segmentCount = lines.length;
	if (format === 'segments') out.segments = linesToSegments(lines, includeWords && !lang);
	else out.text = linesToText(lines);
	if (isRunning(t)) out.partial = true;
	return out;
}

const SUMMARY_MISSING = 'No summary can be written for this transcription (nothing was said).';
const SUMMARY_SHORT = 'Transcriptions shorter than a minute are not summarized.';
const SUMMARY_PENDING = 'The summary is being written; ask again in a few seconds.';

export async function summaryOf(
	this: VocalStackContext,
	id: string,
	t: ApiTranscription,
	lang: string | undefined,
	itemIndex?: number,
): Promise<IDataObject> {
	const s = ((await vocalStackGet.call(
		this,
		pathOf('/v1/transcriptions/', id, '/summary'),
		{ lang },
		itemIndex,
	)) ?? {}) as ApiSummary;
	if (s.state === 'ready') {
		const v: IDataObject = { state: 'ready', title: s.title ?? t.name, summary: s.summary ?? '' };
		putKeyPoints(v, s.keyPoints);
		put(v, 'lang', s.lang);
		return v;
	}
	if (t.job?.state === 'failed') {
		return { state: 'unavailable', message: 'The transcription failed, so there is nothing to summarize.' };
	}
	if (isRunning(t)) {
		return {
			state: 'pending',
			message: 'The transcription is still running; wait for it to finish, then ask again.',
		};
	}
	if (s.state === 'pending') return { state: 'pending', message: SUMMARY_PENDING };
	if (s.state === 'unavailable') return { state: 'unavailable', message: SUMMARY_MISSING };
	const length = t.durationS ?? t.job?.source?.durationS;
	if (typeof length === 'number' && length < 60) return { state: 'not_requested', message: SUMMARY_SHORT };
	return { state: 'none', message: 'No summary was asked for; turn on "Write If Missing" to write one.' };
}

export async function writeSummary(
	this: VocalStackContext,
	id: string,
	t: ApiTranscription,
	itemIndex?: number,
): Promise<IDataObject> {
	const made = ((
		await vocalStackRequest.call(this, 'POST', pathOf('/v1/transcriptions/', id, '/summarize'), { itemIndex })
	).body ?? {}) as ApiSummary;
	switch (made.state) {
		case 'ready': {
			const v: IDataObject = { state: 'ready', title: made.title ?? t.name, summary: made.summary ?? '' };
			putKeyPoints(v, made.keyPoints);
			return v;
		}
		case 'unavailable':
			return { state: 'unavailable', message: SUMMARY_MISSING };
		case 'not_requested':
			return { state: 'not_requested', message: SUMMARY_SHORT };
		default:
			return { state: 'pending', message: SUMMARY_PENDING };
	}
}

export const EXPORT_MIME: Record<string, string> = {
	srt: 'application/x-subrip',
	vtt: 'text/vtt',
	txt: 'text/plain',
	md: 'text/markdown',
	json: 'application/json',
	pdf: 'application/pdf',
	xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

export function fileNameFromDisposition(disposition: string | undefined, fallback: string): string {
	const d = disposition ?? '';
	const star = /filename\*=UTF-8''([^;]+)/i.exec(d);
	if (star) {
		try {
			return decodeURIComponent(star[1].trim());
		} catch {
			return fallback;
		}
	}
	const plain = /filename="([^"]*)"/i.exec(d) ?? /filename=([^;]+)/i.exec(d);
	return plain && plain[1].trim() ? plain[1].trim() : fallback;
}

export function multipartBody(
	options: IDataObject,
	file: Buffer,
	fileName: string,
	mimeType: string,
): { body: Buffer; contentType: string } {
	const boundary = `----VocalStackN8n${randomBytes(12).toString('hex')}`;
	const safeName = [...fileName.replace(/[\r\n]/g, ' ').replace(/"/g, '%22')].slice(0, 255).join('');
	const head =
		`--${boundary}\r\n` +
		'Content-Disposition: form-data; name="options"\r\n\r\n' +
		`${JSON.stringify(options)}\r\n` +
		`--${boundary}\r\n` +
		`Content-Disposition: form-data; name="file"; filename="${safeName}"\r\n` +
		`Content-Type: ${mimeType || 'application/octet-stream'}\r\n\r\n`;
	const tail = `\r\n--${boundary}--\r\n`;
	return {
		body: Buffer.concat([Buffer.from(head, 'utf8'), file, Buffer.from(tail, 'utf8')]),
		contentType: `multipart/form-data; boundary=${boundary}`,
	};
}

export async function languageOptions(
	this: ILoadOptionsFunctions,
	kind: 'transcription' | 'translation',
): Promise<INodePropertyOptions[]> {
	const r = ((await vocalStackGet.call(this, '/v1/languages')) ?? {}) as ApiLanguages;
	const allowed = new Set<string>((r[kind] ?? []).map((c) => String(c)));
	return (r.languages ?? [])
		.filter((l) => (allowed.size ? allowed.has(l.code) : l[kind] === true))
		.map((l) => ({
			name: !l.native || l.name === l.native ? l.name : `${l.name} (${l.native})`,
			value: l.code,
		}))
		.sort((a, b) => a.name.localeCompare(b.name));
}

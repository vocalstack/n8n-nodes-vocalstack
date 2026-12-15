import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import {
	authenticationProperty,
	credentialsFor,
	applyTags,
	buildMetadata,
	EXPORT_MIME,
	fileNameFromDisposition,
	getTranscription,
	isRunning,
	languageOptions,
	mergeTags,
	metadataFields,
	metadataQuery,
	multipartBody,
	pathOf,
	put,
	putKeyPoints,
	readHeader,
	readMetadataInput,
	readTranscript,
	sameLanguage,
	simplifyMetadataField,
	simplifyTranscription,
	summaryOf,
	tagNames,
	UPLOAD_TIMEOUT_MS,
	vocalStackGet,
	vocalStackRequest,
	waitForSummary,
	waitForTranscription,
	writeSummary,
} from './GenericFunctions';
import {
	metadataFieldFields,
	metadataFieldOperations,
	transcriptionFields,
	transcriptionOperations,
} from './TranscriptionDescription';
import type { ApiJob, ApiLinkProbe, ApiPage, ApiSearchResults, ApiTranscription } from './types';

type Json = IDataObject;

const WAIT_POLL_S = 5;
const LIST_PAGE_MAX = 200;

function requireId(ctx: IExecuteFunctions, i: number): string {
	const id = (ctx.getNodeParameter('transcriptionId', i) as string).trim();
	if (!id) throw new NodeOperationError(ctx.getNode(), 'Transcription ID is required', { itemIndex: i });
	return id;
}

async function createBody(ctx: IExecuteFunctions, options: IDataObject, i: number): Promise<Json> {
	const body = createSettings(options);
	const params = ctx.getNodeParameter('metadata', i, {}) as IDataObject;
	const metadata = await buildMetadata.call(ctx, readMetadataInput(params), i);
	if (metadata) body.metadata = metadata;
	return body;
}

function createSettings(options: IDataObject): Json {
	const settings: Json = { speakerLabels: (options.speakerLabels as string) || 'auto' };
	if (options.spokenLanguage) settings.spokenLanguage = options.spokenLanguage;
	const summary = options.summary !== false;
	settings.summary = summary;
	settings.title = summary;
	settings.summaryTranslations = summary;
	const body: Json = { settings };
	const name = typeof options.name === 'string' ? options.name.trim() : '';
	if (name) body.name = name;
	return body;
}

async function finishCreate(ctx: IExecuteFunctions, created: unknown, options: IDataObject, i: number): Promise<Json> {
	let t = created as ApiTranscription;
	const tags = tagNames(options.tags);
	if (tags.length) t.tags = mergeTags(t.tags, await applyTags.call(ctx, t.id, tags, [], i), []);
	if (!t.job && !t.live) {
		t.job = (await vocalStackGet.call(ctx, pathOf('/v1/transcriptions/', t.id, '/job'), undefined, i)) as ApiJob;
	}
	if (options.waitForCompletion === true) {
		const deadline = Date.now() + Number(options.waitTimeout ?? 900) * 1000;
		const waited = await waitForTranscription.call(ctx, t.id, t, deadline, WAIT_POLL_S, i);
		t = waited.transcription;
		const out = simplifyTranscription(t);
		if (!waited.timedOut && options.summary !== false) {
			const s = await waitForSummary.call(ctx, t.id, t, deadline, WAIT_POLL_S, i);
			if (s) {
				put(out, 'title', s.title);
				put(out, 'summary', s.summary);
				putKeyPoints(out, s.keyPoints);
			}
		}
		return { ...out, timedOut: waited.timedOut };
	}
	return simplifyTranscription(t);
}

async function create(ctx: IExecuteFunctions, i: number): Promise<Json> {
	const url = (ctx.getNodeParameter('url', i) as string).trim();
	if (!url) throw new NodeOperationError(ctx.getNode(), 'URL is required', { itemIndex: i });
	if (url.length > 2048) throw new NodeOperationError(ctx.getNode(), 'The URL is longer than 2048 characters', { itemIndex: i });
	const options = ctx.getNodeParameter('createOptions', i, {}) as IDataObject;
	const res = await vocalStackRequest.call(ctx, 'POST', '/v1/transcriptions', {
		json: { ...(await createBody(ctx, options, i)), url },
		itemIndex: i,
	});
	return finishCreate(ctx, res.body, options, i);
}

async function createFromFile(ctx: IExecuteFunctions, i: number): Promise<Json> {
	const prop = ctx.getNodeParameter('binaryPropertyName', i) as string;
	const options = ctx.getNodeParameter('createOptions', i, {}) as IDataObject;
	const binary = ctx.helpers.assertBinaryData(i, prop);
	const bytes = await ctx.helpers.getBinaryDataBuffer(i, prop);
	if (bytes.length === 0) throw new NodeOperationError(ctx.getNode(), 'The file is empty', { itemIndex: i });
	const ext = binary.fileExtension ? `.${binary.fileExtension}` : '';
	const fileName = ((options.fileName as string) || binary.fileName || `upload${ext}`).trim();
	const { body, contentType } = multipartBody(
		await createBody(ctx, options, i),
		bytes,
		fileName,
		binary.mimeType || 'application/octet-stream',
	);
	const res = await vocalStackRequest.call(ctx, 'POST', '/v1/transcriptions', {
		body,
		headers: { 'content-type': contentType },
		timeout: UPLOAD_TIMEOUT_MS,
		itemIndex: i,
	});
	return finishCreate(ctx, res.body, options, i);
}

async function get(ctx: IExecuteFunctions, i: number): Promise<Json> {
	const id = requireId(ctx, i);
	const output = ctx.getNodeParameter('output', i) as 'text' | 'segments' | 'none';
	const options = ctx.getNodeParameter('getOptions', i, {}) as IDataObject;
	const lang = ((options.lang as string) || '').trim().toLowerCase() || undefined;
	let t = await getTranscription.call(ctx, id, i);
	let timedOut: boolean | undefined;
	if (options.waitForCompletion === true) {
		const deadline = Date.now() + Number(options.waitTimeout ?? 900) * 1000;
		const waited = await waitForTranscription.call(ctx, id, t, deadline, WAIT_POLL_S, i);
		t = waited.transcription;
		timedOut = waited.timedOut;
	}
	const out = simplifyTranscription(t);
	if (timedOut !== undefined) out.timedOut = timedOut;
	if (output === 'none') return out;
	if (lang && isRunning(t) && !sameLanguage(t.spokenLanguage, lang)) {
		if (timedOut) return out;
		throw new NodeOperationError(
			ctx.getNode(),
			`The transcription is ${out.state}; it can be translated once it is done (turn on Wait for Completion)`,
			{ itemIndex: i },
		);
	}
	return {
		...out,
		...(await readTranscript.call(ctx, id, t, output, lang, options.includeWords === true, i)),
	};
}

async function getSummary(ctx: IExecuteFunctions, i: number): Promise<Json> {
	const id = requireId(ctx, i);
	const options = ctx.getNodeParameter('summaryOptions', i, {}) as IDataObject;
	const lang = ((options.lang as string) || '').trim().toLowerCase() || undefined;
	const t = await getTranscription.call(ctx, id, i);
	let s = await summaryOf.call(ctx, id, t, lang, i);
	if (options.writeIfMissing === true && s.state === 'none') s = await writeSummary.call(ctx, id, t, i);
	return { id, name: t.name, ...s };
}

async function exportFile(ctx: IExecuteFunctions, i: number, item: INodeExecutionData): Promise<INodeExecutionData> {
	const id = requireId(ctx, i);
	const format = ctx.getNodeParameter('format', i) as string;
	const prop = ctx.getNodeParameter('binaryPropertyName', i) as string;
	const options = ctx.getNodeParameter('exportOptions', i, {}) as IDataObject;
	const lang = ((options.lang as string) || '').trim().toLowerCase() || undefined;
	const qs: IDataObject = { format, lang };
	if (options.speakerLabels) qs.speakerLabels = options.speakerLabels;
	if (options.timestamps) qs.timestamps = options.timestamps;
	if (options.summary === true) qs.summary = true;
	const res = await vocalStackRequest.call(ctx, 'GET', pathOf('/v1/transcriptions/', id, '/export'), {
		qs,
		binary: true,
		headers: { accept: '*/*' },
		itemIndex: i,
	});
	const fileName = fileNameFromDisposition(readHeader(res, 'content-disposition'), `transcript.${format}`);
	const served = (readHeader(res, 'content-type') ?? '').split(';')[0].trim();
	const mimeType = served && served !== 'application/octet-stream' ? served : EXPORT_MIME[format];
	const data = await ctx.helpers.prepareBinaryData(res.body as Buffer, fileName, mimeType);
	const json: Json = { id, format, fileName, mimeType };
	if (lang) json.lang = lang;
	return {
		json,
		binary: { ...(item.binary ?? {}), [prop]: data },
		pairedItem: { item: i },
	};
}

async function getAll(ctx: IExecuteFunctions, i: number): Promise<Json[]> {
	const returnAll = ctx.getNodeParameter('returnAll', i) as boolean;
	const limit = returnAll ? Infinity : (ctx.getNodeParameter('limit', i) as number);
	const simplify = ctx.getNodeParameter('simplify', i, true) as boolean;
	const filters = ctx.getNodeParameter('filters', i, {}) as IDataObject;
	const { metadata: metadataFilter, ...rest } = filters;
	const qs: IDataObject = {
		...rest,
		...metadataQuery((metadataFilter as IDataObject | undefined)?.filter as IDataObject[] | undefined),
	};
	for (const k of ['createdAfter', 'createdBefore']) {
		if (qs[k]) qs[k] = new Date(qs[k] as string).toISOString();
	}
	const out: Json[] = [];
	let cursor: string | undefined;
	do {
		const page = (await vocalStackGet.call(
			ctx,
			'/v1/transcriptions',
			{ ...qs, cursor, limit: Math.min(LIST_PAGE_MAX, limit - out.length) },
			i,
		)) as ApiPage;
		for (const t of page.transcriptions ?? []) {
			out.push(simplify ? simplifyTranscription(t) : (t as unknown as Json));
			if (out.length >= limit) break;
		}
		cursor = page.nextCursor ?? undefined;
	} while (cursor && out.length < limit);
	return out;
}

function recordingOf(m: { url: string; kind: string; title?: string | null }): Json {
	const out: Json = { url: m.url, kind: m.kind };
	put(out, 'title', m.title);
	return out;
}

async function findRecordings(ctx: IExecuteFunctions, i: number): Promise<Json[]> {
	const url = (ctx.getNodeParameter('url', i) as string).trim();
	if (!url) throw new NodeOperationError(ctx.getNode(), 'URL is required', { itemIndex: i });
	if (url.length > 2048) throw new NodeOperationError(ctx.getNode(), 'The URL is longer than 2048 characters', { itemIndex: i });
	const returnAll = ctx.getNodeParameter('returnAll', i) as boolean;
	const limit = returnAll ? Infinity : (ctx.getNodeParameter('limit', i) as number);
	const out: Json[] = [];
	const seen = new Set<string>();
	let cursor: string | undefined;
	do {
		const p = (await vocalStackGet.call(ctx, '/v1/transcriptions/probe', { url, cursor }, i)) as ApiLinkProbe;
		const media = p.media ?? [];
		if (!cursor && !media.length) {
			if (!p.ok) {
				throw new NodeOperationError(ctx.getNode(), p.problem || 'No recordings were found at the link', {
					itemIndex: i,
					description: p.reason ? `Reason: ${p.reason}` : undefined,
				});
			}
			const one = recordingOf({ url, kind: p.kind, title: p.title });
			put(one, 'durationS', p.durationS);
			put(one, 'site', p.site);
			put(one, 'siteName', p.siteName);
			put(one, 'thumbnailUrl', p.thumbnailUrl);
			return [one];
		}
		for (const m of media) {
			out.push(recordingOf(m));
			if (out.length >= limit) break;
		}
		if (cursor) seen.add(cursor);
		cursor = p.nextCursor ?? undefined;
	} while (cursor && !seen.has(cursor) && out.length < limit);
	return out;
}

async function search(ctx: IExecuteFunctions, i: number): Promise<Json[]> {
	const q = (ctx.getNodeParameter('query', i) as string).trim();
	const n = [...q].length;
	if (n < 2 || n > 200) {
		throw new NodeOperationError(ctx.getNode(), 'The query must be 2 to 200 characters', { itemIndex: i });
	}
	const limit = ctx.getNodeParameter('limit', i, 50) as number;
	const options = ctx.getNodeParameter('searchOptions', i, {}) as IDataObject;
	const r = (await vocalStackGet.call(
		ctx,
		'/v1/search',
		{
			q,
			limit,
			lang: ((options.lang as string) || '').trim().toLowerCase() || undefined,
			transcription: ((options.transcriptionId as string) || '').trim() || undefined,
		},
		i,
	)) as ApiSearchResults;
	return (r.hits ?? []).map((h) => {
		const v: Json = {
			transcriptionId: h.transcriptionId,
			transcriptionName: h.linkName,
			sentenceId: h.sentenceId,
			mediaStart: h.mediaStart,
			speaker: h.speaker,
			text: h.text,
			score: h.score,
			live: h.live,
		};
		if (h.rendered != null) v.rendered = h.rendered;
		if (h.recordedAt != null) v.recordedAt = h.recordedAt;
		if (h.shareCode != null) v.shareCode = h.shareCode;
		return v;
	});
}

async function update(ctx: IExecuteFunctions, i: number): Promise<Json> {
	const id = requireId(ctx, i);
	const updateFields = ctx.getNodeParameter('updateFields', i, {}) as IDataObject;
	const name = ((updateFields.name as string) || '').trim();
	if ([...name].length > 200) {
		throw new NodeOperationError(ctx.getNode(), 'The name must be 1 to 200 characters', { itemIndex: i });
	}
	const metadata = await buildMetadata.call(
		ctx,
		readMetadataInput(ctx.getNodeParameter('metadata', i, {}) as IDataObject),
		i,
	);
	const tagOptions = ctx.getNodeParameter('tagOptions', i, {}) as IDataObject;
	const add = tagNames(tagOptions.addTags);
	const removeTags = tagNames(tagOptions.removeTags);
	if (!name && !metadata && !add.length && !removeTags.length) {
		throw new NodeOperationError(ctx.getNode(), 'Nothing to update: set a name, metadata or tags', { itemIndex: i });
	}
	const patch: Json = {};
	if (name) patch.name = name;
	if (metadata) patch.metadata = metadata;
	let t: ApiTranscription;
	if (Object.keys(patch).length) {
		const res = await vocalStackRequest.call(ctx, 'PATCH', pathOf('/v1/transcriptions/', id), {
			json: patch,
			itemIndex: i,
		});
		t = res.body as ApiTranscription;
	} else {
		t = await getTranscription.call(ctx, id, i);
	}
	if (add.length || removeTags.length) {
		t.tags = mergeTags(t.tags, await applyTags.call(ctx, id, add, removeTags, i), removeTags);
	}
	return simplifyTranscription(t);
}

async function getMetadataFields(ctx: IExecuteFunctions, i: number): Promise<Json[]> {
	const options = ctx.getNodeParameter('options', i, {}) as IDataObject;
	const customOnly = options.customOnly === true;
	const fields = await metadataFields.call(ctx, i);
	return fields.filter((f) => !customOnly || !f.system).map(simplifyMetadataField);
}

async function remove(ctx: IExecuteFunctions, i: number): Promise<Json> {
	const id = requireId(ctx, i);
	const res = await vocalStackRequest.call(ctx, 'POST', pathOf('/v1/transcriptions/', id, '/archive'), {
		itemIndex: i,
	});
	const t = (res.body ?? {}) as Partial<ApiTranscription>;
	const out: Json = { id: t.id ?? id, name: t.name, deleted: true };
	if (t.archivedAt) out.deletedAt = t.archivedAt;
	if (t.purgeAfter) out.restorableUntil = t.purgeAfter;
	return out;
}

export class VocalStack implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'VocalStack',
		name: 'vocalStack',
		icon: { light: 'file:../../icons/vocalstack.svg', dark: 'file:../../icons/vocalstack.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Transcribe, translate, summarize and export speech with VocalStack',
		defaults: { name: 'VocalStack' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: credentialsFor,
		properties: [
			authenticationProperty,
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Metadata Field', value: 'metadataField' },
					{ name: 'Transcription', value: 'transcription' },
				],
				default: 'transcription',
			},
			...transcriptionOperations,
			...transcriptionFields,
			...metadataFieldOperations,
			...metadataFieldFields,
		],
	};

	methods = {
		loadOptions: {
			async getTranscriptionLanguages(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return [{ name: 'Detect Automatically', value: '' }, ...(await languageOptions.call(this, 'transcription'))];
			},
			async getTranslationLanguages(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return languageOptions.call(this, 'translation');
			},
			async getCustomMetadataKeys(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return (await metadataFields.call(this))
					.filter((f) => !f.system)
					.map((f) => ({ name: f.label, value: f.key, description: f.type }));
			},
			async getMetadataKeys(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return (await metadataFields.call(this)).map((f) => ({
					name: f.label,
					value: f.key,
					description: f.system ? `System field (${f.type})` : f.type,
				}));
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];
		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i, 'transcription') as string;
				const operation = this.getNodeParameter('operation', i) as string;
				let result: Json | Json[];
				switch (resource === 'metadataField' ? `metadataField:${operation}` : operation) {
					case 'metadataField:getAll':
						result = await getMetadataFields(this, i);
						break;
					case 'create':
						result = await create(this, i);
						break;
					case 'createFromFile':
						result = await createFromFile(this, i);
						break;
					case 'findRecordings':
						result = await findRecordings(this, i);
						break;
					case 'get':
						result = await get(this, i);
						break;
					case 'getSummary':
						result = await getSummary(this, i);
						break;
					case 'export':
						returnData.push(await exportFile(this, i, items[i]));
						continue;
					case 'getAll':
						result = await getAll(this, i);
						break;
					case 'search':
						result = await search(this, i);
						break;
					case 'update':
						result = await update(this, i);
						break;
					case 'delete':
						result = await remove(this, i);
						break;
					default:
						throw new NodeOperationError(this.getNode(), `The operation "${operation}" is not supported`, {
							itemIndex: i,
						});
				}
				const list = Array.isArray(result) ? result : [result];
				for (const json of list) returnData.push({ json, pairedItem: { item: i } });
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				const failure =
					error instanceof NodeApiError || error instanceof NodeOperationError
						? error
						: new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
				throw failure;
			}
		}
		return [returnData];
	}
}

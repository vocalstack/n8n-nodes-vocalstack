import type {
	IDataObject,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IPollFunctions,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';

import {
	authenticationProperty,
	credentialsFor,
	finishedAt,
	isFinished,
	readTranscript,
	simplifyTranscription,
	vocalStackGet,
} from '../VocalStack/GenericFunctions';
import type { ApiPage, ApiTranscription } from '../VocalStack/types';

type Json = ApiTranscription;

const LOOKBACK_MS = 24 * 60 * 60 * 1000;
const PAGE_SIZE = 100;
const MAX_PAGES = 20;
const MAX_SEEN = 5000;

interface PollState {
	since?: string;
	lastPoll?: string;
	seen?: string[];
}

async function scan(ctx: IPollFunctions, from: number, maxPages: number): Promise<Json[]> {
	const out: Json[] = [];
	let cursor: string | undefined;
	for (let page = 0; page < maxPages; page++) {
		const r = (await vocalStackGet.call(ctx, '/v1/transcriptions', {
			lifecycle: 'active',
			limit: PAGE_SIZE,
			cursor,
		})) as ApiPage;
		let older = false;
		for (const t of r.transcriptions ?? []) {
			if (Date.parse(t.createdAt) < from) {
				older = true;
				break;
			}
			out.push(t);
		}
		cursor = r.nextCursor ?? undefined;
		if (older || !cursor) break;
	}
	return out;
}

export class VocalStackTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'VocalStack Trigger',
		name: 'vocalStackTrigger',
		icon: { light: 'file:../../icons/vocalstack.svg', dark: 'file:../../icons/vocalstack.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{"Transcription Finished"}}',
		description: 'Starts the workflow when a VocalStack transcription finishes',
		defaults: { name: 'VocalStack Trigger' },
		polling: true,
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: credentialsFor,
		properties: [
			authenticationProperty,
			{
				displayName: 'Event',
				name: 'event',
				type: 'options',
				options: [
					{
						name: 'Transcription Finished',
						value: 'transcriptionFinished',
						description: 'A file, link or live transcription finished processing',
					},
				],
				default: 'transcriptionFinished',
				required: true,
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				options: [
					{
						displayName: 'Include Failed',
						name: 'includeFailed',
						type: 'boolean',
						default: false,
						description: 'Whether transcriptions that failed or were stopped also start the workflow',
					},
					{
						displayName: 'Include Text',
						name: 'includeText',
						type: 'boolean',
						default: false,
						description: 'Whether each item carries the transcript text (one more request per transcription)',
					},
				],
			},
		],
	};

	async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
		const options = this.getNodeParameter('options', {}) as IDataObject;
		const includeFailed = options.includeFailed === true;
		const includeText = options.includeText === true;
		const state = this.getWorkflowStaticData('node') as PollState;
		const now = Date.now();
		const manual = this.getMode() === 'manual';

		let emit: Json[];
		let commit = () => {};
		if (manual) {
			const recent = await scan(this, 0, 1);
			const first = recent.find((t) => isFinished(t, includeFailed));
			emit = first ? [first] : [];
		} else {
			if (!state.since) {
				const baseline = await scan(this, now - LOOKBACK_MS, MAX_PAGES);
				state.since = new Date(now).toISOString();
				state.lastPoll = state.since;
				state.seen = baseline.filter((t) => isFinished(t, true)).map((t) => t.id).slice(0, MAX_SEEN);
				return null;
			}
			const since = Date.parse(state.since);
			const lastPoll = Date.parse(state.lastPoll ?? state.since);
			const window = await scan(this, lastPoll - LOOKBACK_MS, MAX_PAGES);
			const seen = new Set(state.seen ?? []);
			const finished = window.filter((t) => isFinished(t, true));
			emit = finished.filter((t) => {
				if (seen.has(t.id) || !isFinished(t, includeFailed)) return false;
				const at = Date.parse(finishedAt(t) ?? '');
				return Number.isNaN(at) || at >= since;
			});
			emit.sort((a, b) => Date.parse(finishedAt(a) ?? '') - Date.parse(finishedAt(b) ?? ''));
			commit = () => {
				state.seen = finished.map((t) => t.id).slice(0, MAX_SEEN);
				state.lastPoll = new Date(now).toISOString();
			};
		}

		if (emit.length === 0) {
			commit();
			return null;
		}
		const items: INodeExecutionData[] = [];
		for (const t of emit) {
			const json: IDataObject = simplifyTranscription(t);
			if (includeText && !(t.job && t.job.state !== 'done')) {
				Object.assign(json, await readTranscript.call(this, t.id, t, 'text', undefined, false));
			}
			items.push({ json });
		}
		commit();
		return [items];
	}
}

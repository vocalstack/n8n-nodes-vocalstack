export interface ApiErrorBody {
	code?: string;
	message?: string;
	data?: { details?: { retryAfterS?: number }; retryable?: boolean };
}

export interface ApiJobSource {
	kind?: string;
	name?: string;
	url?: string | null;
	site?: string | null;
	format?: string | null;
	durationS?: number | null;
}

export interface ApiJob {
	state: string;
	progress?: { pct?: number; totalS?: number | null };
	error?: string | null;
	errorCode?: string | null;
	createdAt?: string;
	finishedAt?: string | null;
	source?: ApiJobSource | null;
}

export interface ApiTranscription {
	id: string;
	name: string;
	state: string;
	live?: boolean;
	job?: ApiJob | null;
	spokenLanguage?: string | null;
	durationS?: number | null;
	speakerCount?: number | null;
	title?: string | null;
	summary?: string | null;
	keyPoints?: string[] | null;
	lifecycle?: string;
	createdAt: string;
	finalizedAt?: string | null;
	endedAt?: string | null;
	archivedAt?: string | null;
	purgeAfter?: string | null;
	tags?: ApiTagRef[];
	metadata?: ApiMetadata | null;
	settings?: { speakerLabels?: string | null };
}

export interface ApiWord {
	text: string;
	start: number;
	end: number;
}

export interface ApiSegment {
	start: number;
	end: number;
	speaker?: number | null;
	text: string;
	language?: string | null;
	words?: ApiWord[];
}

export interface ApiSentence {
	sentenceId: number;
	start: number;
	end: number;
	speaker?: number | null;
	text: string;
	language?: string | null;
	status?: string;
	translations?: Record<string, string>;
}

export interface ApiAppearance {
	speaker: number;
	number?: number | null;
	name?: string | null;
}

export interface ApiSnapshot {
	segments?: ApiSegment[];
	sentences?: ApiSentence[];
	speakers?: ApiAppearance[];
	speakerLabels?: string | null;
}

export interface ApiSummary {
	state?: string;
	title?: string | null;
	summary?: string | null;
	keyPoints?: string[] | null;
	lang?: string | null;
}

export interface ApiPage {
	transcriptions?: ApiTranscription[];
	nextCursor?: string | null;
}

export interface ApiSearchHit {
	transcriptionId: string;
	linkName?: string;
	sentenceId?: number;
	mediaStart?: number;
	speaker?: number;
	text?: string;
	score?: number;
	live?: boolean;
	rendered?: string | null;
	recordedAt?: string | null;
	shareCode?: string | null;
}

export interface ApiSearchResults {
	hits?: ApiSearchHit[];
}

export interface ApiLanguage {
	code: string;
	name: string;
	native?: string;
	transcription?: boolean;
	translation?: boolean;
}

export interface ApiLanguages {
	languages?: ApiLanguage[];
	transcription?: string[];
	translation?: string[];
}

export interface ApiTranslation {
	translations?: Record<string, string>;
}

export type ApiMetadataValue = string | number | boolean | string[] | null;

export interface ApiMetadata {
	recordedAt?: string | null;
	location?: string | null;
	event?: string | null;
	description?: string | null;
	externalId?: string | null;
	externalUrl?: string | null;
	episode?: number | null;
	license?: string | null;
	custom?: Record<string, ApiMetadataValue>;
}

export interface ApiTagRef {
	id?: string;
	name?: string;
	color?: string;
}

export interface ApiTag {
	id: string;
	name: string;
	color?: string;
	createdAt?: string;
}

export interface ApiTagList {
	tags?: ApiTag[];
	nextCursor?: string | null;
}

export interface ApiMetadataField {
	id: string;
	key: string;
	label: string;
	type: string;
	options?: string[];
	public: boolean;
	system: boolean;
	position: number;
}

export interface ApiMetadataFieldList {
	fields?: ApiMetadataField[];
}

export interface ApiPageMedia {
	url: string;
	kind: string;
	title?: string | null;
}

export interface ApiLinkProbe {
	ok: boolean;
	kind: string;
	source?: string;
	problem?: string | null;
	reason?: string | null;
	title?: string | null;
	durationS?: number | null;
	site?: string | null;
	siteName?: string | null;
	thumbnailUrl?: string | null;
	media?: ApiPageMedia[];
	nextCursor?: string | null;
}

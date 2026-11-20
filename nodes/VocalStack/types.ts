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
	lifecycle?: string;
	createdAt: string;
	finalizedAt?: string | null;
	endedAt?: string | null;
	archivedAt?: string | null;
	purgeAfter?: string | null;
	tags?: Array<{ name?: string }>;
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

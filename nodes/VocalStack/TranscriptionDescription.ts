import type { INodeProperties } from 'n8n-workflow';

const show = (operation: string[]) => ({ show: { resource: ['transcription'], operation } });

const customFieldsOption: INodeProperties = {
	displayName: 'Custom Fields',
	name: 'customFields',
	type: 'fixedCollection',
	typeOptions: { multipleValues: true },
	placeholder: 'Add Custom Field',
	default: {},
	description:
		'Your workspace’s own fields, set under metadata.custom. A key with no field yet makes one. Values are typed by the field: a number, true or false, or comma-separated choices for a multi-choice field. An empty value clears the field.',
	options: [
		{
			displayName: 'Field',
			name: 'field',
			values: [
				{
					displayName: 'Key Name or ID',
					name: 'key',
					type: 'options',
					typeOptions: { loadOptionsMethod: 'getCustomMetadataKeys' },
					default: '',
					description:
						'The field’s key; a new key makes a field. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
				},
				{
					displayName: 'Value',
					name: 'value',
					type: 'string',
					default: '',
				},
			],
		},
	],
};

const metadataOptions: INodeProperties[] = [
	customFieldsOption,
	{
		displayName: 'Description',
		name: 'description',
		type: 'string',
		typeOptions: { rows: 3 },
		default: '',
		description: 'What the recording is about',
	},
	{
		displayName: 'Episode',
		name: 'episode',
		type: 'number',
		default: 0,
		description: 'Episode number',
	},
	{
		displayName: 'Event',
		name: 'event',
		type: 'string',
		default: '',
		description: 'The event it was recorded at',
	},
	{
		displayName: 'External ID',
		name: 'externalId',
		type: 'string',
		default: '',
		description: 'Your own system’s ID for it; unique in the workspace (VocalStack refuses a second transcription with the same one)',
	},
	{
		displayName: 'External URL',
		name: 'externalUrl',
		type: 'string',
		default: '',
		description: 'A link to it in your own system',
	},
	{
		displayName: 'License',
		name: 'license',
		type: 'string',
		default: '',
		description: 'The license of the recording',
	},
	{
		displayName: 'Location',
		name: 'location',
		type: 'string',
		default: '',
		description: 'Where it was recorded',
	},
	{
		displayName: 'Metadata (JSON)',
		name: 'metadataJson',
		type: 'json',
		default: '{}',
		description:
			'Metadata as one JSON object, merged under the fields above: system keys (recordedAt, location, event, description, externalId, externalUrl, episode, license) and custom keys, at the top level or under "custom". null clears a key.',
	},
	{
		displayName: 'Recorded At',
		name: 'recordedAt',
		type: 'string',
		default: '',
		placeholder: '2026-03-14 or 2026-03-14T10:30:00Z',
		description: 'When it was recorded: a date, or a date and time',
	},
];

export const transcriptionOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['transcription'] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Transcribe audio or video from a public link',
				action: 'Create a transcription',
			},
			{
				name: 'Create From File',
				value: 'createFromFile',
				description: 'Transcribe an audio or video file from binary data',
				action: 'Create a transcription from a file',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Move a transcription to the trash (purged after 30 days)',
				action: 'Delete a transcription',
			},
			{
				name: 'Export',
				value: 'export',
				description: 'Download the transcript as a file (SRT, VTT, TXT, Markdown, JSON, PDF or XLSX)',
				action: 'Export a transcription',
			},
			{
				name: 'Find Recordings',
				value: 'findRecordings',
				description: 'List the recordings at a link, newest first: a podcast’s episodes, a playlist, a channel or a web page',
				action: 'Find the recordings at a link',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get a transcription with its text or segments, optionally translated',
				action: 'Get a transcription',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'List transcriptions, newest first',
				action: 'Get many transcriptions',
			},
			{
				name: 'Get Summary',
				value: 'getSummary',
				description: 'Get the AI title, summary and key points of a transcription',
				action: 'Get the summary of a transcription',
			},
			{
				name: 'Search',
				value: 'search',
				description: 'Search the words of your transcripts',
				action: 'Search transcriptions',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Rename a transcription, change its metadata or its tags',
				action: 'Update a transcription',
			},
		],
		default: 'create',
	},
];

const createOptions: INodeProperties[] = [
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		default: '',
		description: 'Display name; the file name or the link when empty',
	},
	{
		displayName: 'Speaker Labels',
		name: 'speakerLabels',
		type: 'options',
		options: [
			{ name: 'When Needed', value: 'auto', description: 'Label speakers once a second speaker is heard' },
			{ name: 'On', value: 'on' },
			{ name: 'Off', value: 'off' },
		],
		default: 'auto',
		description: 'Whether each line names who said it',
	},
	{
		displayName: 'Spoken Language Name or ID',
		name: 'spokenLanguage',
		type: 'options',
		typeOptions: { loadOptionsMethod: 'getTranscriptionLanguages' },
		default: '',
		description:
			'The language spoken in the recording; detected when empty. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	},
	{
		displayName: 'Tags',
		name: 'tags',
		type: 'string',
		default: '',
		placeholder: 'interviews, 2026',
		description: 'Tag names, separated by commas; a tag your account does not have yet is made',
	},
	{
		displayName: 'Summary',
		name: 'summary',
		type: 'boolean',
		default: true,
		description: 'Whether to write an AI title, summary and key points, and their translations, once the transcription is done (recordings of a minute or more); on unless turned off',
	},
	{
		displayName: 'Wait for Completion',
		name: 'waitForCompletion',
		type: 'boolean',
		default: false,
		description: 'Whether to wait until the transcription is done before the node continues; with Summary on, also until its title, summary and key points are written',
	},
	{
		displayName: 'Wait Timeout (Seconds)',
		name: 'waitTimeout',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 900,
		displayOptions: { show: { waitForCompletion: [true] } },
		description:
			'Longest time to wait; when it runs out the node returns the transcription as it stands with timedOut set to true',
	},
];

const transcriptionId = (operation: string[]): INodeProperties => ({
	displayName: 'Transcription ID',
	name: 'transcriptionId',
	type: 'string',
	required: true,
	default: '',
	displayOptions: show(operation),
	description: 'The ID of the transcription',
});

export const transcriptionFields: INodeProperties[] = [
	{
		displayName: 'URL',
		name: 'url',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'https://www.youtube.com/watch?v=...',
		displayOptions: show(['create']),
		description:
			'A public link to the audio or video: a file URL, YouTube, Vimeo, SoundCloud, a podcast episode, an HLS or DASH stream, and more',
	},
	{
		displayName: 'URL',
		name: 'url',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'https://feeds.npr.org/510325/podcast.xml',
		displayOptions: show(['findRecordings']),
		description:
			'A podcast feed or page (RSS, Apple Podcasts…), a playlist or channel, a web page with recordings on it, or the link to one recording',
	},
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		displayOptions: show(['findRecordings']),
		description: 'Whether to return all results or only up to a given limit',
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 50,
		displayOptions: { show: { resource: ['transcription'], operation: ['findRecordings'], returnAll: [false] } },
		description: 'Max number of results to return',
	},
	{
		displayName: 'Input Binary Field',
		name: 'binaryPropertyName',
		type: 'string',
		required: true,
		default: 'data',
		displayOptions: show(['createFromFile']),
		hint: 'The name of the input binary field containing the file to transcribe',
	},
	{
		displayName: 'Options',
		name: 'createOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show(['create']),
		options: createOptions,
	},
	{
		displayName: 'Options',
		name: 'createOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show(['createFromFile']),
		options: [
			{
				displayName: 'File Name',
				name: 'fileName',
				type: 'string',
				default: '',
				description: 'File name sent with the upload; the binary data’s own file name when empty',
			},
			...createOptions,
		],
	},

	{
		displayName: 'Metadata',
		name: 'metadata',
		type: 'collection',
		placeholder: 'Add Metadata Field',
		default: {},
		displayOptions: show(['create', 'createFromFile']),
		options: metadataOptions,
	},

	transcriptionId(['get', 'getSummary', 'export', 'update', 'delete']),

	{
		displayName: 'Output',
		name: 'output',
		type: 'options',
		displayOptions: show(['get']),
		options: [
			{ name: 'Text', value: 'text', description: 'One line per segment: [mm:ss] Speaker: text' },
			{ name: 'Segments', value: 'segments', description: 'An array of segments with start, end, speaker and text' },
			{ name: 'Status Only', value: 'none', description: 'The transcription’s state, without its text' },
		],
		default: 'text',
	},
	{
		displayName: 'Options',
		name: 'getOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show(['get']),
		options: [
			{
				displayName: 'Include Words',
				name: 'includeWords',
				type: 'boolean',
				default: false,
				description: 'Whether each segment carries its words with their times (Segments output, original language only)',
			},
			{
				displayName: 'Translate To Name or ID',
				name: 'lang',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getTranslationLanguages' },
				default: '',
				description:
					'Read the transcript in this language; the transcription must be done. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Wait for Completion',
				name: 'waitForCompletion',
				type: 'boolean',
				default: false,
				description: 'Whether to wait until the transcription is done before reading it',
			},
			{
				displayName: 'Wait Timeout (Seconds)',
				name: 'waitTimeout',
				type: 'number',
				typeOptions: { minValue: 1 },
				default: 900,
				description: 'Longest time to wait when Wait for Completion is on',
			},
		],
	},

	{
		displayName: 'Options',
		name: 'summaryOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show(['getSummary']),
		options: [
			{
				displayName: 'Language Name or ID',
				name: 'lang',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getTranslationLanguages' },
				default: '',
				description:
					'Read the title and summary in this language. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Write If Missing',
				name: 'writeIfMissing',
				type: 'boolean',
				default: false,
				description: 'Whether to ask VocalStack to write a summary when the transcription has none yet',
			},
		],
	},

	{
		displayName: 'Format',
		name: 'format',
		type: 'options',
		displayOptions: show(['export']),
		options: [
			{ name: 'JSON', value: 'json' },
			{ name: 'Markdown', value: 'md' },
			{ name: 'PDF', value: 'pdf' },
			{ name: 'SRT Subtitles', value: 'srt' },
			{ name: 'Text', value: 'txt' },
			{ name: 'WebVTT Subtitles', value: 'vtt' },
			{ name: 'XLSX (Excel)', value: 'xlsx' },
		],
		default: 'srt',
		description: 'The file format to export',
	},
	{
		displayName: 'Put Output File in Field',
		name: 'binaryPropertyName',
		type: 'string',
		required: true,
		default: 'data',
		displayOptions: show(['export']),
		hint: 'The name of the output binary field to put the file in',
	},
	{
		displayName: 'Options',
		name: 'exportOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show(['export']),
		options: [
			{
				displayName: 'Include Summary',
				name: 'summary',
				type: 'boolean',
				default: false,
				description: 'Whether to put the AI summary first, when there is one (PDF, text, Markdown, JSON and XLSX)',
			},
			{
				displayName: 'Language Name or ID',
				name: 'lang',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getTranslationLanguages' },
				default: '',
				description:
					'Export the transcript translated into this language. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Speaker Labels',
				name: 'speakerLabels',
				type: 'options',
				options: [
					{ name: 'As the Transcription', value: '' },
					{ name: 'When Needed', value: 'auto' },
					{ name: 'On', value: 'on' },
					{ name: 'Off', value: 'off' },
				],
				default: '',
				description: 'Override the transcription’s speaker labels for this file only',
			},
			{
				displayName: 'Timestamps',
				name: 'timestamps',
				type: 'options',
				options: [
					{ name: 'One per Paragraph', value: 'paragraph' },
					{ name: 'One per Line', value: 'line' },
					{ name: 'Off', value: 'off' },
				],
				default: 'paragraph',
				description: 'Timestamps in PDF, text and Markdown files',
			},
		],
	},

	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show(['update']),
		options: [
			{
				displayName: 'Name',
				name: 'name',
				type: 'string',
				default: '',
				description: 'The new name, 1 to 200 characters',
			},
		],
	},
	{
		displayName: 'Metadata',
		name: 'metadata',
		type: 'collection',
		placeholder: 'Add Metadata Field',
		default: {},
		displayOptions: show(['update']),
		description: 'Only the fields added here change; the others keep their values. A field left empty is cleared.',
		options: metadataOptions,
	},
	{
		displayName: 'Tags',
		name: 'tagOptions',
		type: 'collection',
		placeholder: 'Add Tag Option',
		default: {},
		displayOptions: show(['update']),
		options: [
			{
				displayName: 'Add Tags',
				name: 'addTags',
				type: 'string',
				default: '',
				placeholder: 'interviews, 2026',
				description: 'Tag names to put on it, separated by commas; a tag your account does not have yet is made',
			},
			{
				displayName: 'Remove Tags',
				name: 'removeTags',
				type: 'string',
				default: '',
				description: 'Tag names to take off it, separated by commas',
			},
		],
	},

	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		displayOptions: show(['getAll']),
		description: 'Whether to return all results or only up to a given limit',
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 50,
		displayOptions: { show: { resource: ['transcription'], operation: ['getAll'], returnAll: [false] } },
		description: 'Max number of results to return',
	},
	{
		displayName: 'Simplify',
		name: 'simplify',
		type: 'boolean',
		default: true,
		displayOptions: show(['getAll']),
		description: 'Whether to return a simplified version of the response instead of the raw data',
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: show(['getAll']),
		options: [
			{
				displayName: 'Created After',
				name: 'createdAfter',
				type: 'dateTime',
				default: '',
				description: 'Only transcriptions created at or after this time',
			},
			{
				displayName: 'Created Before',
				name: 'createdBefore',
				type: 'dateTime',
				default: '',
				description: 'Only transcriptions created before this time',
			},
			{
				displayName: 'Kind',
				name: 'kind',
				type: 'options',
				options: [
					{ name: 'File', value: 'file' },
					{ name: 'Link', value: 'link' },
					{ name: 'Live', value: 'live' },
				],
				default: 'file',
			},
			{
				displayName: 'Lifecycle',
				name: 'lifecycle',
				type: 'options',
				options: [
					{ name: 'Active', value: 'active' },
					{ name: 'In Trash', value: 'archived' },
					{ name: 'All', value: 'all' },
				],
				default: 'active',
			},
			{
				displayName: 'Metadata',
				name: 'metadata',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				placeholder: 'Add Metadata Filter',
				default: {},
				description:
					'Only transcriptions whose metadata field has this value, regardless of case (a date by its start: 2024 or 2024-03). Up to 10, all must match.',
				options: [
					{
						displayName: 'Filter',
						name: 'filter',
						values: [
							{
								displayName: 'Key Name or ID',
								name: 'key',
								type: 'options',
								typeOptions: { loadOptionsMethod: 'getMetadataKeys' },
								default: '',
								description:
									'The field’s key, a system or custom one. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
							},
							{
								displayName: 'Value',
								name: 'value',
								type: 'string',
								default: '',
							},
						],
					},
				],
			},
			{
				displayName: 'Name Contains',
				name: 'q',
				type: 'string',
				default: '',
				description: 'Only transcriptions whose name or metadata matches these words',
			},
			{
				displayName: 'Tag',
				name: 'tag',
				type: 'string',
				default: '',
				description: 'Only transcriptions with this tag, by name or ID',
			},
		],
	},

	{
		displayName: 'Query',
		name: 'query',
		type: 'string',
		required: true,
		default: '',
		displayOptions: show(['search']),
		description: 'Words to find, 2 to 200 characters',
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1, maxValue: 50 },
		default: 50,
		displayOptions: show(['search']),
		description: 'Max number of results to return',
	},
	{
		displayName: 'Options',
		name: 'searchOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show(['search']),
		options: [
			{
				displayName: 'Language Name or ID',
				name: 'lang',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getTranslationLanguages' },
				default: '',
				description:
					'Also give each hit rendered in this language. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Transcription ID',
				name: 'transcriptionId',
				type: 'string',
				default: '',
				description: 'Search only this transcription',
			},
		],
	},
];

export const metadataFieldOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['metadataField'] } },
		options: [
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'List the metadata fields of the workspace, system and custom, in order',
				action: 'Get many metadata fields',
			},
		],
		default: 'getAll',
	},
];

export const metadataFieldFields: INodeProperties[] = [
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: { show: { resource: ['metadataField'], operation: ['getAll'] } },
		options: [
			{
				displayName: 'Custom Fields Only',
				name: 'customOnly',
				type: 'boolean',
				default: false,
				description: 'Whether to leave out the eight system fields',
			},
		],
	},
];

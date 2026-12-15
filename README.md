# n8n-nodes-vocalstack

This is an n8n community node package for [VocalStack](https://vocalstack.com). It lets you transcribe, translate, summarize and export speech from links and files in your n8n workflows.

VocalStack turns live or recorded audio and video into text in 100 languages, with speaker labels, translations, AI summaries and subtitle or document exports.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/sustainable-use-license/) workflow automation platform.

- [Installation](#installation)
- [Operations](#operations)
- [Trigger](#trigger)
- [Credentials](#credentials)
- [Compatibility](#compatibility)
- [Usage](#usage)
- [Example workflows](#example-workflows)
- [Resources](#resources)
- [Version history](#version-history)

## Installation

Follow the [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) in the n8n community nodes documentation and install the package `n8n-nodes-vocalstack`.

## Operations

The **VocalStack** node has two resources, **Transcription** and **Metadata Field**. **Transcription** has these operations:

| Operation | What it does |
| --- | --- |
| **Create** | Transcribes audio or video from a public link: a file URL, YouTube, Vimeo, SoundCloud, a podcast episode, an HLS or DASH stream and more. Options: name, spoken language (detected when empty), speaker labels (When Needed, On, Off), AI summary, tags, and *Wait for Completion* with a timeout. *Metadata* sets the transcription's metadata (see below). |
| **Create From File** | Uploads a file from an input binary field (for example from *Read/Write Files from Disk*, *HTTP Request* or *Google Drive*) and transcribes it. Same options as Create, plus the file name to send. |
| **Find Recordings** | Lists the recordings at a link, newest first, one item each (`url`, `kind` `file` or `live`, `title`): a podcast's episodes from its feed or page (RSS, Apple Podcasts…), a playlist or channel, or the recordings on a web page, with *Return All* or a *Limit*. A link to one recording returns that link with its title and length. Feed an item's `url` to **Create**. |
| **Get** | Returns the transcription's state and its transcript as **Text** (`[mm:ss] Speaker: text` lines) or **Segments** (start, end, speaker, text and optionally word timings), or **Status Only**. *Translate To* reads the transcript in another language. *Wait for Completion* waits until it is done first. |
| **Get Summary** | Returns the AI title and summary, optionally in another language. *Write If Missing* asks VocalStack to write one when the transcription was made without it. |
| **Export** | Downloads the transcript as a file into a binary field: SRT, WebVTT, plain text, Markdown, JSON, PDF or XLSX. Options: language (translated export), speaker labels, timestamps, include summary. |
| **Get Many** | Lists your transcriptions, newest first, with *Return All* or a *Limit*. Filters: lifecycle (active, in trash, all), name or metadata text, kind (file, link, live), tag (name or ID), metadata (up to 10 *key = value* pairs, all must match, regardless of case; a date matches by its start, `2024-03`), created after/before. |
| **Search** | Searches the words of your transcripts and returns one item per matching sentence, with its transcription and time. Can be limited to one transcription. |
| **Update** | Renames a transcription, changes its metadata (only the fields you add change; a field left empty is cleared) and adds or removes tags by name. |
| **Delete** | Moves a transcription to the trash; it is purged after 30 days unless restored in the VocalStack app. |

**Metadata Field → Get Many** lists the workspace's metadata fields in order: the eight system fields and your own (key, label, type, choices, public). *Options → Custom Fields Only* leaves the system fields out.

### Metadata and tags

Every transcription item carries `tags` (names) and `metadata` when it has any, on Create, Get, Get Many, Update and the trigger.

- **System fields**: Recorded At (a date `2026-03-14` or a date and time), Location, Event, Description, External ID (your own system's ID; unique in the workspace, a clash is refused with HTTP 409), External URL, Episode (a number) and License.
- **Custom Fields**: your workspace's own fields, picked from the list or named by an expression; they go under `metadata.custom`. A key with no field yet makes one. Values are typed by the field: a number, `true`/`false`, or comma-separated choices for a multi-choice field.
- **Metadata (JSON)**: one JSON object for everything at once, for example `{"location": "Berlin", "custom": {"series": "Spring"}}`; `null` clears a key.
- **Tags** are names separated by commas. A tag the account does not have yet is made; removing a tag the transcription does not have is not an error.

Create and Create From File start paid work: VocalStack bills transcriptions per transcribed second on your account. See [vocalstack.com](https://vocalstack.com) for pricing.

## Trigger

The **VocalStack Trigger** node polls your account and starts the workflow once for every transcription that finished (a file or link whose job is done, or a live transcription that was finalized) since the last poll.

- On activation it records what has already finished, so old transcriptions are not sent again.
- It looks at transcriptions created in the 24 hours before the last poll; a transcription that takes longer than that to finish is not reported.
- Options: **Include Failed** (also start for failed or stopped transcriptions) and **Include Text** (add the transcript text to each item).
- VocalStack has no webhooks, so the trigger polls; set the interval in the node's *Poll Times*.

## Credentials

You need a VocalStack account ([sign up](https://app.vocalstack.com)). Each node has an **Authentication** choice:

**Connect (One Click)**, the default:

1. In n8n, create a **VocalStack OAuth2 API** credential and click **Connect my account**.
2. Sign in to VocalStack, pick the workspace and click **Authenticate**.

VocalStack makes an API key named *n8n* for that workspace and hands it to n8n. It is listed under **Developers → API keys**, where you can revoke it.

**API Key**:

1. In VocalStack, open **Developers → API keys** and create a key.
2. In n8n, create a **VocalStack API** credential and paste the key into **API Key**.
3. Leave **Base URL** as `https://api.vocalstack.com` unless VocalStack gave you another address.

n8n checks an API key credential with `GET /v1/me`. Either way, every request sends the key as `Authorization: Bearer <key>`.

## Compatibility

Built and linted with `@n8n/node-cli` 0.57 against `n8n-workflow` 2.x (`n8nNodesApiVersion` 1, strict mode).

## Usage

- **Transcribe and wait**: turn on *Wait for Completion* on Create, then use **Get** (Text) to read the transcript. For long recordings, raise *Wait Timeout* or leave waiting off and use the **VocalStack Trigger** instead.
- **Translate**: on **Get**, pick a language in *Translate To*; on **Export**, pick one in *Language* to get translated subtitles or documents. The transcription must be done first.
- **Subtitles**: **Export** with format *SRT Subtitles* or *WebVTT Subtitles* puts the file in the `data` binary field, ready for *Write Binary File*, Google Drive, S3 or email nodes.
- **Errors**: VocalStack's own error message is shown on the node (for example *insufficient credit* or *no transcription with that id*), with its error code in the details. Turn on *Continue On Fail* to get the message as an item instead.
- The node can be used as a tool by n8n AI agents.

## Example workflows

**Transcribe a podcast episode and email the summary**

1. *Manual Trigger* or *RSS Feed Trigger*.
2. *VocalStack* → Create, URL `{{ $json.enclosure.url }}`, options *Summary* on, *Wait for Completion* on.
3. *VocalStack* → Get Summary, Transcription ID `{{ $json.id }}`.
4. *Send Email* with `{{ $json.title }}` and `{{ $json.summary }}`.

**Subtitle every new video in a folder**

1. *Google Drive Trigger* (file created) → *Google Drive* download.
2. *VocalStack* → Create From File, binary field `data`.
3. Separately, *VocalStack Trigger* (Transcription Finished) → *VocalStack* → Export, format SRT, Transcription ID `{{ $json.id }}` → *Google Drive* upload.

**Search what was said**

*Schedule Trigger* → *VocalStack* → Search, Query `pricing` → *Slack* message with `{{ $json.transcriptionName }}` at `{{ $json.mediaStart }}` s: `{{ $json.text }}`.

## Resources

- [VocalStack](https://vocalstack.com)
- [VocalStack app and API keys](https://app.vocalstack.com)
- [VocalStack API (OpenAPI)](https://api.vocalstack.com/v1/openapi.json)
- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)
- Support: [support@vocalstack.com](mailto:support@vocalstack.com)

## Version history

- **0.0.5**: Transcription → Find Recordings lists a link's recordings, such as a podcast's episodes, newest first.
- **0.0.3**: Update's Name moves into Update Fields and Metadata Field Get Many's Custom Fields Only into Options (n8n's review).
- **0.0.2**: first release: Transcription Create, Create From File, Get, Get Summary, Export, Get Many, Search, Update, Delete, with metadata and tags; Metadata Field → Get Many; VocalStack Trigger (Transcription Finished); sign in with one-click Connect or an API key.
- **0.0.1**: placeholder that created the npm package; install 0.0.2 or later.

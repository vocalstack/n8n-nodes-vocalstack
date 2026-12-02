# Changelog

## 0.2.0

- Transcription Create and Create From File: *Metadata* (Recorded At, Location, Event, Description, External ID, External URL, Episode, License, Custom Fields typed by the workspace's fields, Metadata (JSON)) and a *Tags* option (names; missing tags are made).
- Transcription Update: the name is optional; *Metadata* changes only the fields given (an empty field clears it) and *Tags* adds or removes tags by name.
- Transcription Get Many: a *Metadata* filter (`metadata[key]=value`, up to 10) and the tag filter by name or ID; *Name Contains* also matches metadata text.
- Every transcription item (Create, Get, Get Many, Update, trigger) carries `metadata` when it has any, beside `tags`.
- New resource Metadata Field with Get Many; custom field keys load from the workspace.

## 0.1.0

- VocalStack node: Transcription Create (from a link), Create From File, Get (text or segments, translated on request, optional wait), Get Summary, Export (SRT, VTT, TXT, Markdown, JSON, PDF, XLSX), Get Many, Search, Update and Delete.
- VocalStack Trigger: polls for transcriptions that finished.
- VocalStack API credential (API key, base URL).

---
name: ai-radar-news-signals
description: Convert recent artificial intelligence news into structured and optionally saved AI Radar signals. Use when the user asks for latest/recent AI news, daily AI news searches, saving signals to AI Radar, or enriched radar fields such as source validation, source comparison, hypothesis, hype assessment, sourceProfile, corroboratingSources, evidence, impact, action, and status.
---

# AI Radar News Signals

## Default Workflow

1. Load source configuration with the Notion-efficient policy below. Prefer fresh Notion once per task; otherwise use `config/sources.json`.
2. After a complete successful Notion read, refresh `config/sources.json` as the local cache when filesystem access is available. Do not rewrite the cache or its timestamp after a failed or incomplete read.
3. If Notion is unavailable or `query_data_sources` is rate/usage limited, continue with the cache. If both Notion and the cache are unavailable, use the built-in source groups below and report the fallback explicitly.
4. Browse the web for recent AI news using the configured active sources first. Prioritize primary or reputable sources with clear publication dates.
5. Select 5 signals unless the user asks for a different count.
6. Prefer items with builder relevance: model releases, safety incidents, regulation, infra/compute, funding, lawsuits, developer tools, benchmarks, datasets, or product changes.
7. Deduplicate repeated coverage of the same event. Keep the strongest source as `source`; mention corroboration only if useful.
8. Separate fact from interpretation:
   - `evidence`: what the source directly supports.
   - `impact`: AI Radar's assessment of why it matters.
   - `action`: a practical next step for builders.
9. If the user asks to save the search, produce the daily JSON payload first and delegate persistence to `guardar-senales-airadar`. Search agents must not write directly to Supabase.

### Preserve the full request across handoffs

Before starting, determine whether the complete user request or earlier authorized task includes saving the results. A quoted search phrase within a larger request does not cancel the surrounding request to persist. Carry the original request, the explicit save intent, destination and any test or no-write constraints into each new CLI invocation or coordinating agent; do not delegate only the quoted search phrase and assume the other process inherited context. Child search agents remain read-only; the coordinator hands the completed payload to persistence. If the available input is only a standalone search with no request to save, search without persisting. Report the actual save result or failure; never claim persistence based only on search results.

When a separate Codex CLI session is needed for AI Radar, launch it from the project root through `npm run --silent search:news` and provide its JSON input on stdin: `request` must contain the entire original user task, `persistence` must explicitly be `supabase` or `none`, and `constraints` carries applicable restrictions. Do not invoke `codex exec` directly with only a quoted subtask. The launcher cannot recover context that its caller omitted; if the full task or persistence decision is unknown, stop and clarify rather than guess. Do not put secrets in this input.

## Standard Agent Workflow

Use this standardized multi-agent process whenever the user asks to search for new information to add to AI Radar, asks to save a daily search, or asks for a full radar update. If multi-agent tools are unavailable, do the same stages locally and state that agents could not be spawned.

If spawning fails (including `no rollout found` in an ephemeral Codex CLI session), do not claim that subagents ran. State the failure and whether the fallback was parallel tool calls or sequential work. Continue with permitted local tools, respecting the user's request and persistence intent. If a non-ephemeral session is available, it may be used for a new run with the full original request; do not assume this resolves every CLI failure.

### Source configuration

Before spawning search agents, use this Notion-efficient policy:

1. At the start of every search, query Notion once for the current `AI Radar Sources` table, even when `config/sources.json` exists. New sources may have been added outside the current task. Do not let subagents each query the full table.
2. If Notion is unavailable, including revoked OAuth credentials, use the local cache only as an explicitly stale-possible fallback. Never claim that the cache reflects current Notion state.
3. Use only rows where `Active` is true.
4. Require each active row to include `Source`, `Priority`, `Status`, `Agent Type`, and `URL`.
5. Group rows by `Agent Type` and sort each group by ascending `Priority`.
6. Only after a complete successful Notion read, write the grouped source list to `config/sources.json` in the current AI Radar repo as a cache. Create `config/` if needed. Do not overwrite unrelated config files. On a failed or partial read, preserve the existing cache and its `generatedAt` timestamp.
7. If Notion does not respond or the table cannot be read, try `config/sources.json`.
8. If cache is used, report the Notion failure (including revoked authentication when applicable), the cache path and its `generatedAt` timestamp. State that newly added or changed sources may be missing. If the timestamp is absent or invalid, report the cache age as unknown.
9. If neither Notion nor cache is available, use the fallback source groups below and report: `Notion source lookup failed and no config/sources.json cache was available; used built-in fallback source groups.`

### Updating Notion sources

When adding or changing rows in `AI Radar Sources`:

1. Read current sources at most once before the write. If `query_data_sources` is unavailable because of usage limits, use `config/sources.json` for duplicate detection and say that Notion read verification was skipped.
2. For duplicate detection, consider all rows returned by Notion. For cache generation and search dispatch, use only rows where `Active` is true.
3. Create rows with `notion_create_pages` and treat its returned page IDs/URLs as the write verification for that operation. Do not immediately run a full `query_data_sources` verification after each write.
4. After successful writes, update `config/sources.json` from the intended final state and validate the JSON locally.
5. Run one final Notion query only when the user explicitly asks for live verification, when write responses are missing/ambiguous, or before a destructive operation.
6. If final live verification hits `usage_limit_reached`, do not retry automatically. Report that Notion query verification is limited by the Notion plan/connector entitlement and point to the local cache plus write-response IDs as evidence.

Use this cache shape:

```json
{
  "schemaVersion": "1.0.0",
  "generatedAt": "YYYY-MM-DDTHH:mm:ssZ",
  "source": "notion",
  "notion": {
    "dataSourceId": "collection://...",
    "table": "AI Radar Sources",
    "queryPolicy": "fresh Notion read once per search; cache fallback on failure; verify writes from create/update responses"
  },
  "groups": {
    "fuente_oficial": [
      {
        "name": "OpenAI News",
        "url": "https://openai.com/news/",
        "priority": 1,
        "status": "Done"
      }
    ],
    "repo_tecnico": [],
    "comunidad": [],
    "medio_secundario": []
  }
}
```

If using fallback groups instead of Notion, set `"source"` to `"cache"` or `"fallback"` accordingly.

### Search agents

Spawn one independent source agent for each configured non-empty source group. Pass only that group's sources to that agent. If a group has no configured source, use its fallback scope from this table:

| Agent role | Reasoning | Scope |
|---|---:|---|
| `fuente_oficial` | `high` | Labs, official changelogs, company blogs, investor relations, government/regulator pages, official docs. |
| `repo_tecnico` | `xhigh` | GitHub releases, repos, Hugging Face model cards/blogs, papers, benchmarks, datasets, technical docs. |
| `comunidad` | `medium` | Hacker News, Reddit technical communities, developer forums, GitHub discussions/issues, community blogs. |
| `medio_secundario` | `medium` | Reuters, AP, FT, The Verge, WIRED, Axios, Bloomberg, TechCrunch, The Information, and similar reputable media. |

Ask each search agent for 5 candidates in Spanish with:

- suggested `id` in kebab-case,
- title,
- source name and URL,
- `publishedAt` in `YYYY-MM-DD`,
- verifiable evidence,
- builder impact,
- recommended action,
- suggested status,
- tags,
- confidence,
- source-type-specific metadata such as reproducibility or community traction when relevant.

### Analysis agents

After search agents return, deduplicate into a shared candidate batch and send the same batch to these skill-aligned agents:

| Agent role / skill | Reasoning | Output to integrate |
|---|---:|---|
| `comparar-fuentes` | `high` | `sourceComparison`, corroboration, agreements, discrepancies, verdict, next evidence. |
| `consultar-fuentes-primarias` | `xhigh` | `primarySourceValidation`, recommended primary source when a signal uses secondary or weak evidence. |
| `formular-hipotesis-senales` | `high` | `hypothesis` with falsifiable statement, mechanism, horizon, experiment, decision, confidence. |
| `detectar-hype` | `medium` | `hypeAssessment` with 0-10 score, dimensions, flags, recommendation, small test. |

### Integration rules

1. Prefer primary sources for `source`.
2. Use secondary or community sources as `corroboratingSources`, except when no primary source exists.
3. If a strong secondary report lacks primary confirmation, keep it only if it matters to builders and mark `primarySourceValidation.status` as `warning`.
4. Do not treat repeated coverage of a press release as independent corroboration.
5. Preserve unresolved discrepancies in `sourceComparison.verdict.unresolved`.
6. Keep hype and hypothesis fields as AI Radar interpretation, not as facts from the source.
7. Save only signals that have a practical builder action or a clear reason to monitor.

### Persistence handoff

The search workflow generates a daily JSON payload; it does not write directly to Supabase. When the user asks to guardar, persistir, subir, sincronizar, or store results, invoke `guardar-senales-airadar` with the generated payload or saved fixture path.

Report the resulting persistence mode exactly:

- `fixture-only`
- `fixture+supabase`
- `supabase-failed-fixture-saved`

Keep the Notion/cache source policy above unchanged: read Notion once per search and use `config/sources.json` as the fallback cache.

## Signal Shape

Use this minimum shape when responding or saving:

```json
{
  "id": "stable-kebab-case-id",
  "title": "Short signal title",
  "source": {
    "name": "Source name",
    "url": "https://example.com/article",
    "publishedAt": "YYYY-MM-DD"
  },
  "evidence": "Verifiable fact from the source.",
  "impact": {
    "level": "high",
    "summary": "Why this matters for builders."
  },
  "action": "Recommended next action.",
  "status": "active",
  "tags": ["topic"]
}
```

When the repo contract supports enriched signals, include these optional fields:

- `sourceProfile`
- `corroboratingSources`
- `primarySourceValidation`
- `sourceComparison`
- `hypothesis`
- `hypeAssessment`

Allowed impact levels: `low`, `medium`, `medium-high`, `high`, `critical`.

Useful statuses:

- `active`: happening now and actionable.
- `monitor`: worth tracking, but evidence or adoption is still incomplete.
- `investigating`: incident or claim remains under review.
- `open-opportunity`: creates a practical opportunity.
- `pending-litigation`: depends on unresolved legal process.

## Daily JSON Contract

When saving a daily search in an AI Radar repo, prefer:

```text
schemas/ai-radar-daily-signals.schema.json
data/fixtures/daily-signals/YYYY-MM-DD.json
docs/daily-signals-contract.md
```

Use the repository's existing paths or naming if they already exist. Do not invent commands, APIs, databases, or integrations unless files for them are present or the user asks to create them.

If the existing schema does not support enriched agent output, extend it conservatively with optional fields rather than changing the minimum required signal shape. Preserve compatibility with older daily JSON fixtures.

The daily JSON root should include:

```json
{
  "schemaVersion": "1.0.0",
  "kind": "ai-radar.daily-signals",
  "generatedAt": "YYYY-MM-DDTHH:mm:ssZ",
  "query": {
    "date": "YYYY-MM-DD",
    "prompt": "Original user request",
    "language": "es",
    "topics": ["artificial intelligence"]
  },
  "signals": []
}
```

## Validation

After writing JSON files, parse them with an available local tool. Prefer `jq empty <file>` when installed; otherwise use:

```bash
node -e "JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8'))" path/to/file.json
```

If the repo has a schema, validate the saved file against it when a local validator is available. If scripts such as `scripts/query-daily-signals.py` or `scripts/validate-primary-sources.py` exist, run them against the new day. Run the repo's existing tests when changes touched schema, contract docs, or validation scripts.

Report when validation was not possible.

# Prices

`scripts/prices.json` holds USD per million tokens for each model, with a `source` URL and `lastVerified` date per entry. Last checked 2026-12-12 against:

- Anthropic: https://platform.claude.com/docs/en/about-claude/pricing
- Google Gemini: https://aistudio.google.com/docs/pricing
- OpenAI: https://developers.openai.com/api/docs/pricing

## How a log's model id is matched

1. The id is normalised: lower-cased; `[1m]`, Bedrock `us.anthropic.` / `-v1:0`, Vertex `@20250929`, `models/` prefixes and dated snapshots are stripped.
2. Exact match, then the `aliases` map.
3. A known id followed only by effort/variant segments (`-high`, `-medium`, `-tiered`, `-thinking`, `-20251001`...) uses that id's price (`claude-opus-5-5-high` -> `claude-opus-5-5`).
4. Anything else is **unpriced**. `claude-opus-5-6` is never priced as `claude-opus-5`. Unpriced calls still count as calls and tokens; the dashboard shows a "+N unpriced" badge on the cost total and lists the model ids.

## Cost formula (per request)

`input * in + output * out + cacheRead * read + cache5m * write5m + cache1h * write1h`

Cache writes use the per-model `cacheWrite5m` / `cacheWrite1h` rates when present, otherwise 1.25x and 2x the input rate. A `longContext` block (Claude Haiku 5.5 over 100k prompt tokens, Gemini 3.1 Pro over 200k) replaces the rates for that request only; the prompt size is input + cache reads + cache writes.

Not modelled: Batch API discounts, fast mode, `inference_geo` / regional premiums, server-tool fees (web search). Figures are list-price equivalents, not invoices.

## Overriding or adding prices locally

Create `prices.local.json` in the config folder (`%APPDATA%\usage-report\`, `~/Library/Application Support/usage-report/`, or `~/.config/usage-report/`):

```json
{
  "models": { "my-new-model": { "input": 3, "output": 15, "cacheRead": 0.3, "source": "https://example.com/pricing" } },
  "aliases": { "my-proxy-name": "claude-sonnet-5-5" }
}
```

Entries are merged over the bundled table. To update the bundled table, edit `prices.json`, set `lastVerified` and each changed model's `source`, and run `node --test tests/`.

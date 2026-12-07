# Private Scriptures Knowledge Cards — A-Space Integration

**Application:** `machackabook/A-Space-Above-Clouds`  
**Private source:** `machackabook/scriptures`  
**Status:** feature branch implementation; not merged or deployed.

## Flow

```text
A-Space Knowledge Cards View
          |
          | opaque GitHub OAuth session token (memory only)
          v
GET /api/knowledge-cards
          |
          | server verifies session + allowlisted GitHub login
          v
GitHub Contents API (private Scriptures repository)
          |
          v
cards/knowledge-cards.v1.json
          |
          v
24 source-linked metadata cards
```

## Server configuration

- `SCRIPTURES_GITHUB_REF`: optional branch or tag. Use `archive/gaia-knowledge-ingest-20261207` while the Scriptures PR is open; use `main` after merge.
- `SCRIPTURES_GITHUB_ALLOWED_LOGINS`: optional comma-separated allowlist. Default is `machackabook`.
- Existing `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` are used by the existing xjterm OAuth flow. No additional credential is introduced by this feature.

The server calls GitHub using its existing in-memory OAuth session. It does not return the GitHub access token to the browser. The route returns only private card metadata and applies `Cache-Control: private, no-store`.

## Security and evidence rules

- Only the allowlisted GitHub login may retrieve the private card index.
- No source bytes are copied into this public application repository.
- No browser localStorage/sessionStorage is used for GitHub credentials.
- No public fallback, source execution, repository write, PR merge, or evidence promotion is exposed through the card UI.
- Card evidence level is preserved from Scriptures. UI interactions cannot promote it.
- `sha256_scope=raw_bytes` means the digest covers original bytes.
- `sha256_scope=extracted_text` means the digest covers Files-service extracted text, not original binary bytes.
- The route is read-only and returns an error when the configured source ref or authorization is unavailable.

## Test procedure

1. Deploy the A-Space feature branch in a non-production environment.
2. Set `SCRIPTURES_GITHUB_REF=archive/gaia-knowledge-ingest-20261207`.
3. Connect GitHub through xjterm & GitHub using the allowlisted `machackabook` identity.
4. Open **Knowledge Cards**.
5. Confirm 24 cards load, source links target the configured ref, and digest scopes distinguish raw bytes from extracted text.
6. Repeat without a session and with a non-allowlisted identity; both must be denied.
7. After the Scriptures PR merges, switch the ref to `main`.

No deployment, OAuth setup, or live endpoint test is claimed by this source change.


## User-triggered Gemini handoff

Each selected card can be sent to the existing Gemini Lab as a metadata-only prompt. The prompt contains the card title, authored summary, evidence label, source locator, digest, and tags; it explicitly states that the original source content is not attached. The user must initiate the action. Gemini output does not change the source card or promote its evidence level.

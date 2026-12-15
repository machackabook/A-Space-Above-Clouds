# A-Space ↔ GAIA Memory Fabric

Status: declarative integration binding; central Memory Fabric v2 is merged in `machackabook/NEXUS-SENTINEL-LEDGER` main. Runtime transport remains disabled pending authenticated endpoint, scoped credentials and integration tests.

## Role

A-Space is the interactive knowledge-card and presentation surface. It consumes approved, provenance-bearing knowledge cards; it does not ingest unrestricted private chat history or promote its own generated content to canonical memory.

## Flow

```text
Scriptures source snapshot
        → provenance + digest
        → review / ADAM validation
        → approved knowledge card
        → A-Space presentation
        → interaction summary (minimized)
        → local event journal / reviewed federation
```

## Boundaries

- Store source references, revision identifiers and hashes with every card.
- Mark generated summaries as derived content, never as the original source.
- Preserve rejected and superseded cards as review history; do not silently replace approved content.
- Do not expose private Scriptures content, raw chat transcripts, credentials or personal data.
- Cross-project reads remain deny-by-default until an authenticated transport is configured.

## Event classes

May emit `knowledge.card` and minimized `ui.interaction.summary`; may consume only `approved.knowledge.card` and `project.status`. Use `GAIA_MEMORY_EVENT_V1` from NEXUS-SENTINEL-LEDGER.

# TypeScript Agent Demo — Tool Calling for LLM Compliance Checking

A hands-on learning project for agentic tool calling with the Anthropic TypeScript SDK.
The domain is intentionally relevant to your PhD work — a mini compliance-checking agent
for CENELEC railway safety standards.

---

## Project Structure

```
src/
  tools.ts   — Tool schemas + handlers (the "what can the agent do?" file)
  agent.ts   — The agentic loop (the "how does an agent work?" file)
```

Start by reading `tools.ts`, then `agent.ts`. The comments explain every decision.

---

## Setup

```bash
npm install
export ANTHROPIC_API_KEY=sk-ant-...
npm run start
```

You'll see the agent's reasoning printed step by step — what tools it calls,
what results it gets, and what it concludes.

---

## The Core Pattern (read this first)

An agent is a **loop**, not a single call:

```
User task
   │
   ▼
 Model → "end_turn"  →  Done ✓
   │
   └─ "tool_use" → Execute tool → Append result → back to Model
```

The model never executes tools — it **requests** them. You execute them and feed
results back in the conversation history. The model has no memory between calls;
you own the state.

---

## What Makes a Good Tool

| Principle | Bad | Good |
|-----------|-----|------|
| **Single responsibility** | `do_compliance_check` (does everything) | `lookup_clauses`, `read_document_section`, `record_finding` |
| **Descriptions are prompts** | "Gets clauses" | "Retrieve shall-statements from the CENELEC clause database. Use this first before checking the document." |
| **Typed parameters** | `query: string // a query` | `category: string // Filter to clauses in this category, e.g. 'Hazard Identification'` |
| **Return structured data** | `"Found 3 clauses"` | `{ clauses: [...], count: 3 }` |
| **Fail gracefully** | Throw an exception | Return `{ error: "Section not found", available_sections: [...] }` |

---

## Exercises

Work through these in order. Each builds on the last.

### Exercise 1 — Add a new tool
Add a `search_document_by_keyword` tool that takes a `keyword` string and returns
all document sections containing that keyword. Follow the pattern in `tools.ts`:
write the schema in `TOOL_DEFINITIONS` and the handler in `executeToolCall`.

**What you'll learn:** How to add tools and how the model discovers them.

---

### Exercise 2 — Observe the loop
Add `console.log` to print the full message history at the start of each
iteration in `agent.ts`. Run the agent and read the growing history.

Notice:
- How the assistant's `tool_use` blocks look in history
- How `tool_result` messages are structured
- How the model's context grows with each round trip

**What you'll learn:** The exact message format that makes agents work.

---

### Exercise 3 — Handle tool errors gracefully
Modify the task in `agent.ts` to ask for a section that doesn't exist
(e.g. "Section 99 - Nonexistent"). The handler already returns an error object.
Watch how the model responds to an error result — does it recover or give up?

Try updating the tool's description to help the model recover better.

**What you'll learn:** Why tool descriptions are prompt engineering.

---

### Exercise 4 — Multi-tool parallelism
The model sometimes returns multiple `tool_use` blocks in one response. Your loop
already handles this correctly (it iterates `response.content`). Modify the task to
ask the agent to check ALL clauses at once and see if it batches calls.

**What you'll learn:** How to handle parallel tool calls (they arrive in one response).

---

### Exercise 5 — Implement token-efficient streaming (stretch)
The Anthropic SDK supports streaming responses with `client.messages.stream(...)`.
Refactor `runAgent` to stream the model's text output in real time while still
detecting and handling tool calls.

Hint: look at the `stream.on("text", ...)` and `stream.finalMessage()` patterns.

**What you'll learn:** How to make agents feel responsive in production.

---

### Exercise 6 — Bring in your real clause data (PhD-relevant)
Replace `MOCK_CLAUSE_DATABASE` in `tools.ts` with a loader that reads your actual
"shall" dataset from a JSON file. Keep the tool schema identical — the agent code
doesn't change at all.

This is exactly how your production system would work: swap mock data for real data
without touching the agent loop.

---

## Key Concepts Glossary

| Term | Meaning |
|------|---------|
| **Tool schema** | JSON Schema definition the model reads to know a tool exists and how to call it |
| **Tool handler** | Your TypeScript function that actually executes the tool |
| **tool_use block** | Content block in the model response requesting a tool call |
| **tool_result block** | Content block you send back with the tool's output |
| **stop_reason** | Why the model stopped: `end_turn` (done) or `tool_use` (wants tools) |
| **Message history** | The full conversation you must send every API call — the model has no memory |
| **Agentic loop** | The while-loop that keeps calling the model until `end_turn` |
| **Max iterations** | A safety limit you set — prevents runaway loops from bugs |

---

## Connecting to Your PhD Work

The architecture here maps directly onto your research contributions:

- `lookup_clauses` → **your clause-exhaustive "shall" dataset** (Contribution 1)
  The real version loads from your proprietary parsed CENELEC dataset. The tool
  interface is identical regardless.

- `read_document_section` → **your agentic document navigation** (Contribution 2)
  In production, this tool would be backed by an agent that navigates the document's
  structure — sections, cross-references, tables — rather than flat embedding search.
  The tool call signature stays the same; the implementation under the hood changes.

- `record_finding` → clause-traceable evidence (Paper 4)
  Every verdict is tied to `clause_ref + evidence`. This is the traceability model
  your deployment framework paper will need to formalise.

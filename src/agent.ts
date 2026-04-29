/**
 * agent.ts — The agentic loop
 *
 * This is the core pattern you'll use in almost every agent you build.
 * The loop is simple:
 *
 *   1. Send messages + tools to the model
 *   2. If the model responds with stop_reason "end_turn" → we're done
 *   3. If stop_reason is "tool_use" → execute the requested tools,
 *      append results to message history, go back to step 1
 *
 * The key insight: the model doesn't "run" tools — it *requests* them.
 * You run them and feed results back. You are always in control.
 *
 *  User message
 *       │
 *       ▼
 *  ┌─────────────┐    stop_reason       ┌─────────────┐
 *  │    Model    │──── "end_turn" ──────▶│   Done!     │
 *  └─────────────┘                       └─────────────┘
 *       │
 *       │ stop_reason "tool_use"
 *       ▼
 *  ┌─────────────┐
 *  │  Execute    │  ← your TypeScript runs here
 *  │   Tools     │
 *  └─────────────┘
 *       │
 *       │  Append assistant message + tool_result to history
 *       └──────────────────────────────┐
 *                                      ▼
 *                              back to Model ↑
 */

import Anthropic from "@anthropic-ai/sdk";
import { TOOL_DEFINITIONS, executeToolCall } from "./tools.js";

// ─── Setup ────────────────────────────────────────────────────────────────────

const client = new Anthropic();
// API key is read from ANTHROPIC_API_KEY environment variable automatically

const MODEL = "claude-sonnet-4-5";

// ─── The agentic loop ─────────────────────────────────────────────────────────

/**
 * runAgent — sends a task to the model and runs the tool-use loop until
 * the model signals it is done (stop_reason === "end_turn").
 *
 * @param task  The user instruction to act on
 * @returns     The final text response from the model
 */
async function runAgent(task: string): Promise<string> {
  console.log("\n" + "═".repeat(60));
  console.log("TASK:", task);
  console.log("═".repeat(60));

  // Conversation history — this is how the model knows what's happened.
  // It has no memory between API calls; you must send the full history each time.
  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: task },
  ];

  let iterationCount = 0;
  const MAX_ITERATIONS = 20; // safety limit — prevents infinite loops in bugs

  while (iterationCount < MAX_ITERATIONS) {
    iterationCount++;
    console.log(`\n─── Iteration ${iterationCount} ───`);

    // ── Call the model ──────────────────────────────────────────────────────
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 4096,
      system: `You are a railway safety compliance analyst. Your job is to assess whether 
a safety document meets the obligations defined in CENELEC standards (EN50126, EN50716).

Work methodically:
1. Use lookup_clauses to identify which obligations to check
2. Use read_document_section to gather evidence from the document  
3. Use record_finding to record a verdict for each clause
4. When done, use get_findings_summary and present a clear report

You are an assistive tool — always be precise, cite evidence, and flag uncertainty. 
Never infer compliance without documentary evidence.`,
      tools: TOOL_DEFINITIONS,
      messages,
    });

    console.log("stop_reason:", response.stop_reason);

    // ── Log what the model produced ─────────────────────────────────────────
    for (const block of response.content) {
      if (block.type === "text" && block.text) {
        console.log("\nModel says:", block.text.slice(0, 200) + (block.text.length > 200 ? "…" : ""));
      }
      if (block.type === "tool_use") {
        console.log(`\nTool call: ${block.name}(`, JSON.stringify(block.input).slice(0, 120), ")");
      }
    }

    // ── Are we done? ────────────────────────────────────────────────────────
    if (response.stop_reason === "end_turn") {
      // Extract the final text response
      const finalText = response.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("\n");
      return finalText;
    }

    // ── Handle tool calls ───────────────────────────────────────────────────
    if (response.stop_reason === "tool_use") {
      // Step A: Append the assistant's response (including tool_use blocks)
      // to history. This is required — the model needs to see its own request
      // when you feed back the tool results.
      messages.push({
        role: "assistant",
        content: response.content,
      });

      // Step B: Execute each requested tool call
      // The model may request multiple tools in one response — handle them all.
      const toolResults: Anthropic.ToolResultBlockParam[] = [];

      for (const block of response.content) {
        if (block.type !== "tool_use") continue;

        console.log(`\n⚙️  Executing: ${block.name}`);

        // Your handler runs here — this is your code, not the model
        const result = executeToolCall(
          block.name,
          block.input as Record<string, unknown>
        );

        console.log("   Result:", result.slice(0, 150) + (result.length > 150 ? "…" : ""));

        toolResults.push({
          type: "tool_result",
          tool_use_id: block.id, // must match the block.id from the request
          content: result,
        });
      }

      // Step C: Append tool results to history as a user message.
      // This is the required message format — tool_results live inside
      // a "user" role message. It feels odd at first but is correct.
      messages.push({
        role: "user",
        content: toolResults,
      });

      // Loop back — model will now reason with the tool results
      continue;
    }

    // Unexpected stop reason (e.g. max_tokens) — bail out
    console.warn("Unexpected stop_reason:", response.stop_reason);
    break;
  }

  return "[Agent reached iteration limit without completing]";
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const finalReport = await runAgent(
    "Please assess the safety document's compliance with EN50126-1 clauses related to " +
    "Hazard Identification and Risk Estimation, and the EN50716 Software Lifecycle clause. " +
    "Read the relevant document sections and record a finding for each applicable clause. " +
    "Then produce a summary report."
  );

  console.log("\n" + "═".repeat(60));
  console.log("FINAL REPORT");
  console.log("═".repeat(60));
  console.log(finalReport);
}

main().catch(console.error);

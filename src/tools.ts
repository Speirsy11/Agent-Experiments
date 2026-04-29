/**
 * tools.ts — Tool definitions and implementations
 *
 * A "tool" has two parts that you'll always write together:
 *   1. A SCHEMA  — a JSON Schema description that the model reads to decide
 *                  whether and how to call the tool.
 *   2. A HANDLER — the actual TypeScript function that runs when the model
 *                  asks for the tool to be called.
 *
 * Good tool design principles:
 *   - One tool = one verb. Don't build a Swiss-army-knife "do_stuff" tool.
 *   - Descriptions are prompts. The model chooses tools by reading them —
 *     write them as clearly as you'd write a function docstring for a colleague.
 *   - Parameters should be typed and described. The model fills these in;
 *     vague descriptions produce bad arguments.
 *   - Return structured data. Your handler's return value is fed back to the
 *     model as a string, so returning JSON lets the model reason over structure.
 */

import Anthropic from "@anthropic-ai/sdk";

// ─── Types ────────────────────────────────────────────────────────────────────

/**
 * A single "shall" obligation parsed from a CENELEC standard.
 * In real life this comes from your proprietary dataset.
 */
export interface ShallStatement {
  clauseRef: string; // e.g. "EN50126-1 §6.2.1"
  text: string;
  category: string; // e.g. "RAMS Planning", "Hazard Identification"
}

/**
 * A compliance finding — one verdict per shall statement.
 */
export interface Finding {
  clauseRef: string;
  verdict: "COMPLIANT" | "NON_COMPLIANT" | "PARTIAL" | "NOT_ADDRESSED";
  evidence: string; // excerpt from the document that supports the verdict
  rationale: string; // why this verdict was reached
}

// ─── Mock data (stands in for your real clause dataset + document) ────────────

const MOCK_CLAUSE_DATABASE: ShallStatement[] = [
  {
    clauseRef: "EN50126-1 §5.3.2",
    text: "The operator shall define the application conditions and system boundaries.",
    category: "System Definition",
  },
  {
    clauseRef: "EN50126-1 §6.2.1",
    text: "The operator shall identify all hazards at the system level.",
    category: "Hazard Identification",
  },
  {
    clauseRef: "EN50126-1 §6.2.2",
    text: "The operator shall estimate the frequency and severity of each identified hazard.",
    category: "Risk Estimation",
  },
  {
    clauseRef: "EN50126-1 §7.1.1",
    text: "The operator shall establish and document a RAMS plan.",
    category: "RAMS Planning",
  },
  {
    clauseRef: "EN50716 §8.3.1",
    text: "The software shall be developed using a software development lifecycle (SDLC) appropriate to the required SIL.",
    category: "Software Lifecycle",
  },
];

// A mock safety document — in reality this is loaded from the user's actual docs
const MOCK_DOCUMENT_SECTIONS: Record<string, string> = {
  "Section 1 - Scope":
    "This safety plan applies to the ETCS Level 2 On-Board Unit installed on Class 802 rolling stock. " +
    "The system boundary is defined as the interface between the Vehicle Control Unit and the balise transmission module. " +
    "Environmental conditions: operating temperature -25°C to +70°C; vibration per EN61373.",

  "Section 3 - Hazard Log":
    "The following hazards have been identified through HAZOP analysis: " +
    "H-001: Unintended acceleration due to erroneous speed command (Severity: Catastrophic, Frequency: Incredible); " +
    "H-002: Failure to apply emergency brakes on overspeed (Severity: Critical, Frequency: Remote); " +
    "H-003: Loss of communication with RBC (Severity: Marginal, Frequency: Occasional). " +
    "Frequency classifications follow EN50126-1 Table A.1.",

  "Section 5 - RAMS Plan":
    "A RAMS Management Plan has been established in accordance with EN50126-1. " +
    "The plan defines: RAMS objectives; roles and responsibilities; verification and validation strategy; " +
    "reporting milestones at each lifecycle phase. Document reference: RAMS-PLAN-001 Rev C.",

  "Section 6 - Software":
    "Software development follows an internal SDLC procedure (SW-PROC-002). " +
    "SIL 2 is required for the speed monitoring function. " +
    "No explicit mapping to EN50716 lifecycle requirements has been documented in this revision.",
};

// Findings are accumulated across tool calls during a session
const sessionFindings: Finding[] = [];

// ─── Tool schemas (what the model sees) ───────────────────────────────────────

/**
 * The `tools` array is passed directly to the Anthropic API.
 * Each entry is a ToolDefinition: { name, description, input_schema }.
 *
 * input_schema follows JSON Schema — think of it as TypeScript types
 * written in a format the model can read.
 */
export const TOOL_DEFINITIONS: Anthropic.Tool[] = [
  {
    name: "lookup_clauses",
    // The description is a prompt. Be specific about WHEN to use this tool
    // and what it returns. "Searches for clauses" is bad. This is better:
    description:
      "Retrieve shall-statement obligations from the CENELEC clause database. " +
      "Use this first to understand what compliance requirements exist before " +
      "checking the document. Can filter by category (e.g. 'Hazard Identification', " +
      "'RAMS Planning') or return all clauses.",
    input_schema: {
      type: "object" as const,
      properties: {
        category: {
          type: "string",
          description:
            "Optional. Filter to clauses in this category. If omitted, returns all clauses.",
        },
      },
      required: [], // category is optional — nothing is required here
    },
  },

  {
    name: "read_document_section",
    description:
      "Read a specific section of the safety documentation under review. " +
      "Use this to gather evidence before recording a compliance finding. " +
      "Call lookup_clauses first so you know what to look for.",
    input_schema: {
      type: "object" as const,
      properties: {
        section_name: {
          type: "string",
          description:
            "The section to retrieve. Available sections: " +
            Object.keys(MOCK_DOCUMENT_SECTIONS).join(", "),
        },
      },
      required: ["section_name"],
    },
  },

  {
    name: "record_finding",
    description:
      "Record a compliance finding for a specific clause after you have read the " +
      "relevant document section and formed a verdict. Always cite specific text " +
      "from the document as evidence. Do not guess — only record a finding when " +
      "you have read the relevant section.",
    input_schema: {
      type: "object" as const,
      properties: {
        clause_ref: {
          type: "string",
          description: "The clause reference, e.g. 'EN50126-1 §6.2.1'",
        },
        verdict: {
          type: "string",
          enum: ["COMPLIANT", "NON_COMPLIANT", "PARTIAL", "NOT_ADDRESSED"],
          description:
            "COMPLIANT: document clearly satisfies the obligation. " +
            "NON_COMPLIANT: document contradicts or explicitly fails the obligation. " +
            "PARTIAL: some evidence present but incomplete. " +
            "NOT_ADDRESSED: no relevant content found in the document.",
        },
        evidence: {
          type: "string",
          description:
            "Direct quote or close paraphrase from the document that supports the verdict.",
        },
        rationale: {
          type: "string",
          description: "One or two sentences explaining why this verdict follows from the evidence.",
        },
      },
      required: ["clause_ref", "verdict", "evidence", "rationale"],
    },
  },

  {
    name: "get_findings_summary",
    description:
      "Return all compliance findings recorded so far in this session. " +
      "Call this at the end to produce the final compliance report.",
    input_schema: {
      type: "object" as const,
      properties: {},
      required: [],
    },
  },
];

// ─── Tool handlers (what actually runs) ───────────────────────────────────────

/**
 * Each handler takes the model's parsed arguments and returns a string.
 * The string is sent back to the model as the tool_result content.
 * Returning JSON is the convention — it keeps structure that the model can reason over.
 */
export function executeToolCall(
  toolName: string,
  toolInput: Record<string, unknown>
): string {
  switch (toolName) {
    case "lookup_clauses": {
      const category = toolInput.category as string | undefined;
      const results = category
        ? MOCK_CLAUSE_DATABASE.filter((c) => c.category === category)
        : MOCK_CLAUSE_DATABASE;

      if (results.length === 0) {
        return JSON.stringify({ error: `No clauses found for category: ${category}` });
      }

      return JSON.stringify({ clauses: results, count: results.length });
    }

    case "read_document_section": {
      const sectionName = toolInput.section_name as string;
      const content = MOCK_DOCUMENT_SECTIONS[sectionName];

      if (!content) {
        const available = Object.keys(MOCK_DOCUMENT_SECTIONS).join(", ");
        return JSON.stringify({
          error: `Section not found: "${sectionName}"`,
          available_sections: available,
        });
      }

      return JSON.stringify({ section: sectionName, content });
    }

    case "record_finding": {
      const finding: Finding = {
        clauseRef: toolInput.clause_ref as string,
        verdict: toolInput.verdict as Finding["verdict"],
        evidence: toolInput.evidence as string,
        rationale: toolInput.rationale as string,
      };

      // Check we're not double-recording a clause
      const existing = sessionFindings.findIndex((f) => f.clauseRef === finding.clauseRef);
      if (existing !== -1) {
        sessionFindings[existing] = finding; // overwrite if re-assessed
        return JSON.stringify({ status: "updated", finding });
      }

      sessionFindings.push(finding);
      return JSON.stringify({ status: "recorded", finding, total_findings: sessionFindings.length });
    }

    case "get_findings_summary": {
      const byVerdict = sessionFindings.reduce(
        (acc, f) => {
          acc[f.verdict] = (acc[f.verdict] || 0) + 1;
          return acc;
        },
        {} as Record<string, number>
      );

      return JSON.stringify({
        total: sessionFindings.length,
        summary: byVerdict,
        findings: sessionFindings,
      });
    }

    default:
      return JSON.stringify({ error: `Unknown tool: ${toolName}` });
  }
}

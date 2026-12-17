import Groq from "groq-sdk";
import { PERSONAS, systemPrompt } from "./personas.js";

let client;
function groq() {
  if (!process.env.GROQ_API_KEY) throw new Error("GROQ_API_KEY is missing from .env");
  client ??= new Groq({ apiKey: process.env.GROQ_API_KEY });
  return client;
}

export function messages(personaOrId, facts, question) {
  const persona = typeof personaOrId === "string" ? PERSONAS[personaOrId] : personaOrId;
  if (!persona) throw new Error(`unknown analyst: ${personaOrId}`);
  const ask = question?.trim() || "Brief me on this plan.";
  return [
    { role: "system", content: systemPrompt(persona) },
    { role: "user", content: `MISSION DATA\n${JSON.stringify(facts, null, 1)}\n\nQUESTION\n${ask}` },
  ];
}

// Streams the answer as plain text chunks through onText; returns the full answer.
// personaId is a PERSONAS id or a persona object (the comparison analyst).
export async function brief(personaId, facts, question, onText) {
  const stream = await groq().chat.completions.create({
    model: process.env.GROQ_MODEL || "openai/gpt-oss-120b",
    messages: messages(personaId, facts, question),
    temperature: 0.3,
    max_completion_tokens: 1500,
    reasoning_effort: "low",
    stream: true,
  });
  let answer = "";
  for await (const chunk of stream) {
    const text = chunk.choices?.[0]?.delta?.content;
    if (text) { answer += text; onText(text); }
  }
  return answer;
}

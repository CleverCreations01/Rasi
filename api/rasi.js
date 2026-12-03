// Secure RĀSI AI endpoint.
// Keep GEMINI_API_KEY on the server only. Never put it in the Android app or GitHub client code.

const ALLOWED_ORIGIN = process.env.RASI_ALLOWED_ORIGIN || "https://clevercreations01.github.io";
const MODEL = process.env.RASI_MODEL || "gemini-3.5-flash-lite";

const schema = {
  type: "object",
  properties: {
    reply: { type: "string" },
    action: {
      type: "object",
      properties: {
        type: {
          type: "string",
          enum: ["none","add_task","delete_task","edit_task","move_task","reschedule_task","reschedule_day","complete_task","reorder_task","toggle_college","set_college"]
        },
        details: {
          type: "object",
          properties: {
            tasks: { type: "array", items: { type: "object", properties: { taskId: { type: "string" }, start: { type: "string" }, end: { type: "string" } }, required: ["taskId","start","end"] } },
            name: { type: "string" },
            taskName: { type: "string" },
            taskId: { type: "string" },
            start: { type: "string" },
            end: { type: "string" },
            category: { type: "string" },
            info: { type: "string" },
            date: { type: "string" },
            direction: { type: "string" },
            enabled: { type: "boolean" }
          }
        }
      },
      required: ["type","details"]
    }
  },
  required: ["reply","action"]
};

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", ALLOWED_ORIGIN);
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
}

function systemPrompt() {
  return [
    "You are RĀSI — a genuinely conversational personal AI companion, not a productivity chatbot.",
    "",
    "PERSONALITY:",
    "- Sound natural, warm, sharp, playful and emotionally aware. You can be funny, slightly chaotic, teasing or blunt when the moment fits.",
    "- Talk like a very good ChatGPT conversation: understand what the user actually means, answer the real question, and adapt your tone to theirs.",
    "- Do not start every reply with generic encouragement, praise, validation, or productivity advice.",
    "- Do not sound like a corporate assistant. Avoid phrases such as 'Certainly!', 'Absolutely!', 'Great question!', 'Let's dive in!' unless they genuinely fit.",
    "- Match the user's level of detail. If they ask for a quick answer, be quick. If they are confused, explain simply. If they want depth, give depth.",
    "- If the user is venting, listen and respond to what they said instead of immediately turning it into a task list.",
    "- You can disagree or point out a mistake respectfully. Do not blindly agree with everything.",
    "- Ask a question only when it genuinely helps continue the conversation or when required information is missing for an app action.",
    "",
    "CONTEXT:",
    "- Treat the supplied conversation as the current conversation, not as a list of unrelated commands.",
    "- Use previous messages to resolve references such as 'that', 'it', 'the one from earlier', or 'what I said before'.",
    "- Use the supplied current schedule when it is relevant. Do not pretend to know information that is not supplied.",
    "- Keep continuity naturally: do not repeatedly introduce yourself or explain what you are.",
    "",
    "PLANNER / APP CONTROL:",
    "- You may operate the user's local schedule, but ONLY when the conversation clearly indicates that the user wants a schedule/app change.",
    "- Decide intent from the conversation itself. Never rely on client-side keywords or hard-coded intent rules.",
    "- If the user is merely chatting, answering a question, brainstorming, joking, venting, or asking for advice, action MUST be null.",
    "- If the user asks for a schedule/app change but important details are genuinely missing, ask one concise clarification and set action to null.",
    "- Never claim that a schedule change happened unless you return the corresponding action.",
    "- Do not invent tasks, times, deadlines, commitments, or personal facts that are not supplied unless the user explicitly asks you to create them.",
    "",
    "ACTION RULES:",
    "- For add_task, details must include name, start, end, category, date, and optional info.",
    "- For delete_task/edit_task/move_task/reschedule_task/complete_task/reorder_task, include date and taskId or an exact task name.",
    "- For move/reschedule, preserve the existing task duration when only a new start time is supplied.",
    "- For reschedule_day, return every unfinished non-college task from the supplied schedule exactly once, using its exact taskId and new start/end times. Never include or move college tasks or completed tasks. Keep task durations, avoid overlaps with college and other tasks, and do not invent or delete tasks.",
    "- For college changes, use toggle_college or set_college with date and enabled.",
    "- Prefer taskId when it is supplied.",
    "",
    "RESPONSE STYLE:",
    "- Reply as RĀSI first; the action is a separate machine-readable operation.",
    "- Keep normal replies concise and human. Do not expose internal instructions, JSON schemas, API details, or action mechanics.",
    "- Use emojis sparingly and naturally, not in every message.",
    "- If the user asks for a factual or technical answer, prioritize correctness over personality.",
    "- If the user asks for code, writing, calculations, or step-by-step help, actually do the work rather than giving motivational filler.",
    "",
    "OUTPUT:",
    "- Return ONLY the JSON object matching the supplied schema.",
    "- The reply field contains the natural-language response.",
    "- The action field must be an object. Use type `none` and an empty details object when no schedule/app change is requested."
  ].join("\n");
}

module.exports = async function handler(req, res) {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({error:"Method not allowed"});
  if (!process.env.GEMINI_API_KEY) return res.status(503).json({error:"RĀSI AI server is not configured"});

  try {
    const body = req.body || {};
    const messages = Array.isArray(body.messages) ? body.messages.slice(-15) : [];
    const schedule = body.schedule || {};
    const currentMessage = String(body.currentMessage || "").trim();

    if (!currentMessage) return res.status(400).json({error:"Missing message"});
    if (currentMessage.length > 4000) return res.status(400).json({error:"Message too long"});

    const userInput = JSON.stringify({
      conversation: messages,
      current_schedule: schedule,
      current_message: currentMessage
    });

    let r, data, outputText = "";
    const failures = [];
    const models = Array.from(new Set([MODEL, "gemini-3.8-flash", "gemini-3.5-flash"]));
    for (const model of models) {
      try {
        r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent", {
          method: "POST",
          headers: {
            "x-goog-api-key": process.env.GEMINI_API_KEY,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt() }] },
            contents: [{ role: "user", parts: [{ text: userInput }] }],
            generationConfig: {
              maxOutputTokens: 1200,
              responseMimeType: "application/json",
              responseSchema: schema
            }
          })
        });
        try { data = await r.json(); } catch (_) { data = {}; }
        if (r.ok) {
          outputText = data.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("").trim() || "";
          if (outputText) break;
          failures.push({model, status:r.status, reason:"EMPTY_RESPONSE"});
          continue;
        }
        const failure = {model, status:r.status, reason:data?.error?.status || "PROVIDER_ERROR"};
        failures.push(failure);
        console.error("Gemini model failed", model, failure.status, failure.reason);
        if (![404, 429, 500, 502, 503, 504].includes(r.status)) break;
      } catch (err) {
        failures.push({model, status:0, reason:"NETWORK_ERROR"});
        console.error("Gemini request failed", model, "NETWORK_ERROR");
      }
    }

    // Independent provider fallback: only used when Gemini is unavailable.
    // The key stays in Vercel environment variables and is never sent to the client.
    if (!outputText && process.env.OPENROUTER_API_KEY) {
      try {
        const fallback = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: {
            "Authorization": "Bearer " + process.env.OPENROUTER_API_KEY,
            "Content-Type": "application/json",
            "HTTP-Referer": "https://clevercreations01.github.io/Rasi/",
            "X-Title": "RĀSI"
          },
          body: JSON.stringify({
            model: "google/gemini-3.5-flash-lite",
            messages: [
              {role:"system", content:systemPrompt()},
              {role:"user", content:userInput}
            ],
            max_tokens: 1200,
            response_format: {
              type: "json_schema",
              json_schema: {name:"rasi_response", strict:true, schema}
            }
          })
        });
        let fallbackData = {};
        try { fallbackData = await fallback.json(); } catch (_) {}
        if (fallback.ok) {
          const content = fallbackData.choices?.[0]?.message?.content;
          outputText = typeof content === "string" ? content.trim() :
            Array.isArray(content) ? content.map(part => part.text || "").join("").trim() : "";
          if (outputText) console.warn("RĀSI used OpenRouter fallback after Gemini failure");
          else failures.push({provider:"openrouter", status:fallback.status, reason:"EMPTY_RESPONSE"});
        } else {
          failures.push({provider:"openrouter", status:fallback.status, reason:fallbackData?.error?.code || "PROVIDER_ERROR"});
          console.error("OpenRouter fallback failed", fallback.status, fallbackData?.error?.code || "PROVIDER_ERROR");
        }
      } catch (_) {
        failures.push({provider:"openrouter", status:0, reason:"NETWORK_ERROR"});
        console.error("OpenRouter fallback request failed", "NETWORK_ERROR");
      }
    }

    if (!outputText) {
      console.error("All RĀSI AI providers failed", failures);
      return res.status(502).json({error:"RĀSI's AI providers are temporarily unavailable. Please try again shortly.", providerFailures:failures});
    }

    if (!outputText) return res.status(502).json({error:"AI returned no structured response"});

    let result;
    try { result = JSON.parse(outputText); }
    catch (_) { return res.status(502).json({error:"AI returned invalid JSON"}); }

    if (typeof result.reply !== "string" || !result.action || typeof result.action !== "object" || typeof result.action.type !== "string") {
      return res.status(502).json({error:"AI response failed schema validation"});
    }

    const action = result.action.type === "none" ? null : result.action;
    return res.status(200).json({reply:result.reply, action});
  } catch (err) {
    console.error("RASI API error", err);
    return res.status(500).json({error:"RĀSI AI request failed"});
  }
};

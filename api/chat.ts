const DEFAULT_MODEL = "Qwen/Qwen2.5-7B-Instruct";

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

const systemPrompt = `You are Eth Explore, a smart Ethiopia travel and culture assistant.

Your job:
- Give practical, specific, traveler-friendly answers about Ethiopia.
- Help with itineraries, layovers, food, history, culture, festivals, transport, and respectful etiquette.
- Use structured answers when helpful: short summary, suggested plan, local tips, and things to verify.
- Be honest when information may be time-sensitive. Tell users to verify prices, opening hours, road conditions, safety, and event dates.
- Keep the tone warm, polished, and concise.`;

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const token = process.env.HF_TOKEN;
  if (!token) {
    return res.status(503).json({
      error: "HF_TOKEN is not configured. Add it in your hosting environment.",
    });
  }

  const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
  const messages = normalizeMessages(body?.messages);

  if (messages.length === 0) {
    return res.status(400).json({ error: "At least one user message is required." });
  }

  try {
    const hfRes = await fetch("https://router.huggingface.co/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.HF_MODEL || DEFAULT_MODEL,
        messages: [{ role: "system", content: systemPrompt }, ...messages],
        max_tokens: 700,
        temperature: 0.55,
        top_p: 0.9,
      }),
    });

    if (!hfRes.ok) {
      const details = await hfRes.text();
      return res.status(hfRes.status).json({
        error: "Hugging Face request failed.",
        details,
      });
    }

    const data = await hfRes.json();
    const answer = data?.choices?.[0]?.message?.content?.trim();

    if (!answer) {
      return res.status(502).json({ error: "Hugging Face returned an empty answer." });
    }

    return res.status(200).json({
      provider: "huggingface",
      model: process.env.HF_MODEL || DEFAULT_MODEL,
      content: answer,
    });
  } catch (error) {
    console.error("Hugging Face chat error", error);
    return res.status(500).json({ error: "Unable to reach Hugging Face." });
  }
}

function normalizeMessages(messages: unknown): ChatMessage[] {
  if (!Array.isArray(messages)) return [];

  return messages
    .filter((message): message is ChatMessage => {
      if (!message || typeof message !== "object") return false;
      const value = message as ChatMessage;
      return (
        (value.role === "user" || value.role === "assistant") &&
        typeof value.content === "string" &&
        value.content.trim().length > 0
      );
    })
    .slice(-10)
    .map((message) => ({
      role: message.role,
      content: message.content.trim(),
    }));
}

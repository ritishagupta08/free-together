// Netlify function: POST /api/parse  (redirected to /.netlify/functions/parse by netlify.toml)
// Body: { image: "<base64 JPEG>" }  ->  { classes: [{ day, start, end }] }
// Your Anthropic API key stays on the server (env var ANTHROPIC_API_KEY), never in the browser.

const PROMPT = `Read this weekly class timetable image.
Return ONLY a JSON array, with no other text and no code fences.
Each item is one class, lab, tutorial or lecture period:
{"day":"Mon","start":"HH:MM","end":"HH:MM"}
Rules:
- Use day names Mon, Tue, Wed, Thu, Fri, Sat, Sun.
- Use 24-hour clock times.
- If the timetable uses period numbers, convert them to clock times using the time header.
- Skip empty cells, lunch and breaks.
- If a class spans several periods, give one item with the overall start and end.
- If the image is not a timetable or is unreadable, return [].`;

const reply = (statusCode, obj) => ({
  statusCode,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(obj),
});

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return reply(405, { error: "Use POST." });

  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return reply(500, { error: "Server is missing ANTHROPIC_API_KEY." });

  let image;
  try {
    image = JSON.parse(event.body || "{}").image;
  } catch (e) {
    return reply(400, { error: "Bad request." });
  }
  if (typeof image !== "string" || image.length < 100 || image.length > 4000000) {
    return reply(400, { error: "Image missing or too large." });
  }

  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.CLAUDE_MODEL || "claude-sonnet-5-5",
        max_tokens: 2000,
        messages: [
          {
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: "image/jpeg", data: image } },
              { type: "text", text: PROMPT },
            ],
          },
        ],
      }),
    });

    const j = await r.json();
    if (!r.ok) {
      return reply(502, { error: (j.error && j.error.message) || "The AI request failed." });
    }

    const text = (j.content || []).map((c) => c.text || "").join("");
    const m = text.match(/\[[\s\S]*\]/);
    const classes = m ? JSON.parse(m[0]) : [];
    if (!Array.isArray(classes)) throw new Error("bad shape");

    return reply(200, {
      classes: classes
        .filter((c) => c && c.day && c.start && c.end)
        .slice(0, 80)
        .map((c) => ({ day: String(c.day), start: String(c.start), end: String(c.end) })),
    });
  } catch (e) {
    return reply(500, { error: "Couldn’t read the timetable. Try a clearer image." });
  }
};

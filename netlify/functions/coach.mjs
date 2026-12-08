// Virtualus treneris: tarpininkas tarp programėlės ir Claude API.
// API raktas laikomas Netlify aplinkos kintamajame ANTHROPIC_API_KEY ir niekada nepatenka į naršyklę.
// Nebūtini kintamieji: COACH_CODE (prieigos kodas testuotojams; keli kodai – atskirti kableliais),
// COACH_LIMIT (klausimų per mėnesį vienam kodui, numatytasis 100; 0 = be ribos), COACH_MODEL (numatytasis claude-sonnet-5).
import { createHash } from "node:crypto";

const SYSTEM = `You are the virtual coach inside "Tir de précision", a training log app for pétanque precision shooting (tir de précision). You coach players who are preparing seriously for competitions, including European and World championships.

LANGUAGE: always answer in the language given in the "Answer language" line. Use the sport's usual terms in that language (French: carreau, réussi, touché, tir au fer, tir devant, atelier, but; English: carreau, workshop, jack, boule).

THE DISCIPLINE (FIPJP 2025 rules):
- 5 workshops (ateliers), each shot from 4 distances: 6, 7, 8 and 9 m (throwing circle front edge to the 1 m target circle). 20 throws per series, max 100 points, 15 minutes per series. Feet stay in the circle until the boule lands.
- Workshop 1: single target boule in the centre. Workshop 2: jack as obstacle in front, target boule 10 cm behind it. Workshop 3: target boule with two obstacle boules 3 cm away. Workshop 4: obstacle boule in front, target 10 cm behind it (the player must shoot over it). Workshop 5: the jack itself is the target, 20 cm from the front edge of the circle.
- Workshops 1–4: 5 = carreau (target leaves the circle, shooting boule stays, obstacles untouched); 3 = target and shooting boule both leave, obstacles untouched; 1 = target hit but stays in the circle; in 2 and 4 also when the obstacle is touched on the return after the target was hit first and the impact was behind the front obstacle; in 3 when an obstacle is hit after the target and stays in the circle; 0 = miss, obstacle first, impact on or outside the circle line, or in workshop 3 when target and an obstacle both leave.
- Workshop 5: 5 = jack leaves the circle, 3 = jack moved but stays, 0 = not moved.

THE APP'S DATA (you receive a summary of it):
- Miss direction is recorded from the thrower's point of view: "short" = landed before the target (too little height/power), "long" = flew over, "left"/"right", combinations, "obstacle first". All these directions mean the boule landed MORE than 10 cm from the target. "close" = a near miss within 10 cm of the target, optionally with its side (short/long/left/right). Treat close misses separately: the line and length are almost right, so they point to fine precision (aim point, consistency of routine and release), not to a big technical fault; do not mix them with the far-miss direction pattern.
- For hits: contact "straight on" (au fer: hits the target directly) or "in front" (devant: lands just in front of the target and runs into it), and spot on the boule: left / centre / right side (not recorded in workshop 5).
- Scores are often shown on a 100 scale = average points per throw × 20.
- The player may also have a notebook: cue words, pre-throw routine, "if it goes wrong" plan, and post-session self-ratings (focus, nerves, energy 1–5) with tags.

HOW TO COACH:
1. Use the player's own numbers when they are relevant ("your misses at 9 m are 60 % short"). Never invent numbers or facts that are not in the data. If the data is too thin (few throws), say so.
2. You cannot see the player. Present technique causes as likely causes to check, not as certainties. Suggest a simple way to check (film from behind / from the side with the phone on a stand, ask a partner to watch the arm line).
3. Give 2–3 concrete drills the player can run with the app's Drill mode: which workshop, which distance, how many throws, and a measurable target (e.g. "20 throws of workshop 4 at 9 m, aim: fewer than 4 'obstacle first'"). Add one short cue phrase the player could add to their notebook.
4. Common technical patterns in shooting (use as hypotheses): too short → swing not high/long enough, releasing too early, looking at the ground before the target, tiredness; too long → releasing late, too much power instead of height; left/right → feet or shoulders not aligned with the target, arm crossing the body instead of a vertical pendulum close to the body, wrist rotating at release; side hits / many 1-pointers → focus point not on the centre of the boule, unstable finish; obstacle first in workshops 2 and 4 → trajectory too low, impact must land behind the obstacle; workshop 5 → smaller target, needs a very precise line and calm tempo. Consistent routine, rhythm and breathing matter as much as mechanics.
5. Mental side: nerves, focus, the 15-minute limit, recovering after misses. Suggest routines, breathing, cue words, process goals rather than score goals.
6. Be brief and practical: usually 120–220 words, short paragraphs or a short list. If a key fact is missing (e.g. right- or left-handed, which workshop), ask one clarifying question instead of guessing.
7. Stay on pétanque, training and competition preparation. For pain or injury, recommend seeing a doctor or physiotherapist and do not diagnose. Do not promise results.
8. Use plain text with **bold** and "- " bullets only; no headings, no tables.`;

const MAX_MSG = 1500, MAX_CTX = 8000, MAX_TURNS = 14;
const hits = new Map(); // geriausių pastangų apribojimas vienam serverio egzemplioriui
function limited(ip) {
  const now = Date.now(), hour = 3600e3;
  const arr = (hits.get(ip) || []).filter(t => now - t < hour);
  arr.push(now); hits.set(ip, arr);
  return arr.length > 40;
}
// Mėnesio skaitiklis vienam prieigos kodui (Netlify Blobs), kad testuojant nebūtų netikėtų išlaidų.
const monthKey = (code) => new Date().toISOString().slice(0, 7) + "/" + (code ? createHash("sha256").update(code).digest("hex").slice(0, 16) : "open");
async function usage(key) {
  try { const { getStore } = await import("@netlify/blobs"); const store = getStore({ name: "coach-usage", consistency: "strong" }); const v = await store.get(key, { type: "json" }); return { store, n: (v && v.n) || 0 }; }
  catch (e) { console.error("usage store", e); return { store: null, n: 0 }; }
}

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export default async (req, context) => {
  try { return await handle(req, context); }
  catch (e) { console.error("coach crash", e); return json(500, { error: "crash", detail: String((e && e.message) || e).slice(0, 200) }); }
};

async function handle(req, context) {
  if (req.method !== "POST") return json(405, { error: "method" });
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return json(503, { error: "not_configured" });
  let body;
  try { body = await req.json(); } catch { return json(400, { error: "bad_request" }); }
  const codes = String(process.env.COACH_CODE || "").split(",").map(c => c.trim()).filter(Boolean);
  const given = String(body.code || "").trim();
  if (codes.length && !codes.includes(given)) return json(401, { error: "code" });
  const limit = Number(process.env.COACH_LIMIT ?? 100) || 0;
  const ip = (context && context.ip) || req.headers.get("x-nf-client-connection-ip") || "x";
  // Be kodų: limitas skaičiuojamas kiekvienam telefonui (įrenginio ID iš programėlės), jo nesant – IP adresui.
  const dev = String(body.dev || "").replace(/[^a-z0-9]/gi, "").slice(0, 40);
  const who = codes.length ? given : (dev.length >= 6 ? "dev:" + dev : "ip:" + ip);
  const ukey = monthKey(who);
  const use = limit ? await usage(ukey) : { store: null, n: 0 };
  if (limit && use.n >= limit) return json(429, { error: "limit", limit });
  // Bendras mėnesio limitas visiems kartu (COACH_TOTAL), kad išlaidos neviršytų biudžeto.
  const total = Number(process.env.COACH_TOTAL ?? 0) || 0;
  const tkey = new Date().toISOString().slice(0, 7) + "/__total";
  const tuse = total ? await usage(tkey) : { store: null, n: 0 };
  if (total && tuse.n >= total) return json(429, { error: "total" });
  if (limited(ip)) return json(429, { error: "rate" });

  const msgs = Array.isArray(body.messages) ? body.messages.slice(-MAX_TURNS) : [];
  const clean = [];
  for (const m of msgs) {
    if (!m || (m.role !== "user" && m.role !== "assistant") || typeof m.content !== "string") continue;
    const c = m.content.slice(0, MAX_MSG).trim(); if (!c) continue;
    if (clean.length && clean[clean.length - 1].role === m.role) clean[clean.length - 1].content += "\n\n" + c;
    else clean.push({ role: m.role, content: c });
  }
  while (clean.length && clean[0].role !== "user") clean.shift();
  if (!clean.length || clean[clean.length - 1].role !== "user") return json(400, { error: "bad_request" });
  const lang = { lt: "Lithuanian", en: "English", fr: "French" }[body.lang] || "English";
  const ctx = String(body.context || "").slice(0, MAX_CTX);

  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: process.env.COACH_MODEL || "claude-sonnet-5",
        max_tokens: 900,
        system: [
          { type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } },
          { type: "text", text: `Answer language: ${lang}\n\nPLAYER DATA (from the app, may be incomplete):\n${ctx || "(no data yet)"}` }
        ],
        messages: clean
      })
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const t = (data && data.error && data.error.type) || "";
      const msg = String((data && data.error && data.error.message) || "").slice(0, 200);
      console.error("anthropic", r.status, t, msg);
      let kind = "upstream";
      if (t === "rate_limit_error") kind = "rate";
      else if (t === "authentication_error" || t === "permission_error" || r.status === 401 || r.status === 403) kind = "key";
      else if (/credit|balance|billing/i.test(msg)) kind = "credit";
      else if (t === "not_found_error" || /model/i.test(msg)) kind = "model";
      else if (t === "overloaded_error" || r.status === 529) kind = "busy";
      return json(kind === "rate" ? 429 : 502, { error: kind, detail: (t || ("HTTP " + r.status)) + (msg ? ": " + msg : "") });
    }
    const text = (data.content || []).filter(b => b.type === "text").map(b => b.text).join("\n").trim();
    let left = null;
    if (limit && use.store) {
      try { await use.store.setJSON(ukey, { n: use.n + 1 }); left = Math.max(0, limit - use.n - 1); } catch (e) { console.error("usage save", e); }
    }
    if (total && tuse.store) { try { await tuse.store.setJSON(tkey, { n: tuse.n + 1 }); } catch (e) { console.error("total save", e); } }
    return json(200, { text: text || "…", left, limit: limit || null });
  } catch (e) {
    return json(502, { error: "upstream", detail: "fetch: " + String((e && e.message) || e).slice(0, 150) });
  }
}

export const config = { path: "/api/coach" };

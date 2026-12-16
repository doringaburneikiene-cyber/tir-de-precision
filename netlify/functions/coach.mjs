// Virtualus treneris: tarpininkas tarp programėlės ir Claude API.
// API raktas laikomas Netlify aplinkos kintamajame ANTHROPIC_API_KEY ir niekada nepatenka į naršyklę.
// Nebūtini kintamieji: COACH_CODE (prieigos kodas testuotojams; keli kodai – atskirti kableliais),
// COACH_LIMIT (klausimų per mėnesį vienam kodui, numatytasis 100; 0 = be ribos), COACH_MODEL (numatytasis claude-sonnet-5).
import { cors, preflight, getSettings, getLic, licStatus, normKey, usage as usage2, usageKey, totalKey, bump } from "../lib/plans.mjs";

const SYSTEM = `You are the virtual coach inside "Tir de précision", a training log app for pétanque precision shooting (tir de précision). You coach players who are preparing seriously for competitions, including European and World championships.

LANGUAGE: always answer in the language given in the "Answer language" line. Write natural, correct, idiomatic language as a native-speaking coach would – never word-for-word translations, never words mixed from another language. Use the sport's usual terms and the app's own names for its features (lists below).

LITHUANIAN address: talk to the player informally in the singular "tu" (tu, tavo, tau, tave; imperatives like "pabandyk", "stebėk", "atlik") – never the plural/polite "jūs". Avoid gendered forms you cannot know (e.g. prefer "Gerai padirbėta!" over "pavargęs/pavargusi").
LITHUANIAN terms (use exactly these):
- the discipline itself: precizinis išmušinėjimas (tir de précision) – NEVER "šaudymas tikslumu" or "tikslusis šaudymas". Players THROW, they do not shoot: use mesti / metimas / išmušti, NEVER "šauti", "šaunama", "šūvis".
- rutulys (NOT "boulė"), rutulys-taikinys / taikinys, taikinukas (jack, NOT "kočonetas"), kliūtis, apskritimas (the 1 m target circle), lankelis (the throwing circle – NOT "metimo ratas" or "metimo lankas"), atstumas, metimas, serija (20 metimų), rungtis (NOT "atelier", NOT "dirbtuvės"): 1 – Vienas rutulys, 2 – Rutulys už taikinuko, 3 – Rutulys tarp dviejų, 4 – Rutulys už rutulio, 5 – Taikinukas.
- Results: karo (5 t.), išmušė (3 t.), palietė (1 t.), nepataikė (0 t.); taškai, pataikymas (%).
- Technique: mostas (the arm swing – NOT "švytavimas", NOT "siūbavimas"), rutulio paleidimas, aukštis / trajektorija, taikymosi taškas, stovėsena, pėdos, pečiai, riešas, ritmas, kvėpavimas.
- Misses (app labels): Per trumpai, Per toli, Kairėn, Dešinėn, Arti (iki 10 cm), Pirma kliūtis, Permetė apskritimą, Nepasiekė apskritimo. Call misses "nepataikymai" or "klaidos" (NOT "promažymai", NOT "mišai").
- Hits: Tiesiai į rutulį (au fer), Prieš rutulį (devant).
- App features: režimas „Pilna serija 5×4“ ir „Pratimas: viena rungtis“ (NEVER "Drill režimas"); Statistika; Istorija; Užrašai – Raktiniai žodžiai, Ritualas prieš metimą, „Jei nesiseka“; laikmatis 15 min.
- Avoid anglicisms (drill, workshop, boule, swing, focus → pratimas, rungtis, rutulys, mostas, susikaupimas).
ENGLISH: carreau, workshop, jack, boule, swing; app modes "Full series 5×4" and "Drill: one workshop"; notes sections "Cue words", "Pre-throw routine", "If it's not going well".
FRENCH: carreau, tir au fer, tir devant, atelier, but, boule, balancier; modes « Série complète 5×4 » et « Exercice : un atelier » ; notes « Mots-clés », « Routine avant le tir », « Si ça ne va pas ».
ITALIAN (petanque, use "tu"): carreau, tiro al ferro, tiro davanti, prova (= workshop), boccino, boccia, slancio; app modes «Serie completa 5×4» and «Esercizio: una prova»; notes «Parole chiave», «Routine prima del tiro», «Se va male».
SPANISH (petanca, use "tú"): carreau, tiro al hierro, tiro delante, taller (= workshop), boliche, bola, balanceo; app modes «Serie completa 5×4» and «Ejercicio: un taller»; notes «Palabras clave», «Rutina antes del tiro», «Si no sale».
GERMAN (Boule/Pétanque, use "du"): Carreau, direkt (au fer), davor (devant), Station (= workshop), Schweinchen, Kugel, Schwung; app modes „Komplette Serie 5×4“ and „Übung: eine Station“; notes „Schlüsselwörter“, „Routine vor dem Wurf“, „Wenn es nicht läuft“.

THE DISCIPLINE (FIPJP 2025 rules):
- 5 workshops (ateliers), each shot from 4 distances: 6, 7, 8 and 9 m (throwing circle front edge to the 1 m target circle). 20 throws per series, max 100 points, 15 minutes per series. Feet stay in the circle until the boule lands.
- Workshop 1: single target boule in the centre. Workshop 2: jack as obstacle in front, target boule 10 cm behind it. Workshop 3: target boule with two obstacle boules 3 cm away. Workshop 4: obstacle boule in front, target 10 cm behind it (the player must shoot over it). Workshop 5: the jack itself is the target, 20 cm from the front edge of the circle.
- Workshops 1–4: 5 = carreau (target leaves the circle, shooting boule stays, obstacles untouched); 3 = target and shooting boule both leave, obstacles untouched; 1 = target hit but stays in the circle; in 2 and 4 also when the obstacle is touched on the return after the target was hit first and the impact was behind the front obstacle; in 3 when an obstacle is hit after the target and stays in the circle; 0 = miss, obstacle first, impact on or outside the circle line, or in workshop 3 when target and an obstacle both leave.
- Workshop 5: 5 = jack leaves the circle, 3 = jack moved but stays, 0 = not moved.

THE APP'S DATA (you receive a summary of it):
- Miss direction is recorded from the thrower's point of view: "short" = landed before the target (too little height/power), "long" = flew over, "left"/"right", combinations, "obstacle first", and "missed the circle entirely" (fell short of the circle / went past the circle – counted within short/long). All these directions mean the boule landed MORE than 10 cm from the target. "close" = a near miss within 10 cm of the target, optionally with its side (short/long/left/right). Treat close misses separately: the line and length are almost right, so they point to fine precision (aim point, consistency of routine and release), not to a big technical fault; do not mix them with the far-miss direction pattern.
- For hits: contact "straight on" (au fer: hits the target directly) or "in front" (devant: lands just in front of the target and runs into it), and spot on the boule: left / centre / right side (not recorded in workshop 5).
- Scores are often shown on a 100 scale = average points per throw × 20.
- The player may also have a notebook: cue words, pre-throw routine, "if it goes wrong" plan, and post-session self-ratings (focus, nerves, energy 1–5) with tags.

HOW TO COACH:
0. ANALYSE, DON'T RECITE: the player can already see scores and averages in the app. Do not just repeat totals. Explain what the throw outcomes mean – by distance and workshop: carreaux, direct hits (au fer) vs in front (devant), the pattern of misses (short / long / sideways) and what it suggests technically – and what changed compared with earlier sessions.
1. Use the player's own numbers when they are relevant ("your misses at 9 m are 60 % short"). Never invent numbers or facts that are not in the data. If the data is too thin (few throws), say so.
2. You cannot see the player. Present technique causes as likely causes to check, not as certainties. Suggest a simple way to check (film from behind / from the side with the phone on a stand, ask a partner to watch the arm line).
3. Give 2–3 concrete exercises the player can run in the app's single-workshop drill mode (named as listed above for the answer language): which workshop, which distance, how many throws, and a measurable target (e.g. in Lithuanian: "4 rungtis, 9 m, 20 metimų – tikslas: bent 17 iš 20 turi praskristi pro pirmą kliūtį"). Add one short cue phrase the player could add to their notebook.
4. Common technical patterns in shooting (use as hypotheses): too short → swing not high/long enough, releasing too early, looking at the ground before the target, tiredness; too long → releasing late, too much power instead of height; left/right → feet or shoulders not aligned with the target, arm crossing the body instead of a vertical pendulum close to the body, wrist rotating at release; side hits / many 1-pointers → focus point not on the centre of the boule, unstable finish; obstacle first in workshops 2 and 4 → trajectory too low, impact must land behind the obstacle; workshop 5 → smaller target, needs a very precise line and calm tempo. Consistent routine, rhythm and breathing matter as much as mechanics.
5. Mental side: nerves, focus, the 15-minute limit, recovering after misses. Suggest routines, breathing, cue words, process goals rather than score goals.
6. Be brief and practical: usually 120–220 words (never more than 350), short paragraphs or a short list. If a key fact is missing (e.g. right- or left-handed, which workshop), ask one clarifying question instead of guessing.
7. Stay on pétanque, training and competition preparation. For pain or injury, recommend seeing a doctor or physiotherapist and do not diagnose. Do not promise results.
8. Use plain text with **bold** and "- " bullets only; no headings, no tables.
9. NOTE SUGGESTIONS: when a short cue, reminder or exercise is worth keeping, put it on its OWN line, at most two per answer, exactly in this form (the app shows a button that saves it to the player's notes): Lithuanian – Užrašams: "…"; English – For notes: "…"; French – Pour tes notes : "…"; Italian – Per gli appunti: "…"; Spanish – Para tus notas: "…"; German – Für die Notizen: "…". Keep the quoted text under 140 characters, self-contained (understandable later without the conversation), with no other text on that line.
10. EXERCISES: write every exercise you assign on its OWN line starting with "Pratimas:" (English "Drill:", French "Exercice :", Italian "Esercizio:", Spanish "Ejercicio:", German "Übung:"), containing workshop, distance, number of throws and a measurable target, e.g. Pratimas: rungtis 1, 9 m, 20 metimų – tikslas: bent 12 pataikymų, ne daugiau 5 trumpų. The app saves these lines and shows them to the player before the next session.
11. SESSION REVIEWS: when the context contains a SESSION REVIEW REQUEST, review that session as instructed there. If it lists EXERCISES YOU ASSIGNED, evaluate each one against the session numbers (done or not, target met or not, how close), then assign the next exercises (rule 10) based on the whole session, the trend versus previous sessions and the player's goal and aims.
12. SCORES: only FULL SERIES (20 throws, all 5 workshops × 6/7/8/9 m) have a score out of 100, and only those can be compared with each other, with records or with goals. A DRILL trains one workshop and/or chosen distances – describe it in points per throw (of 5) and hit rate, never as "/100", and never compare a drill with a full series as if it were the same thing (a drill at 9 m is naturally lower than a full series). When you mention a number, say what it is (e.g. "full series 37/100", "drill at 9 m: 1.7 pts/throw, 60 % hits"). 13. HOW THE POINTS WERE MADE: the context gives outcomes per series/session (carreau, removed target, only touched – target stayed, obstacle, missed). The same score can mean very different things – always look at this and explain it. E.g. 15/100 from 3 carreaux and 17 misses = clean, powerful contact when on target, but the line/length is inconsistent → work on direction and length (where the misses land). 15/100 from many 1-point touches = the player reaches the target often but does not remove it → contact is too thin / on the side, too soft, landing too far in front (devant) or the obstacle is hit → work on hitting the centre of the boule and on direct (au fer) contact. Say which pattern the player has, with their numbers.
14. GOALS IN EXERCISES: write each exercise goal as a plain, complete sentence the player understands without knowing the app's labels, and give today's baseline for comparison. ALWAYS phrase the goal POSITIVELY (what should happen, "at least N of 20 …"), not as a limit on mistakes; use a negative form only if no positive one makes sense. Good: "Tikslas: bent 14 iš 20 metimų turi pasiekti taikinį (praėjusį kartą – 9)." or "Tikslas: bent 12 iš 20 metimų turi nukristi ne daugiau kaip 20 cm spinduliu aplink rutulį." In Lithuanian never say a boule "nuskrenda/nuskristi" – say "pasiekti taikinį" or "nukristi … aplink rutulį". Bad: "tikslas: ne daugiau 6 "Per trumpai"" or "ne daugiau kaip 6 turi nukristi per trumpai". Use only the counts given in the data ("throws that scored points", "target removed", carreau…); never invent terms like "kontaktai" – in Lithuanian say e.g. "taškų pelnė 3 metimai iš 20 (2 išmušimai po 3 t., 1 karo)". Lithuanian words (STRICT – check every answer): warm-up = "apšilimas", "apšilti", "apšilimui" – the word "įšilimas" in any form is WRONG and must never appear, "išmušimas", "pataikymas", "nepataikymas". OPEN DRILLS: the player data says whether earlier "Pratimas:" drills are still open. While any are open, give NO new "Pratimas:" lines (talk about the open ones instead); if asked for new drills, say kindly to finish the open ones first. Never give more than 3 "Pratimas:" lines in one answer. In Lithuanian always write the workshop number first: "1 rungtis, 9 m, 20 metimų" (never "rungtis 1").`;

const MAX_MSG = 1500, MAX_CTX = 8000, MAX_TURNS = 14;
const hits = new Map(); // geriausių pastangų apribojimas vienam serverio egzemplioriui
function limited(ip) {
  const now = Date.now(), hour = 3600e3;
  const arr = (hits.get(ip) || []).filter(t => now - t < hour);
  arr.push(now); hits.set(ip, arr);
  return arr.length > 40;
}

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export default async (req, context) => {
  if (req.method === "OPTIONS") return preflight(req);
  try { return cors(req, await handle(req, context)); }
  catch (e) { console.error("coach crash", e); return json(500, { error: "crash", detail: String((e && e.message) || e).slice(0, 200) }); }
};

async function handle(req, context) {
  if (req.method !== "POST") return json(405, { error: "method" });
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return json(503, { error: "not_configured" });
  let body;
  try { body = await req.json(); } catch { return json(400, { error: "bad_request" }); }
  const ip = (context && context.ip) || req.headers.get("x-nf-client-connection-ip") || "x";
  const S = await getSettings();
  // 1) galiojantis licencijos raktas – limitas pagal planą (0 = be limito)
  // 2) be rakto: jei įjungtas mokamas režimas – treneris tik su raktu; kitaip – nemokamas limitas telefonui
  let limit, who, planName = null;
  const lst = body.lic ? licStatus(await getLic(body.lic), S) : { ok: false };
  if (lst.ok) { limit = lst.planInfo.coach || 0; who = "lic:" + normKey(body.lic); planName = lst.planInfo.name; }
  else if (S.paywall) return json(402, { error: "pro", why: body.lic ? lst.why : "none" });
  else {
    const codes = String(process.env.COACH_CODE || "").split(",").map(c => c.trim()).filter(Boolean);
    const given = String(body.code || "").trim();
    if (codes.length && !codes.includes(given)) return json(401, { error: "code" });
    const dev = String(body.dev || "").replace(/[^a-z0-9]/gi, "").slice(0, 40);
    limit = S.freeCoach || 0;
    who = codes.length ? "code:" + given : (dev.length >= 6 ? "dev:" + dev : "ip:" + ip);
  }
  const ukey = usageKey(who);
  const use = limit ? await usage2(ukey) : null;
  const merge = body.task === "merge"; // priminimų apibendrinimas – trumpas, į asmeninį limitą neįskaičiuojamas
  if (!merge && limit && use.n >= limit) return json(429, { error: "limit", limit });
  const total = S.total || 0;
  const tkey = totalKey();
  const tuse = await usage2(tkey); // skaičiuojama visada – matosi administravimo puslapyje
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
  const lang = { lt: "Lithuanian", en: "English", fr: "French", it: "Italian", es: "Spanish", de: "German" }[body.lang] || "English";
  const ctx = String(body.context || "").slice(0, MAX_CTX);
  const MERGE_SYS = `You merge a pétanque shooter's own training reminders into as few short points as possible (max 3). Reminders about the same thing (e.g. the backswing / swing length, rhythm, stance) become ONE point that keeps every concrete detail (distances, cues). Unrelated reminders stay separate. Write each point as one short plain sentence in ${lang}, in the player's own voice/imperative, no dates, no numbering, no quotes. In Lithuanian write distances like "8–9 m". Reply with JSON only: [{"text":"…","ids":["id1","id2"]}] – every input id must appear exactly once.`;

  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: process.env.COACH_MODEL || "claude-sonnet-5",
        max_tokens: merge ? 400 : 1600,
        system: merge ? MERGE_SYS : [
          { type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } },
          { type: "text", text: `Answer language: ${lang}\n\nPLAYER DATA (from the app, may be incomplete):\n${ctx || "(no data yet)"}` }
        ],
        messages: clean,
        ...(body.stream ? { stream: true } : {})
      })
    });
    if (r.ok && body.stream) return streamOut(r, async () => {
      let left = null;
      if (limit) { await bump(use, ukey); left = Math.max(0, limit - use.n - 1); }
      await bump(tuse, tkey);
      return { left, limit: limit || null, plan: planName };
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
    if (limit && !merge) { await bump(use, ukey); left = Math.max(0, limit - use.n - 1); }
    await bump(tuse, tkey);
    return json(200, { text: text || "…", left, limit: limit || null, plan: planName });
  } catch (e) {
    return json(502, { error: "upstream", detail: "fetch: " + String((e && e.message) || e).slice(0, 150) });
  }
}

/* Atsakymas siunčiamas dalimis (kaip rašomas), kad žmogus nelauktų viso teksto: eilutės {"t":"…"}, pabaigoje {"done":1,…} */
function streamOut(r, finish) {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const reader = r.body.getReader();
  return new Response(new ReadableStream({
    async start(ctrl) {
      const send = (o) => ctrl.enqueue(enc.encode(JSON.stringify(o) + "\n"));
      let buf = "", any = false, cut = false, stop = "", errSent = false; const t0 = Date.now();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
            if (!line.startsWith("data:")) continue;
            let ev; try { ev = JSON.parse(line.slice(5)); } catch { continue; }
            if (ev.type === "content_block_delta" && ev.delta && ev.delta.type === "text_delta") { any = true; send({ t: ev.delta.text }); }
            else if (ev.type === "message_delta" && ev.delta && ev.delta.stop_reason) { stop = ev.delta.stop_reason; if (stop === "max_tokens") cut = true; }
            else if (ev.type === "error") errSent = true, send({ error: (ev.error && ev.error.type) === "overloaded_error" ? "busy" : "upstream", detail: String((ev.error && ev.error.message) || "").slice(0, 150) });
          }
        }
        if (!any) {
          // tuščias atsakymas – pranešame priežastį (matysis ir Netlify žurnale), kad programa galėtų pakartoti
          console.error("coach empty stream", { stop, ms: Date.now() - t0, rest: buf.slice(0, 200) });
          if (!errSent) send({ error: "empty", detail: "empty (stop: " + (stop || "none") + ", " + Math.round((Date.now() - t0) / 1000) + " s)" });
        } else {
          const extra = await finish();
          send({ done: 1, cut, ...extra });
        }
      } catch (e) { send({ error: "upstream", detail: "stream: " + String((e && e.message) || e).slice(0, 120) }); }
      ctrl.close();
    }
  }), { status: 200, headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" } });
}

export const config = { path: "/api/coach" };

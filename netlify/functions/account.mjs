// Paskyros ištrynimas (Google Play reikalavimas): naudotojas pats ištrina savo paskyrą ir visus debesies duomenis.
// Tikrinama per paties Supabase prisijungimo raktą; trinama su SUPABASE_SERVICE_KEY (tik Netlify aplinkoje).
import { cors, preflight, json } from "../lib/plans.mjs";

const SB_URL = process.env.SUPABASE_URL || "https://qlnblgiyjitjmvfcoqhi.supabase.co";

export default async (req) => {
  if (req.method === "OPTIONS") return preflight(req);
  return cors(req, await handle(req));
};

async function handle(req) {
  if (req.method !== "POST") return json(405, { error: "method" });
  const sk = process.env.SUPABASE_SERVICE_KEY;
  if (!sk) return json(503, { error: "cloud_off" });
  let body = {};
  try { body = await req.json(); } catch (e) {}
  const token = String(body.token || "").slice(0, 4000);
  if (!token) return json(401, { error: "auth" });
  // kas prisijungęs – klausiame paties Supabase (tikrina parašą ir galiojimą)
  const ur = await fetch(SB_URL + "/auth/v1/user", { headers: { apikey: sk, authorization: "Bearer " + token } });
  if (!ur.ok) return json(401, { error: "auth" });
  const user = await ur.json().catch(() => null);
  if (!user || !user.id) return json(401, { error: "auth" });
  const uid = user.id;
  const H = { apikey: sk, authorization: "Bearer " + sk, "content-type": "application/json" };
  // nuorodos, kurias šis žmogus panaudojo, lieka kitiems – tik be jo
  await fetch(SB_URL + "/rest/v1/claims?used_by=eq." + uid, { method: "PATCH", headers: { ...H, prefer: "return=minimal" }, body: JSON.stringify({ used_by: null }) }).catch(() => {});
  // ištrynus naudotoją, visos jo lentelės (žaidėjai, treniruotės, draugai, iššūkiai, įrenginiai…) ištrinamos kartu (on delete cascade)
  const dr = await fetch(SB_URL + "/auth/v1/admin/users/" + uid, { method: "DELETE", headers: H });
  if (!dr.ok) {
    const tx = await dr.text().catch(() => "");
    console.error("account delete", dr.status, tx.slice(0, 200));
    return json(502, { error: "delete_failed", detail: "HTTP " + dr.status });
  }
  return json(200, { ok: true });
}

export const config = { path: "/api/account/delete" };

// Šalis pagal IP (Netlify geo) – tik pradinei kalbai parinkti pirmą kartą atidarius programėlę.
// Nieko nesaugome ir neregistruojame.
import { json, cors, preflight } from "../lib/plans.mjs";

export default async (req, context) => {
  if (req.method === "OPTIONS") return preflight(req);
  const c = String((context && context.geo && context.geo.country && context.geo.country.code) || "").toUpperCase().slice(0, 2);
  return cors(req, json(200, { c }));
};

export const config = { path: "/api/geo" };

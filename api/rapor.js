// GET /rapor (rewritten here, see vercel.json). Own function so the ~1 MB
// report HTML is not bundled into api/route.js and does not slow its cold starts.
// /k/* (the owner's private page) shares it: the plan allows 12 functions.
import { raporPage } from './_rapor.js';
import { kPage } from './_k.js';

export default function handler(req, res) {
  if (req.query && typeof req.query.k === 'string') return kPage(req, res);
  return raporPage(req, res);
}

import { isRateLimited } from './_rateLimit.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown';
    if (await isRateLimited(ip, { limit: 10, windowMs: 60000, bucket: 'claude-proxy' })) {
      return res.status(429).json({ error: 'Çok fazla istek, biraz bekle.' });
    }
    // Sonnet 5.5 rejects temperature/top_p/top_k, so drop them; the model is fixed here.
    const { model, temperature, top_p, top_k, ...rest } = req.body || {};
    const body = { ...rest, model: 'claude-sonnet-5-5' };
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify(body)
    });
    const data = await response.json();
    if (!response.ok) console.error('[claude-proxy] upstream', response.status, data?.error?.type || '', data?.error?.message || JSON.stringify(data).slice(0, 300));
    res.status(response.status).json(data);
  } catch (err) {
    console.error('[claude-proxy] failed', err.message);
    res.status(500).json({ error: err.message });
  }
}

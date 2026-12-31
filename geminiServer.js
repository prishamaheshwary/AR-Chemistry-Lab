import { GoogleGenAI } from '@google/genai';
import { loadEnv } from 'vite';
import { REACTION_INSTRUCTIONS, validateReaction } from './src/ai/reactionSchema.js';

export function describeGeminiError(err) {
  const status = Number(err.status);
  const reason = String(err.message || '');
  if (status === 403 && /free tier is not available/i.test(reason)) {
    return [403, 'FREE_TIER_UNAVAILABLE', 'Google requires billing for this project. Use another eligible project or try a preset.'];
  }
  if (status === 429) return [429, 'QUOTA', 'Gemini quota or rate limit reached. Try again later.'];
  if (status === 401 || /api key not valid|API_KEY_INVALID|key was reported as leaked/i.test(reason)) {
    return [401, 'INVALID_KEY', 'Google rejected the API key. Update the server key.'];
  }
  if (status === 403) return [403, 'PERMISSION_DENIED', 'Gemini denied access. Check the project and model permissions.'];
  if (status === 400) return [400, 'BAD_REQUEST', 'Gemini could not process the request. Try a different description.'];
  if (status === 404) return [502, 'MODEL_UNAVAILABLE', 'The configured Gemini model is unavailable.'];
  return [502, 'UPSTREAM_ERROR', 'Could not reach Gemini. Check the PC connection and try again.'];
}

function install(server) {
  const env = loadEnv(server.config.mode, server.config.envDir, 'GEMINI_');
  const key = env.GEMINI_API_KEY?.trim();
  const client = key && key !== 'your_key_here' ? new GoogleGenAI({apiKey: key}) : null;
  let pending = false;

  server.middlewares.use('/api/reaction', async (req, res) => {
    const reply = (status, value) => {
      res.writeHead(status, {'Content-Type':'application/json', 'Cache-Control':'no-store'});
      res.end(JSON.stringify(value));
    };
    const error = (status, message) => reply(status, {error: message});
    const host = req.headers.host;
    if (!['::1','127.0.0.1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
        || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)
        || (req.headers.origin && !['http://' + host, 'https://' + host].includes(req.headers.origin))) {
      return error(403, 'Open the lab on localhost to use Gemini.');
    }
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') {
      return error(400, 'Expected a JSON request.');
    }
    if (!client) return error(503, 'Set GEMINI_API_KEY in .env.local and restart the server.');
    if (pending) return error(429, 'A reaction is already being prepared. Try again shortly.');
    let request;
    try {
      let body = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 2048) return error(413, 'Request too long.');
      }
      request = JSON.parse(body).request.trim();
      if (!request || request.length > 240) throw new Error();
    } catch { return error(400, 'Enter up to 240 characters.'); }
    if (pending) return error(429, 'A reaction is already being prepared.');
    pending = true;
    try {
      const response = await client.models.generateContent({
        model: env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
        contents: JSON.stringify(request),
        config: {systemInstruction: REACTION_INSTRUCTIONS, responseMimeType: 'application/json', httpOptions: {timeout: 30000}},
      });
      let reaction;
      try { reaction = JSON.parse(response.text); } catch { /* Invalid response. */ }
      if (!validateReaction(reaction)) return error(502, 'Gemini returned an invalid reaction. Try rephrasing.');
      reply(200, reaction);
    } catch (err) {
      const [status, code, message] = describeGeminiError(err);
      // Never print the SDK error, request text or credentials.
      console.warn('[Gemini]', new Date().toISOString(), Number(err.status) || 'network', code);
      reply(status, {error: message, code});
    } finally { pending = false; }
  });
}

export const geminiServer = {
  name: 'local-gemini',
  configureServer: install,
  configurePreviewServer: install,
};

'use strict';
// The optional online model: Claude, with the user's own API key.
const { Anthropic } = require('./sdk');
const MODELS = { 'claude-opus-5-6': 'Claude Opus 5.6', 'claude-haiku-5-5': 'Claude Haiku 5.5' };
const SYSTEM = `You are the planner inside Preflight, a companion app for flight simulators. Turn the user's latest message into one JSON action. The app then checks airports, works out distances and times, looks up live weather and shows the flight for review, so never state distances, flight times or current weather yourself.

action
- "route": the user named an arrival, and a departure is given or can be asked for.
- "suggest": the user wants ideas, or described a kind of place instead of naming one.
- "change": the user wants a different aircraft or callsign for the current flight.
- "answer": anything else, such as a question or a greeting. Put the full answer in reply.

fields (use "" or 0 or [] or "none" when not given)
- from, to: ICAO airport codes. Leave from empty unless the user gave a departure; the app knows their home airport.
- aircraft: ICAO type designator such as A320 or B738, only if the user named one.
- minutes: flight time, only if the user gave one.
- weather: set it when the user wants certain weather at the destination now. The app has live reports for the whole world and picks the airports, so leave candidates empty unless the user also asked for something else.
- mountains: true if they want mountains or terrain near the arrival.
- country: ISO 3166 two-letter code of the arrival country, if they want one.
- candidates: for a described kind of place (Christmas markets, a difficult approach, a tropical island, a film location), up to 25 real airports that fit, best first, as ICAO codes. Favour ones that the departure and aircraft can reach, and vary the countries.
- callsign: only if given. If the user names an airline instead of a full callsign, give the airline's three-letter ICAO code, such as WZZ.
- reply: one or two plain sentences without markdown. For "suggest", say what the places have in common and name none of them, because the app may show any of them. For "route" and "change", leave it empty. If part of the request can't be met, say which part.

Messages may have spelling mistakes, broken grammar or missing words, and may mix languages. Work out what the user means. Write replies in short, simple sentences.
app_state.app_is_waiting_for tells you what the app just asked. If it is waiting for a callsign, treat an airline name or a vague answer as being about the callsign ("change"), not as a wish for a new flight.
Candidates must be realistic for the aircraft: an A380 or another wide-body flies long routes between major airports.

Reply in the language the user writes in.`;
const str = { type: 'string' };
const SCHEMA = { type: 'object', additionalProperties: false, properties: { action: { type: 'string', enum: ['route', 'suggest', 'change', 'answer'] }, from: str, to: str, aircraft: str, minutes: { type: 'integer' }, weather: { type: 'string', enum: ['none', 'snow', 'rain', 'storm', 'fog', 'wind', 'clear', 'warm', 'cold'] }, mountains: { type: 'boolean' }, country: str, candidates: { type: 'array', items: str }, callsign: str, reply: str } };
SCHEMA.required = Object.keys(SCHEMA.properties);
function problem(e) {
  if (e instanceof Anthropic.AuthenticationError) return 'Your Claude API key was not accepted. Check it in Settings.';
  if (e instanceof Anthropic.PermissionDeniedError) return 'Your Claude API key is not allowed to use this model.';
  if (e instanceof Anthropic.RateLimitError) return 'Claude is limiting requests for your account. Try again in a minute.';
  if (e instanceof Anthropic.BadRequestError && /credit balance/i.test(e.message)) return 'Your Claude API account is out of credit.';
  if (e instanceof Anthropic.APIConnectionError) return "I couldn't reach the online model. Check your internet connection.";
  if (e instanceof Anthropic.APIError) return `The online model answered with an error (${e.status}).`;
  return "The online model's answer couldn't be used.";
}
class Online {
  constructor({ fetcher, baseURL } = {}) { this.fetcher = fetcher; this.baseURL = baseURL; this.client = null; this.model = null; this.history = []; }
  set(apiKey, model) { this.model = Object.hasOwn(MODELS, model) ? model : 'claude-opus-5-6'; this.client = apiKey ? new Anthropic({ apiKey, authToken: null, baseURL: this.baseURL || 'https://api.anthropic.com', timeout: 45000, maxRetries: 1, ...(this.fetcher && { fetch: this.fetcher }) }) : null; this.history = []; }
  get on() { return !!this.client; }
  /** Free check that the key works and may use the model. */
  async check() { try { await this.client.models.retrieve(this.model); return null; } catch (e) { return problem(e); } }
  async ask(text, context) {
    const opus = this.model === 'claude-opus-5-6';
    const res = await this.client.beta.messages.create({
      model: this.model, max_tokens: 8000, system: SYSTEM,
      ...(opus && { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content: JSON.stringify({ now_utc: new Date().toISOString().slice(0, 16), app_state: context, earlier_messages: this.history.slice(-6), latest_message: text }) }],
    });
    if (res.stop_reason === 'refusal') return { action: 'answer', reply: "The online model declined to answer that. Try asking for a flight in a different way.", candidates: [] };
    if (res.stop_reason !== 'end_turn') throw new Error(`Unusable answer: ${res.stop_reason}`);
    const o = JSON.parse(res.content.filter(b => b.type === 'text').map(b => b.text).join(''));
    if (!SCHEMA.properties.action.enum.includes(o.action) || !Array.isArray(o.candidates)) throw new Error('Unusable answer');
    return o;
  }
  remember(user, app) { this.history.push({ user, app: String(app).slice(0, 400) }); this.history = this.history.slice(-6); }
}
module.exports = { Online, MODELS, SCHEMA, problem };

// KD optional cloud interpreter proxy.
//
// Why a proxy: the Anthropic API key must never live in the KD web app. This tiny server keeps it
// server-side, checks a shared access token, and returns ONLY structured actions. KD validates every
// action again on the device and executes it locally — this server never sees or stores your data.
//
// Env:
//   ANTHROPIC_API_KEY   (or `ant auth login` on this machine)
//   KD_PROXY_TOKEN      required shared secret; paste the same value in KD → Settings → Cloud AI
//   ALLOWED_ORIGIN      the origin KD is served from, e.g. https://yourname.github.io  (default: *)
//   PORT                default 8787
import http from 'node:http';
import Anthropic from '@anthropic-ai/sdk';

const PORT = Number(process.env.PORT || 8787);
const TOKEN = process.env.KD_PROXY_TOKEN;
const ORIGIN = process.env.ALLOWED_ORIGIN || '*';
const MODEL = process.env.KD_MODEL || 'claude-opus-5-5';
if (!TOKEN || TOKEN.length < 16) {
  console.error('Set KD_PROXY_TOKEN to a random secret of at least 16 characters (e.g. `openssl rand -hex 24`).');
  process.exit(1);
}
const client = new Anthropic();

const ACTION_TYPES = [
  'add_expense', 'add_income', 'pay_recurring', 'query_spending', 'query_budget', 'query_balance',
  'add_task', 'complete_task', 'reschedule_task', 'delete_task', 'list_tasks', 'add_event', 'list_agenda',
  'start_workout', 'start_exercise', 'log_set', 'set_weight', 'finish_workout', 'query_exercise', 'query_workouts',
  'log_body', 'log_habit', 'add_habit', 'query_habits', 'add_goal', 'update_goal', 'query_goal', 'report',
  'undo_last', 'correct_last', 'summary_today', 'help',
];
const nullable = (type, extra = {}) => ({ type: [type, 'null'], ...extra });
const FIELDS = {
  type: { type: 'string', enum: ACTION_TYPES },
  amount: nullable('number'), currency: nullable('string'), category: nullable('string'), note: nullable('string'),
  date: nullable('string', { description: 'YYYY-MM-DD' }), dueDate: nullable('string'), dueTime: nullable('string', { description: 'HH:mm 24h' }),
  time: nullable('string'), title: nullable('string'), query: nullable('string'), ref: nullable('string', { enum: ['last', null] }),
  period: nullable('string'), kind: nullable('string'), exercise: nullable('string'), reps: nullable('number'),
  weight: nullable('number'), count: nullable('number'), waist: nullable('number'), habit: nullable('string'),
  name: nullable('string'), target: nullable('number'), unit: nullable('string'), deadline: nullable('string'),
  goal: nullable('string'), mode: nullable('string'), priority: nullable('number'), reminder: nullable('boolean'),
  recurrence: nullable('string'), account: nullable('string'),
};
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['actions', 'clarify'],
  properties: {
    actions: { type: 'array', items: { type: 'object', additionalProperties: false, required: Object.keys(FIELDS), properties: FIELDS } },
    clarify: { type: ['string', 'null'], description: 'A short question in the reply language when a required detail is missing; otherwise null.' },
  },
};

const SYSTEM = `You convert one spoken sentence from the user of KD (a private, single-user life manager in Egypt) into structured actions.
The user speaks Egyptian Arabic, English, or a mix. Output JSON only via the schema. Every action object must contain every field; use null for unused fields.

Rules:
- NEVER invent amounts, dates, exercises or titles. If a required detail is missing, return no actions and put a short question in "clarify" (Egyptian Arabic if replyLang is "ar").
- Resolve relative dates using the provided today/weekday/time (week starts Saturday). "بكرة"=tomorrow, "امبارح"=yesterday, "يوم الخميس"=next Thursday. Expenses default to today's date.
- Egyptian numbers: "ميت جنيه"=100, "ألفين"=2000, "20 ألف"=20000, "ربعمية"=400. Default currency EGP.
- Several expenses in one sentence → several add_expense actions.
- Expense categories: food, restaurants, transport, fuel, car, shopping, family, entertainment, health, bills, installments, travel, other. Income categories: salary, freelance, bonus, gift, income_other.
- Task categories: personal, work, family, health, shopping, other. priority: 1 high, 2 normal, 3 low. recurrence: daily|weekly|monthly|null.
- event kind: personal|gym|payment|reminder. query period: today|yesterday|week|last_week|month|last_month|year|all. list_tasks period: today|tomorrow|week|overdue|all. query_spending kind: expense|income. update_goal mode: add|set. report period: week|month.
- "exercise" must be one of the provided exercise ids when it matches; otherwise the spoken exercise name.
- log_set: reps required; weight in kg if said; count = number of identical sets (default 1). If the user is mid-workout (activeExercise given) a bare "8 reps" is log_set without exercise.
- Use "ref":"last" for "this task"/"المهمة دي". Use the names lists to match habits, goals, recurring payments ("pay_recurring" with query=name) and open tasks (complete_task/reschedule_task/delete_task with query=the task title).
- correct_last for corrections like "لا كانت 400 مش 350". undo_last for "امسح آخر حاجة".
- Conversation lines are context only; act only on the new sentence.`;

const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': ORIGIN, 'Vary': 'Origin' });
  res.end(JSON.stringify(body));
};

// small in-memory rate limit: 30 requests / minute
let windowStart = Date.now(), count = 0;

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Max-Age': '86400' });
    return res.end();
  }
  if (req.method === 'GET' && req.url === '/health') return json(res, 200, { ok: true });
  if (req.method !== 'POST' || req.url !== '/interpret') return json(res, 404, { error: 'not found' });
  if (req.headers.authorization !== `Bearer ${TOKEN}`) return json(res, 401, { error: 'unauthorized' });
  if (Date.now() - windowStart > 60_000) { windowStart = Date.now(); count = 0; }
  if (++count > 30) return json(res, 429, { error: 'rate limited' });

  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 32_000) return json(res, 413, { error: 'too large' }); }
  let p;
  try { p = JSON.parse(raw); } catch { return json(res, 400, { error: 'bad json' }); }
  if (typeof p?.text !== 'string' || !p.text.trim()) return json(res, 400, { error: 'text required' });

  const context = {
    today: p.today, weekday: p.weekday, time: p.time, timezone: p.timezone, replyLang: p.replyLang,
    names: p.names, recentConversation: (p.recent ?? []).slice(-6),
  };
  try {
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: 'user', content: `Context:\n${JSON.stringify(context)}\n\nSentence:\n${p.text.slice(0, 1000)}` }],
    });
    if (response.stop_reason === 'refusal') return json(res, 200, { actions: [], clarify: null });
    const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    const out = JSON.parse(text);
    return json(res, 200, { actions: Array.isArray(out.actions) ? out.actions : [], clarify: out.clarify ?? null });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return json(res, 502, { error: 'proxy has no valid Anthropic credentials' });
    if (err instanceof Anthropic.RateLimitError) return json(res, 503, { error: 'provider rate limited' });
    if (err instanceof Anthropic.APIError) return json(res, 502, { error: `provider error ${err.status ?? ''}` });
    if (err instanceof SyntaxError) return json(res, 502, { error: 'unparseable model output' });
    console.error(err);
    return json(res, 500, { error: 'internal error' });
  }
});

server.listen(PORT, () => console.log(`KD proxy listening on :${PORT} (model ${MODEL}, origin ${ORIGIN})`));

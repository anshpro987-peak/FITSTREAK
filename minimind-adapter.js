'use strict';

// The local model receives calculated facts, never the full activity database.
function buildMiniMindMessages(messages, context, summaries, task) {
  if (['greeting', 'habit', 'progressive-overload'].includes(task)) {
    const instructions = {
      greeting: 'Greet the user briefly and offer help with movement habits or FITSTREAK.',
      habit: 'Give one or two practical, comfortable habit-building suggestions. Include flexibility and rest.',
      'progressive-overload': 'Explain progressive overload as gradual adaptation in strength activity. Mention technique and recovery.'
    };
    return [{ role: 'system', content: 'You are FITSTREAK Coach. ' + instructions[task] +
      ' Be concise and non-medical. Do not invent activity records or claim changes were saved.' },
    { role: 'user', content: messages.at(-1).content }];
  }
  const recent = [...context.entries].sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 8).map(({ date, type, duration, energy }) => ({ date, type, duration, energy }));
  const facts = {
    today: context.today,
    weeklyGoalMinutes: context.goal,
    lastSevenDays: summaries.week,
    currentMonth: summaries.month,
    goalStatus: summaries.goal,
    recentActivities: recent
  };
  const system = 'You are FITSTREAK Coach. Help with comfortable movement habits, plans and activity explanations. ' +
    'Use only supplied facts for statistics; say when data is missing. Never claim changes were saved. ' +
    'Be concise, supportive and non-medical. For logging use the activity form. Redirect unrelated requests.\n' +
    'Calculated FITSTREAK facts: ' + JSON.stringify(facts);
  return [{ role: 'system', content: system }, ...messages];
}

async function miniMindResponse(messages, context, summaries, config) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    const response = await fetch(config.url + '/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'minimind-768',
        messages: buildMiniMindMessages(messages, context, summaries, config.task),
        max_tokens: 128, temperature: 0, stream: false
      }),
      signal: controller.signal
    });
    if (!response.ok) throw new Error('MiniMind inference is unavailable.');
    const result = await response.json();
    const content = result?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim() || content.length > 5000) {
      throw new Error('MiniMind returned an invalid response.');
    }
    // Keep clearly off-task generations out of these narrow, common coaching flows.
    const guidance = {
      greeting: { valid: /\b(hi|hello|hey)\b/i, text: 'Hi! I can help with your movement habits, activity summaries, or weekly goal.' },
      habit: { valid: /\b(start|schedule|rest|walk|manageable|short)\b/i,
        text: 'Start with a short activity you enjoy, at a time that fits your day. Keep the plan flexible and leave room for rest.' },
      'progressive-overload': { valid: /\b(gradual|gradually)\b/i.test(content) && /\b(strength|resistance|adapt|technique)\b/i,
        text: 'Progressive overload means gradually adjusting a strength activity as you adapt. Focus on comfortable technique and allow time for recovery.' }
    };
    const rule = guidance[config.task];
    if (rule && (rule.valid === false || (rule.valid instanceof RegExp && !rule.valid.test(content)) ||
        /\b(recorded|saved|your goal is|open act)\b/i.test(content))) {
      return { content: rule.text, draft: null, mode: 'guidance', model: 'FITSTREAK coach guidance' };
    }
    const model = result.model === 'minimind-768-fitstreak' ? 'MiniMind 768 (FITSTREAK LoRA)' : 'MiniMind 768 (pretrained)';
    return { content: content.trim(), draft: null, mode: 'provider', model };
  } catch {
    throw new Error('MiniMind inference is unavailable.');
  } finally {
    clearTimeout(timeout);
  }
}

async function miniMindHealth(url) {
  const response = await fetch(url + '/health', { signal: AbortSignal.timeout(3000) });
  if (!response.ok) throw new Error('MiniMind is unavailable.');
  const result = await response.json();
  return result.status === 'ready';
}

module.exports = { buildMiniMindMessages, miniMindResponse, miniMindHealth };

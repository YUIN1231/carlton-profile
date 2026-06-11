// Shared logic for turning a place's reviews into an "interview" profile via
// Claude Haiku. Used by interview-place.mjs (single slug) and
// interview-all-places.mjs (batch).
import Anthropic from '@anthropic-ai/sdk';

export function getClient() {
  if (process.env.ANTHROPIC_API_KEY) {
    return new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  }
  if (process.env.ANTHROPIC_AUTH_TOKEN) {
    // apiKey must be null (not empty string) for authToken mode to activate
    return new Anthropic({ authToken: process.env.ANTHROPIC_AUTH_TOKEN, apiKey: null });
  }
  throw new Error('No Anthropic credentials. Set ANTHROPIC_API_KEY or ANTHROPIC_AUTH_TOKEN in .env');
}

export function buildPrompt(name, reviewBlock) {
  return `あなたは Carlton にある店舗・施設「${name}」について、過去にGoogle Mapsへ投稿された客のレビューだけを根拠に「インタビュー」を行うアナリストです。業種(飲食店・小売・サービス等)は問いません。

レビュー一覧(評価とコメント):
${reviewBlock}

これらのレビューのみから読み取れる範囲で、以下のJSON形式で日本語で出力してください。JSON以外の文字列は一切出力しないでください。レビューに根拠がない項目は null にし、憶測で補完しないでください。

{
  "who_goes_there": "客層(年齢層・学生/家族連れ/観光客/常連など、レビューから読み取れる範囲)",
  "atmosphere": "店の雰囲気",
  "strengths": ["強みとして繰り返し言及されている点"],
  "weaknesses": ["弱みとして繰り返し言及されている点"],
  "busy_times_or_waits": "混雑・待ち時間に関する言及",
  "price_perception": "価格・コスパに対する評判",
  "notable_quotes": ["印象的なレビュー引用(原文のまま、最大3件)"],
  "summary": "1〜2文での総括"
}`;
}

export function reviewBlockFor(reviews) {
  return reviews
    .filter((r) => typeof r.reviewText === 'string' && r.reviewText.trim())
    .map((r) => `[${r.rating ?? '?'}★] ${r.reviewText}`)
    .join('\n---\n');
}

export function parseJSON(text) {
  try { return JSON.parse(text); } catch {}
  const m = text.match(/\{[\s\S]*\}/);
  if (m) {
    try { return JSON.parse(m[0]); } catch {}
  }
  return { raw: text };
}

export async function interview(client, name, reviews) {
  const reviewBlock = reviewBlockFor(reviews);

  const message = await client.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 1024,
    messages: [{ role: 'user', content: buildPrompt(name, reviewBlock) }],
  });

  return parseJSON(message.content[0]?.text ?? '');
}

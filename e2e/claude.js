import { expect } from './app.js';

// A stand-in for the Anthropic API, answering in its real streaming (SSE) format.
const sse = (events) => events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join('');
export function message(blocks, stop) {
  const ev = [['message_start', { type: 'message_start', message: { id: `msg_${Math.random()}`, type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 3000, cache_read_input_tokens: 8000, cache_creation_input_tokens: 0, output_tokens: 1 } } }]];
  blocks.forEach((b, index) => {
    if (b.type === 'text') {
      ev.push(['content_block_start', { type: 'content_block_start', index, content_block: { type: 'text', text: '' } }]);
      for (const part of b.text.match(/.{1,12}/gs)) ev.push(['content_block_delta', { type: 'content_block_delta', index, delta: { type: 'text_delta', text: part } }]);
    } else {
      ev.push(['content_block_start', { type: 'content_block_start', index, content_block: { type: 'tool_use', id: b.id, name: b.name, input: {} } }]);
      for (const part of JSON.stringify(b.input).match(/.{1,20}/gs)) ev.push(['content_block_delta', { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: part } }]);
    }
    ev.push(['content_block_stop', { type: 'content_block_stop', index }]);
  });
  ev.push(['message_delta', { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 400 } }]);
  ev.push(['message_stop', { type: 'message_stop' }]);
  return sse(ev);
}

// Opens the assistant for the first time, giving it a key.
export async function connect(page) {
  await page.click('#today-ask');
  await page.fill('#key-input', 'sk-ant-test-1234');
  await page.click('#key-save');
  await expect(page.locator('[data-suggest]').first()).toBeVisible();
}

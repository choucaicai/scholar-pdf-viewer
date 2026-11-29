export function baseURL(value) {
  const url = new URL(value.trim());
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) || url.username || url.password || url.search || url.hash) throw Error('Base URL 需为 HTTPS，或本机 HTTP 地址，不能包含凭据、查询参数或片段。');
  return url.href.replace(/\/+$/, '');
}

export async function api(config, key, messages) {
  const responses = config.wire === 'responses';
  const path = !messages ? 'models' : responses ? 'responses' : 'chat/completions';
  const body = messages && {model: config.model, [responses ? 'input' : 'messages']: messages};
  if (body && config.effort) Object.assign(body, responses ? {reasoning: {effort: config.effort}} : {reasoning_effort: config.effort});
  const response = await fetch(`${baseURL(config.base)}/${path}`, {
    method: body ? 'POST' : 'GET', credentials: 'omit', redirect: 'error', cache: 'no-store',
    signal: AbortSignal.timeout(150000), headers: {...(body && {'Content-Type': 'application/json'}), ...(key && {Authorization: `Bearer ${key}`})},
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(`HTTP ${response.status}：${String(data.error?.message || response.statusText).slice(0, 500)}`);
  if (!messages) return (data.data || []).map(item => ({id: item.id})).filter(item => typeof item.id === 'string');
  const text = responses ? (data.output || []).flatMap(item => item.content || []).filter(part => part.type === 'output_text').map(part => part.text).join('\n') : data.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw Error('接口没有返回文本，请检查接口类型和模型。');
  return text;
}

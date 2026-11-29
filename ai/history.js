const digest = location.hash.slice(1);
const key = /^[a-f0-9]{64}$/.test(digest) ? `aiChat:${digest}` : null;
const area = chrome.extension.inIncognitoContext ? chrome.storage.session : chrome.storage.local;
export const maxMessages = 80;

const record = id => `${key}:${id}`;
const titleFrom = text => text?.trim().replace(/\s+/g, ' ').slice(0, 38) || '新会话';
const fresh = () => ({id: crypto.randomUUID(), title: '新会话'});

async function transaction(action) {
  if (!key) throw Error('未绑定论文，请从 PDF 工具栏重新打开 AI。');
  return navigator.locks.request(key, async () => {
    let index = (await area.get(key))[key];
    if (index == null || Array.isArray(index)) {
      const turns = (index || []).slice(-maxMessages);
      const first = fresh();
      first.title = titleFrom(turns.find(turn => turn.role === 'user')?.display);
      index = {version: 2, active: first.id, sessions: [first]};
      await area.set({[key]: index, [record(first.id)]: turns});
    }
    if (index.version !== 2 || !index.sessions?.length) throw Error('无法读取会话目录，原记录未修改。');
    return action(index);
  });
}

export function openSession(action = 'open', id) {
  return transaction(async index => {
    if (action === 'new') {
      if (index.sessions.length >= 32) throw Error('这篇论文已有 32 个会话，请先删除不再使用的会话。');
      const session = fresh();
      index.sessions.unshift(session);
      index.active = session.id;
    } else if (action === 'delete') {
      index.sessions = index.sessions.filter(session => session.id !== id);
      if (!index.sessions.length) index.sessions.push(fresh());
      index.active = index.sessions[0].id;
    } else if (action === 'select') {
      if (!index.sessions.some(session => session.id === id)) throw Error('会话已被删除。');
      index.active = id;
    }
    if (action !== 'open') await area.set({[key]: index});
    if (action === 'delete') await area.remove(record(id));
    const path = record(index.active);
    return {...index, turns: (await area.get(path))[path] || []};
  });
}

export function appendPair(id, question, answer) {
  return transaction(async index => {
    const session = index.sessions.find(item => item.id === id);
    if (!session) throw Error('原会话已删除，回复未保存。');
    const path = record(id);
    const turns = (await area.get(path))[path] || [];
    if (!turns.length) session.title = titleFrom(question.display);
    for (const {role, label, display, provider} of [question, answer]) turns.push({role, label, display, provider});
    await area.set({[key]: index, [path]: turns.slice(-maxMessages)});
    return session.title;
  });
}

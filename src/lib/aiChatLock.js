import { createCipheriv, createDecipheriv, randomBytes, randomUUID, scrypt } from 'node:crypto';
import { promisify } from 'node:util';

const deriveKey = promisify(scrypt);

export function canManageChats(actor) {
  return actor.isMaster === true || (actor.isAdmin === true && String(actor.role || '').trim().toLowerCase() === 'admin');
}

export function historyItem(session, workspace) {
  if (!session.chatLock) return session;
  if (!workspace) return null;
  return {
    id: session.id,
    title: 'Locked chat',
    messages: [],
    locked: true,
    lockedAt: session.lockedAt,
    pinnedAt: session.pinnedAt,
    project: session.project,
    revision: session.chatLock.revision
  };
}

// Full-history writers (including older clients) never replace or remove a protected record.
export function mergeHistory(stored, incoming) {
  const byId = new Map(stored.map(item => [String(item.id), item]));
  const next = [];
  for (const item of incoming) {
    const existing = byId.get(String(item.id));
    if (existing?.chatLock || item.locked || item.chatLock) continue;
    const clean = { ...item };
    for (const key of ['locked', 'lockedAt', 'revision', 'pinnedAt', 'project']) delete clean[key];
    if (existing?.pinnedAt) clean.pinnedAt = existing.pinnedAt;
    if (existing?.project) clean.project = existing.project;
    next.push(clean);
  }
  return [...next, ...stored.filter(item => item.chatLock)];
}

async function pinKey(pin, salt) {
  return deriveKey(pin, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
}

function binding(owner, id) {
  return Buffer.from(JSON.stringify(['assistant-chat-v1', owner, String(id)]));
}

export async function sealChat(owner, session, pin) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await pinKey(pin, salt);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(binding(owner, session.id));
  const { id, pinnedAt, project, lockedAt, ...privateData } = session;
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(privateData), 'utf8'), cipher.final()]);
  return {
    id, pinnedAt, project, lockedAt: lockedAt || new Date().toISOString(),
    chatLock: {
      revision: randomUUID(), salt: salt.toString('base64'), iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'), data: encrypted.toString('base64')
    }
  };
}

export async function openChat(owner, record, pin) {
  const { id, pinnedAt, project, chatLock } = record;
  const key = await pinKey(pin, Buffer.from(chatLock.salt, 'base64'));
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(chatLock.iv, 'base64'));
  decipher.setAAD(binding(owner, id));
  decipher.setAuthTag(Buffer.from(chatLock.tag, 'base64'));
  let data;
  try {
    data = Buffer.concat([decipher.update(Buffer.from(chatLock.data, 'base64')), decipher.final()]);
  } catch {
    return null;
  }
  return { ...JSON.parse(data.toString('utf8')), id, pinnedAt, project };
}

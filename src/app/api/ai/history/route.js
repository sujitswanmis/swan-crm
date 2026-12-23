import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  requireAuthenticatedUser,
  assertCanManageTargetUser,
  authErrorResponse,
  checkRateLimit,
} from '@/lib/serverAuthGuard';
import { canManageChats, historyItem, mergeHistory, openChat, sealChat } from '@/lib/aiChatLock';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const supabase = createClient(supabaseUrl, supabaseServiceKey);

const fail = (error, status) => NextResponse.json({ error }, { status });
const conflict = () => fail('Chat history changed. Reload before trying again.', 409);

async function readHistory(userId) {
  const { data, error } = await supabase.from('ai_sessions').select('sessions, updated_at')
    .eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data;
}

// Reject a write if a lock or another history change landed after this request read the row.
async function writeHistory(userId, previous, sessions) {
  const updated_at = new Date(Math.max(Date.now(), (Date.parse(previous?.updated_at) || 0) + 1)).toISOString();
  if (!previous) {
    const { error } = await supabase.from('ai_sessions').insert({ user_id: userId, sessions, updated_at });
    if (error?.code === '23505') return false;
    if (error) throw error;
    return true;
  }
  const query = supabase.from('ai_sessions').update({ sessions, updated_at }).eq('user_id', userId);
  const guarded = previous.updated_at == null ? query.is('updated_at', null) : query.eq('updated_at', previous.updated_at);
  const { data, error } = await guarded.select('user_id').maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

export async function GET(req) {
  try {
    const actor = await requireAuthenticatedUser({ allowCustomer: true });
    const { searchParams } = new URL(req.url);
    const requestedUserId = searchParams.get('userId');
    const targetUserId = requestedUserId && requestedUserId !== 'guest' ? requestedUserId : actor.user.id;

    if (targetUserId !== actor.user.id) {
      if (!actor.isAdmin && !actor.isMaster) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
      const { data: targetRow } = await supabase
        .from('user_roles')
        .select('user_id, email, role, company, tenant_id, module_access')
        .eq('user_id', targetUserId)
        .maybeSingle();
      if (targetRow) {
        assertCanManageTargetUser(actor, targetRow, { allowCustomer: true });
      } else if (!actor.isMaster) {
        return NextResponse.json({ error: 'Target user not found' }, { status: 404 });
      }
    }

    const row = await readHistory(targetUserId);
    const workspace = searchParams.get('workspace') === 'assistant' &&
      targetUserId === actor.user.id && canManageChats(actor);
    const sinceParam = searchParams.get('since');
    const rowUpdatedAt = row?.updated_at || null;
    if (sinceParam && rowUpdatedAt) {
      const sinceMs = Date.parse(sinceParam);
      const rowMs = Date.parse(rowUpdatedAt);
      if (Number.isFinite(sinceMs) && Number.isFinite(rowMs) && rowMs <= sinceMs) {
        return NextResponse.json(
          { unchanged: true, updated_at: rowUpdatedAt, ...(workspace ? { canOrganize: true } : {}) },
          { headers: { 'Cache-Control': 'private, no-store' } }
        );
      }
    }
    const sessions = (row?.sessions || []).map(item => historyItem(item, workspace)).filter(Boolean);
    return NextResponse.json({ sessions, updated_at: rowUpdatedAt, ...(workspace ? { canOrganize: true } : {}) },
      { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    if (error?.status) return authErrorResponse(error);
    console.error('Fetch History Error:', error);
    return NextResponse.json({ error: 'Failed to fetch history' }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const actor = await requireAuthenticatedUser({ allowCustomer: true });
    const { userId, sessions } = await req.json();

    if (!Array.isArray(sessions) || sessions.some(s => !s || typeof s !== 'object')) {
      return NextResponse.json({ error: 'Missing sessions data' }, { status: 400 });
    }

    if (userId && userId !== 'guest' && String(userId) !== String(actor.user.id)) {
      return NextResponse.json({ error: 'Cannot overwrite another user AI history' }, { status: 403 });
    }

    const row = await readHistory(actor.user.id);
    const next = mergeHistory(row?.sessions || [], sessions);
    if (!await writeHistory(actor.user.id, row, next)) return conflict();

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error?.status) return authErrorResponse(error);
    console.error('Save History Error:', error);
    return NextResponse.json({ error: 'Failed to save history' }, { status: 500 });
  }
}

export async function PATCH(req) {
  try {
    const actor = await requireAuthenticatedUser();
    const owner = actor.user.id;
    const { action, id, userId, pin, revision, messages, project, pinned, welcome } = await req.json();
    if (!canManageChats(actor) || (userId && userId !== owner)) return fail('Forbidden', 403);
    if (!id || !['pin', 'project', 'lock', 'open', 'saveLocked', 'removeLock'].includes(action)) {
      return fail('Invalid chat action.', 400);
    }
    const row = await readHistory(owner);
    const items = row?.sessions || [];
    // A first-time visitor's welcome chat is local until its first message or action.
    if (welcome?.id === id && Array.isArray(welcome.messages) && items.every(item => item.isDeleted)
        && ['pin', 'project', 'lock'].includes(action)) {
      items.unshift({ id, title: 'Welcome Chat', messages: welcome.messages });
    }
    const matches = items.filter(item => String(item.id) === String(id));
    if (matches.length !== 1 || matches[0].isDeleted) return conflict();
    const record = matches[0];
    const locked = record.chatLock;
    let next;
    if (action === 'pin') {
      if (typeof pinned !== 'boolean') return fail('Invalid pin setting.', 400);
      next = { ...record, pinnedAt: pinned ? new Date().toISOString() : null };
    } else if (action === 'project') {
      if (typeof project !== 'string' || project.length > 60) return fail('Invalid project name.', 400);
      next = { ...record, project: project.trim() || null };
    } else {
      if (typeof pin !== 'string' || !/^[0-9]{6}$/.test(pin)) return fail('Enter a six-digit PIN.', 400);
      if (action === 'lock') {
        if (locked) return conflict();
        next = await sealChat(owner, record, pin);
      } else {
        if (!locked || revision !== locked.revision) return conflict();
        if (locked.blockedUntil > Date.now() ||
            !checkRateLimit('ai-chat-pin:' + owner, { maxRequests: 30, windowMs: 60000 }).allowed) {
          return fail('Too many attempts. Wait a minute and try again.', 429);
        }
        const chat = await openChat(owner, record, pin);
        if (!chat) {
          const attempts = (locked.attempts || 0) + 1;
          locked.attempts = attempts >= 5 ? 0 : attempts;
          if (attempts >= 5) locked.blockedUntil = Date.now() + 60000;
          if (!await writeHistory(owner, row, items)) return conflict();
          return fail(attempts >= 5 ? 'Too many attempts. Try again in a minute.' : 'Incorrect PIN.', 403);
        }
        if (action === 'open') {
          if (locked.attempts || locked.blockedUntil) {
            delete locked.attempts;
            delete locked.blockedUntil;
            if (!await writeHistory(owner, row, items)) return conflict();
          }
          return NextResponse.json({ chat }, { headers: { 'Cache-Control': 'private, no-store' } });
        }
        if (action === 'saveLocked') {
          if (!Array.isArray(messages)) return fail('Messages required.', 400);
          next = await sealChat(owner, { ...chat, messages, lockedAt: record.lockedAt }, pin);
        } else {
          next = chat;
        }
      }
    }
    const updated = items.map(item => item === record ? next : item);
    if (!await writeHistory(owner, row, updated)) return conflict();
    return NextResponse.json({ chat: historyItem(next, true) }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    if (error?.status) return authErrorResponse(error);
    return fail('Unable to update this conversation. Try again.', 500);
  }
}

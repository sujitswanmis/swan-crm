'use client';

import React, { useState, useEffect } from 'react';
import { X, MessageSquare, Bot, User, Loader2 } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export default function ViewChatModal({
  isOpen,
  onClose,
  user
}) {
  const [loadingChat, setLoadingChat] = useState(false);
  const [userSessions, setUserSessions] = useState([]);
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [chatMessages, setChatMessages] = useState([]);

  useEffect(() => {
    if (!isOpen || !user || !user.user_id) {
      setUserSessions([]);
      setSelectedSessionId('');
      setChatMessages([]);
      return;
    }

    let isMounted = true;
    setLoadingChat(true);
    setUserSessions([]);
    setSelectedSessionId('');
    setChatMessages([]);

    const fetchHistory = async () => {
      try {
        const res = await fetch(`/api/ai/history?userId=${encodeURIComponent(user.user_id)}`);
        if (res.ok) {
          const data = await res.json();
          if (!isMounted) return;
          const sessions = data.sessions || [];
          setUserSessions(sessions);
          if (sessions.length > 0) {
            const latestSession = sessions[sessions.length - 1];
            setSelectedSessionId(latestSession.id);
            setChatMessages(latestSession.messages || []);
          }
        }
      } catch (e) {
        console.error('Failed to load chat history:', e);
      } finally {
        if (isMounted) setLoadingChat(false);
      }
    };

    fetchHistory();

    return () => {
      isMounted = false;
    };
  }, [isOpen, user]);

  if (!isOpen || !user) return null;

  const handleSessionChange = (sessionId) => {
    setSelectedSessionId(sessionId);
    const targetSession = userSessions.find(s => String(s.id) === String(sessionId));
    if (targetSession) {
      setChatMessages(targetSession.messages || []);
    } else {
      setChatMessages([]);
    }
  };

  const formatISTDate = (isoDate) => {
    if (!isoDate) return '';
    try {
      return new Date(isoDate).toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });
    } catch {
      return '';
    }
  };

  return (
    <div className="crm-saas-modal-backdrop z-[9999]">
      <div className="crm-saas-modal flex max-h-[88vh] w-full max-w-[680px] flex-col p-7">
        {/* Header */}
        <div className="mb-4 flex items-center justify-between border-0 border-b border-solid border-line pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-solid border-emerald-500/25 bg-emerald-500/10 text-emerald-600">
              <MessageSquare size={20} />
            </div>
            <div>
              <h3 className="m-0 text-[1.1rem] font-bold text-ink">
                User AI Chatbot History
              </h3>
              <p className="m-0 mt-0.5 text-[0.78rem] text-muted tabular-nums">
                Employee: <strong>{user.emp_name || user.email}</strong> ({user.emp_id || user.emp_code || '-'})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-md border-0 bg-transparent p-1.5 text-muted transition-colors hover:bg-raised hover:text-ink"
          >
            <X size={20} />
          </button>
        </div>

        {/* Session Selector */}
        {!loadingChat && userSessions.length > 0 && (
          <div className="mb-4 flex flex-wrap items-center gap-2.5">
            <span className="text-[0.78rem] font-semibold text-muted">
              Chat Session:
            </span>
            <select
              value={selectedSessionId}
              onChange={(e) => handleSessionChange(e.target.value)}
              className="crm-saas-input min-w-[220px] flex-1 cursor-pointer border border-solid border-line bg-raised px-3 py-1.5 text-[0.8rem] font-medium tabular-nums"
            >
              {userSessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title || `Session ${s.id}`} {s.updated_at ? `(${formatISTDate(s.updated_at)})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Chat History Messages Container */}
        <div className="mb-4 flex max-h-[52vh] min-h-[340px] flex-1 flex-col gap-3.5 overflow-y-auto p-2">
          {loadingChat ? (
            <div className="flex h-full min-h-[300px] flex-col items-center justify-center gap-2 text-muted">
              <Loader2 size={24} className="animate-spin text-accent" />
              <span className="text-[0.85rem]">Loading chatbot logs...</span>
            </div>
          ) : chatMessages.length === 0 ? (
            <div className="flex h-full min-h-[300px] items-center justify-center p-4 text-center text-[0.85rem] text-muted">
              No chat history recorded yet for this team member.
            </div>
          ) : (
            chatMessages.map((msg, idx) => {
              const isUser = msg.role === 'user';
              return (
                <div key={idx} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[85%] rounded-xl px-4 py-3 text-left text-[0.85rem] leading-snug shadow-sm ${
                      isUser
                        ? 'border-0 bg-blue-900 text-white'
                        : 'border border-solid border-line bg-raised text-ink'
                    }`}
                  >
                    <div
                      className={`mb-1.5 flex items-center gap-1.5 text-[0.7rem] font-bold ${
                        isUser ? 'text-white/80' : 'text-muted'
                      }`}
                    >
                      {isUser ? <User size={12} /> : <Bot size={12} />}
                      <span>{isUser ? (user.emp_name || 'User') : 'Swan AI Assistant'}</span>
                    </div>
                    <div className={`markdown-body text-[0.85rem] ${isUser ? 'text-white' : 'text-inherit'}`}>
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>
                        {msg.content}
                      </ReactMarkdown>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end border-0 border-t border-solid border-line pt-3.5">
          <button
            type="button"
            onClick={onClose}
            className="crm-saas-btn-primary cursor-pointer border-0 px-5 py-2 text-[0.82rem]"
          >
            Close View
          </button>
        </div>
      </div>
    </div>
  );
}

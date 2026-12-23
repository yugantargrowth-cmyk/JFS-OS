import React, { useState, useEffect, useRef } from 'react';
import {
  Sparkles, X, Send, Mic, MicOff, Plus, MessageSquare,
  CheckCircle2, RefreshCw, Trash2, Volume2, VolumeX
} from 'lucide-react';

interface JuneMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  actions?: Array<{ tool: string; result: any }>;
}

interface ConversationItem {
  id: string;
  title: string;
  lastMessage: string;
  updatedAt: string;
}

export interface JuneNavigationAction {
  module: 'dashboard' | 'crm' | 'contacts' | 'operations' | 'outreach' | 'invoices' | 'partners' | 'settings';
  filter_tab?: 'today' | 'all' | 'new' | 'visits' | 'quotes' | 'won' | null;
  search_query?: string | null;
  open_lead_id?: string | null;
  open_add_lead?: boolean;
  open_data_modal?: boolean;
}

interface JuneWorkspaceProps {
  isOpen: boolean;
  onClose: () => void;
  onLeadModified?: () => void;
  voiceEnabled?: boolean;
  onToggleVoice?: (enabled: boolean) => void;
  initialPrompt?: string | null;
  onInitialPromptConsumed?: () => void;
  uiContext?: Record<string, any>;
  onNavigateAction?: (nav: JuneNavigationAction) => void;
}

const WELCOME_MESSAGE: JuneMessage = {
  id: 'welcome',
  role: 'assistant',
  content: "Namaste! I'm June, your JFS Operations & Sales AI. I have live access to your leads, partners, invoices, and commissions.\n\nYou can ask me to search leads, update a stage (e.g. 'Move Rajesh to Site Visit'), check overdue follow-ups, or review invoice & commission status."
};

export default function JuneWorkspace({
  isOpen,
  onClose,
  onLeadModified,
  voiceEnabled = false,
  onToggleVoice,
  initialPrompt,
  onInitialPromptConsumed,
  uiContext,
  onNavigateAction
}: JuneWorkspaceProps) {
  const [conversationId, setConversationId] = useState<string>(() => `conv_${Date.now()}`);
  const [messages, setMessages] = useState<JuneMessage[]>([WELCOME_MESSAGE]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [speechSupported, setSpeechSupported] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);
  const sendMessageRef = useRef<(text?: string, triggeredByVoice?: boolean) => void>(() => {});

  useEffect(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      setSpeechSupported(true);
      const rec = new SpeechRecognition();
      rec.continuous = false;
      rec.interimResults = false;
      rec.lang = 'en-IN';

      rec.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        setIsRecording(false);
        if (transcript) {
          setInputText(transcript);
          sendMessageRef.current(transcript, true);
        }
      };

      rec.onerror = () => setIsRecording(false);
      rec.onend = () => setIsRecording(false);
      recognitionRef.current = rec;
    }
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  async function loadConversations() {
    try {
      const res = await fetch('/api/june/conversations', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.conversations)) {
          setConversations(data.conversations);
        }
      }
    } catch {}
  }

  async function openConversation(convId: string) {
    setConversationId(convId);
    setShowHistory(false);
    setIsHistoryLoading(true);
    try {
      const res = await fetch(`/api/june/conversations?conversation_id=${encodeURIComponent(convId)}`, {
        credentials: 'include'
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.messages) && data.messages.length > 0) {
          setMessages(data.messages);
          return;
        }
      }
      setMessages([WELCOME_MESSAGE]);
    } catch {
      setMessages([WELCOME_MESSAGE]);
    } finally {
      setIsHistoryLoading(false);
    }
  }

  async function deleteConversation(e: React.MouseEvent, convId: string) {
    e.stopPropagation();
    try {
      const res = await fetch(`/api/june/conversations?conversation_id=${encodeURIComponent(convId)}`, {
        method: 'DELETE',
        credentials: 'include'
      });
      if (res.ok) {
        setConversations((prev) => prev.filter((c) => c.id !== convId));
        if (conversationId === convId) {
          startNewChat();
        }
      }
    } catch {}
  }

  useEffect(() => {
    if (isOpen) {
      loadConversations();
    } else if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && initialPrompt && !isLoading) {
      const prompt = initialPrompt;
      onInitialPromptConsumed?.();
      sendMessage(prompt, voiceEnabled);
    }
  }, [isOpen, initialPrompt]);

  function startNewChat() {
    const newId = `conv_${Date.now()}`;
    setConversationId(newId);
    setMessages([
      {
        id: `welcome-${Date.now()}`,
        role: 'assistant',
        content: 'Started a fresh conversation. How can I help with your JFS operations today?'
      }
    ]);
    setShowHistory(false);
  }

  function primeSpeechSynthesis() {
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const primer = new SpeechSynthesisUtterance('');
        primer.volume = 0;
        window.speechSynthesis.speak(primer);
      } catch {}
    }
  }

  function speakText(text: string) {
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const clean = text.replace(/[*_#`]/g, '').trim();
        if (!clean) return;
        const utterance = new SpeechSynthesisUtterance(clean);
        utterance.lang = 'en-IN';
        utterance.rate = 1.0;
        const voices = window.speechSynthesis.getVoices();
        const preferred = voices.find((v) => v.lang.startsWith('en-IN')) || voices.find((v) => v.lang.startsWith('en'));
        if (preferred) utterance.voice = preferred;
        if (window.speechSynthesis.paused) window.speechSynthesis.resume();
        window.speechSynthesis.speak(utterance);
      } catch {}
    }
  }

  function toggleVoice() {
    if (!speechSupported || !recognitionRef.current) {
      alert('Speech recognition is not supported in this browser. Please use Chrome or Edge.');
      return;
    }

    if (isRecording) {
      recognitionRef.current.stop();
      setIsRecording(false);
    } else {
      // Unlock speechSynthesis inside the user click gesture so async voice reply plays automatically
      primeSpeechSynthesis();
      setIsRecording(true);
      try {
        recognitionRef.current.start();
      } catch {
        setIsRecording(false);
      }
    }
  }

  async function sendMessage(textToSend?: string, triggeredByVoice = false) {
    const query = (textToSend || inputText).trim();
    if (!query || isLoading) return;

    const userMsg: JuneMessage = {
      id: `usr_${Date.now()}`,
      role: 'user',
      content: query
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputText('');
    setIsLoading(true);

    try {
      const res = await fetch('/api/june/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          message: query,
          conversation_id: conversationId,
          ui_context: uiContext
        })
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Error reaching June' }));
        throw new Error(err.error || `Server returned ${res.status}`);
      }

      const data = await res.json();
      const assistantMsg: JuneMessage = {
        id: `ast_${Date.now()}`,
        role: 'assistant',
        content: data.reply || 'Reviewed workspace.',
        actions: data.actionsExecuted
      };

      setMessages((prev) => [...prev, assistantMsg]);

      if (data.actionsExecuted && data.actionsExecuted.length > 0) {
        onLeadModified?.();
        for (const act of data.actionsExecuted) {
          if (act.tool === 'navigate_workspace' && act.result?.navigated) {
            onNavigateAction?.(act.result);
          }
        }
      }

      // Smart modality: voice input -> speak reply automatically; typed chat -> reply in chat only
      if (triggeredByVoice) {
        speakText(data.reply);
      }
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          role: 'assistant',
          content: `⚠ ${err.message || 'Could not connect to June.'}`
        }
      ]);
    } finally {
      setIsLoading(false);
      loadConversations();
    }
  }

  sendMessageRef.current = sendMessage;

  if (!isOpen) return null;

  return (
    <>
      <div className="june-dock-overlay" onClick={onClose} />
      <div className="june-dock">
        {/* Header */}
        <div className="june-head">
          <div className="june-title-group">
            <div className="june-avatar">
              <Sparkles size={18} />
            </div>
            <div>
              <div className="june-title">June — JFS AI Workspace</div>
              <div className="june-sub">Authenticated Operations Agent · Groq</div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => {
                const next = !voiceEnabled;
                if (!next && 'speechSynthesis' in window) {
                  window.speechSynthesis.cancel();
                }
                onToggleVoice?.(next);
              }}
              title={voiceEnabled ? 'Mute June voice replies' : 'Enable June verbal voice replies'}
              style={{ color: voiceEnabled ? 'var(--accent-2)' : 'var(--muted)' }}
            >
              {voiceEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
            </button>
            <button
              className="btn btn-secondary btn-sm"
              onClick={startNewChat}
              title="Start a new chat session"
            >
              <Plus size={14} /> New
            </button>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => setShowHistory(!showHistory)}
              title="View past sessions"
            >
              <MessageSquare size={14} />
            </button>
            <button
              onClick={onClose}
              style={{ background: 'transparent', border: 'none', color: 'var(--muted)', cursor: 'pointer', padding: 4 }}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Conversation Sessions Drawer */}
        {showHistory && (
          <div style={{ background: 'var(--panel-2)', borderBottom: '1px solid var(--border)', padding: '10px 14px', maxHeight: '200px', overflowY: 'auto' }}>
            <div style={{ fontSize: '11px', color: 'var(--muted)', textTransform: 'uppercase', marginBottom: '6px', fontWeight: 700 }}>
              Recent Conversations
            </div>
            {conversations.length === 0 ? (
              <div style={{ fontSize: '12px', color: 'var(--muted)' }}>No previous chats yet.</div>
            ) : (
              conversations.map((c) => (
                <div
                  key={c.id}
                  onClick={() => openConversation(c.id)}
                  style={{
                    padding: '6px 8px',
                    borderRadius: '6px',
                    background: c.id === conversationId ? 'rgba(79, 184, 168, 0.15)' : 'transparent',
                    color: c.id === conversationId ? 'var(--accent-2)' : 'var(--text)',
                    fontSize: '12.5px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    marginBottom: 4
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                    {c.title}
                  </span>
                  <span style={{ fontSize: '10px', color: 'var(--muted)' }}>
                    {new Date(c.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => deleteConversation(e, c.id)}
                    title="Delete conversation"
                    style={{ background: 'transparent', border: 'none', color: 'var(--muted)', cursor: 'pointer', padding: 2 }}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {/* Message Feed */}
        <div className="june-body">
          {isHistoryLoading ? (
            <div className="june-msg-bubble june-msg-assistant" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <RefreshCw size={14} className="spin" style={{ color: 'var(--accent-2)' }} />
              <span style={{ fontSize: '12.5px', color: 'var(--muted)' }}>Loading conversation history…</span>
            </div>
          ) : (
            messages.map((m) => (
              <div key={m.id} className={`june-msg-bubble ${m.role === 'user' ? 'june-msg-user' : 'june-msg-assistant'}`}>
                <div style={{ whiteSpace: 'pre-wrap' }}>{m.content}</div>

                {m.role === 'assistant' && (
                  <div style={{ marginTop: '6px', display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      onClick={() => speakText(m.content)}
                      title="Listen to this message"
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--muted)',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontSize: '11px',
                        padding: '2px 4px'
                      }}
                    >
                      <Volume2 size={12} /> Listen
                    </button>
                  </div>
                )}

                {m.actions && m.actions.length > 0 && (
                  <div style={{ marginTop: '8px', display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                    {m.actions.map((act, i) => (
                      <div key={i} className="june-action-pill">
                        <CheckCircle2 size={11} />
                        <span>{act.tool.replace(/_/g, ' ')}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}

          {isLoading && (
            <div className="june-msg-bubble june-msg-assistant" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <RefreshCw size={14} className="spin" style={{ color: 'var(--accent-2)' }} />
              <span style={{ fontSize: '12.5px', color: 'var(--muted)' }}>June is inspecting database and reasoning…</span>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input Bar */}
        <form
          className="june-foot"
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
        >
          <button
            type="button"
            className={`june-voice-btn ${isRecording ? 'recording' : ''}`}
            onClick={toggleVoice}
            title={isRecording ? 'Listening… click to stop' : 'Click to speak voice instruction'}
          >
            {isRecording ? <MicOff size={18} /> : <Mic size={18} />}
          </button>

          <input
            type="text"
            className="june-input"
            placeholder={isRecording ? 'Listening… speak now' : 'Ask June e.g. "Move Rajesh to Site Visit"…'}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            disabled={isLoading}
          />

          <button
            type="submit"
            className="btn btn-primary btn-sm"
            style={{ borderRadius: '50%', width: 40, height: 40, padding: 0 }}
            disabled={!inputText.trim() || isLoading}
          >
            <Send size={15} />
          </button>
        </form>
      </div>
    </>
  );
}

import React, { useState, useEffect, useRef } from 'react';
import { MessageCircle, X, Send, Trash2, Sparkles, Mic, Square } from 'lucide-react';
import { apiRequest } from '../../services/apiClient';
import { useToast } from '../../context/ToastContext';
import { isNativeApp } from '../../services/nativeService';

const QUICK_REPLIES = [
  'Quick chicken dinner',
  'Eid outfit ideas',
  '3-day Hunza trip',
  'کوئی آسان سبزی کی ترکیب بتائیں',
  'Mujhe spicy biryani ki recipe batao',
];

const URDU_SCRIPT_REGEX = /[\u0600-\u06FF]/;

function isUrduMessage(msg) {
  return msg?.language === 'ur' || URDU_SCRIPT_REGEX.test(msg?.content || '');
}

export default function ChatbotWidget() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [voiceLang, setVoiceLang] = useState('en');
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [voiceStatusMsg, setVoiceStatusMsg] = useState('');
  const recognitionRef = useRef(null);
  const messagesEndRef = useRef(null);
  const { error, info } = useToast();

  useEffect(() => {
    const openHandler = () => setOpen(true);
    window.addEventListener('pasand:open-chat', openHandler);
    if (typeof window !== 'undefined' && window.location.search.includes('chat=open')) {
      setOpen(true);
    }
    return () => window.removeEventListener('pasand:open-chat', openHandler);
  }, []);

  useEffect(() => {
    if (open && !loaded) {
      apiRequest('/api/chat')
        .then((data) => {
          setMessages(Array.isArray(data?.messages) ? data.messages : []);
          setLoaded(true);
        })
        .catch(() => {
          setLoaded(true);
        });
    }
  }, [open, loaded]);

  useEffect(() => {
    if (open && messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, sending, open]);

  const sendMessage = async (textToSend) => {
    const trimmed = String(textToSend ?? input).trim();
    if (!trimmed || sending) return;

    const optimisticId = `temp-${Date.now()}`;
    const optimisticMsg = {
      id: optimisticId,
      role: 'user',
      content: trimmed,
      language: URDU_SCRIPT_REGEX.test(trimmed) ? 'ur' : 'en',
    };

    setMessages((prev) => [...prev, optimisticMsg]);
    setInput('');
    setSending(true);

    try {
      const res = await apiRequest('/api/chat', {
        method: 'POST',
        body: JSON.stringify({ message: trimmed }),
      });

      const assistantMsg = res.message || {
        id: `bot-${Date.now()}`,
        role: 'assistant',
        content: res.reply,
        language: res.language || 'en',
      };

      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      error(err.message || 'Could not send message. Please try again.');
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const toggleVoiceInput = () => {
    setVoiceStatusMsg('');
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      setInterimText('');
      return;
    }

    const SpeechRec =
      typeof window !== 'undefined' &&
      (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!SpeechRec) {
      setVoiceStatusMsg('Voice input is not supported in this browser.');
      return;
    }

    const rec = new SpeechRec();
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang =
      voiceLang === 'ur' ? 'ur-PK' : voiceLang === 'hinglish' ? 'en-IN' : 'en-US';

    rec.onresult = (event) => {
      let interim = '';
      let finalChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0]?.transcript || '';
        if (event.results[i].isFinal) {
          finalChunk += transcript;
        } else {
          interim += transcript;
        }
      }
      setInterimText(interim);
      if (finalChunk.trim()) {
        setInput((prev) => (prev ? `${prev.trim()} ${finalChunk.trim()}` : finalChunk.trim()));
      }
    };

    rec.onerror = (event) => {
      setListening(false);
      setInterimText('');
      if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
        setVoiceStatusMsg('Microphone permission denied. Please allow mic access in browser settings.');
      } else {
        setVoiceStatusMsg('Could not capture voice. Please try again.');
      }
    };

    rec.onend = () => {
      setListening(false);
      setInterimText('');
    };

    recognitionRef.current = rec;
    rec.start();
    setListening(true);
  };

  const handleClearChat = async () => {
    try {
      await apiRequest('/api/chat', { method: 'DELETE' });
      setMessages([]);
      info('Chat history cleared.');
    } catch (err) {
      error(err.message || 'Could not clear chat.');
    }
  };

  return (
    <div className="fixed bottom-20 md:bottom-5 right-4 md:right-5 z-50 flex flex-col items-end">
      {/* Chat Window */}
      {open && (
        <div className="mb-3 w-[calc(100vw-2.5rem)] sm:w-96 h-[520px] max-h-[75vh] rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden animate-fade-in">
          {/* Header */}
          <div className="px-4 py-3.5 bg-gradient-to-r from-primary to-travel text-white flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-bold text-sm leading-tight">Pasand Assistant</h3>
                <p className="text-[11px] text-primary-soft">
                  Pasand AI • English • اردو • Hinglish
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              {messages.length > 0 && (
                <button
                  onClick={handleClearChat}
                  title="Clear chat"
                  aria-label="Clear chat"
                  className="p-1.5 rounded-lg hover:bg-white/20 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                onClick={() => setOpen(false)}
                title="Close chat"
                aria-label="Close chat"
                className="p-1.5 rounded-lg hover:bg-white/20 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Messages Area */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/70 dark:bg-slate-950/60">
            {messages.length === 0 && !sending && (
              <div className="py-3 px-2 space-y-2.5">
                <div className="bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 rounded-2xl rounded-bl-sm px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-200 shadow-2xs space-y-2">
                  <p>Hi! I&apos;m Pasand Assistant. Ask me for recipes, outfits or travel plans.</p>
                  <p dir="rtl" className="font-urdu text-right text-primary-dark dark:text-primary">
                    السلام علیکم! میں پسند اسسٹنٹ ہوں۔ مجھ سے ریسیپی، لباس یا سفر کے منصوبے پوچھیں۔
                  </p>
                  <p className="text-slate-600 dark:text-slate-300">
                    Salam! Main Pasand Assistant hoon. Mujhse recipe, outfit ya travel plan pooch sakte ho.
                  </p>
                </div>
              </div>
            )}

            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              const isUrdu = isUrduMessage(msg);

              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    dir="auto"
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-[13px] whitespace-pre-wrap break-words shadow-2xs ${
                      isUrdu ? 'font-urdu text-right' : 'leading-relaxed text-left'
                    } ${
                      isUser
                        ? 'bg-primary text-white rounded-br-sm'
                        : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700 rounded-bl-sm'
                    }`}
                  >
                    {msg.content}
                  </div>
                </div>
              );
            })}

            {/* Typing indicator */}
            {sending && (
              <div className="flex justify-start">
                <div className="bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 rounded-2xl rounded-bl-sm px-4 py-3 flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce" />
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce"
                    style={{ animationDelay: '150ms' }}
                  />
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce"
                    style={{ animationDelay: '300ms' }}
                  />
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Quick-reply Chips */}
          <div className="px-3 py-2 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex gap-1.5 overflow-x-auto shrink-0">
            {QUICK_REPLIES.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={sending}
                dir="auto"
                onClick={() => sendMessage(chip)}
                className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-medium border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-primary hover:text-primary-dark dark:hover:text-primary transition-colors disabled:opacity-50 ${
                  URDU_SCRIPT_REGEX.test(chip) ? 'font-urdu' : ''
                }`}
              >
                {chip}
              </button>
            ))}
          </div>

          {/* Input Bar */}
          <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
            <div className="px-3 pt-2 flex items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1">
                <span className="text-slate-400">Voice:</span>
                {[
                  { id: 'en', label: 'EN' },
                  { id: 'ur', label: 'اردو' },
                  { id: 'hinglish', label: 'Hinglish' },
                ].map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => setVoiceLang(l.id)}
                    className={`px-2 py-0.5 rounded-md font-semibold transition-colors ${
                      voiceLang === l.id
                        ? 'bg-primary-soft text-primary-dark dark:bg-primary-soft dark:text-primary'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
              {listening && (
                <span className="text-danger font-semibold animate-pulse">
                  Listening{interimText ? `: "${interimText}"` : '...'}
                </span>
              )}
            </div>
            {voiceStatusMsg && (
              <p className="px-3 pt-1 text-[11px] text-danger dark:text-danger">
                {voiceStatusMsg}
              </p>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              className="p-3 pt-2 flex items-center gap-2"
            >
              {!isNativeApp() &&
                typeof window !== 'undefined' &&
                Boolean(window.SpeechRecognition || window.webkitSpeechRecognition) && (
                  <button
                    type="button"
                    onClick={toggleVoiceInput}
                    aria-label={listening ? 'Stop voice input' : 'Start voice input'}
                    className={`p-2.5 rounded-xl border transition-colors shrink-0 ${
                      listening
                        ? 'bg-danger border-danger text-white animate-pulse'
                        : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                    title={listening ? 'Stop listening' : 'Speak your message'}
                  >
                    {listening ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  </button>
                )}
              <input
                type="text"
                dir="auto"
                maxLength={1000}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask in English, اردو, or Hinglish..."
                className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
              />
              <button
                type="submit"
                disabled={!input.trim() || sending}
                aria-label="Send message"
                className="p-2.5 rounded-xl bg-primary hover:bg-primary-dark text-white disabled:opacity-50 transition-colors shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Floating Toggle Button */}
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? 'Close AI Chat' : 'Open AI Chat'}
        className="w-14 h-14 rounded-full bg-gradient-to-tr from-primary to-travel hover:from-primary-dark hover:to-travel text-white shadow-xl shadow-emerald-600/30 flex items-center justify-center transition-transform hover:scale-105 active:scale-95"
      >
        {open ? <X className="w-6 h-6" /> : <MessageCircle className="w-6 h-6" />}
      </button>
    </div>
  );
}

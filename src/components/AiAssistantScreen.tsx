import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  Check,
  Copy,
  History,
  MessageSquarePlus,
  PhoneCall,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { useAiChat } from '../hooks/useAiChat';
import { formatHindiDateTime } from '../lib/healthUtils';
import {
  AI_CHAT_LIMITS,
  BloodPressureLog,
  HeartRateLog,
  LanguageMode,
} from '../types/health';

interface AiAssistantScreenProps {
  user: User | null;
  languageMode: LanguageMode;
  latestHr: HeartRateLog | null;
  latestBp: BloodPressureLog | null;
  activeMedCount: number;
  onNavigateEmergency: () => void;
}

const STARTER_PROMPTS_HI = [
  'सामान्य रक्तचाप (BP) और हृदय गति कितनी होनी चाहिए?',
  'दिल को स्वस्थ रखने के लिए कम नमक वाला आहार क्या हो?',
  'ब्लड प्रेशर मापते समय किन बातों का ध्यान रखना चाहिए?',
  'हृदय रोग विशेषज्ञ (डॉक्टर) से क्या सवाल पूछने चाहिए?',
];

const STARTER_PROMPTS_HI_EN = [
  'सामान्य Blood Pressure (BP) और Heart Rate (BPM) क्या है?',
  'Heart health के लिए रोज़ाना की 5 अच्छी आदतें बताइए',
  'घर पर सही BP reading लेने का सही तरीका क्या है?',
  'Cardiologist से मिलने पर कौन-से सवाल पूछें?',
];

function renderInlineFormatted(text: string, keyPrefix: string): React.ReactNode[] {
  // Parse **bold** and highlight standalone 112 emergency number safely via React elements
  const boldParts = text.split(/(\*\*[^*]+\*\*)/g);
  return boldParts.map((part, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={key} className="font-semibold text-[#1C1917]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    const emergencyParts = part.split(/(\b112\b)/g);
    if (emergencyParts.length === 1) {
      return <React.Fragment key={key}>{part}</React.Fragment>;
    }
    return (
      <React.Fragment key={key}>
        {emergencyParts.map((seg, subIdx) =>
          seg === '112' ? (
            <span
              key={`${key}-em-${subIdx}`}
              className="font-bold text-[#B91C1C] bg-[#FEF2F2] px-1 rounded"
            >
              112
            </span>
          ) : (
            <React.Fragment key={`${key}-tx-${subIdx}`}>{seg}</React.Fragment>
          )
        )}
      </React.Fragment>
    );
  });
}

function FormattedAiMessage({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let listItems: { type: 'ul' | 'ol'; items: string[] } | null = null;

  const flushList = (keySuffix: string) => {
    if (!listItems) return;
    const current = listItems;
    listItems = null;
    if (current.type === 'ul') {
      blocks.push(
        <ul key={`ul-${keySuffix}`} className="list-disc pl-5 space-y-1.5 my-1.5">
          {current.items.map((item, idx) => (
            <li key={`uli-${keySuffix}-${idx}`} className="leading-relaxed">
              {renderInlineFormatted(item, `uli-${keySuffix}-${idx}`)}
            </li>
          ))}
        </ul>
      );
    } else {
      blocks.push(
        <ol key={`ol-${keySuffix}`} className="list-decimal pl-5 space-y-1.5 my-1.5">
          {current.items.map((item, idx) => (
            <li key={`oli-${keySuffix}-${idx}`} className="leading-relaxed">
              {renderInlineFormatted(item, `oli-${keySuffix}-${idx}`)}
            </li>
          ))}
        </ol>
      );
    }
  };

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(`${index}`);
      return;
    }

    const headingMatch = line.match(/^#{1,3}\s+(.*)$/);
    if (headingMatch) {
      flushList(`${index}`);
      blocks.push(
        <p key={`h-${index}`} className="font-bold text-[#1C1917] pt-1">
          {renderInlineFormatted(headingMatch[1], `h-${index}`)}
        </p>
      );
      return;
    }

    const bulletMatch = line.match(/^[-*•]\s+(.*)$/);
    if (bulletMatch) {
      if (!listItems || listItems.type !== 'ul') {
        flushList(`${index}`);
        listItems = { type: 'ul', items: [] };
      }
      listItems.items.push(bulletMatch[1]);
      return;
    }

    const orderedMatch = line.match(/^\d+[.)]\s+(.*)$/);
    if (orderedMatch) {
      if (!listItems || listItems.type !== 'ol') {
        flushList(`${index}`);
        listItems = { type: 'ol', items: [] };
      }
      listItems.items.push(orderedMatch[1]);
      return;
    }

    flushList(`${index}`);
    blocks.push(
      <p key={`p-${index}`} className="leading-relaxed">
        {renderInlineFormatted(line, `p-${index}`)}
      </p>
    );
  });

  flushList('end');

  return <div className="space-y-2 text-[14px] sm:text-[15px] text-[#292524] break-words">{blocks}</div>;
}

export const AiAssistantScreen: React.FC<AiAssistantScreenProps> = ({
  user,
  languageMode,
  latestHr,
  latestBp,
  activeMedCount,
  onNavigateEmergency,
}) => {
  const {
    conversations,
    activeConversationId,
    messages,
    loadingConversations,
    loadingMessages,
    sending,
    error,
    lastFailedPrompt,
    isCloudSynced,
    createNewChat,
    selectConversation,
    deleteConversation,
    clearActiveChat,
    sendMessage,
    retryLastMessage,
    stopGenerating,
    clearError,
  } = useAiChat({ user, languageMode });

  const [inputText, setInputText] = useState('');
  const [includeContext, setIncludeContext] = useState(Boolean(latestHr || latestBp || activeMedCount > 0));
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const hasHealthSnapshot = Boolean(latestHr || latestBp || activeMedCount > 0);
  const starterPrompts = languageMode === 'hi_en' ? STARTER_PROMPTS_HI_EN : STARTER_PROMPTS_HI;

  const healthContextString = useMemo(() => {
    if (!includeContext || !hasHealthSnapshot) return undefined;
    const parts: string[] = [];
    if (latestHr) {
      parts.push(`Latest heart rate: ${latestHr.bpm} BPM (${latestHr.activityState}).`);
    }
    if (latestBp) {
      parts.push(
        `Latest blood pressure: ${latestBp.systolic}/${latestBp.diastolic} mmHg${
          latestBp.pulse ? ` (pulse ${latestBp.pulse} BPM)` : ''
        }.`
      );
    }
    if (activeMedCount > 0) {
      parts.push(`Active daily medication reminders set: ${activeMedCount}.`);
    }
    return parts.join(' ');
  }, [activeMedCount, hasHealthSnapshot, includeContext, latestBp, latestHr]);

  const activeConversation = conversations.find((c) => c.id === activeConversationId) ?? null;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, sending]);

  // Auto-resize textarea up to ~128px for comfortable mobile typing
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [inputText]);

  const handleSubmitText = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || sending) return;
    setInputText('');
    setConfirmClearOpen(false);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    await sendMessage(trimmed, { healthContext: healthContextString });
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void handleSubmitText(inputText);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // On desktop Enter sends; Shift+Enter adds newline. Avoid interfering with IME composition.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      const isFinePointer =
        typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches;
      if (isFinePointer) {
        e.preventDefault();
        void handleSubmitText(inputText);
      }
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedId(id);
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
        copiedTimerRef.current = null;
      }, 1800);
    } catch {
      // Ignore clipboard failure in restricted WebViews
    }
  };

  const handleSelectConversation = (id: string) => {
    selectConversation(id);
    setConfirmClearOpen(false);
    setPendingDeleteId(null);
    setHistoryDrawerOpen(false);
  };

  const handleNewChat = () => {
    createNewChat();
    setConfirmClearOpen(false);
    setPendingDeleteId(null);
    setHistoryDrawerOpen(false);
    textareaRef.current?.focus();
  };

  const renderConversationList = () => (
    <div className="flex flex-col h-full min-h-0">
      <div className="p-3.5 border-b border-[#E8E3DC] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <History className="w-4 h-4 text-[#B91C1C] shrink-0" />
          <h2 className="text-sm font-bold text-[#1C1917] truncate">चैट इतिहास</h2>
        </div>
        <button
          type="button"
          onClick={() => setHistoryDrawerOpen(false)}
          aria-label="इतिहास बंद करें"
          className="lg:hidden min-h-[36px] min-w-[36px] rounded-xl text-[#57534E] hover:bg-[#F3EFEA] flex items-center justify-center"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3 shrink-0">
        <button
          type="button"
          onClick={handleNewChat}
          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#1C1917] text-white text-xs font-bold hover:bg-[#292524] active:scale-[0.98] transition-all inline-flex items-center justify-center gap-2"
        >
          <MessageSquarePlus className="w-4 h-4" />
          <span>नई चैट शुरू करें</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-1.5 min-h-0">
        {loadingConversations ? (
          <p className="text-xs text-[#78716C] px-2 py-4 text-center">चैट लोड हो रही हैं...</p>
        ) : conversations.length === 0 ? (
          <div className="px-3 py-6 text-center space-y-1">
            <p className="text-xs font-semibold text-[#57534E]">अभी कोई पिछली चैट नहीं है</p>
            <p className="text-[11px] text-[#78716C] leading-relaxed">
              पहला प्रश्न पूछने पर आपकी चर्चा यहाँ अपने आप सहेजी जाएगी।
            </p>
          </div>
        ) : (
          conversations.map((conv) => {
            const isActive = conv.id === activeConversationId;
            const isConfirmingDelete = pendingDeleteId === conv.id;
            return (
              <div
                key={conv.id}
                className={`rounded-2xl border transition-colors ${
                  isActive
                    ? 'bg-[#FEF2F2]/70 border-[#FCA5A5]'
                    : 'bg-[#FAF9F7]/60 border-transparent hover:bg-[#F3EFEA]'
                }`}
              >
                <div className="flex items-start gap-1 p-2">
                  <button
                    type="button"
                    onClick={() => handleSelectConversation(conv.id)}
                    className="flex-1 min-w-0 text-left px-1.5 py-1 min-h-[40px]"
                  >
                    <p
                      className={`text-xs font-semibold truncate ${
                        isActive ? 'text-[#991B1B]' : 'text-[#1C1917]'
                      }`}
                    >
                      {conv.title}
                    </p>
                    <p className="text-[11px] text-[#78716C] truncate mt-0.5">
                      {conv.lastMessagePreview || 'खाली चैट'}
                    </p>
                  </button>
                  <button
                    type="button"
                    aria-label="चैट हटाएं"
                    onClick={() =>
                      setPendingDeleteId((prev) => (prev === conv.id ? null : conv.id))
                    }
                    className="min-h-[36px] min-w-[36px] rounded-xl text-[#78716C] hover:text-[#B91C1C] hover:bg-white flex items-center justify-center shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {isConfirmingDelete && (
                  <div className="px-3 pb-2.5 flex items-center justify-between gap-2 border-t border-[#E8E3DC]/70 pt-2">
                    <span className="text-[11px] font-medium text-[#991B1B]">यह चैट हटाएं?</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPendingDeleteId(null)}
                        className="min-h-[30px] px-2.5 rounded-lg bg-white border border-[#E8E3DC] text-[11px] font-semibold text-[#57534E]"
                      >
                        नहीं
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPendingDeleteId(null);
                          void deleteConversation(conv.id);
                        }}
                        className="min-h-[30px] px-2.5 rounded-lg bg-[#DC2626] text-white text-[11px] font-semibold"
                      >
                        हटाएं
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="p-3 border-t border-[#E8E3DC] text-[11px] text-[#78716C] shrink-0">
        {isCloudSynced
          ? 'Google खाते से चैट सुरक्षित रूप से सिंक हैं।'
          : 'चैट अभी इस डिवाइस पर सहेजी जा रही हैं।'}
      </div>
    </div>
  );

  return (
    <div className="relative h-[calc(100dvh-138px)] md:h-[calc(100dvh-118px)] min-h-[460px] max-h-[860px] flex gap-4">
      {/* Desktop Conversation Sidebar */}
      <aside className="hidden lg:flex w-72 shrink-0 flex-col bg-white border border-[#E8E3DC] rounded-3xl overflow-hidden">
        {renderConversationList()}
      </aside>

      {/* Mobile Slide-Over History Drawer */}
      {historyDrawerOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            role="presentation"
            onClick={() => setHistoryDrawerOpen(false)}
            className="absolute inset-0 bg-black/40 backdrop-blur-[1px]"
          />
          <aside className="relative z-10 w-[82%] max-w-[320px] h-full bg-white shadow-xl flex flex-col">
            {renderConversationList()}
          </aside>
        </div>
      )}

      {/* Main Chat Panel */}
      <section className="flex-1 min-w-0 flex flex-col bg-white border border-[#E8E3DC] rounded-3xl overflow-hidden">
        {/* Chat Top Header */}
        <header className="px-3.5 sm:px-5 py-3 border-b border-[#E8E3DC] flex items-center justify-between gap-2 shrink-0 bg-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setHistoryDrawerOpen(true)}
              aria-label="चैट इतिहास खोलें"
              className="lg:hidden min-h-[40px] min-w-[40px] rounded-xl bg-[#F3EFEA] text-[#1C1917] flex items-center justify-center shrink-0"
            >
              <History className="w-4 h-4" />
            </button>
            <div className="w-9 h-9 rounded-2xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
              <Sparkles className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-[#1C1917] truncate">
                {activeConversation ? activeConversation.title : 'Heart Rakshak AI सहायक'}
              </h1>
              <p className="text-[11px] text-[#57534E] truncate">
                {languageMode === 'hi_en'
                  ? 'स्वास्थ्य मार्गदर्शक · Hindi + English'
                  : 'सरल हिन्दी स्वास्थ्य मार्गदर्शक'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleNewChat}
              className="min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-[#F3EFEA] text-[#1C1917] text-xs font-semibold hover:bg-[#E8E3DC] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <MessageSquarePlus className="w-4 h-4" />
              <span className="hidden sm:inline">नई चैट</span>
            </button>

            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearOpen((prev) => !prev)}
                className="min-h-[40px] px-2.5 sm:px-3 rounded-xl border border-[#E8E3DC] bg-white text-[#57534E] text-xs font-semibold hover:text-[#B91C1C] hover:border-[#FCA5A5] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Trash2 className="w-4 h-4" />
                <span className="hidden sm:inline">साफ़ करें</span>
              </button>
            )}
          </div>
        </header>

        {/* Inline Clear Chat Confirmation Bar */}
        {confirmClearOpen && (
          <div className="px-4 py-2.5 bg-[#FEF2F2] border-b border-[#FECACA] flex flex-wrap items-center justify-between gap-2 shrink-0">
            <p className="text-xs font-semibold text-[#991B1B]">
              क्या आप इस चैट के सभी संदेश साफ़ करना चाहते हैं?
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="min-h-[34px] px-3 rounded-lg bg-white border border-[#E8E3DC] text-xs font-semibold text-[#57534E]"
              >
                रद्द करें
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClearOpen(false);
                  void clearActiveChat();
                }}
                className="min-h-[34px] px-3 rounded-lg bg-[#DC2626] text-white text-xs font-semibold"
              >
                हाँ, साफ़ करें
              </button>
            </div>
          </div>
        )}

        {/* Messages Scroll Area */}
        <div className="flex-1 overflow-y-auto px-3.5 sm:px-6 py-4 space-y-4 min-h-0 bg-[#FAF9F7]/40 overscroll-contain">
          {loadingMessages ? (
            <div className="h-full flex items-center justify-center text-sm text-[#78716C]">
              संदेश लोड हो रहे हैं...
            </div>
          ) : messages.length === 0 ? (
            <div className="h-full flex flex-col justify-center max-w-2xl mx-auto py-4 space-y-6">
              <div className="text-center space-y-2.5 px-2">
                <div className="w-12 h-12 rounded-2xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center mx-auto">
                  <Sparkles className="w-6 h-6" />
                </div>
                <h2 className="text-lg sm:text-xl font-bold text-[#1C1917]">
                  नमस्ते! मैं आपका Heart Rakshak AI सहायक हूँ
                </h2>
                <p className="text-xs sm:text-sm text-[#57534E] leading-relaxed max-w-md mx-auto">
                  दिल की सेहत, ब्लड प्रेशर, धड़कन, खान-पान, या डॉक्टर से पूछे जाने वाले किसी भी
                  सवाल को सरल हिन्दी में पूछें।
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={sending}
                    onClick={() => void handleSubmitText(prompt)}
                    className="min-h-[52px] text-left p-3.5 rounded-2xl bg-white border border-[#E8E3DC] hover:border-[#B91C1C]/40 hover:bg-[#FEF2F2]/40 active:scale-[0.99] transition-all text-xs sm:text-sm font-medium text-[#1C1917] leading-snug disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-4 max-w-3xl mx-auto">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                const mentionsEmergency = !isUser && /\b112\b/.test(msg.text);
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[90%] sm:max-w-[82%] rounded-2xl px-4 py-3 ${
                        isUser
                          ? 'bg-[#1C1917] text-white rounded-br-md'
                          : 'bg-white border border-[#E8E3DC] text-[#1C1917] rounded-bl-md'
                      }`}
                    >
                      {isUser ? (
                        <p className="text-[14px] sm:text-[15px] leading-relaxed whitespace-pre-wrap break-words">
                          {msg.text}
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between gap-2 pb-1 border-b border-[#F3EFEA]">
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#B91C1C]">
                              <Sparkles className="w-3.5 h-3.5" />
                              Heart Rakshak AI
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleCopy(msg.id, msg.text)}
                              className="min-h-[28px] px-2 rounded-lg text-[11px] font-semibold text-[#57534E] hover:bg-[#F3EFEA] inline-flex items-center gap-1"
                            >
                              {copiedId === msg.id ? (
                                <>
                                  <Check className="w-3 h-3 text-[#0F766E]" />
                                  <span className="text-[#0F766E]">कॉपी हुआ</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>कॉपी</span>
                                </>
                              )}
                            </button>
                          </div>

                          <FormattedAiMessage text={msg.text} />

                          {mentionsEmergency && (
                            <div className="pt-1">
                              <button
                                type="button"
                                onClick={onNavigateEmergency}
                                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#DC2626] text-white text-xs font-bold hover:bg-[#B91C1C] inline-flex items-center gap-1.5"
                              >
                                <PhoneCall className="w-3.5 h-3.5" />
                                <span>112 आपातकालीन सहायता खोलें</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      <p
                        className={`text-[10px] mt-1.5 ${
                          isUser ? 'text-white/60 text-right' : 'text-[#78716C]'
                        }`}
                      >
                        {formatHindiDateTime(msg.createdAtIso)}
                      </p>
                    </div>
                  </div>
                );
              })}

              {sending && (
                <div className="flex justify-start" aria-live="polite">
                  <div className="bg-white border border-[#E8E3DC] rounded-2xl rounded-bl-md px-4 py-3 flex items-center gap-3">
                    <div className="flex items-center gap-1.5" aria-hidden="true">
                      <span className="w-2 h-2 rounded-full bg-[#B91C1C] animate-bounce [animation-delay:-0.2s]" />
                      <span className="w-2 h-2 rounded-full bg-[#B91C1C] animate-bounce [animation-delay:-0.1s]" />
                      <span className="w-2 h-2 rounded-full bg-[#B91C1C] animate-bounce" />
                    </div>
                    <span className="text-xs font-medium text-[#57534E]">
                      Heart Rakshak AI उत्तर लिख रहा है...
                    </span>
                  </div>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="bg-[#FEF2F2] border border-[#FCA5A5] rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertTriangle className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" />
                    <p className="text-xs sm:text-sm font-medium text-[#991B1B] leading-relaxed">
                      {error}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {lastFailedPrompt && (
                      <button
                        type="button"
                        onClick={() => void retryLastMessage()}
                        disabled={sending}
                        className="min-h-[40px] px-3.5 rounded-xl bg-[#B91C1C] text-white text-xs font-bold hover:bg-[#991B1B] inline-flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>पुनः प्रयास करें</span>
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="त्रुटि बंद करें"
                      onClick={clearError}
                      className="min-h-[40px] min-w-[40px] rounded-xl bg-white border border-[#FECACA] text-[#991B1B] flex items-center justify-center"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* Sticky Composer */}
        <footer className="border-t border-[#E8E3DC] bg-white px-3 sm:px-5 py-2.5 sm:py-3 shrink-0 space-y-2">
          {hasHealthSnapshot && (
            <div className="max-w-3xl mx-auto flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-[11px] sm:text-xs font-medium text-[#57534E] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeContext}
                  onChange={(e) => setIncludeContext(e.target.checked)}
                  className="w-4 h-4 rounded accent-[#0F766E]"
                />
                <span>
                  मेरा ताज़ा रिकॉर्ड जोड़ें
                  {latestHr ? ` · ${latestHr.bpm} BPM` : ''}
                  {latestBp ? ` · ${latestBp.systolic}/${latestBp.diastolic}` : ''}
                </span>
              </label>
              {inputText.length > 1500 && (
                <span className="text-[11px] font-mono-num text-[#B45309]">
                  {inputText.length}/{AI_CHAT_LIMITS.USER_MESSAGE_MAX}
                </span>
              )}
            </div>
          )}

          <form
            onSubmit={handleFormSubmit}
            className="max-w-3xl mx-auto flex items-end gap-2"
          >
            <textarea
              ref={textareaRef}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={handleKeyDown}
              rows={1}
              maxLength={AI_CHAT_LIMITS.USER_MESSAGE_MAX}
              enterKeyHint="send"
              placeholder={
                languageMode === 'hi_en'
                  ? 'अपना स्वास्थ्य सवाल लिखें (e.g. normal BP kya hai?)...'
                  : 'अपना स्वास्थ्य सवाल यहाँ लिखें...'
              }
              aria-label="अपना संदेश लिखें"
              className="flex-1 min-h-[46px] max-h-[128px] resize-none rounded-2xl border border-[#E8E3DC] bg-[#FAF9F7] px-3.5 py-2.5 text-[15px] text-[#1C1917] placeholder:text-[#78716C] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/30 focus:border-[#B91C1C] leading-snug"
            />

            {sending ? (
              <button
                type="button"
                onClick={stopGenerating}
                aria-label="उत्तर रोकें"
                className="min-h-[46px] px-4 rounded-2xl bg-[#57534E] text-white text-xs font-bold hover:bg-[#44403C] active:scale-[0.98] transition-all inline-flex items-center gap-1.5 shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span className="hidden sm:inline">रोकें</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!inputText.trim()}
                aria-label="संदेश भेजें"
                className="min-h-[46px] px-4 rounded-2xl bg-[#B91C1C] text-white text-sm font-bold hover:bg-[#991B1B] active:scale-[0.98] transition-all inline-flex items-center gap-1.5 shrink-0 disabled:opacity-45 disabled:hover:bg-[#B91C1C]"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">भेजें</span>
              </button>
            )}
          </form>

          <p className="max-w-3xl mx-auto text-[10px] sm:text-[11px] text-[#78716C] flex items-center justify-center gap-1.5 text-center">
            <ShieldAlert className="w-3 h-3 text-[#B91C1C] shrink-0" />
            <span>यह शैक्षिक स्वास्थ्य सहायता है, डॉक्टर के निदान का विकल्प नहीं। आपातकाल में 112 पर कॉल करें।</span>
          </p>
        </footer>
      </section>
    </div>
  );
};

import { useCallback, useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { parseApiJsonResponse, resolveApiUrl } from '../lib/apiUrl';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { safeTimestamp } from '../lib/healthUtils';
import {
  AI_CHAT_LIMITS,
  AiChatConversation,
  AiChatMessage,
  LanguageMode,
} from '../types/health';

const LOCAL_STORAGE_KEY = 'hr_rakshak_ai_conversations_v1';
const REQUEST_TIMEOUT_MS = 65000;

interface LocalStorePayload {
  conversations: AiChatConversation[];
  messagesByConv: Record<string, AiChatMessage[]>;
}

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`;
}

function sanitizeTitle(text: string): string {
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (!singleLine) return 'नई स्वास्थ्य चर्चा';
  if (singleLine.length <= 52) return singleLine;
  return `${singleLine.slice(0, 51).trim()}…`;
}

function sanitizePreview(text: string): string {
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= AI_CHAT_LIMITS.PREVIEW_MAX) return singleLine;
  return `${singleLine.slice(0, AI_CHAT_LIMITS.PREVIEW_MAX - 1).trim()}…`;
}

function loadLocalStore(): LocalStorePayload {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return { conversations: [], messagesByConv: {} };
    const parsed = JSON.parse(raw) as Partial<LocalStorePayload>;
    const conversations = Array.isArray(parsed.conversations)
      ? parsed.conversations.filter(
          (c): c is AiChatConversation =>
            Boolean(c && typeof c.id === 'string' && typeof c.title === 'string')
        )
      : [];
    const messagesByConv: Record<string, AiChatMessage[]> = {};
    if (parsed.messagesByConv && typeof parsed.messagesByConv === 'object') {
      for (const [convId, list] of Object.entries(parsed.messagesByConv)) {
        if (Array.isArray(list)) {
          messagesByConv[convId] = list.filter(
            (m): m is AiChatMessage =>
              Boolean(
                m &&
                  typeof m.id === 'string' &&
                  (m.role === 'user' || m.role === 'assistant') &&
                  typeof m.text === 'string'
              )
          );
        }
      }
    }
    conversations.sort((a, b) => safeTimestamp(b.updatedAtIso) - safeTimestamp(a.updatedAtIso));
    return { conversations, messagesByConv };
  } catch {
    return { conversations: [], messagesByConv: {} };
  }
}

function saveLocalStore(payload: LocalStorePayload): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function logListenerError(error: unknown, path: string): void {
  console.error(
    'AI Chat listener error:',
    JSON.stringify({
      error: error instanceof Error ? error.message : String(error),
      operationType: OperationType.LIST,
      path,
    })
  );
}

export interface UseAiChatOptions {
  user: User | null;
  languageMode: LanguageMode;
}

export interface SendMessageOptions {
  healthContext?: string;
}

export function useAiChat({ user, languageMode }: UseAiChatOptions) {
  const uid = user?.uid ?? null;
  const isCloudVerified = Boolean(user && user.emailVerified);

  const [conversations, setConversations] = useState<AiChatConversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [loadingConversations, setLoadingConversations] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<{
    text: string;
    healthContext?: string;
  } | null>(null);

  const localStoreRef = useRef<LocalStorePayload>({ conversations: [], messagesByConv: {} });
  const inFlightRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeConvIdRef = useRef<string | null>(null);
  const messagesRef = useRef<AiChatMessage[]>([]);
  const conversationsRef = useRef<AiChatConversation[]>([]);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    activeConvIdRef.current = activeConversationId;
  }, [activeConversationId]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  // Load conversations (Firestore for verified signed-in users, localStorage otherwise)
  useEffect(() => {
    setError(null);
    setLastFailedPrompt(null);

    if (!isCloudVerified || !uid) {
      const loaded = loadLocalStore();
      localStoreRef.current = loaded;
      setConversations(loaded.conversations);
      setLoadingConversations(false);
      if (loaded.conversations.length > 0) {
        const nextId = loaded.conversations[0].id;
        setActiveConversationId(nextId);
        setMessages(loaded.messagesByConv[nextId] ?? []);
      } else {
        setActiveConversationId(null);
        setMessages([]);
      }
      return;
    }

    setLoadingConversations(true);
    const convPath = `users/${uid}/aiConversations`;
    const convQuery = query(
      collection(db, convPath),
      where('uid', '==', uid),
      limit(AI_CHAT_LIMITS.MAX_CONVERSATIONS_QUERY)
    );

    const unsubscribe = onSnapshot(
      convQuery,
      (snapshot) => {
        const items: AiChatConversation[] = snapshot.docs.map((d) => {
          const data = d.data() as Omit<AiChatConversation, 'id'>;
          return {
            id: d.id,
            ...data,
          };
        });
        items.sort((a, b) => safeTimestamp(b.updatedAtIso) - safeTimestamp(a.updatedAtIso));
        setConversations(items);
        setLoadingConversations(false);

        setActiveConversationId((prev) => {
          if (prev && items.some((c) => c.id === prev)) return prev;
          return items[0]?.id ?? null;
        });
      },
      (err) => {
        logListenerError(err, convPath);
        setLoadingConversations(false);
      }
    );

    return () => unsubscribe();
  }, [isCloudVerified, uid]);

  // Load messages for the active conversation
  useEffect(() => {
    if (!activeConversationId) {
      setMessages([]);
      setLoadingMessages(false);
      return;
    }

    if (!isCloudVerified || !uid) {
      const list = localStoreRef.current.messagesByConv[activeConversationId] ?? [];
      setMessages([...list].sort((a, b) => safeTimestamp(a.createdAtIso) - safeTimestamp(b.createdAtIso)));
      setLoadingMessages(false);
      return;
    }

    setLoadingMessages(true);
    const msgPath = `users/${uid}/aiConversations/${activeConversationId}/messages`;
    const msgQuery = query(
      collection(db, msgPath),
      where('uid', '==', uid),
      limit(AI_CHAT_LIMITS.MAX_MESSAGES_QUERY)
    );

    const unsubscribe = onSnapshot(
      msgQuery,
      (snapshot) => {
        const items: AiChatMessage[] = snapshot.docs.map((d) => {
          const data = d.data() as Omit<AiChatMessage, 'id'>;
          return {
            id: d.id,
            ...data,
          };
        });
        items.sort((a, b) => safeTimestamp(a.createdAtIso) - safeTimestamp(b.createdAtIso));
        setMessages(items);
        setLoadingMessages(false);
      },
      (err) => {
        logListenerError(err, msgPath);
        setLoadingMessages(false);
      }
    );

    return () => unsubscribe();
  }, [activeConversationId, isCloudVerified, uid]);

  const stopGenerating = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    inFlightRef.current = false;
    setSending(false);
  }, []);

  const createNewChat = useCallback(() => {
    stopGenerating();
    setError(null);
    setLastFailedPrompt(null);
    setActiveConversationId(null);
    setMessages([]);
  }, [stopGenerating]);

  const selectConversation = useCallback(
    (conversationId: string) => {
      if (conversationId === activeConvIdRef.current) return;
      stopGenerating();
      setError(null);
      setLastFailedPrompt(null);
      setActiveConversationId(conversationId);
    },
    [stopGenerating]
  );

  const persistLocalUpdate = useCallback(
    (
      nextConversations: AiChatConversation[],
      nextMessagesByConv: Record<string, AiChatMessage[]>,
      focusConvId: string | null
    ) => {
      const sorted = [...nextConversations].sort(
        (a, b) => safeTimestamp(b.updatedAtIso) - safeTimestamp(a.updatedAtIso)
      );
      localStoreRef.current = {
        conversations: sorted,
        messagesByConv: nextMessagesByConv,
      };
      saveLocalStore(localStoreRef.current);
      setConversations(sorted);
      if (focusConvId === activeConvIdRef.current || focusConvId === null) {
        setMessages(focusConvId ? nextMessagesByConv[focusConvId] ?? [] : []);
      }
    },
    []
  );

  const deleteCloudMessagesForConversation = useCallback(
    async (userId: string, convId: string) => {
      const msgCol = collection(db, `users/${userId}/aiConversations/${convId}/messages`);
      const snapshot = await getDocs(query(msgCol, where('uid', '==', userId), limit(400)));
      if (snapshot.empty) return;
      const batch = writeBatch(db);
      snapshot.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    },
    []
  );

  const deleteConversation = useCallback(
    async (conversationId: string) => {
      stopGenerating();
      setError(null);

      if (!isCloudVerified || !uid) {
        const nextConvs = localStoreRef.current.conversations.filter((c) => c.id !== conversationId);
        const nextMsgs = { ...localStoreRef.current.messagesByConv };
        delete nextMsgs[conversationId];
        const nextActive =
          activeConvIdRef.current === conversationId ? nextConvs[0]?.id ?? null : activeConvIdRef.current;
        setActiveConversationId(nextActive);
        persistLocalUpdate(nextConvs, nextMsgs, nextActive);
        return;
      }

      const convDocPath = `users/${uid}/aiConversations/${conversationId}`;
      try {
        await deleteCloudMessagesForConversation(uid, conversationId);
        await deleteDoc(doc(db, convDocPath));
        if (activeConvIdRef.current === conversationId) {
          const remaining = conversationsRef.current.filter((c) => c.id !== conversationId);
          setActiveConversationId(remaining[0]?.id ?? null);
        }
      } catch (err) {
        setError('चैट हटाने में समस्या आई। कृपया पुनः प्रयास करें।');
        handleFirestoreError(err, OperationType.DELETE, convDocPath);
      }
    },
    [deleteCloudMessagesForConversation, isCloudVerified, persistLocalUpdate, stopGenerating, uid]
  );

  const clearActiveChat = useCallback(async () => {
    const convId = activeConvIdRef.current;
    stopGenerating();
    setError(null);
    setLastFailedPrompt(null);

    if (!convId) {
      setMessages([]);
      return;
    }

    if (!isCloudVerified || !uid) {
      const nowIso = new Date().toISOString();
      const nextConvs = localStoreRef.current.conversations.map((c) =>
        c.id === convId
          ? { ...c, lastMessagePreview: '', messageCount: 0, updatedAtIso: nowIso }
          : c
      );
      const nextMsgs = { ...localStoreRef.current.messagesByConv, [convId]: [] };
      persistLocalUpdate(nextConvs, nextMsgs, convId);
      return;
    }

    const convDocPath = `users/${uid}/aiConversations/${convId}`;
    try {
      await deleteCloudMessagesForConversation(uid, convId);
      const nowIso = new Date().toISOString();
      await updateDoc(doc(db, convDocPath), {
        lastMessagePreview: '',
        messageCount: 0,
        updatedAtIso: nowIso,
        updatedAt: serverTimestamp(),
      });
      setMessages([]);
    } catch (err) {
      setError('चैट साफ़ करने में समस्या आई। कृपया पुनः प्रयास करें।');
      handleFirestoreError(err, OperationType.UPDATE, convDocPath);
    }
  }, [deleteCloudMessagesForConversation, isCloudVerified, persistLocalUpdate, stopGenerating, uid]);

  const sendMessage = useCallback(
    async (
      rawText: string,
      options?: SendMessageOptions & { isRetry?: boolean }
    ): Promise<boolean> => {
      const text = rawText.trim();
      if (!text || inFlightRef.current) return false;

      if (text.length > AI_CHAT_LIMITS.USER_MESSAGE_MAX) {
        setError(`संदेश ${AI_CHAT_LIMITS.USER_MESSAGE_MAX} अक्षरों से छोटा होना चाहिए।`);
        return false;
      }

      inFlightRef.current = true;
      setSending(true);
      setError(null);
      setLastFailedPrompt(null);

      const nowIso = new Date().toISOString();
      const existingConvId = activeConvIdRef.current;
      const isRetry = Boolean(options?.isRetry && existingConvId);
      const isNewConversation = !existingConvId;
      const convId = existingConvId ?? makeSafeId('conv');
      const userMsgId = makeSafeId('msg');
      const ownerUid = uid ?? 'local';

      const baseMessages = isNewConversation ? [] : messagesRef.current;
      const historySource =
        isRetry && baseMessages.length > 0 && baseMessages[baseMessages.length - 1].role === 'user'
          ? baseMessages.slice(0, -1)
          : baseMessages;

      const priorHistory = historySource
        .slice(-AI_CHAT_LIMITS.MAX_HISTORY_TURNS)
        .map((m) => ({
          role: m.role,
          text: m.text.slice(0, 3000),
        }));

      const userMessage: AiChatMessage = {
        id: userMsgId,
        uid: ownerUid,
        conversationId: convId,
        role: 'user',
        text,
        createdAtIso: nowIso,
      };

      // Optimistically show user message and ensure conversation record exists
      if (isNewConversation) {
        setActiveConversationId(convId);
        activeConvIdRef.current = convId;
      }
      if (!isRetry) {
        setMessages((prev) => [...prev, userMessage]);
      }

      const existingTitle =
        conversationsRef.current.find((c) => c.id === convId)?.title || sanitizeTitle(text);
      const currentCount = isNewConversation ? 0 : baseMessages.length;

      if (!isRetry) {
        try {
          // Persist user message first so chat history survives refreshes even if network drops
          if (!isCloudVerified || !uid) {
            const prevConvs = localStoreRef.current.conversations;
            const convRecord: AiChatConversation = {
              id: convId,
              uid: 'local',
              title: isNewConversation ? sanitizeTitle(text) : existingTitle,
              lastMessagePreview: sanitizePreview(text),
              messageCount: currentCount + 1,
              updatedAtIso: nowIso,
            };
            const nextConvs = isNewConversation
              ? [convRecord, ...prevConvs]
              : prevConvs.map((c) => (c.id === convId ? convRecord : c));
            const nextMsgs = {
              ...localStoreRef.current.messagesByConv,
              [convId]: [...(localStoreRef.current.messagesByConv[convId] ?? []), userMessage],
            };
            persistLocalUpdate(nextConvs, nextMsgs, convId);
          } else {
            const convRef = doc(db, `users/${uid}/aiConversations/${convId}`);
            if (isNewConversation) {
              await setDoc(convRef, {
                uid,
                title: sanitizeTitle(text),
                lastMessagePreview: sanitizePreview(text),
                messageCount: 1,
                updatedAtIso: nowIso,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            } else {
              await updateDoc(convRef, {
                title: existingTitle,
                lastMessagePreview: sanitizePreview(text),
                messageCount: Math.min(500, currentCount + 1),
                updatedAtIso: nowIso,
                updatedAt: serverTimestamp(),
              });
            }
            const userMsgRef = doc(db, `users/${uid}/aiConversations/${convId}/messages/${userMsgId}`);
            await setDoc(userMsgRef, {
              uid,
              conversationId: convId,
              role: 'user',
              text: text.slice(0, AI_CHAT_LIMITS.MESSAGE_STORED_MAX),
              createdAtIso: nowIso,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (persistErr) {
          console.error('Failed to persist user chat message:', persistErr);
        }
      }

      // Send to secure server-side Gemini Interactions API endpoint
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

      try {
        const response = await fetch(resolveApiUrl('/api/chat'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            message: text,
            history: priorHistory,
            languageMode,
            healthContext: options?.healthContext?.slice(0, 600) || undefined,
          }),
        });

        const payload = await parseApiJsonResponse<{
          reply?: string;
          error?: string;
          createdAt?: string;
        }>(response, 'AI से उत्तर प्राप्त नहीं हो सका। कृपया पुनः प्रयास करें।');

        if (typeof payload.reply !== 'string' || !payload.reply.trim()) {
          throw new Error('AI से उत्तर प्राप्त नहीं हो सका। कृपया पुनः प्रयास करें।');
        }

        const assistantText = payload.reply.trim().slice(0, AI_CHAT_LIMITS.MESSAGE_STORED_MAX);
        const replyIso =
          typeof payload.createdAt === 'string' && payload.createdAt.length >= 10
            ? payload.createdAt
            : new Date().toISOString();
        const assistantMsgId = makeSafeId('msg');
        const assistantMessage: AiChatMessage = {
          id: assistantMsgId,
          uid: ownerUid,
          conversationId: convId,
          role: 'assistant',
          text: assistantText,
          createdAtIso: replyIso,
        };

        if (mountedRef.current && activeConvIdRef.current === convId) {
          setMessages((prev) => {
            if (prev.some((m) => m.id === assistantMsgId)) return prev;
            return [...prev, assistantMessage];
          });
        }

        const nextCount = isRetry ? currentCount + 1 : currentCount + 2;

        if (!isCloudVerified || !uid) {
          const prevConvs = localStoreRef.current.conversations;
          const prevConvMsgs = localStoreRef.current.messagesByConv[convId] ?? [userMessage];
          const nextMsgsList = prevConvMsgs.some((m) => m.id === assistantMsgId)
            ? prevConvMsgs
            : [...prevConvMsgs, assistantMessage];
          const nextConvs = prevConvs.map((c) =>
            c.id === convId
              ? {
                  ...c,
                  lastMessagePreview: sanitizePreview(assistantText),
                  messageCount: nextMsgsList.length,
                  updatedAtIso: replyIso,
                }
              : c
          );
          const nextMsgs = {
            ...localStoreRef.current.messagesByConv,
            [convId]: nextMsgsList,
          };
          persistLocalUpdate(nextConvs, nextMsgs, convId);
        } else {
          const msgRef = doc(db, `users/${uid}/aiConversations/${convId}/messages/${assistantMsgId}`);
          await setDoc(msgRef, {
            uid,
            conversationId: convId,
            role: 'assistant',
            text: assistantText,
            createdAtIso: replyIso,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          const convRef = doc(db, `users/${uid}/aiConversations/${convId}`);
          await updateDoc(convRef, {
            lastMessagePreview: sanitizePreview(assistantText),
            messageCount: Math.min(500, nextCount),
            updatedAtIso: replyIso,
            updatedAt: serverTimestamp(),
          });
        }

        return true;
      } catch (err) {
        if (!mountedRef.current) return false;
        const errName = err instanceof Error ? err.name : '';
        if (errName === 'AbortError') {
          setError('अनुरोध रद्द किया गया या समय सीमा समाप्त हो गई। कृपया पुनः प्रयास करें।');
        } else if (err instanceof TypeError) {
          setError('इंटरनेट कनेक्शन नहीं मिल पा रहा है। कृपया नेटवर्क जांचकर पुनः प्रयास करें।');
        } else {
          setError(
            err instanceof Error
              ? err.message
              : 'AI से उत्तर प्राप्त करने में त्रुटि हुई। कृपया पुनः प्रयास करें।'
          );
        }
        setLastFailedPrompt({
          text,
          healthContext: options?.healthContext,
        });
        return false;
      } finally {
        window.clearTimeout(timeoutId);
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        inFlightRef.current = false;
        if (mountedRef.current) {
          setSending(false);
        }
      }
    },
    [isCloudVerified, languageMode, persistLocalUpdate, uid]
  );

  const retryLastMessage = useCallback(async () => {
    if (!lastFailedPrompt || inFlightRef.current) return;
    const { text, healthContext } = lastFailedPrompt;
    await sendMessage(text, { healthContext, isRetry: true });
  }, [lastFailedPrompt, sendMessage]);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  return {
    conversations,
    activeConversationId,
    messages,
    loadingConversations,
    loadingMessages,
    sending,
    error,
    lastFailedPrompt,
    isCloudSynced: isCloudVerified,
    createNewChat,
    selectConversation,
    deleteConversation,
    clearActiveChat,
    sendMessage,
    retryLastMessage,
    stopGenerating,
    clearError,
  };
}

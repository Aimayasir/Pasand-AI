import express from 'express';
import { generateText, scrubKey } from '../llm.js';
import { getPreferencesByUserId } from '../models/preferencesModel.js';
import {
  addChatMessage,
  clearConversation,
  getOrCreateConversation,
  getRecentContextMessages,
  listMessages,
} from '../models/chatModel.js';
import {
  buildChatSystemPrompt,
  buildChatUserPrompt,
  detectLanguage,
  getFallbackChatReply,
  isRecipeOrAllergyQuery,
  retrieveMatchedRecipesForChat,
} from '../services/chatService.js';

const MAX_CHAT_MESSAGE_LENGTH = 1000;

export function createChatRouter({ getDb, requireAuth, chatRateLimiter, generateChatReply }) {
  const router = express.Router();
  router.use(requireAuth);

  router.get('/', (req, res) => {
    const db = getDb();
    const messages = listMessages(db, req.user.id, 50);
    return res.json({ messages });
  });

  router.delete('/', (req, res) => {
    const db = getDb();
    clearConversation(db, req.user.id);
    return res.json({ ok: true });
  });

  router.post('/', chatRateLimiter, async (req, res) => {
    const rawMessage = req.body?.message;
    if (typeof rawMessage !== 'string') {
      return res.status(400).json({ error: 'message must be a string.' });
    }

    const cleanMessage = rawMessage.trim();
    if (!cleanMessage) {
      return res.status(400).json({ error: 'Please enter a message.' });
    }
    if (cleanMessage.length > MAX_CHAT_MESSAGE_LENGTH) {
      return res.status(400).json({
        error: `Message is too long. Maximum ${MAX_CHAT_MESSAGE_LENGTH} characters allowed.`,
      });
    }

    const db = getDb();
    const language = detectLanguage(cleanMessage);
    const conversation = getOrCreateConversation(db, req.user.id);
    const recentHistory = getRecentContextMessages(db, conversation.id, 6);
    const preferences = getPreferencesByUserId(db, req.user.id);

    const isFoodQuery = isRecipeOrAllergyQuery(cleanMessage);
    const matchedRecipes = isFoodQuery
      ? retrieveMatchedRecipesForChat(db, cleanMessage, preferences, 5)
      : [];

    // Save user message
    addChatMessage(db, {
      conversationId: conversation.id,
      userId: req.user.id,
      role: 'user',
      content: cleanMessage,
      language,
    });

    const system = buildChatSystemPrompt({
      language,
      preferences,
      matchedRecipes,
      isFoodQuery,
      currentMessage: cleanMessage,
    });
    const userPrompt = buildChatUserPrompt({
      history: recentHistory,
      currentMessage: cleanMessage,
    });

    let replyText = '';
    let fallback = false;

    try {
      const llmFn =
        generateChatReply ||
        ((params) =>
          generateText({
            ...params,
            responseMimeType: 'text/plain',
          }));

      const rawReply = await llmFn({
        system,
        user: userPrompt,
        language,
        matchedRecipes,
        preferences,
        cleanMessage,
      });

      replyText = String(rawReply || '').trim();
      if (!replyText) {
        throw new Error('Empty chat reply');
      }
    } catch (err) {
      fallback = true;
      console.warn(
        JSON.stringify({
          event: 'chat_fallback',
          userId: req.user.id,
          language,
          message: scrubKey(err?.message || 'Chat LLM failed'),
        })
      );
      replyText = getFallbackChatReply(language, { matchedRecipes });
    }

    const assistantMsg = addChatMessage(db, {
      conversationId: conversation.id,
      userId: req.user.id,
      role: 'assistant',
      content: replyText,
      language,
    });

    return res.json({
      reply: replyText,
      language,
      fallback,
      matchedRecipesCount: matchedRecipes.length,
      message: assistantMsg,
    });
  });

  return router;
}

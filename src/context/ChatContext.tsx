import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import {
  ChatConversation,
  ChatMessage,
  NotificationItem,
  PendingChatIntent,
  Shop,
} from '../types';
import { useAuth } from './AuthContext';
import { useStore } from './StoreContext';
import { db, isFirebaseConfigured } from '../services/firebase/config';
import {
  DEFAULT_AUTO_REPLY_MESSAGE,
  getConversationId,
  registerUserPresence,
  ensureConversationInFirestore,
  subscribeToConversationsForUser,
  sendChatMessageInFirestore,
  markConversationReadInFirestore,
  saveShopAutoReplySettingsInFirestore,
} from '../services/firebase/chatService';

interface ChatContextType {
  customerConversations: ChatConversation[];
  sellerConversations: ChatConversation[];
  customerUnreadTotal: number;
  sellerUnreadTotal: number;
  customerInboxLoading: boolean;
  sellerInboxLoading: boolean;
  customerInboxError: string | null;
  sellerInboxError: string | null;
  activeCustomerConvId: string | null;
  setActiveCustomerConvId: (id: string | null) => void;
  activeSellerConvId: string | null;
  setActiveSellerConvId: (id: string | null) => void;
  pendingChatIntent: PendingChatIntent | null;
  clearPendingChatIntent: () => void;
  consumePendingChatIntent: () => Promise<boolean>;
  startConversationWithSeller: (intent: PendingChatIntent) => Promise<void>;
  openConversationFromNotification: (notif: NotificationItem) => void;
  sendMessage: (params: {
    conversation: ChatConversation;
    senderRole: 'customer' | 'seller';
    text: string;
    productContext?: { productId?: string; productTitle?: string };
  }) => Promise<{ success: boolean; error?: string }>;
  markConversationRead: (
    conversation: ChatConversation,
    viewerRole: 'customer' | 'seller',
    messages: ChatMessage[]
  ) => Promise<void>;
  saveAutoReplySettings: (
    shopId: string,
    enabled: boolean,
    message: string
  ) => Promise<{ success: boolean; error?: string }>;
  demoMessagesByConv: Record<string, ChatMessage[]>;
  isLiveChatMode: boolean;
}

const ChatContext = createContext<ChatContextType | undefined>(undefined);

const DEMO_CONVS_KEY = 'refero_demo_chat_conversations_v1';
const DEMO_MSGS_KEY = 'refero_demo_chat_messages_v1';

export const ChatProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser, realUserId, isAdminPreviewActive } = useAuth();
  const {
    shops,
    notifications,
    navigateTo,
    openAuthModal,
    showToast,
    updateShopPolicies,
    markNotificationAsRead,
  } = useStore();

  const isLiveChatMode = Boolean(isFirebaseConfigured() && db && !isAdminPreviewActive);

  const [customerConversations, setCustomerConversations] = useState<ChatConversation[]>([]);
  const [sellerConversations, setSellerConversations] = useState<ChatConversation[]>([]);
  const [customerInboxLoading, setCustomerInboxLoading] = useState<boolean>(false);
  const [sellerInboxLoading, setSellerInboxLoading] = useState<boolean>(false);
  const [customerInboxError, setCustomerInboxError] = useState<string | null>(null);
  const [sellerInboxError, setSellerInboxError] = useState<string | null>(null);

  const [activeCustomerConvId, setActiveCustomerConvId] = useState<string | null>(null);
  const [activeSellerConvId, setActiveSellerConvId] = useState<string | null>(null);
  const [pendingChatIntent, setPendingChatIntent] = useState<PendingChatIntent | null>(null);

  // Demo mode local messages fallback
  const [demoMessagesByConv, setDemoMessagesByConv] = useState<Record<string, ChatMessage[]>>(() => {
    try {
      const saved = localStorage.getItem(DEMO_MSGS_KEY);
      if (saved) return JSON.parse(saved);
    } catch {}
    return {};
  });

  // 1. Live RTDB presence registration strictly tied to genuine authenticated realUserId
  useEffect(() => {
    if (!realUserId || !isFirebaseConfigured()) {
      return;
    }
    const cleanupPresence = registerUserPresence(realUserId);
    return () => {
      cleanupPresence();
    };
  }, [realUserId]);

  // Determine if currentUser has seller ownership / shopkeeper privileges
  const isSellerCapable = useMemo(() => {
    if (!currentUser) return false;
    if (currentUser.role === 'shopkeeper') return true;
    return shops.some(
      (s) => s.ownerId === currentUser.id || (currentUser.shopId && s.id === currentUser.shopId)
    );
  }, [currentUser, shops]);

  // 2. Subscribe to Customer Conversations
  useEffect(() => {
    if (!currentUser) {
      setCustomerConversations([]);
      setCustomerInboxLoading(false);
      setCustomerInboxError(null);
      setActiveCustomerConvId(null);
      return;
    }

    if (!isLiveChatMode) {
      try {
        const stored = localStorage.getItem(DEMO_CONVS_KEY);
        const parsed: ChatConversation[] = stored ? JSON.parse(stored) : [];
        setCustomerConversations(parsed.filter((c) => c.customerId === currentUser.id));
      } catch {
        setCustomerConversations([]);
      }
      setCustomerInboxLoading(false);
      setCustomerInboxError(null);
      return;
    }

    setCustomerInboxLoading(true);
    setCustomerInboxError(null);

    const unsubscribe = subscribeToConversationsForUser(
      'customer',
      currentUser.id,
      (convs) => {
        setCustomerConversations(convs);
        setCustomerInboxLoading(false);
        setCustomerInboxError(null);
      },
      (errMsg) => {
        setCustomerInboxError(errMsg);
        setCustomerInboxLoading(false);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [currentUser?.id, isLiveChatMode]);

  // 3. Subscribe to Seller Conversations
  useEffect(() => {
    if (!currentUser || !isSellerCapable) {
      setSellerConversations([]);
      setSellerInboxLoading(false);
      setSellerInboxError(null);
      setActiveSellerConvId(null);
      return;
    }

    if (!isLiveChatMode) {
      try {
        const stored = localStorage.getItem(DEMO_CONVS_KEY);
        const parsed: ChatConversation[] = stored ? JSON.parse(stored) : [];
        setSellerConversations(
          parsed.filter(
            (c) =>
              c.sellerId === currentUser.id ||
              (currentUser.shopId && c.shopId === currentUser.shopId)
          )
        );
      } catch {
        setSellerConversations([]);
      }
      setSellerInboxLoading(false);
      setSellerInboxError(null);
      return;
    }

    setSellerInboxLoading(true);
    setSellerInboxError(null);

    const unsubscribe = subscribeToConversationsForUser(
      'seller',
      currentUser.id,
      (convs) => {
        setSellerConversations(convs);
        setSellerInboxLoading(false);
        setSellerInboxError(null);
      },
      (errMsg) => {
        setSellerInboxError(errMsg);
        setSellerInboxLoading(false);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [currentUser?.id, currentUser?.shopId, isSellerCapable, isLiveChatMode]);

  const customerUnreadTotal = useMemo(
    () => customerConversations.reduce((sum, c) => sum + (c.customerUnreadCount || 0), 0),
    [customerConversations]
  );

  const sellerUnreadTotal = useMemo(
    () => sellerConversations.reduce((sum, c) => sum + (c.sellerUnreadCount || 0), 0),
    [sellerConversations]
  );

  const persistDemoState = useCallback(
    (nextConvs: ChatConversation[], nextMsgs?: Record<string, ChatMessage[]>) => {
      try {
        localStorage.setItem(DEMO_CONVS_KEY, JSON.stringify(nextConvs));
        if (nextMsgs) {
          localStorage.setItem(DEMO_MSGS_KEY, JSON.stringify(nextMsgs));
        }
      } catch {}
    },
    []
  );

  const openOrCreateConversation = useCallback(
    async (intent: PendingChatIntent, userOverride?: NonNullable<typeof currentUser>) => {
      const actingUser = userOverride || currentUser;
      if (!actingUser) return;

      const targetShop: Shop | undefined = shops.find((s) => s.id === intent.shopId);
      if (!targetShop) {
        showToast('Could not locate this shop to start a conversation.', 'error');
        return;
      }

      if (targetShop.ownerId === actingUser.id) {
        showToast('You are the owner of this shop. Check your Seller Inbox for buyer messages.', 'info');
        navigateTo('shopkeeper_dashboard', { shopkeeperTab: 'chat' });
        return;
      }

      if (targetShop.status !== 'approved') {
        showToast('Messaging is currently available only for approved shops.', 'info');
        return;
      }

      try {
        if (isLiveChatMode) {
          const conv = await ensureConversationInFirestore({
            customer: actingUser,
            shop: targetShop,
            intent,
          });
          setActiveCustomerConvId(conv.id);
        } else {
          const convId = getConversationId(actingUser.id, targetShop.id);
          const nowIso = new Date().toISOString();
          let existingList: ChatConversation[] = [];
          try {
            const raw = localStorage.getItem(DEMO_CONVS_KEY);
            existingList = raw ? JSON.parse(raw) : [];
          } catch {}

          const idx = existingList.findIndex((c) => c.id === convId);
          let targetConv: ChatConversation;
          if (idx >= 0) {
            targetConv = {
              ...existingList[idx],
              ...(intent.productId
                ? {
                    contextProductId: intent.productId,
                    contextProductTitle: intent.productTitle,
                    contextProductImage: intent.productImage,
                    contextProductPrice: intent.productPrice,
                  }
                : {}),
              updatedAt: nowIso,
            };
            existingList[idx] = targetConv;
          } else {
            targetConv = {
              id: convId,
              customerId: actingUser.id,
              customerName: actingUser.fullName || actingUser.email,
              customerEmail: actingUser.email,
              sellerId: targetShop.ownerId,
              shopId: targetShop.id,
              shopName: targetShop.name,
              shopLogo: targetShop.logo,
              participants: [actingUser.id, targetShop.ownerId],
              contextProductId: intent.productId,
              contextProductTitle: intent.productTitle,
              contextProductImage: intent.productImage,
              contextProductPrice: intent.productPrice,
              lastMessage: '',
              lastMessageType: 'text',
              lastMessageSenderId: '',
              lastMessageAt: nowIso,
              customerUnreadCount: 0,
              sellerUnreadCount: 0,
              createdAt: nowIso,
              updatedAt: nowIso,
            };
            existingList = [targetConv, ...existingList];
          }
          persistDemoState(existingList);
          setCustomerConversations(existingList.filter((c) => c.customerId === actingUser.id));
          setActiveCustomerConvId(targetConv.id);
        }

        navigateTo('customer_dashboard', { customerTab: 'chat' });
      } catch (err: any) {
        console.error('Failed to start conversation:', err);
        showToast(err?.message || 'Unable to open chat conversation.', 'error');
      }
    },
    [currentUser, shops, isLiveChatMode, navigateTo, showToast, persistDemoState]
  );

  const startConversationWithSeller = useCallback(
    async (intent: PendingChatIntent) => {
      if (!currentUser) {
        setPendingChatIntent(intent);
        showToast('Please sign in to message this seller.', 'info');
        openAuthModal('login');
        return;
      }
      await openOrCreateConversation(intent);
    },
    [currentUser, openOrCreateConversation, openAuthModal, showToast]
  );

  const clearPendingChatIntent = useCallback(() => {
    setPendingChatIntent(null);
  }, []);

  const consumePendingChatIntent = useCallback(async (): Promise<boolean> => {
    if (!pendingChatIntent || !currentUser) return false;
    const intent = pendingChatIntent;
    setPendingChatIntent(null);
    await openOrCreateConversation(intent, currentUser);
    return true;
  }, [pendingChatIntent, currentUser, openOrCreateConversation]);

  // If user signs in right after AuthModal closes while pendingChatIntent was waiting
  useEffect(() => {
    if (currentUser && pendingChatIntent) {
      const intent = pendingChatIntent;
      setPendingChatIntent(null);
      openOrCreateConversation(intent, currentUser);
    }
  }, [currentUser?.id, pendingChatIntent, openOrCreateConversation]);

  const openConversationFromNotification = useCallback(
    (notif: NotificationItem) => {
      markNotificationAsRead(notif.id);
      const convId = notif.metadata?.conversationId as string | undefined;

      if (
        notif.link === 'shopkeeper_chat' ||
        (convId && sellerConversations.some((c) => c.id === convId))
      ) {
        if (convId) setActiveSellerConvId(convId);
        navigateTo('shopkeeper_dashboard', { shopkeeperTab: 'chat' });
        return;
      }

      if (convId) setActiveCustomerConvId(convId);
      navigateTo('customer_dashboard', { customerTab: 'chat' });
    },
    [markNotificationAsRead, sellerConversations, navigateTo]
  );

  const sendMessage = useCallback(
    async (params: {
      conversation: ChatConversation;
      senderRole: 'customer' | 'seller';
      text: string;
      productContext?: { productId?: string; productTitle?: string };
    }): Promise<{ success: boolean; error?: string }> => {
      if (!currentUser) {
        return { success: false, error: 'You must be signed in to send messages.' };
      }
      const trimmed = params.text.trim();
      if (!trimmed) {
        return { success: false, error: 'Please write a message before sending.' };
      }

      if (isLiveChatMode) {
        try {
          await sendChatMessageInFirestore({
            conversation: params.conversation,
            sender: currentUser,
            senderRole: params.senderRole,
            text: trimmed,
            productContext: params.productContext,
          });
          return { success: true };
        } catch (err: any) {
          console.error('Send message error:', err);
          return {
            success: false,
            error: err?.message || 'Failed to send message. Please check your connection.',
          };
        }
      }

      // Demo mode message persistence
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const msgId = `msg_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
      const msg: ChatMessage = {
        id: msgId,
        conversationId: params.conversation.id,
        senderId: currentUser.id,
        senderRole: params.senderRole,
        senderName:
          params.senderRole === 'seller'
            ? params.conversation.shopName
            : currentUser.fullName || 'Customer',
        type: 'text',
        text: trimmed,
        productId: params.productContext?.productId,
        productTitle: params.productContext?.productTitle,
        readByCustomer: params.senderRole === 'customer',
        readBySeller: params.senderRole === 'seller',
        createdAt: nowIso,
      };

      const existingMsgs = demoMessagesByConv[params.conversation.id] || [];
      let nextMsgsForConv = [...existingMsgs, msg];
      let latestText = trimmed;
      let latestType: ChatConversation['lastMessageType'] = 'text';
      let latestSenderId = currentUser.id;
      let latestAt = nowIso;
      let nextLastAutoReplyAt = params.conversation.lastAutoReplyAt;

      if (params.senderRole === 'customer') {
        const shop = shops.find((s) => s.id === params.conversation.shopId);
        const autoEnabled = shop?.autoReplyEnabled !== false;
        const lastAutoMs = nextLastAutoReplyAt ? new Date(nextLastAutoReplyAt).getTime() : 0;
        if (autoEnabled && nowMs - lastAutoMs >= 5 * 60 * 1000) {
          const replyText =
            shop?.autoReplyMessage?.trim() || DEFAULT_AUTO_REPLY_MESSAGE;
          const autoIso = new Date(nowMs + 5).toISOString();
          const autoMsg: ChatMessage = {
            id: `auto_${msgId}`,
            conversationId: params.conversation.id,
            senderId: 'system',
            senderRole: 'system',
            senderName: `${params.conversation.shopName} · Auto-Reply`,
            type: 'system_auto_reply',
            text: replyText,
            readByCustomer: true,
            readBySeller: false,
            triggerMessageId: msgId,
            createdAt: autoIso,
          };
          nextMsgsForConv = [...nextMsgsForConv, autoMsg];
          latestText = replyText;
          latestType = 'system_auto_reply';
          latestSenderId = 'system';
          latestAt = autoIso;
          nextLastAutoReplyAt = autoIso;
        }
      }

      const nextAllMsgs = {
        ...demoMessagesByConv,
        [params.conversation.id]: nextMsgsForConv,
      };
      setDemoMessagesByConv(nextAllMsgs);

      let storedConvs: ChatConversation[] = [];
      try {
        const raw = localStorage.getItem(DEMO_CONVS_KEY);
        storedConvs = raw ? JSON.parse(raw) : [];
      } catch {}

      const updatedConv: ChatConversation = {
        ...params.conversation,
        lastMessage: latestText,
        lastMessageType: latestType,
        lastMessageSenderId: latestSenderId,
        lastMessageAt: latestAt,
        lastAutoReplyAt: nextLastAutoReplyAt,
        customerUnreadCount:
          params.senderRole === 'seller'
            ? (params.conversation.customerUnreadCount || 0) + 1
            : 0,
        sellerUnreadCount:
          params.senderRole === 'customer'
            ? (params.conversation.sellerUnreadCount || 0) + 1
            : 0,
        updatedAt: latestAt,
      };

      const nextConvs = storedConvs.some((c) => c.id === updatedConv.id)
        ? storedConvs.map((c) => (c.id === updatedConv.id ? updatedConv : c))
        : [updatedConv, ...storedConvs];

      persistDemoState(nextConvs, nextAllMsgs);
      setCustomerConversations(nextConvs.filter((c) => c.customerId === currentUser.id));
      if (isSellerCapable) {
        setSellerConversations(
          nextConvs.filter(
            (c) =>
              c.sellerId === currentUser.id ||
              (currentUser.shopId && c.shopId === currentUser.shopId)
          )
        );
      }
      return { success: true };
    },
    [currentUser, isLiveChatMode, demoMessagesByConv, shops, persistDemoState, isSellerCapable]
  );

  const markConversationRead = useCallback(
    async (
      conversation: ChatConversation,
      viewerRole: 'customer' | 'seller',
      messages: ChatMessage[]
    ) => {
      if (!currentUser) return;

      const unreadChatNotifIds = notifications
        .filter(
          (n) =>
            !n.read &&
            n.type === 'chat' &&
            n.userId === currentUser.id &&
            n.metadata?.conversationId === conversation.id
        )
        .map((n) => n.id);

      unreadChatNotifIds.forEach((nid) => markNotificationAsRead(nid));

      if (isLiveChatMode) {
        await markConversationReadInFirestore({
          conversation,
          viewerRole,
          messages,
          unreadChatNotificationIds: unreadChatNotifIds,
        });
        return;
      }

      // Demo mode read receipt
      const convMsgs = demoMessagesByConv[conversation.id] || [];
      const updatedMsgs = convMsgs.map((m) =>
        viewerRole === 'customer'
          ? { ...m, readByCustomer: true }
          : { ...m, readBySeller: true }
      );
      const nextAllMsgs = { ...demoMessagesByConv, [conversation.id]: updatedMsgs };
      setDemoMessagesByConv(nextAllMsgs);

      let storedConvs: ChatConversation[] = [];
      try {
        const raw = localStorage.getItem(DEMO_CONVS_KEY);
        storedConvs = raw ? JSON.parse(raw) : [];
      } catch {}

      const nextConvs = storedConvs.map((c) => {
        if (c.id !== conversation.id) return c;
        return viewerRole === 'customer'
          ? { ...c, customerUnreadCount: 0 }
          : { ...c, sellerUnreadCount: 0 };
      });
      persistDemoState(nextConvs, nextAllMsgs);
      setCustomerConversations(nextConvs.filter((c) => c.customerId === currentUser.id));
      if (isSellerCapable) {
        setSellerConversations(
          nextConvs.filter(
            (c) =>
              c.sellerId === currentUser.id ||
              (currentUser.shopId && c.shopId === currentUser.shopId)
          )
        );
      }
    },
    [
      currentUser,
      notifications,
      markNotificationAsRead,
      isLiveChatMode,
      demoMessagesByConv,
      persistDemoState,
      isSellerCapable,
    ]
  );

  const saveAutoReplySettings = useCallback(
    async (
      shopId: string,
      enabled: boolean,
      message: string
    ): Promise<{ success: boolean; error?: string }> => {
      const trimmed = message.trim();
      if (enabled && !trimmed) {
        return {
          success: false,
          error: 'Auto-reply message cannot be empty when automatic reply is enabled.',
        };
      }
      if (trimmed.length > 500) {
        return {
          success: false,
          error: 'Auto-reply message must be 500 characters or fewer.',
        };
      }

      const finalMsg = trimmed || DEFAULT_AUTO_REPLY_MESSAGE;
      try {
        if (isLiveChatMode && db) {
          await saveShopAutoReplySettingsInFirestore(shopId, enabled, finalMsg);
        }
        await updateShopPolicies(shopId, {
          autoReplyEnabled: enabled,
          autoReplyMessage: finalMsg,
        });
        return { success: true };
      } catch (err: any) {
        return {
          success: false,
          error: err?.message || 'Could not save auto-reply settings.',
        };
      }
    },
    [isLiveChatMode, updateShopPolicies]
  );

  return (
    <ChatContext.Provider
      value={{
        customerConversations,
        sellerConversations,
        customerUnreadTotal,
        sellerUnreadTotal,
        customerInboxLoading,
        sellerInboxLoading,
        customerInboxError,
        sellerInboxError,
        activeCustomerConvId,
        setActiveCustomerConvId,
        activeSellerConvId,
        setActiveSellerConvId,
        pendingChatIntent,
        clearPendingChatIntent,
        consumePendingChatIntent,
        startConversationWithSeller,
        openConversationFromNotification,
        sendMessage,
        markConversationRead,
        saveAutoReplySettings,
        demoMessagesByConv,
        isLiveChatMode,
      }}
    >
      {children}
    </ChatContext.Provider>
  );
};

export const useChat = () => {
  const ctx = useContext(ChatContext);
  if (!ctx) {
    throw new Error('useChat must be used within a ChatProvider');
  }
  return ctx;
};

import {
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  query,
  where,
  orderBy,
  limit,
  limitToLast,
  onSnapshot,
  Unsubscribe,
} from 'firebase/firestore';
import {
  ref,
  onValue,
  onDisconnect,
  set,
  push,
  remove,
  get,
  serverTimestamp as rtdbServerTimestamp,
  DatabaseReference,
} from 'firebase/database';
import { db, auth, rtdb, isFirebaseConfigured, isRealtimeDbConfigured } from './config';
import { cleanUndefinedFields } from '../../utils/cleaners';
import {
  ChatConversation,
  ChatMessage,
  Shop,
  UserProfile,
  UserPresenceState,
  PendingChatIntent,
} from '../../types';

export const DEFAULT_AUTO_REPLY_MESSAGE =
  'Hello! Thank you for contacting our shop on REFERO. The seller is currently offline. Please leave your message or product question here, and the seller will reply as soon as they are back online.';

export const AUTO_REPLY_COOLDOWN_MS = 5 * 60 * 1000;

export function getConversationId(customerId: string, shopId: string): string {
  return `conv_${customerId}_${shopId}`;
}

/**
 * Registers multi-tab safe RTDB presence for an authenticated user.
 * Automatically clears this specific tab connection via onDisconnect().remove()
 * and cleans up cleanly upon sign-out or unmount.
 */
export function registerUserPresence(uid: string): () => void {
  if (!uid || !isFirebaseConfigured() || !isRealtimeDbConfigured() || !rtdb) {
    return () => {};
  }

  const database = rtdb;
  const connectedRef = ref(database, '.info/connected');
  const connectionsListRef = ref(database, `presence/${uid}/connections`);
  const lastChangedRef = ref(database, `presence/${uid}/lastChanged`);
  let activeConnRef: DatabaseReference | null = null;
  let isDisposed = false;

  const unsubConnected = onValue(
    connectedRef,
    (snap) => {
      if (isDisposed || snap.val() !== true) return;

      try {
        if (activeConnRef) {
          remove(activeConnRef).catch(() => {});
        }
        const nextConnRef = push(connectionsListRef);
        activeConnRef = nextConnRef;

        onDisconnect(nextConnRef)
          .remove()
          .catch(() => {});
        onDisconnect(lastChangedRef)
          .set(rtdbServerTimestamp())
          .catch(() => {});

        set(nextConnRef, {
          connectedAt: rtdbServerTimestamp(),
        }).catch((err) => {
          console.warn('RTDB presence write note:', err?.message || err);
        });
      } catch (err: any) {
        console.warn('RTDB presence setup note:', err?.message || err);
      }
    },
    (err) => {
      console.warn('RTDB .info/connected listener note:', err?.message || err);
    }
  );

  return () => {
    isDisposed = true;
    unsubConnected();
    if (activeConnRef) {
      const refToRemove = activeConnRef;
      activeConnRef = null;
      remove(refToRemove).catch(() => {});
      set(lastChangedRef, rtdbServerTimestamp()).catch(() => {});
    }
  };
}

/**
 * Subscribes to real-time Online/Offline status for any target user UID (e.g., sellerId).
 */
export function subscribeToUserPresence(
  uid: string,
  onUpdate: (state: UserPresenceState) => void
): () => void {
  if (!uid || !isFirebaseConfigured() || !isRealtimeDbConfigured() || !rtdb) {
    onUpdate({ isOnline: false, status: 'unavailable', lastChanged: null });
    return () => {};
  }

  const userPresenceRef = ref(rtdb, `presence/${uid}`);
  const unsub = onValue(
    userPresenceRef,
    (snap) => {
      const val = snap.val();
      const connections = val?.connections;
      const isOnline = Boolean(
        connections && typeof connections === 'object' && Object.keys(connections).length > 0
      );
      onUpdate({
        isOnline,
        status: isOnline ? 'online' : 'offline',
        lastChanged: typeof val?.lastChanged === 'number' ? val.lastChanged : null,
      });
    },
    (err) => {
      console.warn('RTDB presence read note:', err?.message || err);
      onUpdate({ isOnline: false, status: 'unavailable', lastChanged: null });
    }
  );

  return () => unsub();
}

/**
 * Reads a seller's live RTDB presence once (with timeout fallback so messaging is never blocked).
 */
export async function checkSellerPresenceOnce(uid: string): Promise<UserPresenceState> {
  if (!uid || !isFirebaseConfigured() || !isRealtimeDbConfigured() || !rtdb) {
    return { isOnline: false, status: 'unavailable', lastChanged: null };
  }

  try {
    const presenceRef = ref(rtdb, `presence/${uid}`);
    const snap = await Promise.race([
      get(presenceRef),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('RTDB presence check timeout')), 3000)
      ),
    ]);
    const val = snap.val();
    const connections = val?.connections;
    const isOnline = Boolean(
      connections && typeof connections === 'object' && Object.keys(connections).length > 0
    );
    return {
      isOnline,
      status: isOnline ? 'online' : 'offline',
      lastChanged: typeof val?.lastChanged === 'number' ? val.lastChanged : null,
    };
  } catch (err: any) {
    console.warn('RTDB one-shot presence note:', err?.message || err);
    return { isOnline: false, status: 'unavailable', lastChanged: null };
  }
}

/**
 * Creates or retrieves a deterministic conversation between a customer and a shop.
 */
export async function ensureConversationInFirestore(params: {
  customer: UserProfile;
  shop: Shop;
  intent?: PendingChatIntent | null;
}): Promise<ChatConversation> {
  const { customer, shop, intent } = params;
  if (!isFirebaseConfigured() || !db) {
    throw new Error('Firebase Firestore is not configured.');
  }
  const activeDb = db;
  const actingCustomerId = auth?.currentUser?.uid || customer.id;
  const convId = getConversationId(actingCustomerId, shop.id);
  const convRef = doc(activeDb, 'conversations', convId);
  const nowIso = new Date().toISOString();

  // Safely check if conversation already exists (handles rules where resource == null on getDoc)
  try {
    const existingSnap = await getDoc(convRef);
    if (existingSnap.exists()) {
      const existingData = { id: existingSnap.id, ...existingSnap.data() } as ChatConversation;
      if (intent?.productId && existingData.contextProductId !== intent.productId) {
        const ctxUpdates = cleanUndefinedFields({
          contextProductId: intent.productId,
          contextProductTitle: intent.productTitle,
          contextProductImage: intent.productImage,
          contextProductPrice: intent.productPrice,
          updatedAt: nowIso,
        });
        await updateDoc(convRef, ctxUpdates).catch(() => {});
        return { ...existingData, ...ctxUpdates };
      }
      return existingData;
    }
  } catch (getErr: any) {
    if (getErr?.code !== 'permission-denied') {
      throw getErr;
    }
    // Proceed to shop check and deterministic creation
  }

  // Fetch authoritative Firestore shop doc so sellerId & status match firestore.rules exactly
  let shopSnap;
  try {
    shopSnap = await getDoc(doc(activeDb, 'shops', shop.id));
  } catch (shopErr: any) {
    if (shopErr?.code === 'permission-denied') {
      const notFoundErr = new Error('SHOP_NOT_IN_FIRESTORE');
      (notFoundErr as any).code = 'shop-not-in-firestore';
      throw notFoundErr;
    }
    throw shopErr;
  }

  if (!shopSnap.exists()) {
    const notFoundErr = new Error('SHOP_NOT_IN_FIRESTORE');
    (notFoundErr as any).code = 'shop-not-in-firestore';
    throw notFoundErr;
  }
  const authoritativeShop = { id: shopSnap.id, ...shopSnap.data() } as Shop;
  const sellerId = authoritativeShop.ownerId || shop.ownerId;
  if (!sellerId) {
    throw new Error('This shop does not have a valid seller owner configured yet.');
  }
  if (sellerId === actingCustomerId) {
    const selfErr = new Error('SELF_SHOP_CHAT');
    (selfErr as any).code = 'self-shop-chat';
    throw selfErr;
  }

  const newConv: ChatConversation = cleanUndefinedFields({
    id: convId,
    customerId: actingCustomerId,
    customerName: customer.fullName || customer.email.split('@')[0] || 'Customer',
    customerEmail: customer.email,
    customerAvatar: customer.avatarUrl,
    sellerId,
    shopId: authoritativeShop.id,
    shopName: authoritativeShop.name || shop.name,
    shopLogo: authoritativeShop.logo || shop.logo,
    participants: [actingCustomerId, sellerId],
    contextProductId: intent?.productId,
    contextProductTitle: intent?.productTitle,
    contextProductImage: intent?.productImage,
    contextProductPrice: intent?.productPrice,
    lastMessage: '',
    lastMessageType: 'text',
    lastMessageSenderId: '',
    lastMessageAt: nowIso,
    customerUnreadCount: 0,
    sellerUnreadCount: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  await setDoc(convRef, newConv);
  return newConv;
}

/**
 * Subscribes to conversations for Customer or Seller Inbox with automatic fallback
 * if composite Firestore indexes have not been deployed yet.
 */
export function subscribeToConversationsForUser(
  role: 'customer' | 'seller',
  uid: string,
  onData: (conversations: ChatConversation[]) => void,
  onError: (message: string) => void
): () => void {
  if (!uid || !isFirebaseConfigured() || !db) {
    onData([]);
    return () => {};
  }

  const activeDb = db;
  const fieldName = role === 'customer' ? 'customerId' : 'sellerId';
  let activeUnsub: Unsubscribe | null = null;
  let fallbackUsed = false;

  const sortConversations = (docs: ChatConversation[]) =>
    docs.sort(
      (a, b) => new Date(b.lastMessageAt || b.createdAt).getTime() - new Date(a.lastMessageAt || a.createdAt).getTime()
    );

  const attachListener = (useOrderBy: boolean) => {
    const q = useOrderBy
      ? query(
          collection(activeDb, 'conversations'),
          where(fieldName, '==', uid),
          orderBy('lastMessageAt', 'desc'),
          limit(50)
        )
      : query(
          collection(activeDb, 'conversations'),
          where(fieldName, '==', uid),
          limit(50)
        );

    activeUnsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as ChatConversation);
        onData(sortConversations(list));
      },
      (err: any) => {
        if (
          useOrderBy &&
          !fallbackUsed &&
          (err?.code === 'failed-precondition' || String(err?.message || '').includes('index'))
        ) {
          fallbackUsed = true;
          if (activeUnsub) activeUnsub();
          attachListener(false);
          return;
        }
        onError(err?.message || 'Could not load conversations.');
      }
    );
  };

  attachListener(true);

  return () => {
    if (activeUnsub) activeUnsub();
  };
}

/**
 * Subscribes to real-time messages in a specific conversation with limitToLast pagination.
 */
export function subscribeToConversationMessages(
  conversationId: string,
  messageLimit: number,
  onData: (messages: ChatMessage[]) => void,
  onError: (message: string) => void
): () => void {
  if (!conversationId || !isFirebaseConfigured() || !db) {
    onData([]);
    return () => {};
  }

  const q = query(
    collection(db, 'conversations', conversationId, 'messages'),
    orderBy('createdAt', 'asc'),
    limitToLast(messageLimit)
  );

  const unsub = onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as ChatMessage);
      onData(list);
    },
    (err: any) => {
      onError(err?.message || 'Could not load chat messages.');
    }
  );

  return () => unsub();
}

/**
 * Sends a text message to Firestore, creates a notification for the counterparty,
 * and triggers a rule-based automatic reply if a customer writes while the seller is offline.
 */
export async function sendChatMessageInFirestore(params: {
  conversation: ChatConversation;
  sender: UserProfile;
  senderRole: 'customer' | 'seller';
  text: string;
  productContext?: { productId?: string; productTitle?: string };
}): Promise<{
  sentMessage: ChatMessage;
  autoReplyMessage?: ChatMessage;
  sellerPresence?: UserPresenceState;
}> {
  if (!isFirebaseConfigured() || !db) {
    throw new Error('Firebase Firestore is not configured.');
  }

  const activeDb = db;
  const trimmedText = params.text.trim();
  if (!trimmedText) {
    throw new Error('Message cannot be empty.');
  }
  if (trimmedText.length > 2000) {
    throw new Error('Message must be 2000 characters or fewer.');
  }

  const { conversation, sender, senderRole, productContext } = params;
  const actingSenderId = auth?.currentUser?.uid || sender.id;
  const convRef = doc(activeDb, 'conversations', conversation.id);
  const msgRef = doc(collection(activeDb, 'conversations', conversation.id, 'messages'));
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const latestConvSnap = await getDoc(convRef);
  const latestConv = latestConvSnap.exists()
    ? ({ id: latestConvSnap.id, ...latestConvSnap.data() } as ChatConversation)
    : conversation;

  const sentMessage: ChatMessage = cleanUndefinedFields({
    id: msgRef.id,
    conversationId: conversation.id,
    senderId: actingSenderId,
    senderRole,
    senderName:
      senderRole === 'seller'
        ? conversation.shopName
        : sender.fullName || sender.email.split('@')[0] || 'Customer',
    type: 'text',
    text: trimmedText,
    productId: productContext?.productId,
    productTitle: productContext?.productTitle,
    readByCustomer: senderRole === 'customer',
    readBySeller: senderRole === 'seller',
    createdAt: nowIso,
  });

  await setDoc(msgRef, sentMessage);

  const nextCustomerUnread =
    senderRole === 'seller' ? (latestConv.customerUnreadCount || 0) + 1 : 0;
  const nextSellerUnread =
    senderRole === 'customer' ? (latestConv.sellerUnreadCount || 0) + 1 : 0;

  await updateDoc(convRef, {
    lastMessage: trimmedText,
    lastMessageType: 'text',
    lastMessageSenderId: actingSenderId,
    lastMessageAt: nowIso,
    customerUnreadCount: nextCustomerUnread,
    sellerUnreadCount: nextSellerUnread,
    updatedAt: nowIso,
  });

  // Dispatch in-app notification strictly to the receiving party (never notify sender)
  const recipientId = senderRole === 'customer' ? latestConv.sellerId : latestConv.customerId;
  if (recipientId && recipientId !== actingSenderId) {
    const notifId = `notif_chat_${msgRef.id}`;
    const previewSnippet =
      trimmedText.length > 90 ? `${trimmedText.slice(0, 87)}...` : trimmedText;
    await setDoc(doc(activeDb, 'notifications', notifId), {
      id: notifId,
      userId: recipientId,
      title:
        senderRole === 'customer'
          ? `New message from ${sentMessage.senderName}`
          : `New reply from ${latestConv.shopName}`,
      message: previewSnippet,
      type: 'chat',
      link: senderRole === 'customer' ? 'shopkeeper_chat' : 'customer_chat',
      read: false,
      metadata: {
        conversationId: conversation.id,
        shopId: latestConv.shopId,
        shopName: latestConv.shopName,
        senderId: actingSenderId,
        senderName: sentMessage.senderName,
        messageId: msgRef.id,
      },
      createdAt: nowIso,
    }).catch((err) => {
      console.warn('Chat notification write note:', err?.message || err);
    });
  }

  // Rule-based automatic reply when customer sends a message and seller is offline in RTDB
  if (senderRole === 'customer') {
    try {
      const sellerPresence = await checkSellerPresenceOnce(latestConv.sellerId);
      const lastAutoReplyMs = latestConv.lastAutoReplyAt
        ? new Date(latestConv.lastAutoReplyAt).getTime()
        : 0;
      const withinCooldown = lastAutoReplyMs > 0 && nowMs - lastAutoReplyMs < AUTO_REPLY_COOLDOWN_MS;

      if (sellerPresence.status === 'offline' && !withinCooldown) {
        const shopSnap = await getDoc(doc(activeDb, 'shops', latestConv.shopId));
        if (shopSnap.exists()) {
          const shopData = shopSnap.data() as Shop;
          const isAutoReplyEnabled = shopData.autoReplyEnabled !== false;
          if (isAutoReplyEnabled) {
            const replyText =
              typeof shopData.autoReplyMessage === 'string' &&
              shopData.autoReplyMessage.trim().length > 0
                ? shopData.autoReplyMessage
                : DEFAULT_AUTO_REPLY_MESSAGE;

            const autoIso = new Date(nowMs + 5).toISOString();
            const autoMsgId = `auto_${msgRef.id}`;
            const autoMsgRef = doc(
              activeDb,
              'conversations',
              conversation.id,
              'messages',
              autoMsgId
            );

            const autoReplyMessage: ChatMessage = {
              id: autoMsgId,
              conversationId: conversation.id,
              senderId: 'system',
              senderRole: 'system',
              senderName: `${shopData.name || latestConv.shopName} · Auto-Reply`,
              type: 'system_auto_reply',
              text: replyText,
              readByCustomer: true,
              readBySeller: false,
              triggerMessageId: msgRef.id,
              createdAt: autoIso,
            };

            await setDoc(autoMsgRef, autoReplyMessage);
            await updateDoc(convRef, {
              lastMessage: replyText,
              lastMessageType: 'system_auto_reply',
              lastMessageSenderId: 'system',
              lastMessageAt: autoIso,
              lastAutoReplyAt: autoIso,
              lastAutoReplyTriggerMsgId: msgRef.id,
              updatedAt: autoIso,
            });

            return { sentMessage, autoReplyMessage, sellerPresence };
          }
        }
      }
      return { sentMessage, sellerPresence };
    } catch (autoErr: any) {
      console.warn('Auto-reply execution note:', autoErr?.message || autoErr);
    }
  }

  return { sentMessage };
}

/**
 * Resets unread count for the viewer and marks incoming unread messages & chat notifications read.
 */
export async function markConversationReadInFirestore(params: {
  conversation: ChatConversation;
  viewerRole: 'customer' | 'seller';
  messages: ChatMessage[];
  unreadChatNotificationIds: string[];
}): Promise<void> {
  if (!isFirebaseConfigured() || !db) return;
  const activeDb = db;
  const { conversation, viewerRole, messages, unreadChatNotificationIds } = params;

  const updates: Promise<any>[] = [];

  if (viewerRole === 'customer' && conversation.customerUnreadCount > 0) {
    updates.push(
      updateDoc(doc(activeDb, 'conversations', conversation.id), {
        customerUnreadCount: 0,
        updatedAt: new Date().toISOString(),
      }).catch(() => {})
    );
  } else if (viewerRole === 'seller' && conversation.sellerUnreadCount > 0) {
    updates.push(
      updateDoc(doc(activeDb, 'conversations', conversation.id), {
        sellerUnreadCount: 0,
        updatedAt: new Date().toISOString(),
      }).catch(() => {})
    );
  }

  messages.forEach((m) => {
    if (viewerRole === 'customer' && !m.readByCustomer) {
      updates.push(
        updateDoc(doc(activeDb, 'conversations', conversation.id, 'messages', m.id), {
          readByCustomer: true,
        }).catch(() => {})
      );
    } else if (viewerRole === 'seller' && !m.readBySeller) {
      updates.push(
        updateDoc(doc(activeDb, 'conversations', conversation.id, 'messages', m.id), {
          readBySeller: true,
        }).catch(() => {})
      );
    }
  });

  unreadChatNotificationIds.forEach((nid) => {
    updates.push(
      updateDoc(doc(activeDb, 'notifications', nid), { read: true }).catch(() => {})
    );
  });

  if (updates.length > 0) {
    await Promise.all(updates);
  }
}

/**
 * Persists seller auto-reply configuration onto shops/{shopId}.
 */
export async function saveShopAutoReplySettingsInFirestore(
  shopId: string,
  autoReplyEnabled: boolean,
  autoReplyMessage: string
): Promise<void> {
  if (!isFirebaseConfigured() || !db) return;
  await updateDoc(doc(db, 'shops', shopId), {
    autoReplyEnabled,
    autoReplyMessage,
    updatedAt: new Date().toISOString(),
  });
}

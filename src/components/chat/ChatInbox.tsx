import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ChatConversation,
  ChatMessage,
  UserPresenceState,
} from '../../types';
import { useChat } from '../../context/ChatContext';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import {
  subscribeToConversationMessages,
  subscribeToUserPresence,
} from '../../services/firebase/chatService';
import { formatBDT } from '../../utils/formatters';
import { resolveProductImage, IMAGE_ASSETS } from '../../utils/imageAssets';
import {
  MessageSquare,
  Send,
  Search,
  ArrowLeft,
  Store,
  User,
  Bot,
  Check,
  CheckCheck,
  ExternalLink,
  AlertCircle,
  Loader2,
  ChevronUp,
} from 'lucide-react';

interface ChatInboxProps {
  mode: 'customer' | 'seller';
  selectedShopIdFilter?: string;
}

const formatShortChatTime = (iso?: string): string => {
  if (!iso) return '';
  const date = new Date(iso);
  if (isNaN(date.getTime())) return '';
  const now = new Date();
  const isSameDay =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  if (isSameDay) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
};

const ConversationListPresenceDot: React.FC<{ userId: string }> = ({ userId }) => {
  const [presence, setPresence] = useState<UserPresenceState>({
    isOnline: false,
    status: 'unavailable',
  });

  useEffect(() => {
    if (!userId) return;
    return subscribeToUserPresence(userId, setPresence);
  }, [userId]);

  if (presence.status === 'unavailable') return null;

  return (
    <span
      className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white ${
        presence.isOnline ? 'bg-emerald-500' : 'bg-slate-400'
      }`}
      title={presence.isOnline ? 'Online' : 'Offline'}
    />
  );
};

export const ChatInbox: React.FC<ChatInboxProps> = ({ mode, selectedShopIdFilter }) => {
  const { currentUser } = useAuth();
  const { shops, navigateTo } = useStore();
  const {
    customerConversations,
    sellerConversations,
    customerInboxLoading,
    sellerInboxLoading,
    customerInboxError,
    sellerInboxError,
    activeCustomerConvId,
    setActiveCustomerConvId,
    activeSellerConvId,
    setActiveSellerConvId,
    sendMessage,
    markConversationRead,
    demoMessagesByConv,
    isLiveChatMode,
    isDemoFallbackConversation,
  } = useChat();

  const conversations = mode === 'customer' ? customerConversations : sellerConversations;
  const isLoading = mode === 'customer' ? customerInboxLoading : sellerInboxLoading;
  const inboxError = mode === 'customer' ? customerInboxError : sellerInboxError;
  const activeConvId = mode === 'customer' ? activeCustomerConvId : activeSellerConvId;
  const setActiveConvId = mode === 'customer' ? setActiveCustomerConvId : setActiveSellerConvId;

  const [searchTerm, setSearchTerm] = useState('');
  const [shopFilter, setShopFilter] = useState<string>(selectedShopIdFilter || 'all');
  const [mobileView, setMobileView] = useState<'list' | 'thread'>(activeConvId ? 'thread' : 'list');
  const [messageLimit, setMessageLimit] = useState<number>(30);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState<boolean>(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [composerText, setComposerText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [counterpartyPresence, setCounterpartyPresence] = useState<UserPresenceState>({
    isOnline: false,
    status: 'unavailable',
  });

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const prevConvIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (selectedShopIdFilter) {
      setShopFilter(selectedShopIdFilter);
    }
  }, [selectedShopIdFilter]);

  const ownedShops = useMemo(() => {
    if (!currentUser || mode !== 'seller') return [];
    return shops.filter(
      (s) => s.ownerId === currentUser.id || (currentUser.shopId && s.id === currentUser.shopId)
    );
  }, [shops, currentUser, mode]);

  const filteredConversations = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return conversations.filter((conv) => {
      if (mode === 'seller' && shopFilter !== 'all' && conv.shopId !== shopFilter) {
        return false;
      }
      if (!q) return true;
      return (
        conv.shopName.toLowerCase().includes(q) ||
        conv.customerName.toLowerCase().includes(q) ||
        (conv.lastMessage || '').toLowerCase().includes(q) ||
        (conv.contextProductTitle || '').toLowerCase().includes(q)
      );
    });
  }, [conversations, searchTerm, mode, shopFilter]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConvId) || null,
    [conversations, activeConvId]
  );

  // Auto-select first conversation on desktop if none selected
  useEffect(() => {
    if (!activeConvId && filteredConversations.length > 0) {
      setActiveConvId(filteredConversations[0].id);
    }
  }, [filteredConversations, activeConvId, setActiveConvId]);

  useEffect(() => {
    if (activeConvId && prevConvIdRef.current !== activeConvId) {
      setMessageLimit(30);
      setSendError(null);
      prevConvIdRef.current = activeConvId;
    }
  }, [activeConvId]);

  // Subscribe to real-time messages for the active conversation
  useEffect(() => {
    if (!activeConversation) {
      setMessages([]);
      setMessagesLoading(false);
      setMessagesError(null);
      return;
    }

    if (isDemoFallbackConversation(activeConversation.id)) {
      const demoMsgs = demoMessagesByConv[activeConversation.id] || [];
      setMessages(demoMsgs.slice(-messageLimit));
      setMessagesLoading(false);
      setMessagesError(null);
      return;
    }

    setMessagesLoading(true);
    setMessagesError(null);

    const unsubscribe = subscribeToConversationMessages(
      activeConversation.id,
      messageLimit,
      (list) => {
        setMessages(list);
        setMessagesLoading(false);
        setMessagesError(null);
      },
      (errMsg) => {
        setMessagesError(errMsg);
        setMessagesLoading(false);
      }
    );

    return () => unsubscribe();
  }, [
    activeConversation?.id,
    messageLimit,
    isDemoFallbackConversation,
    demoMessagesByConv,
  ]);

  // Subscribe to counterparty live RTDB presence
  useEffect(() => {
    if (!activeConversation) {
      setCounterpartyPresence({ isOnline: false, status: 'unavailable' });
      return;
    }
    const targetUid =
      mode === 'customer' ? activeConversation.sellerId : activeConversation.customerId;
    if (isDemoFallbackConversation(activeConversation.id)) {
      setCounterpartyPresence({
        isOnline: mode === 'seller',
        status: mode === 'seller' ? 'online' : 'offline',
      });
      return;
    }
    return subscribeToUserPresence(targetUid, setCounterpartyPresence);
  }, [
    activeConversation?.id,
    activeConversation?.sellerId,
    activeConversation?.customerId,
    mode,
    isDemoFallbackConversation,
  ]);

  // Mark messages & conversation unread count as read when viewing thread
  useEffect(() => {
    if (!activeConversation || messages.length === 0) return;
    const hasUnreadCount =
      mode === 'customer'
        ? activeConversation.customerUnreadCount > 0
        : activeConversation.sellerUnreadCount > 0;
    const hasUnreadMsg = messages.some((m) =>
      mode === 'customer' ? !m.readByCustomer : !m.readBySeller
    );
    if (hasUnreadCount || hasUnreadMsg) {
      markConversationRead(activeConversation, mode, messages);
    }
  }, [activeConversation, messages, mode, markConversationRead]);

  // Auto-scroll to latest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length, activeConversation?.id]);

  const activeShop = activeConversation
    ? shops.find((s) => s.id === activeConversation.shopId)
    : null;
  const isShopAutoReplyOn = activeShop ? activeShop.autoReplyEnabled !== false : true;

  const handleSelectConversation = (conv: ChatConversation) => {
    setActiveConvId(conv.id);
    setMobileView('thread');
  };

  const handleSendSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeConversation || isSending) return;
    const trimmed = composerText.trim();
    if (!trimmed) return;

    setIsSending(true);
    setSendError(null);

    const res = await sendMessage({
      conversation: activeConversation,
      senderRole: mode,
      text: trimmed,
      productContext: activeConversation.contextProductId
        ? {
            productId: activeConversation.contextProductId,
            productTitle: activeConversation.contextProductTitle,
          }
        : undefined,
    });

    setIsSending(false);
    if (res.success) {
      setComposerText('');
    } else {
      setSendError(res.error || 'Could not send message.');
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendSubmit();
    }
  };

  if (!currentUser) return null;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[560px] max-h-[700px]">
      {/* LEFT PANE: CONVERSATIONS LIST */}
      <div
        className={`lg:col-span-4 border-r border-slate-200 flex flex-col bg-slate-50/50 min-h-0 ${
          mobileView === 'thread' ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="p-4 border-b border-slate-200 bg-white space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#F47B44]" />
              <h3 className="text-sm font-bold text-[#142B4A]">
                {mode === 'customer' ? 'My Shop Messages' : 'Customer Inquiries'}
              </h3>
            </div>
            <span className="text-[11px] font-mono font-semibold text-slate-500">
              {conversations.length} chat{conversations.length !== 1 ? 's' : ''}
            </span>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={
                mode === 'customer'
                  ? 'Search shop or message...'
                  : 'Search customer or message...'
              }
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-hidden focus:border-[#142B4A]"
            />
          </div>

          {mode === 'seller' && ownedShops.length > 1 && (
            <select
              value={shopFilter}
              onChange={(e) => setShopFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 font-medium focus:outline-hidden focus:border-[#142B4A]"
            >
              <option value="all">All Owned Shops ({ownedShops.length})</option>
              {ownedShops.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {isLoading ? (
            <div className="p-8 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
              <Loader2 className="w-5 h-5 text-[#142B4A] animate-spin" />
              <span>Loading conversations...</span>
            </div>
          ) : inboxError ? (
            <div className="p-4 m-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{inboxError}</span>
            </div>
          ) : filteredConversations.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <MessageSquare className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-xs font-bold text-[#142B4A]">
                {searchTerm ? 'No matching conversations' : 'No conversations yet'}
              </p>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                {mode === 'customer'
                  ? 'Tap "Message Seller" on any product, shop profile, or order to ask a vendor questions directly.'
                  : 'Customer questions from your storefront and products will appear here in real time.'}
              </p>
              {mode === 'customer' && !searchTerm && (
                <button
                  type="button"
                  onClick={() => navigateTo('products')}
                  className="mt-2 px-3.5 py-1.5 bg-[#142B4A] text-white text-[11px] font-semibold rounded-lg hover:bg-[#1E3A5F] transition-colors cursor-pointer"
                >
                  Browse Products
                </button>
              )}
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const isSelected = conv.id === activeConversation?.id;
              const unreadCount =
                mode === 'customer' ? conv.customerUnreadCount : conv.sellerUnreadCount;
              const titleText = mode === 'customer' ? conv.shopName : conv.customerName;
              const partnerUid = mode === 'customer' ? conv.sellerId : conv.customerId;
              const initialChar = (titleText || '?').charAt(0).toUpperCase();

              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => handleSelectConversation(conv)}
                  className={`w-full text-left p-3.5 flex items-start gap-3 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#EAF3FF]/80 border-l-3 border-l-[#142B4A]'
                      : 'hover:bg-white'
                  }`}
                >
                  <div className="relative shrink-0">
                    {mode === 'customer' && conv.shopLogo ? (
                      <img
                        src={conv.shopLogo}
                        alt={conv.shopName}
                        className="w-10 h-10 rounded-xl object-cover border border-slate-200 bg-white"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-xl bg-[#142B4A] text-white font-bold text-sm flex items-center justify-center">
                        {initialChar}
                      </div>
                    )}
                    {!isDemoFallbackConversation(conv.id) && (
                      <ConversationListPresenceDot userId={partnerUid} />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#142B4A] truncate">
                        {titleText}
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono shrink-0">
                        {formatShortChatTime(conv.lastMessageAt)}
                      </span>
                    </div>

                    {mode === 'seller' && (
                      <span className="text-[10px] text-[#F47B44] font-semibold block truncate">
                        Shop: {conv.shopName}
                      </span>
                    )}

                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p
                        className={`text-[11px] truncate ${
                          unreadCount > 0 ? 'font-semibold text-slate-900' : 'text-slate-500'
                        }`}
                      >
                        {conv.lastMessage ? (
                          conv.lastMessageType === 'system_auto_reply' ? (
                            <span className="text-amber-700">Auto-Reply: {conv.lastMessage}</span>
                          ) : (
                            conv.lastMessage
                          )
                        ) : (
                          <span className="italic text-slate-400">Started conversation</span>
                        )}
                      </p>

                      {unreadCount > 0 && (
                        <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-[#F47B44] text-white text-[10px] font-bold font-mono tabular-nums flex items-center justify-center shrink-0">
                          {unreadCount > 99 ? '99+' : unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* RIGHT PANE: ACTIVE CONVERSATION THREAD */}
      <div
        className={`lg:col-span-8 flex flex-col bg-white min-h-0 ${
          mobileView === 'list' && filteredConversations.length > 0 ? 'hidden lg:flex' : 'flex'
        }`}
      >
        {!activeConversation ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-slate-50/30">
            <div className="w-14 h-14 rounded-2xl bg-[#EAF3FF] text-[#142B4A] flex items-center justify-center mb-3">
              <MessageSquare className="w-7 h-7 text-[#F47B44]" />
            </div>
            <h3 className="text-sm font-bold text-[#142B4A]">Select a Conversation</h3>
            <p className="text-xs text-slate-500 max-w-sm mt-1 leading-relaxed">
              {mode === 'customer'
                ? 'Choose a shop thread on the left or click "Message Seller" on any product page to ask questions directly.'
                : 'Choose a customer conversation on the left to reply in real time.'}
            </p>
          </div>
        ) : (
          <>
            {/* Thread Header */}
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3 bg-white">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileView('list')}
                  className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer shrink-0"
                  aria-label="Back to conversations"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>

                <div className="relative shrink-0">
                  {mode === 'customer' && activeConversation.shopLogo ? (
                    <img
                      src={activeConversation.shopLogo}
                      alt={activeConversation.shopName}
                      className="w-9 h-9 rounded-xl object-cover border border-slate-200"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-xl bg-[#142B4A] text-white font-bold text-xs flex items-center justify-center">
                      {(mode === 'customer'
                        ? activeConversation.shopName
                        : activeConversation.customerName
                      )
                        .charAt(0)
                        .toUpperCase()}
                    </div>
                  )}
                </div>

                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="text-xs sm:text-sm font-bold text-[#142B4A] truncate">
                      {mode === 'customer'
                        ? activeConversation.shopName
                        : activeConversation.customerName}
                    </h4>

                    {/* Live Presence Status Pill */}
                    {counterpartyPresence.status === 'online' ? (
                      <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        <span>Online</span>
                      </span>
                    ) : counterpartyPresence.status === 'offline' ? (
                      <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md">
                        <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                        <span>
                          Offline{mode === 'customer' && isShopAutoReplyOn ? ' · Auto-Reply Active' : ''}
                        </span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500 bg-slate-50 border border-slate-200 px-2 py-0.5 rounded-md">
                        <span>{isLiveChatMode ? 'Presence unavailable' : 'Demo Preview'}</span>
                      </span>
                    )}
                  </div>

                  <p className="text-[11px] text-slate-500 truncate">
                    {mode === 'customer' ? (
                      <button
                        type="button"
                        onClick={() =>
                          navigateTo('shop_profile', { shopId: activeConversation.shopId })
                        }
                        className="hover:text-[#142B4A] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Store className="w-3 h-3 text-[#F47B44]" />
                        <span>Visit Storefront</span>
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1">
                        <User className="w-3 h-3 text-slate-400" />
                        <span>
                          {activeConversation.customerEmail || 'Verified Buyer'} · Shop:{' '}
                          <strong>{activeConversation.shopName}</strong>
                        </span>
                      </span>
                    )}
                  </p>
                </div>
              </div>
            </div>

            {/* Product Inquiry Context Strip (if linked to a product) */}
            {activeConversation.contextProductId && activeConversation.contextProductTitle && (
              <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src={resolveProductImage(activeConversation.contextProductImage)}
                    alt={activeConversation.contextProductTitle}
                    className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = IMAGE_ASSETS.defaultProduct;
                    }}
                  />
                  <div className="min-w-0">
                    <span className="text-[10px] uppercase tracking-wider font-bold text-slate-400 block">
                      Regarding Product
                    </span>
                    <p className="font-semibold text-slate-800 truncate">
                      {activeConversation.contextProductTitle}
                      {typeof activeConversation.contextProductPrice === 'number' && (
                        <span className="ml-2 font-mono text-[#142B4A]">
                          {formatBDT(activeConversation.contextProductPrice)}
                        </span>
                      )}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    navigateTo('product_detail', {
                      productId: activeConversation.contextProductId,
                    })
                  }
                  className="px-2.5 py-1 bg-white border border-slate-200 hover:border-[#142B4A] text-[#142B4A] text-[11px] font-semibold rounded-lg flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <span>View</span>
                  <ExternalLink className="w-3 h-3" />
                </button>
              </div>
            )}

            {/* Message History Area */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F7F8FA]">
              {messages.length >= messageLimit && messageLimit < 150 && (
                <div className="text-center pb-1">
                  <button
                    type="button"
                    onClick={() => setMessageLimit((prev) => prev + 30)}
                    className="inline-flex items-center gap-1 px-3 py-1 bg-white border border-slate-200 rounded-lg text-[11px] font-semibold text-slate-600 hover:text-[#142B4A] hover:border-slate-300 cursor-pointer shadow-2xs"
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                    <span>Load older messages</span>
                  </button>
                </div>
              )}

              {messagesLoading ? (
                <div className="py-12 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
                  <Loader2 className="w-5 h-5 text-[#142B4A] animate-spin" />
                  <span>Loading messages...</span>
                </div>
              ) : messagesError ? (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{messagesError}</span>
                </div>
              ) : messages.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500 max-w-sm mx-auto space-y-1.5">
                  <p className="font-semibold text-[#142B4A]">Start the conversation</p>
                  <p className="text-[11px] leading-relaxed">
                    {mode === 'customer'
                      ? `Send a message to ${activeConversation.shopName} about product details, stock, freshness, or delivery.`
                      : 'Send a helpful reply to this customer.'}
                  </p>
                </div>
              ) : (
                messages.map((msg) => {
                  const isAutoReply = msg.type === 'system_auto_reply' || msg.senderRole === 'system';
                  const isOwnMessage = !isAutoReply && msg.senderRole === mode;

                  if (isAutoReply) {
                    return (
                      <div key={msg.id} className="flex justify-start">
                        <div className="max-w-[85%] sm:max-w-[75%] bg-amber-50/90 border border-amber-200 rounded-2xl rounded-tl-xs px-3.5 py-2.5 shadow-2xs space-y-1">
                          <div className="flex items-center gap-1.5 text-[10px] font-bold text-amber-800 uppercase tracking-wider">
                            <Bot className="w-3.5 h-3.5 text-[#F47B44]" />
                            <span>Automatic Reply · Seller Offline</span>
                          </div>
                          <p className="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap break-words">
                            {msg.text}
                          </p>
                          <div className="flex items-center justify-between text-[10px] text-amber-700/80 pt-0.5">
                            <span>{activeConversation.shopName}</span>
                            <span className="font-mono">{formatShortChatTime(msg.createdAt)}</span>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  const isReadByRecipient =
                    mode === 'customer' ? msg.readBySeller : msg.readByCustomer;

                  return (
                    <div
                      key={msg.id}
                      className={`flex ${isOwnMessage ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[82%] sm:max-w-[72%] rounded-2xl px-3.5 py-2.5 text-xs shadow-2xs space-y-1 ${
                          isOwnMessage
                            ? 'bg-[#142B4A] text-white rounded-br-xs'
                            : 'bg-white border border-slate-200 text-slate-800 rounded-bl-xs'
                        }`}
                      >
                        <p className="leading-relaxed whitespace-pre-wrap break-words">{msg.text}</p>
                        <div
                          className={`flex items-center justify-end gap-1 text-[10px] font-mono ${
                            isOwnMessage ? 'text-slate-300' : 'text-slate-400'
                          }`}
                        >
                          <span>{formatShortChatTime(msg.createdAt)}</span>
                          {isOwnMessage && (
                            <span title={isReadByRecipient ? 'Read' : 'Sent'}>
                              {isReadByRecipient ? (
                                <CheckCheck className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Check className="w-3.5 h-3.5 text-slate-300" />
                              )}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Composer Footer */}
            <form
              onSubmit={handleSendSubmit}
              className="p-3 border-t border-slate-200 bg-white space-y-2"
            >
              {sendError && (
                <div className="px-3 py-1.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg text-[11px] flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{sendError}</span>
                </div>
              )}

              <div className="flex items-end gap-2">
                <textarea
                  rows={1}
                  value={composerText}
                  maxLength={2000}
                  onChange={(e) => setComposerText(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={
                    mode === 'customer'
                      ? `Write a message to ${activeConversation.shopName}...`
                      : `Reply to ${activeConversation.customerName}...`
                  }
                  className="flex-1 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-hidden focus:border-[#142B4A] resize-none max-h-28"
                />
                <button
                  type="submit"
                  disabled={isSending || !composerText.trim()}
                  className="px-4 py-2 bg-[#142B4A] hover:bg-[#1E3A5F] text-white text-xs font-bold rounded-xl transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5 shrink-0"
                >
                  {isSending ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">{isSending ? 'Sending...' : 'Send'}</span>
                </button>
              </div>

              <div className="flex items-center justify-between text-[10px] text-slate-400 px-1">
                <span>Press Enter to send · Shift+Enter for new line</span>
                {composerText.length > 1500 && (
                  <span className="font-mono">{composerText.length}/2000</span>
                )}
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
};

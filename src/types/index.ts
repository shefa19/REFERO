export type UserRole = 'customer' | 'shopkeeper' | 'admin';

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  phone?: string;
  role: UserRole;
  referralCode: string;
  referredBy?: string;
  pointsBalance: number;
  points?: number;
  pendingPoints: number;
  avatarUrl?: string;
  status: 'active' | 'suspended';
  shopId?: string;
  wishlist?: string[];
  createdAt: string;
}

export interface Shop {
  id: string;
  name: string;
  slug: string;
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  logo: string;
  banner: string;
  description: string;
  phone: string;
  address: string;
  rating: number;
  reviewCount: number;
  status: 'approved' | 'pending' | 'rejected' | 'suspended';
  rejectionReason?: string;
  suspensionReason?: string;
  additionalInfoRequested?: string;
  reviewedAt?: string;
  reviewedBy?: string;
  deliveryPolicy: string;
  returnPolicy: string;
  cancellationPolicy?: string;
  category: string;
  contactPerson?: string;
  businessEmail?: string;
  tradeLicenseNumber?: string;
  taxIdNumber?: string;
  customerSupportPhone?: string;
  customerSupportEmail?: string;
  customerSupportHours?: string;
  totalSales?: number;
  commissionRate?: number;
  emailNotificationEnabled?: boolean;
  orderSmsNotificationEnabled?: boolean;
  autoReplyEnabled?: boolean;
  autoReplyMessage?: string;
  createdAt: string;
}

export interface Product {
  id: string;
  shopId: string;
  shopName: string;
  title: string;
  description: string;
  category: string;
  brand: string;
  price: number; // in BDT (৳)
  originalPrice?: number;
  discountPercent?: number;
  stock: number;
  images: string[];
  unit: string; // e.g. "500g", "1L", "1 pc"
  pointsEarned: number; // Product-specific point rule or 0 if using platform fallback
  canRedeemWithPoints: boolean;
  pointPrice?: number; // Cost in points for 100% point redemption
  isFeatured?: boolean;
  isTrending?: boolean;
  isBestSeller?: boolean;
  isLovoniyoOffer?: boolean;
  rating: number;
  reviewCount: number;
  createdAt: string;
}

export interface OrderItem {
  productId: string;
  title: string;
  price: number;
  quantity: number;
  image: string;
  shopId: string;
  shopName: string;
  unit: string;
  pointsEarnedPerUnit: number;
}

export type OrderStatus =
  | 'placed'
  | 'confirmed'
  | 'processing'
  | 'shipped'
  | 'out_for_delivery'
  | 'delivered'
  | 'completed'
  | 'cancelled'
  | 'refund_requested'
  | 'refunded';

export type PaymentMethod = 'cod' | 'bkash' | 'nagad' | 'rocket' | 'bank';

export type PaymentStatus = 'pending' | 'verified' | 'failed' | 'refunded';

export interface OrderAddress {
  fullName: string;
  phone: string;
  district: string;
  address: string;
  postalCode?: string;
  notes?: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  deliveryAddress: OrderAddress;
  items: OrderItem[];
  subtotal: number;
  deliveryFee: number;
  discountFromPoints: number;
  pointsUsed: number;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  paymentReference?: string;
  orderStatus: OrderStatus;
  pointsEarned: number;
  pointsCredited: boolean;
  referralRewardCredited: boolean;
  createdAt: string;
  deliveredAt?: string;
  completedAt?: string;
  cancelReason?: string;
  refundReason?: string;
  productIds?: string[];
  shopId?: string;
  shopName?: string;
  shopIds?: string[];
  sellerUids?: string[];
  sellerUid?: string;
  confirmedBy?: 'customer' | 'admin';
}

export type PointTransactionType =
  | 'order_earned'
  | 'referral_bonus'
  | 'checkout_discount'
  | 'product_redemption'
  | 'transfer_sent'
  | 'transfer_received'
  | 'refund_reversal'
  | 'admin_adjustment';

export interface PointTransaction {
  id: string;
  userId: string;
  type: PointTransactionType;
  points: number; // positive for credits, negative for debits
  relatedId?: string; // Order ID, Transfer Request ID, or Admin Action ID
  description: string;
  ruleSnapshot: string;
  status: 'completed' | 'reversed';
  createdAt: string;
}

export interface PointTransferRequest {
  id: string;
  senderId: string;
  senderName: string;
  senderEmail: string;
  recipientId: string;
  recipientEmail: string;
  recipientName: string;
  points: number;
  note?: string;
  status: 'pending' | 'approved' | 'accepted' | 'rejected' | 'cancelled';
  createdAt: string;
  processedAt?: string;
  requestType?: 'transfer' | 'request';
}

export interface ReferralRecord {
  id: string;
  referrerUserId: string;
  referrerCode: string;
  referredUserId: string;
  referredUserName: string;
  referredUserEmail: string;
  status: 'registered' | 'qualifying_order_completed' | 'reward_issued';
  qualifyingOrderId?: string;
  rewardPoints: number;
  createdAt: string;
  rewardedAt?: string;
}

export interface PointsConfig {
  pointsToBdtRate: number; // e.g. 0.50 means 1 point = ৳0.50
  defaultEarnPercent: number; // e.g. 5 means 5% of order subtotal converted to points
  referralBonusPoints: number; // points given to referrer on first delivered order
  allowCheckoutDiscount: boolean;
  maxCheckoutDiscountPercent: number; // e.g. 30% of order subtotal
  minPointsToRedeem: number;
  lastUpdated: string;
  updatedBy: string;
}

export interface AuditLog {
  id: string;
  adminId: string;
  adminEmail: string;
  action: string;
  details: string;
  timestamp: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  recipientEmail?: string;
  title: string;
  message: string;
  type: 'order' | 'points' | 'transfer' | 'system' | 'chat';
  read: boolean;
  link?: string;
  metadata?: Record<string, any>;
  createdAt: string;
}

export interface CartItem {
  product: Product;
  quantity: number;
}

export interface ProductReview {
  id: string;
  productId: string;
  productTitle: string;
  shopId: string;
  orderId: string; // The qualifying delivered order
  customerId: string;
  customerName: string;
  customerEmail?: string;
  rating: number; // 1 to 5
  comment: string;
  images?: string[];
  status: 'pending' | 'published' | 'hidden' | 'flagged';
  moderationReason?: string;
  isDemo?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export type ChatMessageType = 'text' | 'system_auto_reply';

export interface ChatConversation {
  id: string;
  customerId: string;
  customerName: string;
  customerEmail?: string;
  customerAvatar?: string;
  sellerId: string;
  shopId: string;
  shopName: string;
  shopLogo?: string;
  participants: string[];
  contextProductId?: string;
  contextProductTitle?: string;
  contextProductImage?: string;
  contextProductPrice?: number;
  lastMessage: string;
  lastMessageType: ChatMessageType;
  lastMessageSenderId: string;
  lastMessageAt: string;
  customerUnreadCount: number;
  sellerUnreadCount: number;
  lastAutoReplyAt?: string;
  lastAutoReplyTriggerMsgId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  senderRole: 'customer' | 'seller' | 'system';
  senderName: string;
  type: ChatMessageType;
  text: string;
  productId?: string;
  productTitle?: string;
  readByCustomer: boolean;
  readBySeller: boolean;
  triggerMessageId?: string;
  createdAt: string;
}

export interface PendingChatIntent {
  shopId: string;
  productId?: string;
  productTitle?: string;
  productImage?: string;
  productPrice?: number;
  orderId?: string;
  orderNumber?: string;
}

export interface UserPresenceState {
  isOnline: boolean;
  status: 'online' | 'offline' | 'unavailable';
  lastChanged?: number | null;
}


export type Role = 'merchant' | 'admin';

export type MerchantStatus = 'incomplete' | 'under_review' | 'approved' | 'rejected' | 'suspended';

export type PaymentStatus = 'pending' | 'paid' | 'expired' | 'refunded';

export type WithdrawalStatus = 'requested' | 'approved' | 'paid' | 'rejected';

export type DeliveryStatus = 'pending' | 'delivered' | 'failed';

export interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  role: Role;
  created_at: string;
}

export interface MerchantRow {
  id: string;
  user_id: string;
  brand_name: string;
  legal_name: string | null;
  document: string | null;
  website: string | null;
  phone: string | null;
  withdrawal_pix_key: string | null;
  status: MerchantStatus;
  status_reason: string | null;
  fee_bps: number;
  fixed_fee_cents: number;
  brand_color: string;
  brand_logo_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface PaymentRow {
  id: string;
  merchant_id: string;
  payment_link_id: string | null;
  status: PaymentStatus;
  method: string;
  amount_cents: number;
  fee_cents: number;
  currency: string;
  description: string | null;
  customer_name: string;
  customer_email: string | null;
  customer_document: string | null;
  metadata: string | null;
  pix_txid: string;
  pix_code: string;
  idempotency_key: string | null;
  expires_at: string;
  paid_at: string | null;
  refunded_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface WithdrawalRow {
  id: string;
  merchant_id: string;
  amount_cents: number;
  pix_key: string;
  status: WithdrawalStatus;
  review_note: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface EndpointRow {
  id: string;
  merchant_id: string;
  url: string;
  events: string;
  secret: string;
  active: number;
  created_at: string;
}

export interface DeliveryRow {
  id: string;
  endpoint_id: string;
  merchant_id: string;
  payment_id: string | null;
  event: string;
  payload: string;
  status: 'pending' | 'delivered' | 'failed';
  attempts: number;
  last_status_code: number | null;
  last_error: string | null;
  next_attempt_at: string | null;
  delivered_at: string | null;
  created_at: string;
}

export interface ApiKeyRow {
  id: string;
  merchant_id: string;
  label: string;
  prefix: string;
  key_hash: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export interface PaymentLinkRow {
  id: string;
  merchant_id: string;
  name: string;
  description: string | null;
  amount_cents: number;
  active: number;
  created_at: string;
}

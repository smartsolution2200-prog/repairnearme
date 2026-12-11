-- =============================================================================
-- RepairNearMe: card payments next to MobilePay (owner 2026-12-11: the shop's
-- Vipps MobilePay agreement already accepts cards). Same ePayment API, same
-- reserve -> capture/release flow; only the payment method differs
-- (paymentMethod.type WALLET or CARD). Stored so receipts show how it was paid.
-- =============================================================================
alter table public.repair_job_payments
  add column method text not null default 'wallet' check (method in ('wallet', 'card'));

-- Multi-currency: every transaction keeps its original amount + currency and
-- the rate used to convert it to the user's base currency at entry time.
-- Reports and balances always aggregate base_amount, so historical totals
-- never change when exchange rates move.

ALTER TABLE users
  ADD COLUMN base_currency CHAR(3) NOT NULL DEFAULT 'USD';

ALTER TABLE transactions
  ADD COLUMN currency    CHAR(3)       NOT NULL DEFAULT 'USD' AFTER amount,
  ADD COLUMN fx_rate     DECIMAL(18,8) NOT NULL DEFAULT 1     AFTER currency,
  ADD COLUMN base_amount DECIMAL(12,2) NULL                   AFTER fx_rate,
  ADD COLUMN updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;

UPDATE transactions SET base_amount = amount WHERE base_amount IS NULL;

ALTER TABLE transactions
  MODIFY base_amount DECIMAL(12,2) NOT NULL,
  ADD INDEX idx_user_type_date (user_id, type, date);

-- Shared cache of reference rates (not user data): 1 base = rate quote.
CREATE TABLE exchange_rates (
  base_currency  CHAR(3)       NOT NULL,
  quote_currency CHAR(3)       NOT NULL,
  rate           DECIMAL(18,8) NOT NULL,
  rate_date      DATE          NOT NULL,
  fetched_at     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (base_currency, quote_currency)
);

-- Planned purchases become editable shopping items with a category, priority
-- and an optional target price used for price-drop alerts.
ALTER TABLE planned_purchases
  ADD COLUMN category_id    INT UNSIGNED NULL,
  ADD COLUMN priority       ENUM('low', 'medium', 'high') NOT NULL DEFAULT 'medium',
  ADD COLUMN notes          VARCHAR(500) NULL,
  ADD COLUMN target_price   DECIMAL(10,2) NULL CHECK (target_price > 0),
  ADD COLUMN transaction_id INT UNSIGNED NULL,
  ADD COLUMN updated_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD CONSTRAINT fk_pp_category    FOREIGN KEY (category_id)    REFERENCES categories(id)   ON DELETE SET NULL,
  ADD CONSTRAINT fk_pp_transaction FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL;

-- Price comparisons: each row is a price seen at a store on a given day.
-- Several rows for the same store form that store's price history.
CREATE TABLE price_quotes (
  id                  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id             INT UNSIGNED  NOT NULL,
  planned_purchase_id INT UNSIGNED  NOT NULL,
  store               VARCHAR(100)  NOT NULL,
  price               DECIMAL(10,2) NOT NULL CHECK (price > 0),
  shipping            DECIMAL(10,2) NOT NULL DEFAULT 0 CHECK (shipping >= 0),
  currency            CHAR(3)       NOT NULL,
  -- (price + shipping) converted to the user's base currency when recorded
  base_total          DECIMAL(12,2) NOT NULL,
  url                 VARCHAR(500)  NULL,
  observed_on         DATE          NOT NULL,
  created_at          TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id)             REFERENCES users(id)             ON DELETE CASCADE,
  FOREIGN KEY (planned_purchase_id) REFERENCES planned_purchases(id) ON DELETE CASCADE,
  INDEX idx_purchase_date (planned_purchase_id, observed_on)
);

-- Recurring items: bills and subscriptions (expense) or regular income such as
-- salary. They drive reminders, optional automatic posting and the forecast.
CREATE TABLE recurring_bills (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id       INT UNSIGNED  NOT NULL,
  name          VARCHAR(150)  NOT NULL,
  type          ENUM('income', 'expense') NOT NULL DEFAULT 'expense',
  amount        DECIMAL(10,2) NOT NULL CHECK (amount > 0),
  currency      CHAR(3)       NOT NULL,
  category_id   INT UNSIGNED  NULL,
  frequency     ENUM('weekly', 'monthly', 'quarterly', 'yearly') NOT NULL DEFAULT 'monthly',
  -- day of month the schedule is anchored to, so the 31st survives February
  anchor_day    TINYINT UNSIGNED NOT NULL,
  next_due_date DATE          NOT NULL,
  -- post the transaction automatically on the due date
  auto_pay      BOOLEAN       NOT NULL DEFAULT FALSE,
  reminder_days TINYINT UNSIGNED NOT NULL DEFAULT 3,
  active        BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id)     REFERENCES users(id)      ON DELETE CASCADE,
  FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
  INDEX idx_due (active, next_due_date)
);

ALTER TABLE transactions
  ADD COLUMN recurring_bill_id INT UNSIGNED NULL,
  ADD CONSTRAINT fk_tx_recurring FOREIGN KEY (recurring_bill_id) REFERENCES recurring_bills(id) ON DELETE SET NULL;

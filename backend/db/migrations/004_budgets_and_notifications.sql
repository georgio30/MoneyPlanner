-- Monthly budgets: a standing spending limit that applies to every month.
-- category_id NULL means the overall limit for all expenses. MySQL lets
-- multiple NULLs through a plain UNIQUE index, so uniqueness uses a functional
-- key part where NULL becomes 0.
CREATE TABLE budgets (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id         INT UNSIGNED  NOT NULL,
  category_id     INT UNSIGNED  NULL,
  amount          DECIMAL(12,2) NOT NULL CHECK (amount > 0),
  -- percent of the limit at which a warning notification is sent
  alert_threshold TINYINT UNSIGNED NOT NULL DEFAULT 80 CHECK (alert_threshold BETWEEN 1 AND 100),
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_budget (user_id, (COALESCE(category_id, 0))),
  FOREIGN KEY (user_id)     REFERENCES users(id)      ON DELETE CASCADE,
  FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
);

-- In-app notifications. dedupe_key makes alert generation idempotent:
-- e.g. 'budget:12:2026-10:exceeded' is only ever inserted once.
CREATE TABLE notifications (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id    INT UNSIGNED NOT NULL,
  type       ENUM('budget', 'bill', 'goal', 'price', 'insight', 'system') NOT NULL,
  severity   ENUM('info', 'success', 'warning', 'error') NOT NULL DEFAULT 'info',
  title      VARCHAR(150) NOT NULL,
  message    VARCHAR(500) NOT NULL,
  link       VARCHAR(100) NULL,
  dedupe_key VARCHAR(150) NULL,
  read_at    TIMESTAMP NULL,
  -- dismissed rows are hidden but kept, so their dedupe_key keeps the same
  -- alert from being raised again
  dismissed_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_notification_dedupe (user_id, dedupe_key),
  INDEX idx_user_created (user_id, created_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

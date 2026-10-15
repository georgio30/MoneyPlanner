-- Savings goals. The saved amount is always the sum of contributions (never a
-- stored counter), so it can't drift out of sync.
CREATE TABLE savings_goals (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id       INT UNSIGNED  NOT NULL,
  name          VARCHAR(150)  NOT NULL,
  target_amount DECIMAL(12,2) NOT NULL CHECK (target_amount > 0),
  target_date   DATE          NULL,
  status        ENUM('active', 'completed', 'archived') NOT NULL DEFAULT 'active',
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Positive amounts are deposits, negative amounts are withdrawals.
CREATE TABLE goal_contributions (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  goal_id    INT UNSIGNED  NOT NULL,
  amount     DECIMAL(12,2) NOT NULL CHECK (amount <> 0),
  date       DATE          NOT NULL,
  note       VARCHAR(255)  NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (goal_id) REFERENCES savings_goals(id) ON DELETE CASCADE,
  INDEX idx_goal_date (goal_id, date)
);

CREATE DATABASE IF NOT EXISTS moneyplanner
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE moneyplanner;

-- Users: identity + auth (store only the password HASH, never the password)
CREATE TABLE users (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name          VARCHAR(100) NOT NULL,
  email         VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Categories: each user has their own (Salary, Food, Rent, ...)
CREATE TABLE categories (
  id      INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  name    VARCHAR(100) NOT NULL,
  type    ENUM('income', 'expense') NOT NULL,
  UNIQUE (user_id, name, type),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Transactions: every money-in (income) or money-out (expense) record
CREATE TABLE transactions (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     INT UNSIGNED NOT NULL,
  category_id INT UNSIGNED NULL,
  type        ENUM('income', 'expense') NOT NULL,
  amount      DECIMAL(10,2) NOT NULL CHECK (amount > 0),
  description VARCHAR(255) NULL,
  date        DATE NOT NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id)     REFERENCES users(id)      ON DELETE CASCADE,
  FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
  INDEX idx_user_date (user_id, date)
);

-- Planned purchases: things the user wants to buy next
CREATE TABLE planned_purchases (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id        INT UNSIGNED NOT NULL,
  name           VARCHAR(150) NOT NULL,
  estimated_cost DECIMAL(10,2) NOT NULL CHECK (estimated_cost > 0),
  target_date    DATE NULL,
  status         ENUM('planned', 'bought', 'cancelled') NOT NULL DEFAULT 'planned',
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

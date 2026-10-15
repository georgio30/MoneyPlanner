-- Every login token carries the user's token_version; bumping it (on a password
-- change or reset) revokes all tokens issued before.
ALTER TABLE users ADD COLUMN token_version INT UNSIGNED NOT NULL DEFAULT 0;

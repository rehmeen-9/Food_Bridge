ALTER TABLE password_resets ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0;
-- /*A hashed 6-digit code can repeat across users, so the unique rule on the hash goes*/
ALTER TABLE password_resets DROP CONSTRAINT IF EXISTS password_resets_token_hash_key;

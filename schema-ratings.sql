ALTER TABLE ratings ADD COLUMN IF NOT EXISTS rater_id INTEGER REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE ratings ADD COLUMN IF NOT EXISTS ratee_id INTEGER REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE ratings ADD COLUMN IF NOT EXISTS comment TEXT;

-- Old rows: the recipient rated the vendor
UPDATE ratings SET rater_id = recipient_id, ratee_id = vendor_id
WHERE rater_id IS NULL AND ratee_id IS NULL;

-- The old columns are no longer required
ALTER TABLE ratings ALTER COLUMN vendor_id DROP NOT NULL;
ALTER TABLE ratings ALTER COLUMN recipient_id DROP NOT NULL;

-- One rating per person per claim (both vendor and recipient can rate)
ALTER TABLE ratings DROP CONSTRAINT IF EXISTS ratings_claim_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS one_rating_per_rater_per_claim ON ratings (claim_id, rater_id);

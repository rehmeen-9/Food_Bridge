ALTER TABLE food_listings DROP CONSTRAINT IF EXISTS food_listings_status_check;
ALTER TABLE food_listings ADD CONSTRAINT food_listings_status_check
  CHECK (status IN ('available', 'claimed', 'completed', 'removed', 'expired'));

CREATE INDEX IF NOT EXISTS idx_listings_expiry ON food_listings (expiry_time) WHERE status = 'available';

-- Mark listings that have already passed their pickup end
UPDATE food_listings SET status = 'expired' WHERE status = 'available' AND expiry_time <= NOW();

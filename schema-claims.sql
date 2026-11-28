CREATE TABLE IF NOT EXISTS claims (
  id SERIAL PRIMARY KEY,
  listing_id INTEGER NOT NULL REFERENCES food_listings(id) ON DELETE CASCADE,
  recipient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL DEFAULT 1,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'completed')),
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS one_active_claim_per_recipient
  ON claims (listing_id, recipient_id)
  WHERE status IN ('pending', 'approved');

ALTER TABLE claims DROP CONSTRAINT IF EXISTS claims_quantity_check;
ALTER TABLE claims ADD CONSTRAINT claims_quantity_check CHECK (quantity >= 1);
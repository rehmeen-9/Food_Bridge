CREATE TABLE IF NOT EXISTS ratings (
  id SERIAL PRIMARY KEY,
  claim_id INTEGER REFERENCES claims(id) ON DELETE CASCADE,
  vendor_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  recipient_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  score INTEGER NOT NULL CONSTRAINT ratings_score_check CHECK (score >= 1 AND score <= 5),
  created_at TIMESTAMP DEFAULT NOW(),
  rater_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  ratee_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  comment VARCHAR(300)
);
CREATE UNIQUE INDEX IF NOT EXISTS ratings_claim_rater_unique ON ratings (claim_id, rater_id);

-- Create table for shift exchanges
CREATE TABLE IF NOT EXISTS shift_exchanges (
  id SERIAL PRIMARY KEY,
  requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requester_shift_date DATE NOT NULL,
  requester_shift_type shift_type NOT NULL,
  requester_team_id INTEGER NOT NULL REFERENCES teams(id),
  target_shift_date DATE NOT NULL,
  target_shift_type shift_type NOT NULL,
  target_team_id INTEGER NOT NULL REFERENCES teams(id),
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  is_partial BOOLEAN DEFAULT FALSE,
  requester_start_time TIME,
  requester_end_time TIME,
  target_start_time TIME,
  target_end_time TIME,
  approved_by INTEGER REFERENCES users(id),
  approved_at TIMESTAMP,
  rejected_reason TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create table to track exchange counts per user per year
CREATE TABLE IF NOT EXISTS user_exchange_counts (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  exchange_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id, year)
);

-- Create indexes for better performance
CREATE INDEX IF NOT EXISTS idx_shift_exchanges_requester ON shift_exchanges(requester_id);
CREATE INDEX IF NOT EXISTS idx_shift_exchanges_target ON shift_exchanges(target_id);
CREATE INDEX IF NOT EXISTS idx_shift_exchanges_status ON shift_exchanges(status);
CREATE INDEX IF NOT EXISTS idx_shift_exchanges_dates ON shift_exchanges(requester_shift_date, target_shift_date);
CREATE INDEX IF NOT EXISTS idx_user_exchange_counts_user_year ON user_exchange_counts(user_id, year);

-- Add comment to explain the exchange count logic
COMMENT ON TABLE user_exchange_counts IS 'Tracks the number of shift exchanges initiated by each user per year. Only the requester gets counted, not the target firefighter.';
COMMENT ON COLUMN user_exchange_counts.exchange_count IS 'Number of approved exchanges initiated by this user in this year. Maximum allowed is 8 per year.';

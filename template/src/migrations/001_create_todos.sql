CREATE TABLE IF NOT EXISTS todos (
  id         SERIAL PRIMARY KEY,
  title      TEXT NOT NULL,
  done       BOOLEAN DEFAULT FALSE,
  file_key   TEXT,
  created_at TIMESTAMP DEFAULT NOW()
);

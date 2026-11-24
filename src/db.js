const { DatabaseSync } = require('node:sqlite');

function open(file) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users(
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      phone TEXT,
      pw TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('donor','receiver','admin')),
      verified INTEGER NOT NULL DEFAULT 0,
      created INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions(
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS listings(
      id INTEGER PRIMARY KEY,
      donor_id INTEGER NOT NULL REFERENCES users(id),
      food TEXT NOT NULL,
      servings INTEGER NOT NULL,
      area TEXT NOT NULL,
      address TEXT NOT NULL,
      lat REAL, lng REAL,
      expires INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available','claimed','picked','cancelled')),
      receiver_id INTEGER REFERENCES users(id),
      claimed_at INTEGER, picked_at INTEGER,
      created INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_listings_status ON listings(status, expires);
  `);
  return db;
}
module.exports = { open };

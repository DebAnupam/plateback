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
      created INTEGER NOT NULL,
      org_type TEXT,
      reg_number TEXT,
      org_address TEXT,
      proof_url TEXT,
      org_about TEXT,
      proof_doc_name TEXT,
      proof_doc_mime TEXT,
      proof_doc_data TEXT,
      verify_status TEXT NOT NULL DEFAULT 'unverified',
      admin_note TEXT,
      proof_updated_at INTEGER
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
      created INTEGER NOT NULL,
      dietary TEXT NOT NULL DEFAULT 'veg',
      notes TEXT,
      pickup_code TEXT
    );
    CREATE TABLE IF NOT EXISTS ratings(
      id INTEGER PRIMARY KEY,
      listing_id INTEGER UNIQUE NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
      donor_id INTEGER NOT NULL REFERENCES users(id),
      receiver_id INTEGER NOT NULL REFERENCES users(id),
      stars INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 5),
      comment TEXT,
      created INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_listings_status ON listings(status, expires);
    CREATE INDEX IF NOT EXISTS idx_ratings_donor ON ratings(donor_id);
  `);

  // Safe migrations for databases created before new columns existed
  const lCols = new Set(db.prepare('PRAGMA table_info(listings)').all().map((c) => c.name));
  if (!lCols.has('dietary')) db.exec("ALTER TABLE listings ADD COLUMN dietary TEXT NOT NULL DEFAULT 'veg'");
  if (!lCols.has('notes')) db.exec('ALTER TABLE listings ADD COLUMN notes TEXT');
  if (!lCols.has('pickup_code')) db.exec('ALTER TABLE listings ADD COLUMN pickup_code TEXT');

  const uCols = new Set(db.prepare('PRAGMA table_info(users)').all().map((c) => c.name));
  if (!uCols.has('org_type')) db.exec('ALTER TABLE users ADD COLUMN org_type TEXT');
  if (!uCols.has('reg_number')) db.exec('ALTER TABLE users ADD COLUMN reg_number TEXT');
  if (!uCols.has('org_address')) db.exec('ALTER TABLE users ADD COLUMN org_address TEXT');
  if (!uCols.has('proof_url')) db.exec('ALTER TABLE users ADD COLUMN proof_url TEXT');
  if (!uCols.has('org_about')) db.exec('ALTER TABLE users ADD COLUMN org_about TEXT');
  if (!uCols.has('proof_doc_name')) db.exec('ALTER TABLE users ADD COLUMN proof_doc_name TEXT');
  if (!uCols.has('proof_doc_mime')) db.exec('ALTER TABLE users ADD COLUMN proof_doc_mime TEXT');
  if (!uCols.has('proof_doc_data')) db.exec('ALTER TABLE users ADD COLUMN proof_doc_data TEXT');
  if (!uCols.has('verify_status')) db.exec("ALTER TABLE users ADD COLUMN verify_status TEXT NOT NULL DEFAULT 'unverified'");
  if (!uCols.has('admin_note')) db.exec('ALTER TABLE users ADD COLUMN admin_note TEXT');
  if (!uCols.has('proof_updated_at')) db.exec('ALTER TABLE users ADD COLUMN proof_updated_at INTEGER');

  return db;
}
module.exports = { open };

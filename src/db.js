const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');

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
      proof_updated_at INTEGER,
      alert_areas TEXT DEFAULT 'ALL'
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
      total_servings INTEGER NOT NULL DEFAULT 0,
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
      pickup_code TEXT,
      photo_mime TEXT,
      photo_data TEXT,
      allergens TEXT,
      cooked_at TEXT,
      safety_confirmed INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS claims(
      id INTEGER PRIMARY KEY,
      listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
      receiver_id INTEGER NOT NULL REFERENCES users(id),
      servings INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'claimed' CHECK(status IN ('claimed','picked','released')),
      pickup_code TEXT NOT NULL,
      pass_token TEXT,
      pickup_deadline INTEGER,
      volunteer_name TEXT,
      volunteer_phone TEXT,
      claimed_at INTEGER NOT NULL,
      picked_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS ratings(
      id INTEGER PRIMARY KEY,
      listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
      donor_id INTEGER NOT NULL REFERENCES users(id),
      receiver_id INTEGER NOT NULL REFERENCES users(id),
      stars INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 5),
      comment TEXT,
      created INTEGER NOT NULL,
      UNIQUE(listing_id, receiver_id)
    );
    CREATE TABLE IF NOT EXISTS audit_logs(
      id INTEGER PRIMARY KEY,
      actor_id INTEGER REFERENCES users(id),
      action TEXT NOT NULL,
      target_type TEXT,
      target_id INTEGER,
      detail TEXT,
      created INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_listings_status ON listings(status, expires);
    CREATE INDEX IF NOT EXISTS idx_claims_listing ON claims(listing_id, status);
    CREATE INDEX IF NOT EXISTS idx_claims_receiver ON claims(receiver_id, status);
    CREATE INDEX IF NOT EXISTS idx_ratings_donor ON ratings(donor_id);
  `);

  // Safe migrations for databases created before new columns existed
  const lCols = new Set(db.prepare('PRAGMA table_info(listings)').all().map((c) => c.name));
  if (!lCols.has('dietary')) db.exec("ALTER TABLE listings ADD COLUMN dietary TEXT NOT NULL DEFAULT 'veg'");
  if (!lCols.has('notes')) db.exec('ALTER TABLE listings ADD COLUMN notes TEXT');
  if (!lCols.has('pickup_code')) db.exec('ALTER TABLE listings ADD COLUMN pickup_code TEXT');
  if (!lCols.has('total_servings')) db.exec('ALTER TABLE listings ADD COLUMN total_servings INTEGER NOT NULL DEFAULT 0');
  if (!lCols.has('photo_mime')) db.exec('ALTER TABLE listings ADD COLUMN photo_mime TEXT');
  if (!lCols.has('photo_data')) db.exec('ALTER TABLE listings ADD COLUMN photo_data TEXT');
  if (!lCols.has('allergens')) db.exec('ALTER TABLE listings ADD COLUMN allergens TEXT');
  if (!lCols.has('cooked_at')) db.exec('ALTER TABLE listings ADD COLUMN cooked_at TEXT');
  if (!lCols.has('safety_confirmed')) db.exec('ALTER TABLE listings ADD COLUMN safety_confirmed INTEGER NOT NULL DEFAULT 1');
  db.exec('UPDATE listings SET total_servings=servings WHERE total_servings=0');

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
  if (!uCols.has('alert_areas')) db.exec("ALTER TABLE users ADD COLUMN alert_areas TEXT DEFAULT 'ALL'");

  const cCols = new Set(db.prepare('PRAGMA table_info(claims)').all().map((c) => c.name));
  if (!cCols.has('pass_token')) db.exec('ALTER TABLE claims ADD COLUMN pass_token TEXT');
  if (!cCols.has('pickup_deadline')) db.exec('ALTER TABLE claims ADD COLUMN pickup_deadline INTEGER');
  db.exec('CREATE INDEX IF NOT EXISTS idx_claims_token ON claims(pass_token)');

  // Ensure existing claims have a pass_token
  const missingTokens = db.prepare("SELECT id FROM claims WHERE pass_token IS NULL").all();
  if (missingTokens.length) {
    const updTok = db.prepare('UPDATE claims SET pass_token=? WHERE id=?');
    for (const row of missingTokens) updTok.run(crypto.randomBytes(16).toString('hex'), row.id);
  }

  // Backfill any pre-claims-table claimed/picked listings into claims
  const legacyClaims = db.prepare(`
    SELECT l.* FROM listings l
    WHERE l.status IN ('claimed','picked') AND l.receiver_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM claims c WHERE c.listing_id=l.id)
  `).all();
  if (legacyClaims.length) {
    const ins = db.prepare('INSERT INTO claims(listing_id,receiver_id,servings,status,pickup_code,claimed_at,picked_at) VALUES(?,?,?,?,?,?,?)');
    for (const l of legacyClaims) {
      ins.run(l.id, l.receiver_id, l.servings, l.status, l.pickup_code || String(crypto.randomInt(1000, 10000)), l.claimed_at || l.created, l.picked_at || null);
      if (l.status === 'claimed' || l.status === 'picked') {
        db.prepare('UPDATE listings SET servings=0 WHERE id=?').run(l.id);
      }
    }
  }

  return db;
}
module.exports = { open };

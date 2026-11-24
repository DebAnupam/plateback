const fs = require('node:fs');
const path = require('node:path');
const { open } = require('./db');
const { createUser } = require('./auth');

fs.mkdirSync(path.join(__dirname, '..', 'data'), { recursive: true });
const db = open(process.env.DB_FILE || path.join(__dirname, '..', 'data', 'plateback.db'));
const has = (e) => db.prepare('SELECT id FROM users WHERE email=?').get(e);
const adminEmail = process.env.ADMIN_EMAIL || 'admin@plateback.local';
const adminPw = process.env.ADMIN_PASSWORD || 'admin12345';
if (!has(adminEmail)) createUser(db, { name: 'Admin', email: adminEmail, password: adminPw, role: 'admin', verified: 1 });

if (!has('mess@demo.local')) {
  const donor = createUser(db, { name: 'Netaji Hostel Mess', email: 'mess@demo.local', phone: '9000000001', password: 'demo12345', role: 'donor', verified: 1 });
  createUser(db, { name: 'Asha Foundation', email: 'asha@demo.local', phone: '9000000002', password: 'demo12345', role: 'receiver', verified: 1 });
  createUser(db, { name: 'Helping Hands Club', email: 'hands@demo.local', phone: '9000000003', password: 'demo12345', role: 'receiver', verified: 0 });
  const add = db.prepare('INSERT INTO listings(donor_id,food,servings,area,address,lat,lng,expires,created,dietary,notes) VALUES(?,?,?,?,?,?,?,?,?,?,?)');
  const n = Date.now();
  add.run(donor, 'Dal, rice and mixed veg', 40, 'Battala', 'Mess hall, behind main gate', 23.8483, 91.2792, n + 3 * 3600000, n, 'veg', 'Bring clean containers; ask for hostel warden');
  add.run(donor, 'Chapati and chicken curry', 25, 'Palace Compound', 'Kitchen back door', 23.8372, 91.2823, n + 5400000, n, 'nonveg', 'Packed hot in foil trays');
}
console.log(`Seeded. Admin login: ${adminEmail} / ${adminPw}\nDemo donor: mess@demo.local, demo receiver: asha@demo.local (password demo12345)`);

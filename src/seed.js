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
  createUser(db, {
    name: 'Asha Foundation', email: 'asha@demo.local', phone: '9000000002', password: 'demo12345', role: 'receiver', verified: 1,
    org_type: 'Registered NGO / Trust', reg_number: 'TR/2019/00248', org_address: 'Near Rabindra Bhavan, Krishnanagar, Agartala',
    proof_url: 'https://ngodarpan.gov.in', org_about: 'Daily evening meal distribution for 80+ patients and families near GB Hospital.',
    verify_status: 'approved', proof_updated_at: Date.now(),
  });
  createUser(db, {
    name: 'Helping Hands Club', email: 'hands@demo.local', phone: '9000000003', password: 'demo12345', role: 'receiver', verified: 0,
    org_type: 'Student Volunteer Club', reg_number: 'TU-NSS-2024-118', org_address: 'College Tilla Road, Dhaleswar, Agartala',
    org_about: 'Student volunteers collecting surplus hostel and event food for nearby shelter homes.',
    verify_status: 'pending_review', proof_updated_at: Date.now(),
  });
  const add = db.prepare('INSERT INTO listings(donor_id,food,servings,total_servings,area,address,lat,lng,expires,created,dietary,notes,allergens,cooked_at,safety_confirmed) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)');
  const n = Date.now();
  add.run(donor, 'Dal, rice and mixed veg', 40, 40, 'Battala', 'Mess hall, behind main gate', 23.8483, 91.2792, n + 3 * 3600000, n, 'veg', 'Bring clean containers; ask for hostel warden', null, 'Today 8:00 PM');
  add.run(donor, 'Chapati and chicken curry', 25, 25, 'Palace Compound', 'Kitchen back door', 23.8372, 91.2823, n + 5400000, n, 'nonveg', 'Packed hot in foil trays', 'gluten', 'Today 8:30 PM');
} else {
  db.prepare(`UPDATE users SET org_type=?, reg_number=?, org_address=?, proof_url=?, org_about=?, verify_status='approved', proof_updated_at=?
    WHERE email='asha@demo.local' AND reg_number IS NULL`)
    .run('Registered NGO / Trust', 'TR/2019/00248', 'Near Rabindra Bhavan, Krishnanagar, Agartala', 'https://ngodarpan.gov.in', 'Daily evening meal distribution for 80+ patients and families near GB Hospital.', Date.now());
  db.prepare(`UPDATE users SET org_type=?, reg_number=?, org_address=?, org_about=?, verify_status='pending_review', proof_updated_at=?
    WHERE email='hands@demo.local' AND reg_number IS NULL`)
    .run('Student Volunteer Club', 'TU-NSS-2024-118', 'College Tilla Road, Dhaleswar, Agartala', 'Student volunteers collecting surplus hostel and event food for nearby shelter homes.', Date.now());
}
console.log(`Seeded. Admin login: ${adminEmail} / ${adminPw}\nDemo donor: mess@demo.local, demo receiver: asha@demo.local (password demo12345)`);

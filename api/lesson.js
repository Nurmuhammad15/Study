/** api/lesson.js — POST ?action=create | access */
import pkg from 'pg';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'crypto';
import { signRoomToken, generateRoomId } from './auth.js';

const pool = new pkg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
const sha = s => createHash('sha256').update(s).digest('hex');
const hashPass = (p, salt = randomBytes(16).toString('hex')) => `${salt}:${scryptSync(p, salt, 32).toString('hex')}`;
const checkPass = (p, stored) => timingSafeEqual(Buffer.from(hashPass(p, stored.split(':')[0])), Buffer.from(stored));

const SCHEMA = `
CREATE TABLE IF NOT EXISTS rooms (
  id text PRIMARY KEY, title text NOT NULL, teacher_name text NOT NULL,
  teacher_token text NOT NULL, student_token text, scheduled_at timestamptz,
  is_active boolean DEFAULT false, peer_room_id text,
  created_at timestamptz DEFAULT now(), expires_at timestamptz);
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS student_token text;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS pass_hash text;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS pass_fails int DEFAULT 0;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS locked_until timestamptz;`;

export default async function handler(req, res) {
  const fail = (code, msg, extra = {}) => res.status(code).json({ ok: false, msg, ...extra });
  if (req.method !== 'POST') return fail(405, 'POST only');
  if (!process.env.SESSION_SECRET) return fail(500, 'Server sozlanmagan');
  const b = req.body || {};
  let db;
  try {
    db = await pool.connect();
    await db.query(SCHEMA);

    if (req.query.action === 'create') {
      const { rows: [{ n }] } = await db.query("SELECT count(*)::int AS n FROM rooms WHERE created_at > now() - interval '1 hour'");
      if (n >= 30) return fail(429, "Juda ko'p dars yaratildi. Keyinroq urinib ko'ring");
      const title = String(b.title || '').replace(/[<>]/g, '').trim().slice(0, 120) || 'Dars';
      const hours = Number(b.hours);
      const password = String(b.password || '');
      if (![2, 4, 8, 24].includes(hours)) return fail(400, "Ma'lumot noto'g'ri");
      if (password && (password.length < 4 || password.length > 64)) return fail(400, 'Parol: 4–64 belgi');

      const id = generateRoomId();
      const teacher = randomBytes(24).toString('base64url');
      const student = randomBytes(24).toString('base64url');
      const r = await db.query(
        `INSERT INTO rooms(id,title,teacher_name,teacher_token,student_token,peer_room_id,pass_hash,expires_at)
         VALUES($1,$2,'Ustoz',$3,$4,$5,$6, now() + make_interval(hours => $7)) RETURNING expires_at`,
        [id, title, sha(teacher), sha(student), 'peer-' + id, password ? hashPass(password) : null, hours]);
      return res.json({ ok: true, roomId: id, teacher, student, expiresAt: r.rows[0].expires_at });
    }

    if (req.query.action === 'access') {
      const { rows: [room] } = await db.query(
        `SELECT *, expires_at <= now() AS expired, locked_until > now() AS locked FROM rooms WHERE id=$1`,
        [String(b.roomId || '')]);
      const h = sha(String(b.token || ''));
      const role = room?.teacher_token === h ? 'teacher' : room?.student_token === h ? 'student' : null;
      if (!role) return fail(401, "Havola noto'g'ri");
      if (room.expired) return fail(410, 'Havola muddati tugagan');

      if (role === 'student' && room.pass_hash) {
        if (room.locked) return fail(429, "Ko'p urinish. 5 daqiqadan so'ng qayta urining", { needPassword: true });
        if (!b.password) return fail(401, 'Parolni kiriting', { needPassword: true });
        if (!checkPass(String(b.password).slice(0, 64), room.pass_hash)) {
          await db.query(
            `UPDATE rooms SET pass_fails = CASE WHEN pass_fails >= 9 THEN 0 ELSE pass_fails + 1 END,
             locked_until = CASE WHEN pass_fails >= 9 THEN now() + interval '5 minutes' ELSE locked_until END
             WHERE id=$1`, [room.id]);
          return fail(401, "Parol noto'g'ri", { needPassword: true });
        }
      }
      const session = signRoomToken({ room_id: room.id, role, name: role === 'teacher' ? 'Ustoz' : 'Oquvchi', iat: Date.now() });
      return res.json({ ok: true, session, role });
    }
    return fail(404, "Noma'lum amal");
  } catch (e) {
    console.error('lesson.js:', e);
    return fail(500, 'Server xatosi');
  } finally { db?.release(); }
}

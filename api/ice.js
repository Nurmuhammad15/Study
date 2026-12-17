// TURN ma'lumotlari Variables'dan olinadi (faqat xona tokeni bilan)
import { verifyRoomToken } from './auth.js';

export default function handler(req, res) {
  if (!verifyRoomToken(req.headers['x-room-token'])) return res.status(401).json({ ok: false });
  const { TURN_URL, TURN_USERNAME, TURN_CREDENTIAL } = process.env;
  const ice = TURN_URL && TURN_USERNAME && TURN_CREDENTIAL
    ? [{ urls: TURN_URL.split(',').map(s => s.trim()).filter(Boolean), username: TURN_USERNAME, credential: TURN_CREDENTIAL }]
    : [];
  res.status(200).json({ ok: true, ice });
}

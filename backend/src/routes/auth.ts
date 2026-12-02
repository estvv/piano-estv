import express, { Router } from 'express';
import { z } from 'zod';
import { requireUser } from '../auth/session.js';
import { authUrl } from '../auth/sso.js';
import type { DB } from '../db/index.js';
import { MAX_AVATAR_BYTES, sniffImageType } from '../users.js';

const profileBody = z.object({ display_name: z.string().trim().min(1, 'Le nom affiché est vide').max(40, 'Nom affiché : 40 caractères maximum') });

export function authRoutes(db: DB) {
  const router = Router();
  // Signing in and out, and passwords, are on auth-estv: `login` is where to
  // send the browser, `denied` when the account may not open piano.
  router.get('/me', (req, res) => {
    res.json({ success: true, data: req.user ?? null, denied: req.sso?.status === 403, login: `${authUrl()}/login` });
  });

  router.patch('/profile', requireUser, (req, res) => {
    const parsed = profileBody.safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ success: false, error: parsed.error.issues[0].message });
    db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(parsed.data.display_name, req.user!.id);
    res.json({ success: true });
  });

  router.put('/avatar', requireUser, express.raw({ type: 'image/*', limit: MAX_AVATAR_BYTES }), (req, res) => {
    const bytes = Buffer.isBuffer(req.body) ? req.body : null;
    const type = bytes ? sniffImageType(bytes) : null;
    if (!bytes || !type) return void res.status(400).json({ success: false, error: 'Image invalide (WebP, JPEG ou PNG)' });
    db.prepare('UPDATE users SET avatar = ?, avatar_type = ?, avatar_updated_at = ? WHERE id = ?').run(bytes, type, Date.now(), req.user!.id);
    res.json({ success: true });
  });

  router.delete('/avatar', requireUser, (req, res) => {
    db.prepare('UPDATE users SET avatar = NULL, avatar_type = NULL, avatar_updated_at = NULL WHERE id = ?').run(req.user!.id);
    res.json({ success: true });
  });

  return router;
}

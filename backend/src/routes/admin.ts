import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../auth/session.js';
import type { DB } from '../db/index.js';
import { USER_FIELDS_SQL } from '../users.js';

// Accounts are created, renamed and given passwords on auth-estv; here, the
// admin sees who uses piano, and can turn an account off for piano only.
// Admin rights follow auth-estv.
const displayName = z.string().trim().min(1).max(40, 'Nom affiché : 40 caractères maximum');

export function adminRoutes(db: DB) {
  const router = Router();
  router.use(requireAdmin);

  router.get('/users', (_req, res) => {
    const users = db.prepare(`
      SELECT ${USER_FIELDS_SQL}, u.disabled, u.created_at,
        NULLIF(MAX(
          COALESCE((SELECT MAX(at) FROM piece_takes k WHERE k.user_id = u.id), 0),
          COALESCE((SELECT MAX(created_at) FROM pieces p WHERE p.user_id = u.id), 0),
          -- Noon of the last day played.
          COALESCE((SELECT (CAST(strftime('%s', MAX(day)) AS INTEGER) + 43200) * 1000 FROM piece_time t WHERE t.user_id = u.id), 0)
        ), 0) AS last_activity
      FROM users u ORDER BY u.created_at
    `).all() as Record<string, unknown>[];
    res.json({ success: true, data: users.map((u) => ({ ...u, is_admin: !!u.is_admin, disabled: !!u.disabled })) });
  });

  router.patch('/users/:id', (req, res) => {
    const id = Number(req.params.id);
    const parsed = z.object({
      display_name: displayName.optional(),
      disabled: z.boolean().optional(),
    }).safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ success: false, error: parsed.error.issues[0].message });
    const { display_name, disabled } = parsed.data;
    const self = id === req.user!.id;
    if (self && disabled !== undefined) {
      return void res.status(400).json({ success: false, error: 'Impossible de désactiver son propre compte' });
    }
    if (display_name !== undefined) db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(display_name, id);
    if (disabled !== undefined) db.prepare('UPDATE users SET disabled = ? WHERE id = ?').run(disabled ? 1 : 0, id);
    res.json({ success: true });
  });

  router.delete('/users/:id', (req, res) => {
    const id = Number(req.params.id);
    if (id === req.user!.id) return void res.status(400).json({ success: false, error: 'Impossible de supprimer son propre compte' });
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    res.json({ success: true });
  });

  return router;
}

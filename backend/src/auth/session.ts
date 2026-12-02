import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { DB } from '../db/index.js';
import { toPublicUser, USER_FIELDS_SQL, type PublicUser } from '../users.js';
import { sso } from './sso.js';

// Accounts come from the estv single sign-on (auth-estv): this app keeps a
// local row per account (pieces, avatar), found by username and created on
// the first visit. The old local sessions table is left unused.

export type SessionUser = PublicUser;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: SessionUser;
    }
  }
}

// No usable password: sign-in only goes through auth-estv.
const NO_PASSWORD = '!sso';

// Populates req.user when the visitor is signed in and may open piano. Never
// rejects: guests use the app too, the routes that need an account say so
// (requireUser). `check` is replaced in tests.
export function loadSession(db: DB, check: RequestHandler = sso('piano')) {
  const find = db.prepare(`SELECT ${USER_FIELDS_SQL}, u.disabled FROM users u WHERE lower(u.username) = lower(?)`);
  const create = db.prepare('INSERT INTO users (username, display_name, password_hash, is_admin, created_at) VALUES (?, ?, ?, ?, ?)');
  const setAdmin = db.prepare('UPDATE users SET is_admin = ? WHERE id = ?');

  return (req: Request, res: Response, next: NextFunction) => {
    void check(req, res, () => {
      const account = req.sso?.user;
      if (account) {
        let row = find.get(account.username) as Record<string, unknown> | undefined;
        if (!row) {
          create.run(account.username, account.display_name, NO_PASSWORD, account.is_admin ? 1 : 0, Date.now());
          row = find.get(account.username) as Record<string, unknown>;
        } else if (!!row.is_admin !== account.is_admin) {
          // Admin rights follow auth-estv.
          setAdmin.run(account.is_admin ? 1 : 0, row.id);
          row.is_admin = account.is_admin ? 1 : 0;
        }
        if (!row.disabled) req.user = toPublicUser(row);
      }
      next();
    });
  };
}

export function requireUser(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return void res.status(401).json({ success: false, error: 'Non connecté' });
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  requireUser(req, res, () => {
    if (!req.user!.is_admin) return void res.status(403).json({ success: false, error: 'Réservé à l’admin' });
    next();
  });
}

// Sessions of before the single sign-on: nothing uses them any more.
export function purgeExpiredSessions(db: DB) {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
}

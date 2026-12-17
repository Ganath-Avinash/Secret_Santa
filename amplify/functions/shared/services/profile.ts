import type { Profile } from '../../../../src/domain/types';
import { keyOf, SK, userPk } from '../keys';
import type { Deps, Request } from '../ports';
import * as v from '../validate';

function toProfile(userId: string, i: Record<string, unknown>): Profile {
  const p: Profile = { id: userId, name: String(i.name ?? ''), email: String(i.email ?? '') };
  if (typeof i.phone === 'string' && i.phone) p.phone = i.phone;
  if (typeof i.birthday === 'string' && i.birthday) p.birthday = i.birthday;
  return p;
}

/** The profile is created on first use from the verified token claims. The email always comes from the token. */
export async function getMe(deps: Deps, req: Request) {
  const key = keyOf(userPk(req.userId), SK.profile);
  const existing = await deps.store.get(key);
  if (existing) return { body: toProfile(req.userId, existing) };
  const email = req.email ?? '';
  const name = (req.name ?? email.split('@')[0] ?? 'Member').slice(0, 60) || 'Member';
  const item = { ...key, name, email, createdAt: deps.now().toISOString() };
  await deps.store.put(item);
  return { body: toProfile(req.userId, item) };
}

export async function updateMe(deps: Deps, req: Request) {
  const o = v.asObject(req.body);
  const name = v.text(o.name, 'name', { max: 60 });
  const phone = v.phone(o.phone);
  // Birthday: absent leaves it as is; null or '' clears it; otherwise it must be a real 'MM-DD'.
  const clearBirthday = o.birthday === null || o.birthday === '';
  const birthday = o.birthday === undefined || clearBirthday ? undefined : v.birthday(o.birthday);
  await getMe(deps, req);
  const key = keyOf(userPk(req.userId), SK.profile);
  await deps.store.update(key, {
    set: { name, ...(phone ? { phone } : {}), ...(birthday ? { birthday } : {}) },
    remove: [...(phone ? [] : ['phone']), ...(clearBirthday ? ['birthday'] : [])],
  });
  const updated = await deps.store.get(key);
  return { body: toProfile(req.userId, updated ?? { ...key, name, email: req.email ?? '' }) };
}

export async function displayNameFor(deps: Deps, req: Request): Promise<string> {
  const r = await getMe(deps, req);
  return (r.body as Profile).name || 'Member';
}

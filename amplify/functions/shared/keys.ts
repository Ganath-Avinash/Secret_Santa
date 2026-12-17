/** Single-table key layout. Mirrors SDD section 4.1. */
export const groupPk = (groupId: string) => `GROUP#${groupId}`;
export const userPk = (userId: string) => `USER#${userId}`;
export const invitePk = (code: string) => `INVITE#${code}`;
/** Phase A: share code -> { ownerId, listId }. Unique by conditional put. */
export const sharePk = (code: string) => `SHARE#${code}`;
export const ratePk = (userId: string) => `RATE#${userId}`;
/** Release 3: pods (SDD 4.1 `POD#season#band` / `POD#id`), a pointer from pod id to its partition, mail outbox and day buckets for the jobs Lambda. */
export const podPk = (season: string, band: string) => `POD#${season}#${band}`;
export const podRefPk = (podId: string) => `PODREF#${podId}`;
export const outboxPk = (id: string) => `OUTBOX#${id}`;
/** Day bucket of work for the daily job: groups whose addresses are due for deletion, proof images that expire. */
export const cleanupPk = (date: string) => `CLEANUP#${date}`;
/** Day bucket of groups whose draw date falls on that day (safety net if a schedule was not created). */
export const duePk = (date: string) => `DUE#${date}`;

export const SK = {
  meta: 'META',
  profile: 'PROFILE',
  inviteGroup: 'GROUP',
  member: (u: string) => `MEMBER#${u}`,
  block: (a: string, b: string) => `BLOCK#${a}#${b}`,
  wish: (u: string, itemId: string) => `WISH#${u}#${itemId}`,
  gives: (u: string) => `GIVES#${u}`,
  getsFrom: (u: string) => `GETSFROM#${u}`,
  notice: (u: string, id: string) => `NOTICE#${u}#${id}`,
  msg: (thread: string, id: string) => `MSG#${thread}#${id}`,
  buy: (u: string) => `BUY#${u}`,
  proof: (u: string) => `PROOF#${u}`,
  thanks: (u: string) => `THANKS#${u}`,
  /** Choose-your-Santa wishes of one member (encrypted). */
  pref: (u: string) => `PREF#${u}`,
  /** A block a member made on another member. Kept apart from BLOCK# so the organiser never sees who blocked whom. */
  ublock: (blocker: string, target: string) => `UBLOCK#${blocker}#${target}`,
  report: (reporter: string, target: string) => `REPORT#${reporter}#${target}`,
  /** Report count and mute flag of one message thread. Holds no message content. */
  thread: (t: string) => `THREAD#${t}`,
  remind: (kind: string) => `REMIND#${kind}`,
  pod: (id: string) => `POD#${id}`,
  podRef: 'REF',
  podMember: (podId: string) => `PODMEM#${podId}`,
  outbox: 'MAIL',
  shareMeta: 'META',
  /** Phase A: USER#id / WISHLIST#listId (personal list) and USER#id / FOLLOW#listId (a list the user follows). */
  wishlist: (listId: string) => `WISHLIST#${listId}`,
  follow: (listId: string) => `FOLLOW#${listId}`,
  /** Phase B: activity feed item (no assignment data) and the white elephant turn order. */
  activity: (at: string, id: string) => `ACTIVITY#${at}#${id}`,
  turnOrder: 'TURNORDER',
} as const;

export const PREFIX = {
  member: 'MEMBER#',
  block: 'BLOCK#',
  wish: 'WISH#',
  wishOf: (u: string) => `WISH#${u}#`,
  noticeOf: (u: string) => `NOTICE#${u}#`,
  msgOf: (thread: string) => `MSG#${thread}#`,
  buy: 'BUY#',
  pref: 'PREF#',
  ublock: 'UBLOCK#',
  thread: 'THREAD#',
  report: 'REPORT#',
  pod: 'POD#',
  wishlist: 'WISHLIST#',
  follow: 'FOLLOW#',
  activity: 'ACTIVITY#',
} as const;

export const keyOf = (pk: string, sk: string) => ({ PK: pk, SK: sk });

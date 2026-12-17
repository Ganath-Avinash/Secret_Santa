/** Single-table key layout. Mirrors SDD section 4.1. */
export const groupPk = (groupId: string) => `GROUP#${groupId}`;
export const userPk = (userId: string) => `USER#${userId}`;
export const invitePk = (code: string) => `INVITE#${code}`;
export const ratePk = (userId: string) => `RATE#${userId}`;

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
} as const;

export const PREFIX = {
  member: 'MEMBER#',
  block: 'BLOCK#',
  wish: 'WISH#',
  wishOf: (u: string) => `WISH#${u}#`,
  noticeOf: (u: string) => `NOTICE#${u}#`,
  msgOf: (thread: string) => `MSG#${thread}#`,
  buy: 'BUY#',
} as const;

export const keyOf = (pk: string, sk: string) => ({ PK: pk, SK: sk });

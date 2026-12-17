# Backend architecture notes

Plain-words guide to the AWS pieces in `amplify/`. Region: ap-south-1 (Mumbai). Nothing here has been deployed from the build machine, so check each piece on the first sandbox deploy (see "Not verified" at the end).

## What each piece does

| Piece | Job | Where in the repo |
|---|---|---|
| Cognito user pool | Sign-up, email verification code, sign-in, password reset. Issues the ID token that holds the user id (`sub`), name and email | `amplify/auth/resource.ts` |
| API Gateway (HTTP API) | The one public door. Checks the token on every route except the invite preview, applies throttling, passes the call to a Lambda | `amplify/infra/santa-api.ts` |
| Lambda `api` | Every route except the draw, the repair and account deletion: groups, members, wishlists, reveal, notices, messages, gifts, pods, wishes, close, next round, reports, blocks, gift ideas | `amplify/functions/api/handler.ts` |
| Lambda `draw-repair` | The draw, marking a member out, a giver withdrawing after the draw, and deleting an account (which can need a repair). The only function that holds the draw and repair code besides `jobs` | `amplify/functions/draw-repair/handler.ts` |
| Lambda `jobs` (new) | Work that nobody asks for with a button: the scheduled draw for groups and pods, reminders, sending email, and the daily clean-up. The only function allowed to call SES | `amplify/functions/jobs/handler.ts` |
| EventBridge Scheduler (new) | One-time alarms per group (draw, wishlist reminder, draw-day reminder, exchange reminder) and one short-lived alarm per queued email batch. A dead-letter queue catches events it could not deliver | `amplify/infra/santa-api.ts`, `amplify/functions/shared/services/schedule.ts` |
| EventBridge rule (new) | Starts `jobs` once a day at 02:00 India time | same CDK file |
| SES (new) | Email: invitations, draw complete, assignment updated, reminders | `amplify/functions/shared/mail/` |
| Bedrock (new, behind a flag) | One-line gift ideas | `amplify/functions/shared/aws/bedrock.ts` |
| DynamoDB table `SantaTable` | All data in one table. On-demand billing, point-in-time recovery, deletion protection in prod. A TTL attribute removes rate-limit counters, invite codes and proof images | table layout: SDD 4.1 |
| KMS key | One customer-managed key. Encrypts addresses, phone numbers, who-gives-to-whom and choose-your-Santa wishes. Rotation on. Only the three Lambda roles may use it, and only with an encryption context of `groupId` and `userId` | `amplify/infra/santa-api.ts` |
| CloudWatch | Log groups with 30 day retention, access logs without IP or user id, and one error alarm per Lambda (three now) | same file |

Amplify's generated data API is not used. Routes are listed once in `amplify/functions/shared/route-table.ts`; both the CDK stack and the Lambda router read that list.

## How privacy is kept

- The caller's id always comes from the token. No route reads it from the path, query or body.
- The reveal route reads only the caller's own `GIVES#` item. No route returns a giver or a list of matches. A test calls every route as every user and scans the responses.
- Who-gives-to-whom and addresses are encrypted before they reach DynamoDB. The plaintext never appears in the table or in logs; the logger redacts sensitive field names.
- The draw saves in one transaction that only succeeds if the group is still undrawn and unchanged. A repair is guarded by the group version and retried up to three times.
- Someone with admin rights on the AWS account can change the key policy and then decrypt. The SDD requires the About page to say so (FR-12.2).

## Running costs: what to check

Release 3 adds a third Lambda, Scheduler calls (a handful per group, plus one per email batch), one SQS queue (normally empty), a daily rule, SES sending and, if you switch the flag on, Bedrock calls. Check current pricing for each. Bedrock is billed per token and varies a lot by model; the ideas route is rate limited to 10 calls an hour per person, but check current pricing for your model before turning it on.

I have not put prices here because they change. Check current pricing for each item.

- **KMS key**: a flat monthly charge per customer-managed key plus a per-request charge. This is the steady cost. Every reveal and every draw makes KMS calls (a 30-person draw makes about 60).
- **DynamoDB**: pay per read and write on demand, plus storage. Point-in-time recovery adds a storage-based charge. Strongly consistent reads are used throughout.
- **Lambda and API Gateway**: pay per request and compute time. Low at demo scale. Check your account's free tier and whether it applies.
- **CloudWatch**: log storage and the two alarms. Alarms are billed per alarm.
- **Cognito**: priced by monthly active users, with a free tier whose terms have changed over time. Cognito's default email sender has a daily cap; move to SES before wider use (SDD risk SD-2).
- **Amplify Hosting** for the web app is billed separately.
- Set an AWS Budget alert on day one (SDD section 10). It is not created by this stack.

## What release 3 added

**Routes** (all in `route-table.ts`, same paths the app already calls): `GET /v1/groups/{id}/members`, `GET` and `PUT .../preferences`, `POST .../close`, `POST .../next-round`, `POST .../messages/{id}/mute`, `DELETE /v1/me`, `GET /v1/pods?band=`, `POST /v1/pods/{id}/join`, `DELETE /v1/pods/{id}/membership`, `POST .../report-user`, `POST .../block-user`, `GET .../ideas`. The mute path names its last part `{messageId}` because API Gateway wants one name in that position; the code reads it as the thread id.

**New table items** (same table, same key names):

| PK | SK | What it is |
|---|---|---|
| `POD#<season>#<band>` | `POD#<id>` | A pod: state, member ids, dates. Season is year plus occasion, e.g. `2026-christmas` |
| `PODREF#<id>` | `REF` | Points from a pod id to its partition |
| `USER#<id>` | `PODMEM#<podId>` | A pod the person is in (used when deleting an account) |
| `GROUP#<id>` | `PREF#<user>` | Choose-your-Santa wishes, encrypted |
| `GROUP#<id>` | `UBLOCK#<blocker>#<target>` | A block one member made. Kept apart from the organiser's `BLOCK#` list so the organiser never sees who blocked whom. The draw and the repair read both |
| `GROUP#<id>` | `REPORT#<reporter>#<target>` | A report with its reason. No route returns it; it is for whoever runs the app |
| `GROUP#<id>` | `THREAD#<threadId>` | Report count and mute flag of a message thread. No message text |
| `GROUP#<id>` | `REMIND#<kind>` | Marker so a reminder is sent once |
| `CLEANUP#<date>`, `DUE#<date>`, `OUTBOX#<id>` | | Day buckets and the email outbox the jobs Lambda reads. They expire on their own (TTL). They let the daily job find work without scanning the table |

**Pods.** The pod id is also the id of the group. The first and second person to join are stored as plain members with no group record, so no group shows up anywhere. The third person creates the group (no organiser: `organiserId` is `system`), writes a `POD_READY` notice for each member, sets the wishlist deadline two days out and the draw three days out, and schedules the draw. A fourth person can still join until the wishlist deadline. Addresses are encrypted with the group id from the first join. When the draw date comes, `jobs` takes out anyone without a finished wishlist and draws; if fewer than 3 are left, the pod is closed and the rest get a notice. The system closes a pod's group 30 days after its draw.

**Blocks and reports (FR-10.5).** Both add a pair the draw and the repair must keep apart. A block made after the draw cannot undo a match that already exists; the person can withdraw, and the repair then respects it. The repair is not started automatically, because the `api` Lambda does not hold the repair code.

**Mute (FR-8.4).** The dashboard shows `{ threadId, reports, muted }` for reported threads and nothing else. Muting is only possible for a thread somebody reported, so the id cannot be guessed. A muted thread disappears for both people and takes no new messages.

**Next round (FR-2.10).** The new group points at the old one. It does not copy the old matches. At draw time the server reads the old matches itself and passes them to the draw as pairs to avoid; the draw drops that rule only if it would otherwise be impossible. People come over as "invited" with no address or wishlist and must opt in again. New dates are 14 and 21 days from today; the organiser edits them.

**Account deletion (FR-1.5).** Before the draw the person is removed like someone who left. After the draw the repair runs first. If too few people would remain, the person is still erased and their giver is left to ask for a new match. An organiser's groups are closed (there is no hand-over) and the others get a notice. The Cognito sign-in is deleted by the app through Cognito; the backend has no right to delete users, on purpose.

**Email.** Templates (`mail/templates.ts`) have no member name, no group name and no giver information; everyone gets the same words plus a link. Only `jobs` can call SES, from the one address in `SES_FROM_ADDRESS`. The `api` and `draw-repair` Lambdas cannot wait 30 seconds for 30 emails at one a second, so they write the request to an outbox item and set a one-time schedule about 90 seconds ahead; `jobs` then sends the batch. Email can therefore arrive a minute or two after the action. With `SES_FROM_ADDRESS` unset nothing is sent and the log says so. While the SES account is in the sandbox, an unverified recipient is skipped and logged (not an error). The one-second gap is kept inside one running Lambda; two containers at once could go faster.

**Gift ideas.** `GET .../ideas` answers `enabled: false` unless the stack was deployed with `IDEAS_ENABLED=true` and `BEDROCK_MODEL_ID`. There is no default model. The model gets the receiver's wishlist item titles and the group budget, nothing else. Titles are free text typed by the receiver, so the prompt tells the model to treat them as data. Result lines are plain text; the app must show them as text.

**Reminders.** Wishlist reminder (day before the deadline, only to people who have not finished), draw day, and exchange. The contract has no exchange date, so the exchange reminder goes out 7 days after the draw date. This is an assumption; add an exchange date to the group if you want it exact.

## Phase A: personal wish lists, following, birthdays, guides

Items in the one table: `USER#id / WISHLIST#listId` (list with up to 50 items embedded, max 20 lists), `SHARE#code / META` (`{ownerId, listId}`, created with the list in one transaction by conditional put, so a code is unique; retried on collision), `USER#id / FOLLOW#listId` (max 100). No new GSI. Ownership is structural: personal-list keys are built from the caller's id, so another person's list id is NOT_FOUND. A private list, an unknown code and a deleted list all return the same NOT_FOUND.

Public view: `GET /v1/shared/{code}` has no authorizer and a strict throttle (3/s, burst 6); it never reads identity, so `following` is always false. Signed-in clients call `GET /v1/me/shared/{code}` (same body, `following` computed); the client should try the anonymous route first and use the authed one when signed in. The body has owner display name, list id, title, theme, items, share code and nothing else. Followers see the owner's birthday (`ownerBirthday`) only in their following list.

Birthdays are `MM-DD` on the profile (`PUT /v1/me`; absent keeps it, null or empty clears it). Days are counted from the UTC date; a 02-29 birthday is kept on 02-28 in non-leap years. Guides are static sample data (`sample: true`), sign-in required. Account deletion removes the person's lists and share codes; follows by others to a deleted or private list are skipped.

## Choices that differ from the SDD, and why

- The two Lambdas are built with CDK `NodejsFunction` (esbuild) inside the Amplify stack, not with `defineFunction`. Amplify function stacks and the custom stack would otherwise depend on each other in a circle (the API needs the function ARN, the function needs the table name and key). Bundling still uses esbuild at synth time.
- Proof-of-purchase images are kept as a separate DynamoDB item with a 30 day TTL, size-limited, instead of S3. DynamoDB items are capped at 400 KB, so large screenshots are refused. Move to S3 when proofs need to be bigger.
- A group is limited to 30 members. This keeps the draw inside one DynamoDB transaction (3 items per member, plus one).
- The invite preview (`GET /v1/invites/{code}`) is public so the join page can show the group before sign-in. It returns only name, budget, currency and draw date, with its own throttle.
- Email goes through a small outbox and the `jobs` Lambda instead of straight from the request, because of API Gateway's 30 second limit and the one-per-second rule.
- Member blocks live in their own item type so the organiser's off-limits list does not show who blocked whom.
- Messages are stored as plain text in DynamoDB (as in the SDD table), not encrypted.

## Deploy settings

- `AWS_REGION=ap-south-1` before `npx ampx sandbox`. The stack warns if the region differs.
- Production is the Amplify branch `main` or `SANTA_STAGE=prod`.
- Release 3 settings at synth time (all optional): `SES_FROM_ADDRESS` (sender; must be a verified SES identity in `SES_REGION`, which defaults to the stack region), `SES_REGION`, `IDEAS_ENABLED=true` with `BEDROCK_MODEL_ID` (both needed; the Bedrock permission is only granted to the model named). Verify the sender in the SES console or with `aws sesv2 create-email-identity`; ask AWS for production access before inviting people who are not verified (SDD risk SD-3).
- Optional environment variables at synth time: `SANTA_ALLOWED_ORIGINS` (comma-separated; default allows any origin, which is acceptable only because calls use a bearer token and no cookies, but set it for production) and `SANTA_APP_URL` (used in invite links).
- Outputs for the web app: API URL, user pool id and client id, written to `amplify_outputs.json` under `custom` and as CloudFormation outputs.

## Not verified (no AWS credentials here)

Phase A: the no-authorizer route and its throttle in a real API Gateway; client use of the two shared routes (only the backend was built).

Release 3, all of it:
- That EventBridge Scheduler accepts the schedules as built (`at(...)` in `Asia/Kolkata`, delete after run, retry policy, dead-letter queue) and that the Scheduler role can start `jobs`. The tests use a recording fake. Check the first schedule in the console after creating a group.
- That SES sends: a verified sender, sandbox behaviour, the `ses:FromAddress` condition, and that `MessageRejected` is what the sandbox returns for an unverified recipient.
- That Bedrock accepts the Converse call for your model id and that the IAM resources I granted cover it (cross-region model ids need both the profile and the model in each region). The tests use a fake client.
- That the jobs Lambda's 5 minute timeout is enough for a 30 person batch at one email a second (about 30 seconds on paper).
- That a daily run at 02:00 India time suits you, and the exchange-reminder rule above.
- The new SDK calls were only checked by the type checker, not against live services. The Node 22 runtime bundles these SDK clients, so they are not packed into the Lambdas.
- Race behaviour of pod joins and close under real DynamoDB. Tests simulate a competing writer by changing the item just before the write; real conflicts also show up as `TransactionConflict`, which the store maps to the same retry.

Earlier releases:

- A real deploy, real Cognito tokens through the JWT authorizer, and real KMS and DynamoDB calls.
- That the Node 22 runtime's bundled AWS SDK matches the SDK versions in `package.json`.
- Account limits and quotas (Lambda concurrency, KMS request rates, API Gateway throttle quotas). Check them in your account.
- What the check covers instead: the CDK template is synthesised and asserted in `tests/backend/infra.test.ts`, the full Amplify backend synthesises with real esbuild bundling, and all handler logic runs against an in-memory DynamoDB and KMS fake.

Phase B (exchange types):
- Activity items live at `ACTIVITY#time#id` in the group partition, are readable by members, and hold no assignment data (a test scans the text). Items that name a member carry `userId` so account deletion removes them.
- White elephant has no draw: `POST /draw` answers INVALID (the scheduled draw skips it). The organiser sets a random turn order once; a conditional write (`TURNORDER` item absent, group version and state unchanged) moves the group to DRAWN.
- `GET santa-reveal` reads `GETSFROM` only for secret-santa groups with `revealAfterExchange` in DELIVERED or CLOSED, decrypting with the caller's own KMS encryption context; otherwise it returns `{santaName:null}` without any decrypt. Unverified against real KMS and DynamoDB.

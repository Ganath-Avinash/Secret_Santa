# Backend architecture notes

Plain-words guide to the AWS pieces in `amplify/`. Region: ap-south-1 (Mumbai). Nothing here has been deployed from the build machine, so check each piece on the first sandbox deploy (see "Not verified" at the end).

## What each piece does

| Piece | Job | Where in the repo |
|---|---|---|
| Cognito user pool | Sign-up, email verification code, sign-in, password reset. Issues the ID token that holds the user id (`sub`), name and email | `amplify/auth/resource.ts` |
| API Gateway (HTTP API) | The one public door. Checks the token on every route except the invite preview, applies throttling, passes the call to a Lambda | `amplify/infra/santa-api.ts` |
| Lambda `api` | Every route except the draw and the repair: groups, members, wishlists, reveal, notices, messages, gifts | `amplify/functions/api/handler.ts` |
| Lambda `draw-repair` | The draw, marking a member out, and a giver withdrawing after the draw. The only function that holds the draw and repair code | `amplify/functions/draw-repair/handler.ts` |
| DynamoDB table `SantaTable` | All data in one table. On-demand billing, point-in-time recovery, deletion protection in prod. A TTL attribute removes rate-limit counters, invite codes and proof images | table layout: SDD 4.1 |
| KMS key | One customer-managed key. Encrypts addresses, phone numbers and who-gives-to-whom. Rotation on. Only the two Lambda roles may use it, and only with an encryption context of `groupId` and `userId` | `amplify/infra/santa-api.ts` |
| CloudWatch | Log groups with 30 day retention, access logs without IP or user id, and one error alarm per Lambda | same file |

Amplify's generated data API is not used. Routes are listed once in `amplify/functions/shared/route-table.ts`; both the CDK stack and the Lambda router read that list.

## How privacy is kept

- The caller's id always comes from the token. No route reads it from the path, query or body.
- The reveal route reads only the caller's own `GIVES#` item. No route returns a giver or a list of matches. A test calls every route as every user and scans the responses.
- Who-gives-to-whom and addresses are encrypted before they reach DynamoDB. The plaintext never appears in the table or in logs; the logger redacts sensitive field names.
- The draw saves in one transaction that only succeeds if the group is still undrawn and unchanged. A repair is guarded by the group version and retried up to three times.
- Someone with admin rights on the AWS account can change the key policy and then decrypt. The SDD requires the About page to say so (FR-12.2).

## Running costs: what to check

I have not put prices here because they change. Check current pricing for each item.

- **KMS key**: a flat monthly charge per customer-managed key plus a per-request charge. This is the steady cost. Every reveal and every draw makes KMS calls (a 30-person draw makes about 60).
- **DynamoDB**: pay per read and write on demand, plus storage. Point-in-time recovery adds a storage-based charge. Strongly consistent reads are used throughout.
- **Lambda and API Gateway**: pay per request and compute time. Low at demo scale. Check your account's free tier and whether it applies.
- **CloudWatch**: log storage and the two alarms. Alarms are billed per alarm.
- **Cognito**: priced by monthly active users, with a free tier whose terms have changed over time. Cognito's default email sender has a daily cap; move to SES before wider use (SDD risk SD-2).
- **Amplify Hosting** for the web app is billed separately.
- Set an AWS Budget alert on day one (SDD section 10). It is not created by this stack.

## Choices that differ from the SDD, and why

- The two Lambdas are built with CDK `NodejsFunction` (esbuild) inside the Amplify stack, not with `defineFunction`. Amplify function stacks and the custom stack would otherwise depend on each other in a circle (the API needs the function ARN, the function needs the table name and key). Bundling still uses esbuild at synth time.
- Proof-of-purchase images are kept as a separate DynamoDB item with a 30 day TTL, size-limited, instead of S3. DynamoDB items are capped at 400 KB, so large screenshots are refused. Move to S3 when proofs need to be bigger.
- A group is limited to 30 members. This keeps the draw inside one DynamoDB transaction (3 items per member, plus one).
- The invite preview (`GET /v1/invites/{code}`) is public so the join page can show the group before sign-in. It returns only name, budget, currency and draw date, with its own throttle.
- Not built: group close and the 30-day address deletion job, scheduled draw and reminders (EventBridge), email (SES), organiser mute of a message thread, account deletion. The contract has no call for them.
- Messages are stored as plain text in DynamoDB (as in the SDD table), not encrypted.

## Deploy settings

- `AWS_REGION=ap-south-1` before `npx ampx sandbox`. The stack warns if the region differs.
- Production is the Amplify branch `main` or `SANTA_STAGE=prod`.
- Optional environment variables at synth time: `SANTA_ALLOWED_ORIGINS` (comma-separated; default allows any origin, which is acceptable only because calls use a bearer token and no cookies, but set it for production) and `SANTA_APP_URL` (used in invite links).
- Outputs for the web app: API URL, user pool id and client id, written to `amplify_outputs.json` under `custom` and as CloudFormation outputs.

## Not verified (no AWS credentials here)

- A real deploy, real Cognito tokens through the JWT authorizer, and real KMS and DynamoDB calls.
- That the Node 22 runtime's bundled AWS SDK matches the SDK versions in `package.json`.
- Account limits and quotas (Lambda concurrency, KMS request rates, API Gateway throttle quotas). Check them in your account.
- What the check covers instead: the CDK template is synthesised and asserted in `tests/backend/infra.test.ts`, the full Amplify backend synthesises with real esbuild bundling, and all handler logic runs against an in-memory DynamoDB and KMS fake.

# Deploying Secret Santa, Sorted to AWS

This guide is for Luna. You do not need to be a software engineer. Every step says what to type, what you should see, and what to do if you do not see it.

Read the whole guide once before you start. Parts 1 to 3 cost nothing or almost nothing. Parts 4 and 5 create real AWS resources that can cost money. Part 8 shows how to turn everything off.

## How the pieces fit

- **The front end** is the website people see. It is built from the files in `src/`.
- **The back end** is the part that stores groups and runs the draw. It lives in `amplify/` and runs on AWS. It has a sign-in service (Amazon Cognito), a database (DynamoDB), a locked key store for encrypting addresses (KMS), two small programs (Lambda) and a web address for them (API Gateway).
- **Mock mode** is a pretend back end that runs inside your browser. It needs no AWS account. The demo video uses it.
- **AWS Amplify** is the AWS product that builds the back end from the `amplify/` folder and can also host the website.

## 1. What you need first

### 1.1 Things to have

| Need | Notes |
|---|---|
| An AWS account | Sign up at aws.amazon.com. It needs a card and a phone number. |
| The region **ap-south-1** (Asia Pacific, Mumbai) | A region is the physical place your resources live. The code expects Mumbai. Pick it in the top right of the AWS console every time. |
| Node.js 22 | Node is the program that runs the project's tools. Check with `node --version`. You want `v22.something`. |
| The repository | The code, on your computer. |
| A GitHub account with access to the repo | Needed only for part 5. |

Check Node:

```
node --version
```

You should see something like `v22.23.5`. If it says `command not found` or a number below 22, install Node 22 from nodejs.org (the "LTS" or "22" download) and open a new terminal window.

### 1.2 Open a terminal in the project

A terminal is a window where you type commands. On Mac it is the Terminal app. On Windows use "Windows Terminal" or Git Bash.

```
cd path/to/secret_santa
```

Replace `path/to/secret_santa` with the folder where the repository lives. Then install the project's pieces once:

```
npm ci
```

`npm ci` downloads exactly the libraries the project lists. You should see a line like `added 600 packages` and no red `ERR!` lines. If it fails with a network error, check your internet and run it again. If it fails with a version error, your Node is too old (step 1.1).

### 1.3 Create a budget alert before anything else

A budget alert emails you when AWS spending passes a number you choose. Do this first.

1. Sign in to the AWS console at console.aws.amazon.com.
2. In the search box at the top type **Billing** and open "Billing and Cost Management".
3. In the left menu choose **Budgets**, then **Create budget**.
4. Choose **Use a template (simplified)**, then **Monthly cost budget**.
5. Enter a budget name such as `santa-limit`, an amount you are comfortable losing (for example a small number in your own currency), and your email address.
6. Choose **Create budget**.

You should see the budget listed with status "OK". If the Budgets menu is missing, you are probably signed in as a user without billing access. Sign in as the account owner (the "root user") for this one step, and see part 3.1 for why you should not use the root user for anything else.

A budget alert warns you. It does not stop spending. Part 8 is how you stop.

## 2. Try the app on your computer in mock mode

Mock mode needs no AWS at all.

```
npm run dev
```

You should see a line like `Local: http://localhost:5173/`. Open that address in your browser. You should see the Secret Santa landing page. Press `Ctrl+C` in the terminal to stop it later.

If you see `Port 5173 is in use`, Vite picks the next port and prints it. Use the address it prints.

### 2.1 Demo logins

The mock comes with these people already created (from `src/api/mock/db.ts`). They all use the same password.

| Name | Email |
|---|---|
| Asha Menon (organiser of both demo groups) | `asha@example.com` |
| Ravi Iyer | `ravi@example.com` |
| Meera Nair | `meera@example.com` |
| Kabir Shah | `kabir@example.com` |
| Isha Rao (in no group, good for trying "join") | `isha@example.com` |

Password for all: `santa-demo-2026`

Two demo groups exist:

- **Office Secret Santa 2026**, invite code `NORTHPOLE1`. Not drawn yet.
- **Family Santa**, invite code `FAMILYSNOW`. Already drawn, so the reveal and gift screens have content.

Mock sign-up asks for a verification code. The mock code is always `123456`. No email is sent in mock mode.

Mock data is saved in your browser, so it survives a page reload. To reset it, open the browser developer tools, find "Local Storage" for the page and delete the key `santa.mock.db.v1` and the key `santa.mock.session.v1`, then reload.

## 3. The back end in a personal sandbox

A **sandbox** is your own private copy of the back end in AWS. It updates when you change files in `amplify/`, and you can delete it with one command.

### 3.1 Create safe credentials

Credentials are the proof that lets your computer act on your AWS account. Treat them like a bank card. Rules:

- Never paste access keys or passwords into chat, email, a GitHub issue, a file in the repo, or a message to anyone, including an AI assistant.
- Never use the root user (the email you signed up with) for daily work.
- Let the AWS tools store credentials for you. You should never type a secret into this project's files.

There are two safe ways. Option A is better. Use Option B only if A is not possible.

#### Option A: IAM Identity Center (recommended)

IAM Identity Center is AWS's sign-in service for people. It gives your computer short-lived access that expires by itself, so there is no long-lived secret to lose.

1. In the AWS console, with the region set to **Asia Pacific (Mumbai) ap-south-1**, search for **IAM Identity Center** and open it.
2. Choose **Enable**. If it asks about an organization, accept the default.
3. In the left menu choose **Users**, then **Add user**. Enter your own email and name. AWS emails you a link to set a password. Follow it.
4. In the left menu choose **Permission sets**, then **Create permission set**, then **Predefined permission set**, and choose **AdministratorAccess**. This is broad, but it is your own personal account. Name it `admin`.
5. In the left menu choose **AWS accounts**, tick your account, choose **Assign users or groups**, pick your user, then pick the `admin` permission set, and finish.
6. On the IAM Identity Center dashboard, copy the **AWS access portal URL** (it looks like `https://d-xxxxxxxxxx.awsapps.com/start`). That URL is not secret.
7. Install the AWS command line tool (AWS CLI version 2) from the AWS website, then check it:

```
aws --version
```

You should see `aws-cli/2.` followed by numbers.

8. Set up a named profile:

```
aws configure sso
```

It asks questions. Use these answers:

- SSO session name: `santa`
- SSO start URL: the access portal URL from step 6
- SSO region: `ap-south-1`
- SSO registration scopes: press Enter for the default
- A browser opens. Sign in and choose **Allow**.
- Choose your account and the `admin` role.
- Default client Region: `ap-south-1`
- Default output format: press Enter
- Profile name: `santa`

9. Check that it works:

```
aws sts get-caller-identity --profile santa
```

You should see a short block of text with your account number. If you see `The SSO session ... has expired`, run `aws sso login --profile santa` and try again. Sessions expire after some hours, so you will run that login command again on another day.

#### Option B: an IAM user (only if Option A is not possible)

An IAM user has a permanent access key, which is riskier.

1. In the AWS console search for **IAM**, choose **Users**, **Create user**, name it `santa-deployer`, and attach the policy **AdministratorAccess** (personal account only).
2. Open the user, choose **Security credentials**, **Create access key**, and choose "Command Line Interface".
3. Do not copy the key into any file or message. On your own computer, in the terminal, run:

```
aws configure --profile santa
```

The tool asks for the key and secret. Type or paste them only into that prompt. Enter `ap-south-1` as the region. Then download the `.csv` file only if you must, store it in a password manager, and delete it from Downloads.

4. Check with `aws sts get-caller-identity --profile santa`.
5. When you finish the project, delete the access key in the IAM console.

If `aws configure` or `aws sso login` fails with a browser or network error, check your internet and try again. If a command says `profile santa could not be found`, run `aws configure list-profiles` to see the names you have.

### 3.2 Start the sandbox

Tell the tool which region and profile to use, then start the sandbox. On Mac or Linux:

```
export AWS_REGION=ap-south-1
export AWS_PROFILE=santa
npx ampx sandbox --identifier luna
```

On Windows PowerShell:

```
$env:AWS_REGION = "ap-south-1"
$env:AWS_PROFILE = "santa"
npx ampx sandbox --identifier luna
```

`--identifier luna` names your sandbox so it is easy to find and delete. The first run does a one-time setup of your account in this region (AWS calls it "bootstrapping"). It may ask you to confirm. Allow it. If the setup fails with a permissions message, your user does not have enough access: go back to step 3.1.

The first deploy takes several minutes. When it finishes you should see a green "Deployment completed" message, and a new file `amplify_outputs.json` appears in the project folder. Leave this terminal window running. The sandbox watches your files and redeploys when they change. Press `Ctrl+C` to stop watching. Stopping the watch does not delete the sandbox. Part 8 does.

If you want one deploy and then to stop watching, add `--once` to the command.

If it fails:

- `Unable to resolve AWS account` or `credentials`: your login expired. Run `aws sso login --profile santa` and start again.
- `ExpiredToken`: same cause, same fix.
- A red CloudFormation error: copy the first error line and send it to a developer. Do not send secrets.
- A message saying the stack deploys to a region other than ap-south-1: you forgot `AWS_REGION`. Stop, set it, and start again.

Notes on what the sandbox contains (from `amplify/backend.ts` and `amplify/infra/santa-api.ts`):

- Sandboxes use settings that let AWS delete them cleanly. The `main` branch on Amplify Hosting is treated as production and gets deletion protection and retained data. A personal sandbox is not.
- Two optional settings are read when the back end is built, from your terminal environment: `SANTA_APP_URL` (the public web address, used in invite links) and `SANTA_ALLOWED_ORIGINS` (which websites may call the API, comma separated). If you leave them unset, invite links come out with no address in front and any website may call the API. For a first test that is fine. Set them before you share the app with real people, then start the sandbox again.

## 4. Connect the front end to the back end

The website decides which back end to use from environment variables. An **environment variable** is a named setting given to a program when it starts. The names are listed in `src/vite-env.d.ts`.

| Variable | Meaning | Where the value comes from |
|---|---|---|
| `VITE_API_MODE` | `mock` (default) or `http` (the real back end) | You type `http` |
| `VITE_API_URL` | Base address of the API | `custom.apiUrl` in `amplify_outputs.json` |
| `VITE_USER_POOL_ID` | Which Cognito sign-in pool | `custom.userPoolId` in `amplify_outputs.json` |
| `VITE_USER_POOL_CLIENT_ID` | Which app inside that pool | `custom.userPoolClientId` in `amplify_outputs.json` |

The app does not read `amplify_outputs.json` by itself. You copy three values across.

1. Open `amplify_outputs.json` in a text editor. Find the `"custom"` section. It holds `apiUrl`, `region`, `userPoolId` and `userPoolClientId`. These ids are not secrets, but do not post them publicly either.
2. In the project folder create a file named `.env.local` (note the dot at the start). Put exactly this in it, with your own values:

```
VITE_API_MODE=http
VITE_API_URL=https://xxxxxxxxxx.execute-api.ap-south-1.amazonaws.com
VITE_USER_POOL_ID=ap-south-1_xxxxxxxxx
VITE_USER_POOL_CLIENT_ID=xxxxxxxxxxxxxxxxxxxxxxxxxx
```

The user pool id starts with the region, as in `ap-south-1_AbCdEfGhI`. The app reads the region from that prefix. If the prefix is missing the app shows "VITE_USER_POOL_ID is not set".

3. Stop `npm run dev` if it is running (`Ctrl+C`) and start it again:

```
npm run dev
```

Environment variables are read only at start, so restarting is required.

You should now be able to create an account with a real email. The verification code arrives by email from Cognito (see part 6). The demo logins from part 2 do not exist in the real back end.

If it fails:

- Sign-up says the pool id or client id "is not set": the `.env.local` file is in the wrong folder, has the wrong name, or you did not restart.
- The browser shows a network or CORS error: open the browser developer tools, Console tab. Check `VITE_API_URL` has no extra characters and starts with `https://`. If you set `SANTA_ALLOWED_ORIGINS` when you built the back end, it must include `http://localhost:5173` for local testing.
- No verification email: check spam, then see part 6.

To go back to mock mode, delete `.env.local` and restart.

## 5. Host the website with AWS Amplify Hosting

**Amplify Hosting** builds your website from GitHub every time you push, and serves it on an internet address.

The repository already has a build recipe, `amplify.yml`, on the `main` branch. It runs `npm ci`, then `npm run build`, and publishes the `dist` folder. It also sets caching headers. You do not need to change it for the website itself.

Important: that file only builds the **front end**. It has no back-end step. So hosting the website does not create or update a back end. Two ways to handle that:

- For a hackathon demo, point the hosted site at your sandbox back end (the three `VITE_` values from part 4). Works as long as the sandbox exists.
- For a lasting setup, the back end must be deployed by Amplify too. That needs a back-end phase added to `amplify.yml` and a connected branch, and the back end then becomes the "production" stage. This guide does not change `amplify.yml` and that path has never been run. Ask a developer to add it, and read part 9.

### 5.1 Connect the repository

1. In the AWS console, with region **ap-south-1**, search for **AWS Amplify** and open it.
2. Choose **Create new app**, then **GitHub**, then **Next**.
3. A GitHub window asks you to authorize AWS Amplify. Choose the repository `Ganath-Avinash/secret_santa` (or your fork) only, not all repositories. You need permission on that repo for this to work. If you cannot see it, ask the owner to give you access or use a fork.
4. Choose the branch `main`. Choose **Next**.
5. On the build settings page, Amplify should show the build recipe it found. Check that it matches `amplify.yml` (npm ci, npm run build, `dist`). Choose **Next**.

### 5.2 Add the environment variables

On the app settings page open **Advanced settings** (or, after creation, **Hosting > Environment variables**) and add:

| Name | Value |
|---|---|
| `VITE_API_MODE` | `http` |
| `VITE_API_URL` | the value from part 4 |
| `VITE_USER_POOL_ID` | the value from part 4 |
| `VITE_USER_POOL_CLIENT_ID` | the value from part 4 |

If you leave out `VITE_API_MODE` the hosted site runs in mock mode. That is a valid choice for a public demo with no back end.

Also decide Node version: in Amplify, under **Hosting > Build settings**, if the build fails on version errors, set the build image's live package override for Node to 22.

Choose **Save and deploy**.

You should see the pipeline steps Provision, Build, Deploy, Verify turn green after a few minutes. If Build is red, open it and read the log. Common causes: a missing environment variable name typed wrong, or a Node version below 22.

### 5.3 Add the single-page routing rule

The site is a single-page app. Addresses like `/groups/abc` or `/join/NORTHPOLE1` are not real files. Without a rule, opening or refreshing such an address shows an error. A **rewrite rule** tells Amplify to serve `index.html` for them.

1. In Amplify, open your app, then **Hosting > Rewrites and redirects**.
2. Choose **Manage redirects**, then **Add rewrite**.
3. Fill in:
   - Source address: `</^[^.]+$|\.(?!(css|gif|ico|jpg|jpeg|js|png|txt|svg|webp|woff|woff2|ttf|map|json)$)([^.]+$)/>`
   - Target address: `/index.html`
   - Type: **200 (Rewrite)**
4. Save.

This is the pattern AWS documents for single-page apps. Check the AWS Amplify documentation if the console shows a different recommended pattern.

You should now be able to open `https://main.xxxxxxxx.amplifyapp.com/about`, refresh, and still see the About page. If you get a 404, the rule is missing or the type is "301/302" instead of 200.

### 5.4 Tell the back end the website address

Copy your Amplify address (for example `https://main.d1abc2def.amplifyapp.com`). Then in the terminal where you run the sandbox:

```
export SANTA_APP_URL=https://main.d1abc2def.amplifyapp.com
export SANTA_ALLOWED_ORIGINS=https://main.d1abc2def.amplifyapp.com,http://localhost:5173
npx ampx sandbox --identifier luna --once
```

This makes invite links carry the right address, and lets only your site and your local test call the API. It matters because without it the API accepts calls from any website.

## 6. Email and Amazon SES: what is and is not wired

**Amazon SES** (Simple Email Service) is the AWS service for sending email from your own address. I checked the code in `amplify/` and `src/`.

What is true today:

- **There is no SES code.** Nothing in `amplify/` sends mail through SES. There is no SES permission on the Lambda roles and no sender address setting.
- **Sign-up verification codes and password-reset codes are sent by Amazon Cognito**, using Cognito's own built-in email sender, because `amplify/auth/resource.ts` only sets the text of the message. Cognito's built-in sender is meant for testing, it has a low daily sending limit, and it sends from an AWS address, so messages may land in spam. Check the current AWS documentation for the exact limit.
- **Invitations are not emailed.** The "invite members" call (`inviteMembers` in `amplify/functions/shared/services/groups.ts`) checks the email list, opens the group, and returns an invite code and link. It does not send any message. The organiser shares the link or code by hand.
- **Draw-ready and other notices** are stored in the app (the in-app notices), not emailed.

So email is **not** a feature in this release beyond the Cognito verification and reset codes. Emailing invitations and notices would be new work for a developer.

### 6.1 If you later want Cognito to send through SES

This would make verification and reset emails come from your own address and lift the low limit. It needs a change to `amplify/auth/resource.ts` that does not exist yet. The AWS-side steps you can prepare now:

1. In the console, region **ap-south-1**, open **Amazon SES**.
2. Choose **Identities**, **Create identity**. Pick **Email address** for a quick test (a single address) or **Domain** if you own a domain.
3. For an email address, AWS sends a verification email. Click the link in it. The identity status should become **Verified**. For a domain, AWS shows DNS records to add at your domain provider, and verification can take a while.
4. **Sandbox limits.** A new SES account starts in the SES sandbox. In it you can send only to addresses you have verified yourself, and only a small number per day and per second. Check the SES console and current AWS documentation for the exact figures.
5. To send to anyone, request **production access**: in SES choose **Account dashboard**, **Request production access**, describe honestly what you send (account verification codes), how recipients opt in, and how you handle bounces. AWS reviews it, which can take a day or more. Use a small, truthful description.
6. SES works per region. Use the same region as your sign-in pool, or note that Cognito can use SES in a limited set of regions. Check the Cognito documentation for which region applies to ap-south-1.

Do not click "request production access" until a developer has made the code change, because you would be asking for access you are not using.

## 7. Smoke-test checklist

A **smoke test** is a quick run through the main path to see that nothing is on fire. Do it on the hosted address (or on `npm run dev` with `.env.local`). Use two browser windows (one normal, one private) so you can be two people.

- [ ] Landing page loads, no error banner.
- [ ] `/about` loads, and refreshing it does not give a 404.
- [ ] Sign up as person A with a real email you can read. The verification code email arrives (check spam). After entering the code you can sign in.
- [ ] Password reset: request one, the email arrives, the new password works.
- [ ] Person A creates a group with a name, budget and dates.
- [ ] The invite link or code appears. Copying the link and opening it in the private window shows a group preview.
- [ ] Persons B and C (use different email addresses) sign up and join with the code.
- [ ] Each person adds a wishlist item.
- [ ] Person A runs the draw. The draw needs enough members: the app tells you the minimum if you have too few.
- [ ] Each person opens the reveal and sees one other member, and not the same person.
- [ ] Person A cannot see anyone else's match.
- [ ] Send a message to your receiver (anonymous) and read it as the receiver.
- [ ] Mark a gift purchased and confirm delivery.
- [ ] Sign out and sign in again. Your groups are still there.
- [ ] In the AWS console, **CloudWatch > Alarms**: no alarm in the "In alarm" state.

If a step fails, note the screen and the exact message. In **CloudWatch > Log groups** you can find logs for the two functions. Do not paste logs that contain real addresses or emails into public places.

## 8. Turning everything off and controlling cost

### 8.1 Delete the sandbox back end

```
export AWS_REGION=ap-south-1
export AWS_PROFILE=santa
npx ampx sandbox delete --identifier luna
```

(On PowerShell use `$env:AWS_REGION = "ap-south-1"` and `$env:AWS_PROFILE = "santa"` as in part 3.2.) It asks you to confirm. You should see a message that the sandbox was deleted. In the console under **CloudFormation > Stacks** (region ap-south-1) the stacks whose names start with `amplify-` and end with `-sandbox-...` should disappear. If a stack shows `DELETE_FAILED`, open it, read the **Events** tab for the resource that failed, and try Delete again.

Sandbox data is deleted with it. Export anything you need first.

### 8.2 Delete the hosted website

In **AWS Amplify**, open your app, choose **App settings > General settings > Delete app**, and confirm. Or disconnect only the branch if you want to keep the app.

### 8.3 Production leftovers

If a back end was ever deployed as the production stage (the Amplify `main` branch, or `SANTA_STAGE=prod`), it is **designed to survive deletion**: the database and encryption key are retained, the database has deletion protection, and the sign-in pool has deletion protection. Removing it needs deliberate extra steps in the console: turn off deletion protection on the DynamoDB table and the Cognito user pool, delete the table, and schedule deletion of the KMS key (it waits 30 days). Do not do this unless you want the data gone for good.

KMS keys scheduled for deletion cannot be used and do not charge once deleted, but they charge during the waiting period. Check current AWS pricing.

### 8.4 Check that nothing is still running

1. Region **ap-south-1**: open **CloudFormation**, **DynamoDB**, **Lambda**, **API Gateway**, **Cognito**, **KMS** and **Amplify**. Each should list nothing from this project.
2. **Billing and Cost Management > Bills** shows what you were charged. Look again the day after and a month later.
3. Remove or deactivate credentials you no longer need: in IAM Identity Center remove the user's assignment, or in IAM delete the access key from Option B.

### 8.5 Cost control habits

- Keep the budget alert from part 1.3.
- Do not leave a sandbox running when you are not using it.
- The database is on-demand and the functions are pay-per-use, so an idle app should cost little, but the KMS key, log storage, and Amplify Hosting traffic and build minutes all can add up. For prices, check the current AWS pricing page for each service. This guide does not quote prices because they change.
- Deleting a sandbox is the cheapest way to stop costs.

## 9. What was never run against real AWS

Be honest with judges and yourself. As of this writing, none of the following was executed against a real AWS account by the people or tools that wrote this guide:

- `npx ampx sandbox` and `npx ampx sandbox delete`. I confirmed the command names and flags (`--identifier`, `--profile`, `--once`) from the installed tool's help text, nothing more.
- The deployed back end as a whole: the Cognito pool, the API Gateway routes, both Lambda functions, the DynamoDB table and the KMS key policy. The code type-checks and has tests that run locally, but a real deployment may reveal permission or setting mistakes.
- The front end talking to the deployed API in `http` mode (sign-up, sign-in, every route). The `http` client in `src/api/http.ts` was never run against a live pool.
- The values in `amplify_outputs.json`. I read `amplify/backend.ts` to name the keys (`custom.apiUrl`, `custom.userPoolId`, `custom.userPoolClientId`), but never saw a generated file.
- Amplify Hosting from GitHub, the build on Amplify's servers, the environment variables, and the rewrite rule pattern. `amplify.yml` exists but was not run there.
- A back-end phase in `amplify.yml` for production. It is not there, and nothing about the production stage (deletion protection, retained data) has been exercised.
- Anything SES, since no SES code exists.
- Cognito's built-in email for verification and reset codes: the text is configured, delivery was never observed, and its sending limit is not stated here.
- Cost. No bill was seen. Check the current AWS pricing pages.
- The exact console menu names in this guide. AWS renames and rearranges its console, so a button may be named differently. If you are stuck, search the AWS documentation for the service name and the task.

# Demo script: 3 minutes on the mock

Purpose: a hackathon video that shows the whole Secret Santa path without any AWS account. It runs in mock mode, so no internet is needed and nothing can fail on camera because of a deployment.

Stay honest on camera: say that this is the demo build running on sample data, and that the back end is written but has not been run against real AWS yet.

## Before recording

1. In the project folder run `npm run dev` and open the printed address (usually `http://localhost:5173`). Make sure there is no `.env.local` file, so the app runs in mock mode.
2. Reset the sample data: in browser developer tools, Application tab, Local Storage, delete `santa.mock.db.v1` and `santa.mock.session.v1`, then reload.
3. Use a browser window at about 1280 by 720, zoom 100 percent, no extra tabs, notifications off.
4. Have these ready: password `santa-demo-2026`. Emails: `asha@example.com`, `ravi@example.com`, `isha@example.com`. Invite code `NORTHPOLE1`. Sign-up code `123456`.
5. Do one silent rehearsal. Anything you cannot do smoothly in the rehearsal, cut from the video.

## The 3 minutes

| Time | On screen | Say |
|---|---|---|
| 0:00 to 0:20 | Landing page. Slowly scroll the top section. | "Secret Santa usually means a spreadsheet, a hat, and one person who knows everything. Secret Santa, Sorted runs the draw so nobody, including the organiser, can see who has whom." |
| 0:20 to 0:50 | Click Sign in. Enter `asha@example.com` and the demo password. Land on the groups list showing Office Secret Santa 2026 and Family Santa. | "This is the organiser, Asha. Two groups: one still collecting wishlists, one already drawn. Everything here is sample data in the browser." |
| 0:50 to 1:25 | Open Office Secret Santa 2026. Show the group home: members, budget in rupees, wishlist deadline, the invite code `NORTHPOLE1`. | "The organiser sets a budget, dates and a group size. Members join with a code or link. The organiser sees who has joined and who has added a wishlist, but never the matches." |
| 1:25 to 1:55 | Open the Wishlist page and show or add one item. | "Each person lists things they would like, with prices. Givers see the receiver's list and the budget, and nothing else about them." |
| 1:55 to 2:25 | Go back to the groups list and open Family Santa. Open Reveal. | "Once the draw is done, each person sees only their own receiver. The draw guarantees nobody draws themselves, and it respects pairs marked off limits." |
| 2:25 to 2:45 | Open Messages for that group. Show the anonymous thread. | "You can message your receiver without revealing who you are, and the receiver can reply." |
| 2:45 to 3:00 | Open Gift. Show the purchase and delivery status. Then show the landing page again. | "Track the gift from bought to delivered. Built on AWS Amplify, Cognito, Lambda and DynamoDB, with addresses encrypted under a KMS key. The back end is written and tested locally. We have not yet deployed it to live AWS." |

## Notes

- If a screen is not as described, show the nearest working one and keep talking. Do not narrate behaviour you did not see.
- Do not run the draw on camera for the Office group unless you rehearsed it. The draw needs enough members and wishlists, and the app explains what is missing if it is not ready.
- To show sign-up, use `isha@example.com`'s sign-in, or create a new account and enter code `123456`. This takes about 20 seconds, so cut it unless time allows.
- No email is sent in mock mode. Do not claim emailed invitations. They are not built (see `docs/DEPLOY_AWS.md`, part 6).
- After recording, press `Ctrl+C` to stop the dev server.

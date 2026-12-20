# wemakedev-blanket-run

**Blanket Run** is a shared pickup board for a winter blanket drive. Innov8ors (Piyush and Satyapal) built it for WeMakeDevs Winter Hacks 2026. All people, locations and quantities in the demo are fictional.

A coordinator can see which shelters still need blankets, preview a distribution plan and reserve stock for each trip. Volunteers filter open trips by carrying capacity. Each pickup has one owner at a time. When the owner records delivery, stock and remaining demand change together. [Read the hackathon write-up](docs/submission.md).

![Coordinator board showing drive progress, Arjun's simulated route and the remaining requests](docs/board.png)

## Try it locally

Use Node.js 22.21 or later in the 22.x line, npm and JDK 21. From the repository root, run the following in PowerShell. On Windows, use `npm.cmd` and `npx.cmd` if the PowerShell wrappers are disabled.

```powershell
npm ci --prefix backend
npm ci --prefix web
```

Download [DynamoDB Local](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/DynamoDBLocal.DownloadingAndRunning.html) and [Corretto 21](https://docs.aws.amazon.com/corretto/latest/corretto-21-ug/downloads-list.html) for your OS. Extract them so these paths exist. Rename the extracted JDK folder if necessary. Local verification used DynamoDB Local 3.3.2.

```text
.local/ddb/DynamoDBLocal.jar
.local/ddb/DynamoDBLocal_lib/
.local/jdk21.0.13_1/bin/java.exe     (java on Linux or macOS)
```

Run the database, gateway and website in three terminals at the repository root. Keep the development servers on a trusted machine. The local database is in memory and resets when stopped.

```powershell
# Terminal 1
& .\.local\jdk21.0.13_1\bin\java.exe "-Djava.library.path=.local/ddb/DynamoDBLocal_lib" -jar .local/ddb/DynamoDBLocal.jar -inMemory -port 8011 -disableTelemetry

# Terminal 2, after the database starts
npm run local --prefix backend

# Terminal 3
npm run dev --prefix web
```

Open [the local board](http://127.0.0.1:5173). Leave the Vite variables unset for this mode. Start as Coordinator, choose **Create pickup**, select College Gate and Shelter A, and assign 10 blankets. Open two independent Chrome profiles, use the top-right account menu to choose **Maya** and **Arjun**, then claim that pickup in both. The winner can release it or mark it delivered. Refresh the coordinator board to check the counts.

The gateway binds to 127.0.0.1 on port 8012. It seeds the drive and issues temporary, tab-scoped demo sessions through the Vite proxy. Never expose the local gateway publicly. Only the handler is a Lambda entry point.

### Plan a distribution

On a fresh drive, open **Plan pickups** and move the slider to 12. Out of 84 requested blankets, 33 are already assigned. The preview sends four blankets to Shelter A and eight to Hope House, leaving 39 unassigned. Choose **Review** to edit a trip. Only **Create pickup** reserves stock, one trip at a time. Open the planner again to calculate a new plan from the updated inventory.

The [planner](web/src/planner.ts) counts both delivered and assigned blankets toward each shelter's coverage. It raises the lowest coverage percentages first, rounds to whole blankets and uses the smallest collection point that can supply each trip when possible. The coordinator can adjust for road conditions, urgency and volunteer availability.

[View the 12-blanket preview](docs/planner.png)

### Volunteer tracking

When a volunteer claims a pickup, the coordinator sees their name and a map under **Active deliveries**. Each active pickup has its own simulated van, ETA, distance and blanket count. The owner sees their route on their claimed card. The coordinator board checks for changes every five seconds while visible.

The illustration uses fictional roads and time since the claim. Refreshing does not restart a trip. No device location is collected. Arrival waits for manual delivery confirmation. Release removes the assignment, and confirmed deliveries keep the volunteer's name on the coordinator board.

Use **I can carry** on the volunteer board to filter open trips. Claimed trips stay visible regardless of capacity. After a delivery, the volunteer sees personal totals for blankets, trips and shelters reached.

### Seed and repeat

```powershell
cd backend
npm run seed -- --local
npm run seed -- --local --minimal
```

The default seed uses stable point, request and run IDs. Repeating it preserves existing pickups and deliveries. Each minimal run adds a fresh, uniquely tagged pair of locations and one open 10-blanket pickup for a new trial. It leaves the rest of the drive intact.

## Tests

With Google Chrome installed and the local app running, run these checks from `backend/`.

* `npx tsx scripts/browser-check.ts` uses a temporary local table and gateway so your drive stays intact. It tests planning, retries, competing claims, assignment names, delivery, reload, cancellation and mobile forms. Screenshots go to `.local/check/`.
* `npx tsx scripts/map-check.ts` checks two simulated routes, volunteer privacy and automatic updates at three screen widths.
* `npx tsx scripts/deployment-check.ts` builds with fictional AWS outputs and intercepts browser requests locally. It checks invalid configurations and the sign-in redirect without contacting AWS.

Vitest starts its own database on 8011 or on 8013 when the local demo is running, then stops that test database on teardown.

```powershell
# From the repository root
cd backend
npx tsc --noEmit
npx vitest --run
cd ../web
npm run build
cd ..
```

### Local verification on 20 December 2026

All 26 Vitest tests passed across five files. The suite includes 500 generated allocation plans and command sequences that check the ledger after each step. These are local measurements. Cloud contention still needs a live check.

| Check | Observed outcome |
| --- | --- |
| Two simultaneous claims through the handler | 20/20 trials with exactly one winner |
| Eight competing claims | One success and seven TAKEN conflicts |
| Concurrent duplicate deliveries plus a replay | 20/20 deducted and delivered once |
| Shared stock and separate shelters | 5/5 with one successful pickup |
| Shared demand and separate points | 5/5 with one successful pickup |
| Forced failed create, deliver and cancel transactions | All three records unchanged in every case |
| Independent Chrome sessions, Maya and Arjun | 1/1 with one winner. Arjun received 200 and Maya received 409 |
| 360 px Chrome layout | Loading, empty, conflict, retry and confirmation passed. Delay and 503 were simulated |
| Planner and capacity filters | Reviewed a 12-blanket plan, checked a five-blanket capacity and created a suggested trip on mobile |
| Deployment configuration | Missing client ID and mismatched region rejected. Chrome verified the sign-in redirect with S256 PKCE |
| Production web build, backend typecheck, SAM lint and build | Passed. Lambda output contained only handler.mjs and its source map |

<p><img width="30%" src="docs/conflict.png" alt="Maya sees the conflict and a refreshed list"> <img width="30%" src="docs/claim.png" alt="Arjun can deliver or release"> <img width="30%" src="docs/delivered.png" alt="Delivery confirmation for ten blankets"></p>

## How the board protects quantities

The [shared contract](backend/src/contract.ts) defines whole initial quantities from 0 to 10,000 and pickup sizes from 1 to 10,000. Names are 1–80 characters after trimming, directions up to 240. A single drive partition uses POINT, REQUEST and PICKUP sort-key prefixes. Reads are consistent and paginated. The board refreshes after actions and when the window regains focus.

| Route | Caller | Effect |
| --- | --- | --- |
| GET /board | Both roles | Coordinators see inventory and all tasks. Volunteers see open and owned tasks without owner IDs |
| POST /points, POST /requests | Coordinator | Record a location and its initial count |
| POST /pickups | Coordinator | Reserve on both records and create one open pickup in a transaction |
| POST /pickups/{id}/claim | Volunteer | Conditionally take one open version |
| POST /pickups/{id}/release | Owner | Clear ownership and keep both reservations |
| POST /pickups/{id}/deliver | Owner | Decrease stock and both reservations, increase delivered and close the pickup atomically |
| POST /pickups/{id}/cancel | Coordinator | Cancel an open pickup and remove both reservations |

Assignable stock is on hand minus reserved. Shelter need is requested minus delivered. Subtract shelter reservations from need to find unassigned demand. Open and claimed pickups both count toward reservations. Only whole pickups can be delivered.

Every transition checks a version. A duplicate claim or delivery by the owner succeeds only for the exact prior version. Releasing and reclaiming invalidates the previous claim. Reusing a creation ID with different details fails. Conditional races trigger up to five total attempts with fresh reads and jitter. A failed transaction commits nothing. Request IDs connect errors to logs without recording credentials.

## Deploy to AWS

The hosted stack has **not been deployed or verified** in this local run. The template provisions DynamoDB on demand, a Cognito user pool with a public client and two groups, an HTTP API with a JWT authorizer and an ARM64 Node.js 22 Lambda. The function writes structured logs to CloudWatch. Amplify Hosting serves the frontend separately. AWS resources can incur charges.

1. Install Node.js 22, the AWS CLI and SAM CLI, configure an authorized profile and region, and check the account and budget. In Amplify Hosting connect this repository and the main branch. Use the repository root and [amplify.yml](amplify.yml). Note the branch HTTPS origin. An initial build before the four stack settings are available will stop at the configuration check. Rebuild after step 3.
2. From the repository root, build and deploy the backend. Use the Amplify origin without a trailing slash for `WebOrigin`. Review the changes and IAM role before confirming. The template limits table access to GetItem, PutItem and Query on the drive. The transaction uses conditional Put operations.

```powershell
aws sts get-caller-identity
npm ci --prefix backend
$env:Path = "$PWD\backend\node_modules\.bin;$env:Path"
sam validate --lint
sam build
sam deploy --guided
```

3. Copy the following public stack outputs to the Amplify branch's build environment, then rebuild the branch. Keep URLs free of trailing slashes. Amplify runs `npm run build:deploy --prefix web`, which checks URL formats and matching regions. For a local release build, install web dependencies and put the values in `web/.env.deployment.local` using [the example](web/.env.example) as a guide. Use the configured Amplify URL for hosted sign-in.

| SAM output | Vite setting |
| --- | --- |
| ApiUrl | VITE_API_URL |
| Issuer | VITE_ISSUER |
| ClientId | VITE_CLIENT_ID |
| LoginOrigin | VITE_LOGIN_ORIGIN |

4. Provision the three fictional users and seed the deployed table using the same AWS region and profile. Enter each password at its hidden prompt. The script suppresses invitations and preserves existing confirmed users. Share credentials privately. Keep passwords, access keys, sessions and tokens out of Git, Vite variables, recordings and logs.

```powershell
cd backend
$env:POOL_ID = Read-Host "PoolId output"
$env:TABLE_NAME = Read-Host "TableName output"
npx tsx scripts/accounts.ts
npx tsx scripts/seed.ts
# Repeat only for a new trial
npx tsx scripts/seed.ts --minimal
```

The production browser uses Cognito hosted sign-in with authorization code and PKCE. API Gateway validates access tokens and scope. Lambda derives identity, role and ownership from verified claims. Do not configure a DynamoDB endpoint override for cloud commands.

### Hosted checks for the team

| Check | Current record |
| --- | --- |
| Cognito hosted login and logout for coordinator, maya and arjun | Pending deployment |
| Two signed-in browser profiles claiming the same pickup | 0 hosted trials. No hosted result yet |
| 360 px loading, empty, conflict and retry states | Pending hosted check |

For each hosted trial, use a fresh minimal seed, load the same pickup in both profiles, click Claim in both and record successes and conflicts here. Check only the winner can deliver, reload both profiles and verify the coordinator counts. At 360 px, throttle the network for loading, filter an empty list, repeat the race, then go offline and reconnect to check Retry. Record the actual hosted results before submission.

## Credits

Innov8ors used OpenAI Codex for implementation, tests, original SVG artwork and documentation, with the Kiro project specifications. The web app uses React, TypeScript, Vite, oidc-client-ts, Lucide React, and Fontsource DM Sans and Manrope. Backend and tooling include AWS SDK for JavaScript v3, AWS SAM, DynamoDB Local, Amazon Corretto, esbuild, tsx, Inquirer, fast-check, Vitest, Playwright and Prettier. The local rehearsal used FFmpeg. Library versions are pinned in the lockfiles. DM Sans and Manrope use the SIL Open Font License. See [third-party notices](web/public/THIRD-PARTY-NOTICES.txt) for attribution.

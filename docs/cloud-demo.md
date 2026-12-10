# Online demo on Google Cloud

The online demo is a hosted copy of VEASNA. Doctors and clinic students can try it from any
browser, and see what needs changing. It holds **demo data only**. Never enter real patient
details: anyone with the link can sign in with the shared account.

| | |
| --- | --- |
| Address | `https://veasna-demo-frontend-<project number>.asia-southeast1.run.app` (printed by the deploy script) |
| Sign-in | `admin` / `admin12345` |
| Code | Branch `feat/google-cloud-deployment` |
| Updates | Manual: a developer runs `deploy/cloud-run/deploy-demo.sh` |
| Data | Kept between updates. Never reset automatically. |

The clinic setup is unchanged. The clinic host still runs everything on one laptop without
internet. The settings this demo adds (`DATABASE_URL`, `TRUST_PROXY`) stay unset on a clinic host.

## How it runs

```text
Browser ──HTTPS──> Cloud Run: veasna-demo-frontend   (Next.js, Singapore)
   │
   └─────HTTPS──> Cloud Run: veasna-demo-backend    (Express + live updates, Singapore)
                        │
                        └──SSL──> Neon PostgreSQL   (free plan, AWS Singapore)
```

- Google Cloud project `veasna-cloud-pilot-261210`, region `asia-southeast1` (Singapore).
- Both services stop when nobody uses them. The first visit after a quiet period takes a few
  seconds while they start.
- The backend runs as **one** instance. Live queue updates and the day-end job assume a
  single server, as on the clinic host.
- The clinic day follows Phnom Penh time: `TZ=Asia/Phnom_Penh` on both services, and the
  database's time zone is set to match.
- Automatic backups, the `veasna.local` name and spare-laptop recovery are off. They are
  clinic-host features.

## Cost

It is designed to cost nothing.

- **Neon:** free plan. 1 GB storage, no expiry, no card.
- **Cloud Run:** within Google's monthly free allowance at demo traffic. A browser tab left open
  keeps the backend running through its live-update connection. Many tabs left open for days
  can use up the allowance. Close the demo when not using it.
- **Image storage (Artifact Registry):** about 1.5 GB per deployed version, against 0.5 GB free.
  The repository keeps only the newest two versions.
- **Cloud Build:** within the monthly free build minutes for occasional deploys.

The project is billed to the Google Cloud Free Trial account. Anything above the free
allowances is taken from the trial credit. Google does not charge a card unless the account
is upgraded to a paid account.

- **The trial ends on 23 January 2027.** Google then stops the demo's services. The Neon
  database keeps its data. To keep the demo running after that date, upgrade the billing
  account, or move the two services to another host. Decide before the trial ends.
- **Two monthly budget alerts** email the billing account's admins:
  - *VEASNA demo credit burn*: cost before credits, at S$1, S$2.50 and S$5, and when the
    month is forecast to reach S$5.
  - *VEASNA demo real charges*: cost after credits, at S$0.01 and S$1. This stays at zero on
    a Free Trial account.
- The trial credit is shared with the other projects on the same billing account. Check the
  remaining credit on the console's Billing overview.

## Deploy an update

From the `screening-application-cloud` worktree, with the change committed:

```bash
git merge origin/main                 # bring in the latest app changes, if wanted
CLOUDSDK_ACTIVE_CONFIG_NAME=veasna deploy/cloud-run/deploy-demo.sh
```

The script refuses to run with uncommitted app changes, so every deployed version matches a
commit. It builds both images in Cloud Build, deploys the backend, then the frontend, and
prints the addresses. Database changes are applied when the backend starts, as on a clinic host.

To return to an earlier version, open the service in the Cloud Run console, then
**Revisions → Manage traffic**. Or check out the earlier commit and deploy again.

## One-time setup

These steps have been done for the current demo. They are recorded so it can be rebuilt.

The `veasna` gcloud configuration keeps this project separate from other projects on the
same laptop:

```bash
gcloud config configurations create veasna --no-activate
export CLOUDSDK_ACTIVE_CONFIG_NAME=veasna
gcloud config set account <owner Google account>
gcloud config set project veasna-cloud-pilot-261210
gcloud config set run/region asia-southeast1
```

1. **Billing.** Link the project to the Free Trial billing account, in the console or with
   `gcloud billing projects link veasna-cloud-pilot-261210 --billing-account=<id>`.
2. **APIs.**
   `gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com`
3. **Image repository**, keeping the newest two versions of each image:

   ```bash
   gcloud artifacts repositories create veasna-demo --repository-format=docker --location=asia-southeast1
   gcloud artifacts repositories set-cleanup-policies veasna-demo --location=asia-southeast1 \
     --policy=deploy/cloud-run/artifact-cleanup.json --no-dry-run
   ```

4. **Database.** Create a Neon project in AWS Singapore (`aws-ap-southeast-1`). Store its
   connection address straight into Secret Manager, without pasting it anywhere:

   ```bash
   npx neonctl login
   npx neonctl projects create --name veasna-demo --region-id aws-ap-southeast-1
   npx neonctl connection-string --project-id <id> --ssl verify-full \
     | tr -d '\n' | gcloud secrets create veasna-demo-database-url --data-file=-
   ```

5. **Sign-in secret.**
   `openssl rand -base64 48 | tr -d '\n' | gcloud secrets create veasna-demo-jwt-secret --data-file=-`
6. **Permissions.** The default compute service account runs the builds and the services. It
   needs to read the two secrets, push images and write build logs:

   ```bash
   SA="$(gcloud projects describe veasna-cloud-pilot-261210 --format='value(projectNumber)')-compute@developer.gserviceaccount.com"
   for s in veasna-demo-database-url veasna-demo-jwt-secret; do
     gcloud secrets add-iam-policy-binding $s --member="serviceAccount:$SA" --role=roles/secretmanager.secretAccessor
   done
   for r in roles/artifactregistry.writer roles/logging.logWriter roles/storage.objectViewer; do
     gcloud projects add-iam-policy-binding veasna-cloud-pilot-261210 --member="serviceAccount:$SA" --role=$r
   done
   ```

7. **Tables, admin account and demo data**, once, on the empty database:

   ```bash
   cd apps/backend
   DATABASE_URL="$(gcloud secrets versions access latest --secret=veasna-demo-database-url)" \
     TZ=Asia/Phnom_Penh node scripts/cloudDemoSetup.js
   ```

   This sets the database time zone, loads `db_setup.sql`, creates `admin` / `admin12345` and
   loads the demo patients. If the tables already exist it loads nothing and changes no data.
   Running it again is safe.
8. **Budget alerts**, in the billing account's currency (SGD here):

   ```bash
   B=<billing account id>; P=projects/veasna-cloud-pilot-261210
   gcloud services enable billingbudgets.googleapis.com
   gcloud billing budgets create --billing-account=$B --display-name="VEASNA demo credit burn" \
     --budget-amount=5SGD --calendar-period=month --filter-projects=$P --credit-types-treatment=exclude-all-credits \
     --threshold-rule=percent=0.2 --threshold-rule=percent=0.5 --threshold-rule=percent=1.0 \
     --threshold-rule=percent=1.0,basis=forecasted-spend
   gcloud billing budgets create --billing-account=$B --display-name="VEASNA demo real charges" \
     --budget-amount=1SGD --calendar-period=month --filter-projects=$P --credit-types-treatment=include-all-credits \
     --threshold-rule=percent=0.01 --threshold-rule=percent=1.0
   ```

9. **Deploy** with `deploy/cloud-run/deploy-demo.sh`.

## Check it works

- `https://veasna-demo-backend-<project number>.asia-southeast1.run.app/health` shows
  `"database":"ok"` and `"utc_offset_minutes":420`.
- Sign in as `admin` in Chrome and Safari. The demo patients appear in Today's Queue.
- Register a patient in one browser. It appears in the other without refreshing.

## Later: online fallback for clinic days

This demo is the first step towards an online fallback for when the clinic's LAN host fails.
That fallback is **not** this demo. It needs its own database with real records and strong
passwords, approval to keep patient records in the cloud, and a rehearsed switch-over and
switch-back. Only one database may take new records at a time, because record numbers are not
shared between databases. See [backup and recovery](backup-recovery.md).

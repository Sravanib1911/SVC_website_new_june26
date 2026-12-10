# SVC Buildathon 2026 — Project Submission Portal

Teams submit their project at **`/buildathon.html`**. SVC reviews submissions at **`/buildathon-admin.html`**.

The website itself is static HTML with Vercel serverless functions. The portal adds:

| Piece | File(s) |
|-------|---------|
| Submission page | `buildathon.html`, `assets/buildathon.js`, `assets/buildathon.css` |
| Admin dashboard | `buildathon-admin.html`, `assets/buildathon-admin.js` |
| Public API | `api/buildathon.js` |
| Admin API | `api/buildathon-admin.js` |
| Shared server code | `api/_lib/buildathon/*` (not deployed as functions) |
| Database + storage setup | `supabase/buildathon.sql` |

Only two new serverless functions are added, so the Vercel Hobby limit of 12 functions is not at risk.

## How it works

```
Browser ──POST /api/buildathon?action=start────────▶ Vercel: validate form + file list,
                                                     check Team ID not already used,
        ◀── one signed upload URL per file ───────── record an upload session
Browser ──PUT file ─────────────────────────────────▶ Supabase Storage (private bucket)
        (directly, with progress, no 4.5 MB Vercel limit)
Browser ──POST /api/buildathon?action=finalize─────▶ Vercel: check every file exists, is within
                                                     its size limit and really is a PDF/ZIP/PNG…
        ◀── reference ID (BA26-XXXX-XXXX) ────────── (magic bytes), then save the record
```

- **Database:** Supabase Postgres. Four tables: `buildathon_submissions`, `buildathon_upload_sessions`, `buildathon_settings` (one row) and `buildathon_admins` (allow-list).
- **Files:** a private Supabase Storage bucket `buildathon-submissions` with a 50 MB per-file cap. Files are stored at `TEAM-ID/<upload-id>/<kind>-<n>-<sanitised-name>`.
- **Only the server talks to Supabase.** It uses the service-role key, which stays in Vercel environment variables and is never sent to the browser. RLS is on for every table with no policies, and `anon`/`authenticated` have no grants, so the public Supabase API cannot read or write anything.
- **Admins** sign in with a Supabase Auth email + password. The email must also be in `buildathon_admins`. The API then sets an 8-hour, signed, `HttpOnly; Secure; SameSite=Strict` cookie that is scoped to `/api/buildathon-admin`. Every admin request re-checks the allow-list, so removing an email revokes access immediately.
- **File access for admins** uses signed URLs that expire after 10 minutes.

### Rules the server enforces

| File | Types | Max size | Count | Required |
|------|-------|---------|-------|----------|
| Project documentation | PDF, DOCX | 10 MB | 1 | ✅ |
| Complete project folder | ZIP | 50 MB | 1 | ✅ |
| Application screenshots | PNG, JPG | 5 MB each | up to 8 | |
| Architecture diagram | PNG, JPG, PDF | 10 MB | 1 | |
| Supporting documents | PDF, DOCX, PPTX, PNG, JPG | 10 MB each | up to 5 | |

These are set in `api/_lib/buildathon/config.js`, and the page reads them from the API. Change them in that one place. The bucket's own 50 MB cap and MIME list in the SQL are a second line of defence.

Other server checks:
- Required fields, email, phone with 10–15 digits, a GitHub URL that points at a repository, and a focus area that belongs to the chosen problem statement.
- File extension, size and count. After upload, the real size and file signature are checked, so a `.exe` renamed to `.zip` is rejected and deleted.
- Filenames are sanitised. The original name is kept only for display.
- **One submission per Team ID.** The ID is matched without regard to case or spaces and is backed by a unique index. A second attempt gets a clear message that points the team to the update option.
- **Updates.** A team needs its Team ID, reference ID **and** team leader email to load or change a submission, so one team cannot see or edit another's. New files replace old ones of the same kind, and replaced files are deleted. Required files cannot be removed.
- The open/closed switch, deadline and "allow updates" switch are checked on every request. The deadline is judged by when the team *started* submitting, so a large upload in progress at the deadline is not lost.
- Upload sessions expire after 120 minutes, can be used only once and are tied to their team.

## One-time setup

### 1. Supabase project

Use an existing Supabase project or create a new one at [supabase.com](https://supabase.com).

> **Storage size.** The Free plan allows 1 GB of storage in total. One ZIP can be up to 50 MB, so 1 GB holds roughly 20–40 full submissions. For more teams, use the Pro plan (100 GB), or lower `maxBytes` for `project_zip` in `config.js` and in the bucket's `file_size_limit`.

### 2. Create the tables and bucket

Supabase dashboard → **SQL Editor** → New query → paste the whole of [`supabase/buildathon.sql`](../supabase/buildathon.sql) → **Run**.
The script is safe to run again.

### 3. Create an admin

1. Supabase → **Authentication → Users → Add user → Create new user**. Enter the admin's email and a strong password, and tick *Auto Confirm User*.
2. SQL Editor:
   ```sql
   insert into public.buildathon_admins (email) values ('admin@svctechai.com');
   ```
   Repeat for each admin. To revoke access, `delete from public.buildathon_admins where email = '…';`.

Being in Supabase Auth is not enough. The email must also be in `buildathon_admins`.

### 4. Vercel environment variables

Vercel → project **svc-website-new-june26** → Settings → Environment Variables. Add these for **Production** and **Preview**:

| Name | Value | Where to find it |
|------|-------|------------------|
| `SUPABASE_URL` | `https://<ref>.supabase.co` | Supabase → Project Settings → API (Data API) |
| `SUPABASE_SERVICE_ROLE_KEY` | the `service_role` secret key | Supabase → Project Settings → API Keys. **Mark it Sensitive. Never put it in HTML/JS.** |
| `BUILDATHON_SESSION_SECRET` | a random string of 32+ characters | generate one: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |

Then **Redeploy** the latest deployment so the functions pick up the variables.

Until these are set, the public page shows "The submission portal is not available yet" and the rest of the site is unaffected.

### 5. Open the portal

Sign in at `/buildathon-admin.html` → **Settings**. Set the deadline, which uses your local time zone and is stored in UTC, and keep *Accept submissions* on.

## Running the event

- **Dashboard:** totals, counts for each problem statement and status, and a newest-first table. Search by Team ID or name, and filter by problem statement or status.
- **View** opens the full submission: team, project and links (GitHub / live / demo). Each file has a **Preview** link (PDF and images) or a **Download** link, and **Download all files** gets them all at once. You can also set a status (Submitted, Under Review, Shortlisted, Rejected) and private notes.
- **Export CSV** downloads every submission and opens directly in Excel (UTF-8 with BOM). Cells that look like spreadsheet formulas are neutralised.
- **Settings:** close submissions instantly, change the deadline, and turn updates on or off. The public page updates on the next load.

## Testing

### Before launch, on a Vercel preview or production

1. Submit a test team, e.g. Team ID `TEST-01`, with a small PDF and ZIP → you should get a `BA26-…` reference.
2. Submit `TEST-01` again → you should get the "already submitted" message and the *Update existing submission* link.
3. Update it with the reference ID and email, replacing the PDF → the dashboard should show "updated 1×".
4. Rename a `.txt` file to `.zip` and submit it as a new team → it should be rejected.
5. In the dashboard: open the submission, preview the PDF, download the ZIP, change the status and export the CSV.
6. Turn *Accept submissions* off → the public page should say "closed". Turn it back on.
7. Delete the test rows. In SQL: `delete from public.buildathon_submissions where team_id like 'TEST-%';`. Delete the matching folders in Storage → `buildathon-submissions`.

### What was tested during development

The flows were run end to end against a local mock of the Supabase REST, Storage and Auth APIs, and all 57 checks passed. They covered validation errors, size, type and count limits, the happy path, duplicate Team IDs (case and spaces ignored), fake-ZIP rejection with clean-up, upload-session hijack, the lookup/update flow (wrong reference or email gives 403, file replacement and removal, required files kept), the closed portal, the deadline and disabled updates, and admin security: no cookie, wrong password, a valid user who is not on the allow-list, missing CSRF header, tampered cookie. They also covered admin list, detail, signed download, status, settings, CSV export (BOM and formula neutralisation) and logout, plus the UI on desktop and a 375 px phone.

## Troubleshooting

| Symptom | Cause |
|---------|-------|
| Page says "portal is not available yet" | Environment variables missing, or no redeploy after adding them (API returns 503) |
| Admin login says "not authorised" | Email not in `buildathon_admins`, or wrong password |
| Upload fails with 4xx | File larger than the bucket limit or a type the bucket does not allow. Check the bucket settings match the SQL |
| "Upload session expired" | The team took over 2 hours between starting and finishing. They can submit again |

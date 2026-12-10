# SVC Buildathon 2026 — Project Submission Portal

Teams submit their project at **`/buildathon.html`**. Nobody logs in. Each submission becomes a row in a **Google Sheet**. Its files go into a folder for that team in **Google Drive**, in the account that sets up the script.

| Piece | File(s) |
|-------|---------|
| Submission page | `buildathon.html`, `assets/buildathon.js`, `assets/buildathon.css` |
| Website API (Vercel) | `api/buildathon.js`, plus helpers in `api/_lib/buildathon/`, which are not deployed as separate functions |
| Sheet + Drive backend | `google-apps-script/buildathon.gs` |

## How it works

```
Browser ──start──▶ /api/buildathon ──▶ Apps Script: check Team ID is new, open a Drive upload per file
Browser ──file pieces (2.5 MB each)──▶ /api/buildathon ──▶ Apps Script ──▶ Google Drive
          (resumes after a dropped connection; first piece checked: is it really a PDF/ZIP/PNG…)
Browser ──finalize──▶ /api/buildathon ──▶ Apps Script: move files into the team folder,
                                          add the Sheet row, return reference ID BA26-XXXX-XXXX
```

- Files are sent in 2.5 MB pieces. A 50 MB ZIP therefore works despite Vercel's 4.5 MB request limit, and a dropped connection resumes instead of starting again.
- The script's URL and secret token exist only in Vercel environment variables, never in the page. The script rejects any call without the token.
- The website checks every field and every file's type, size and count. The script checks each file's real content. For example, a `.exe` renamed to `.zip` is rejected and never saved.
- **One submission per Team ID.** The check ignores case and spaces. A team that submits twice is told to use **Update existing submission**.
- **Updates.** A team needs its Team ID, reference ID **and** team leader email to change its submission, so one team can't see or edit another's. New files replace old ones of the same type. Old files are not deleted: they move to a `Previous versions` folder inside the team folder. Status and Notes that you set in the Sheet are kept.
- Text that looks like a spreadsheet formula, for example a value starting with `=`, is stored as plain text.

### File rules

| File | Types | Max size | Count | Required |
|------|-------|---------|-------|----------|
| Project documentation | PDF, DOCX | 10 MB | 1 | ✅ |
| Complete project folder | ZIP | 50 MB | 1 | ✅ |
| Application screenshots | PNG, JPG | 5 MB each | up to 8 | |
| Architecture diagram | PNG, JPG, PDF | 10 MB | 1 | |
| Supporting documents | PDF, DOCX, PPTX, PNG, JPG | 10 MB each | up to 5 | |

The rules are set in `api/_lib/buildathon/config.js`. The page reads them from there, so edit them only in that file.

## One-time setup (about 10 minutes)

Do this while signed in to the Google account whose Drive should hold the files.

1. **Create the Sheet.** Go to [sheets.new](https://sheets.new) and name it **SVC Buildathon 2026 Submissions**.
2. **Add the script.** Open Extensions → Apps Script and delete the sample code. Paste the whole of [`google-apps-script/buildathon.gs`](../google-apps-script/buildathon.gs), then click 💾 **Save**.
3. **Turn on the Drive API.** In the Apps Script editor's left sidebar, click **Services ➕**, choose **Drive API**, then **Add**.
4. **Run setup.**
   - Choose **setup** in the function dropdown at the top and click **▶ Run**.
   - When asked, review permissions, choose your account, click **Advanced → Go to … (unsafe)**, then **Allow**. "Unsafe" only means Google hasn't reviewed your own private script.
   - The **Execution log** should show `✅ Setup complete. Upload test passed.`, the Drive folder link and a **BUILDATHON_SCRIPT_TOKEN**. Copy the token.
   - The Sheet now has a **Submissions** tab and a **Settings** tab. Your Drive has a folder **SVC Buildathon 2026 Submissions**.
5. **Deploy.**
   - Click **Deploy → New deployment**, then the ⚙️ next to "Select type", then **Web app**.
   - Set **Execute as: Me** and **Who has access: Anyone**.
   - Click **Deploy** and copy the **Web app URL**. It ends in `/exec`.
6. **Vercel.** Open project **svc-website-new-june26 → Settings → Environment Variables**. Add the two variables below for Production and Preview, then **Redeploy**:

   | Name | Value |
   |------|-------|
   | `BUILDATHON_SCRIPT_URL` | the `/exec` URL from step 5 |
   | `BUILDATHON_SCRIPT_TOKEN` | the token from step 4. Mark it **Sensitive**. |

If you change the script later, go to **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy**. That keeps the same URL, so Vercel needs no change.

## Running the event, all in the Sheet

- **Submissions tab:** one row per team. It holds every field, a link to the team's Drive folder and a link to each file. The **Status** column has a dropdown (Submitted, Under Review, Shortlisted, Rejected), and **Notes** is for your team. Use Data → Create a filter to filter by problem statement or status, and File → Download to export to Excel or CSV.
  Don't rename columns, reorder them, or edit the hidden `_files` column. The update feature relies on them.
- **Settings tab:**
  - **Accept submissions:** untick it to close the portal immediately.
  - **Deadline:** a date and time in the Sheet's time zone (File → Settings). Leave it empty for no deadline.
  - **Allow updates:** whether teams can edit their submission.

  The website reads these settings on every page load.
- **Drive:** `SVC Buildathon 2026 Submissions / <TEAM-ID> — <Team name>/`. The `_Incoming uploads (in progress)` folder only holds uploads that were never finished. You can clear it after the event.

## Testing checklist (after setup)

1. Open `/buildathon.html`. The status pill should say **Submissions are open**.
2. Submit a test team, e.g. Team ID `TEST-01`, with a small PDF and ZIP. You should get a `BA26-…` reference, a new row in the Sheet, and a folder in Drive.
3. Submit `TEST-01` again. You should get the "already submitted" message.
4. Click **Update a submission** and enter the Team ID, reference ID and email. Change the title and replace the PDF. The row should update, with Update Count = 1, and the old PDF should be in `Previous versions`.
5. Untick **Accept submissions** in the Settings tab and reload the page. It should say closed. Tick it again.
6. Delete the test row and its Drive folder.

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| Page says "portal is not available yet" | `BUILDATHON_SCRIPT_URL` / `BUILDATHON_SCRIPT_TOKEN` missing or wrong, or you didn't redeploy after adding them |
| setup fails with "Drive API has not been used" or similar | Do step 3 (add the Drive API service), then run setup again |
| Submissions fail after you edited the script | Deploy a **new version** under Manage deployments, as described above |
| A big ZIP is slow | It uploads in pieces of about 2.5 MB. Allow about 1–2 minutes for 50 MB on a normal connection |

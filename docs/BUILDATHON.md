# SVC Buildathon 2026 — Project Submission Portal

Teams submit their project at **`/buildathon.html`** on one simple page. Nobody logs in. Each submission becomes a row in a **Google Sheet**, and every person on the team (leader and members) gets a row in the **Participants** tab for certificates and follow-up. Files go into a folder for that team in **Google Drive**, in the account that sets up the script.

**The form asks for:** leader name, email and phone; city and state; each team member's name, email and phone (up to 5 members, all required, all get certificates); problem statement; project title; a **public GitHub repository link**; the project documentation (PDF/DOCX); and at least one screenshot. The website asks GitHub whether the repository exists and is public; if GitHub doesn't answer (rate limit or outage), the submission is let through.

| Piece | File(s) |
|-------|---------|
| Submission page | `buildathon.html`, `assets/buildathon.js`, `assets/buildathon.css` |
| Website API (Vercel) | `api/buildathon.js`, plus helpers in `api/_lib/buildathon/`, which are not deployed as separate functions |
| Sheet + Drive backend | `google-apps-script/buildathon.gs` |
| Certificates (Slides → PDF → email) | `google-apps-script/certificates.gs` |

## How it works

```
Browser ──start──▶ /api/buildathon ──▶ Apps Script: check the email hasn't submitted yet, open a Drive upload per file
Browser ──file pieces (2.5 MB each)──▶ /api/buildathon ──▶ Apps Script ──▶ Google Drive
          (resumes after a dropped connection; first piece checked: is it really a PDF/DOCX/PNG/JPG)
Browser ──finalize──▶ /api/buildathon ──▶ Apps Script: move files into the team folder,
                                          add the Sheet + Participants rows, return reference ID BA26-XXXX-XXXX
```

- Files are sent in 2.5 MB pieces, so a 10 MB document works despite Vercel's 4.5 MB request limit, and a dropped connection resumes instead of starting again.
- The script's URL and secret token exist only in Vercel environment variables, never in the page. The script rejects any call without the token.
- The website checks every field and every file's type, size and count. The script checks each file's real content. For example, a `.exe` renamed to `.png` is rejected and never saved.
- **One submission per email.** The person who submits (the team leader) is identified by their email, ignoring case. Submitting twice with the same email shows: "already submitted, email contact@svctechai.com to change something".
- **No online updates.** Teams can't change a submission on the website. If they email contact@svctechai.com with their confirmation number (`BA26-…`, shown after submitting), edit the row in the Sheet or swap the file in their Drive folder yourself. Allowing changes with only an email would let anyone who knows a team's email overwrite its project. The update code is still in the API and Apps Script: adding `'update'` to `MODES` in `api/buildathon.js` and restoring the page's update tab turns it back on.
- Text that looks like a spreadsheet formula, for example a value starting with `=`, is stored as plain text.

### File rules

| File | Types | Max size | Count | Required |
|------|-------|---------|-------|----------|
| Project documentation | PDF, DOCX | 10 MB | 1 | ✅ |
| Project screenshots | PNG, JPG | 5 MB each | 1 to 8 | ✅ (at least 1) |

The code itself is not uploaded: teams share a public GitHub link instead.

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
   - The Sheet now has **Submissions**, **Participants** and **Settings** tabs. Your Drive has a folder **SVC Buildathon 2026 Submissions**.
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

- **Submissions tab:** one row per team. It holds every field (team members are listed as "name — email — phone", one per line), a link to the team's Drive folder and a link to each file. The **Status** column has a dropdown (Submitted, Under Review, Shortlisted, Rejected), and **Notes** is for your team. Use Data → Create a filter to filter by problem statement or status, and File → Download to export to Excel or CSV.
  Don't rename columns, reorder them, or edit the hidden `_data` column.
- **Participants tab:** one row per person: Reference ID, Role (Team Leader / Member), Name, Email, Phone, City, State, Project Title, Problem Statement, Submitted At. Use it for certificates (mail merge) and your leads list. If a team emails a change to its members, edit their rows here too.
- **Upgrading from the earlier form:** running `setup` again renames the old Submissions tab to **Submissions (old)** (nothing is deleted) and creates fresh tabs.
- **Settings tab:**
  - **Accept submissions:** untick it to close the portal immediately.
  - **Deadline:** a date and time in the Sheet's time zone (File → Settings). Leave it empty for no deadline.
  - **Allow updates:** not used while online updates are switched off.

  The website reads these settings on every page load.
- **Drive:** `SVC Buildathon 2026 Submissions / <Reference ID> — <Project title> (<Leader name>)/`. The `_Incoming uploads (in progress)` folder only holds uploads that were never finished. You can clear it after the event.

## Testing checklist (after setup)

1. Open `/buildathon.html`. The status pill should say **Submissions are open**.
2. Submit a test with one team member, a small PDF and a screenshot. You should get a `BA26-…` reference, a new row in Submissions, two rows in Participants, and a folder in Drive.
3. Submit again with the same email. You should get the "already submitted" message.
4. (Skipped: online updates are switched off.)
5. Untick **Accept submissions** in the Settings tab and reload the page. It should say closed. Tick it again.
6. Delete the test rows (Submissions and Participants) and the test Drive folder.

## Certificates (after the event)

[`google-apps-script/certificates.gs`](../google-apps-script/certificates.gs) creates a PDF certificate for every person in the **Participants** tab, with their name printed on it, and emails it to them one at a time from the account that owns the Sheet.

**One-time setup**

1. **Certificate template.** A ready-made template, [`SVC-Hackathon-2026-certificate-template.pptx`](../google-apps-script/SVC-Hackathon-2026-certificate-template.pptx), has the design as its background and a `{{Name}}` box between the ribbon and the gold line (Georgia Bold, 36 pt, navy `#08347C`). Upload it to Google Drive, open it, and choose **File → Save as Google Slides**; use the link of that Google Slides copy. For a new design, put the image in as the slide background (Slide → Change background) and add a text box containing `{{Name}}`. You can also use `{{Project}}`, `{{Role}}`, `{{City}}`, `{{State}}` and `{{Date}}`. Long names are made smaller automatically so they stay on one line in their box (minimum 16 pt).
2. **Add the script.** Open the Apps Script project of the Sheet. Under **Files ＋ → Script**, name the file `certificates`, paste the whole of `certificates.gs`, and Save. Nothing needs deploying.
3. **Reload the Sheet.** A **🎓 Certificates** menu appears. Click **1. Set up certificates** and allow access when Google asks: Slides, Drive and sending email as you.
4. **Settings tab.** Paste the Slides link next to **Certificate template**, then check the email subject and message.

**Sending**

- **2. Send a test certificate to me** sends one certificate, using the first participant's name, to the "Send test certificates to" address only. Check the name's position and the email text.
- **3. Send certificates to everyone not sent yet** shows how many people will get one and asks you to confirm before sending.
  - Each certificate sent is logged in the **Certificates Sent** tab with a link to the PDF. A copy of each PDF is also kept in the `Certificates` folder in Drive.
  - Anyone already marked **Sent** is skipped, so it is safe to run again. People added later, or whose email failed, are picked up on the next run.
  - Each email address gets one certificate, even if the person is listed in two teams. Rows without a name or email are skipped.
  - Google stops a script after 6 minutes, so a run pauses after about 4½ minutes (roughly 60–100 certificates) and asks you to click again.
  - Google Workspace accounts can send about 1,500 emails a day. The confirm box warns you if the rest of the list goes over today's limit.
  - If 3 certificates in a row fail, the run stops, since the cause is probably the template or Gmail rather than one person.

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| Page says "portal is not available yet" | `BUILDATHON_SCRIPT_URL` / `BUILDATHON_SCRIPT_TOKEN` missing or wrong, or you didn't redeploy after adding them |
| setup fails with "Drive API has not been used" or similar | Do step 3 (add the Drive API service), then run setup again |
| Submissions fail after you edited the script | Deploy a **new version** under Manage deployments, as described above |
| "We can't open this repository" | The GitHub link is wrong or the repository is private. The team must make it public (GitHub → repository Settings → Change visibility) |

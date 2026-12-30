# Internship applications

Page: `internships.html` (45-day mobile app training program with a practice app project, unpaid, ₹999 program fee only after selection).

Form → `api/internships.js` → `google-apps-script/internships.gs` → **Internship Applications** tab, with
resumes in the private Drive folder **SVC Internship Resumes**. It uses the same Sheet, web app URL and
token as the Buildathon, so Vercel needs no new settings.

## One-time setup

Do this before the page goes live.

1. Sheet → **Extensions → Apps Script** → **Files ＋ → Script** → name it `internships`.
   Keep it below the main Code file in the list.
2. Delete the sample code, paste all of `google-apps-script/internships.gs`, and **Save**.
3. **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**.

The tab, the Drive folder and the setting are created automatically on first use.

## Day to day

- **Status** and **Fee Paid** are drop-downs. The website never changes them after the application arrives.
- To stop applications, untick **Accept internship applications** in the Settings tab.
- One application per email. Resumes: PDF or DOCX, up to 3 MB.
- No payment is collected on the website. Send the offer letter first, then ask for the fee.
- Refunds: full refund if the student cancels before the start date, or if SVC cancels or does not deliver the
  program. None if the student drops out after starting. Put the same rule in the offer letter.
- Each applicant gets a thank-you email with their application ID. To change its text, edit `internThankYou` in
  `internships.gs` and deploy a new version. It counts toward the same daily Google email limit as the certificates;
  when the limit is reached, applications are still saved but the email is skipped.

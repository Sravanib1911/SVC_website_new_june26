# SVC Tech AI Solutions — Website

Marketing and academy website for **SVC Tech AI Solutions Private Limited** — a static, multi-page site covering the company's enterprise AI products, services, academy and contact.

## Pages

| Page | File | Description |
|------|------|-------------|
| Home | [`index.html`](index.html) | Hero, capabilities, why SVC, engagement model, industries, testimonial |
| Apps | [`apps.html`](apps.html) | SVC's own AI copilots — real estate, education, and more launching soon |
| Services | [`services.html`](services.html) | Engineering practices and delivery process |
| Education | [`education.html`](education.html) | SVC Academy — career tracks, formats, faculty |
| About | [`about.html`](about.html) | Mission, principles, history, vision |
| Contact | [`contact.html`](contact.html) | Enquiry form and direct contact details |
| Hackathon | [`hackathon.html`](hackathon.html) | AIML Hackathon registration form (separate from the contact form) |
| Buildathon | [`buildathon.html`](buildathon.html) | SVC Buildathon 2026 project submission portal (multi-step form + file uploads) |
| Internships | [`internships.html`](internships.html) | Mobile app developer internship posting + application form with resume upload |

## Tech stack

- Plain **HTML** + [Tailwind CSS](https://tailwindcss.com/) (via CDN)
- Shared styles in [`assets/styles.css`](assets/styles.css) and behaviour in [`assets/site.js`](assets/site.js)
- Fonts: **Sora** (display) + **Inter** (body) via Google Fonts
- No build step — the pages run directly in the browser

## Run locally

A minimal zero-dependency static server is included:

```bash
node serve.mjs
# → http://localhost:3000
```

To test the **contact form** locally (submissions to Google Sheets), use Vercel dev so the `/api/contact` route is available:

```bash
npx vercel dev
```

## Contact form → Google Sheets

Submissions are saved to **one Google Spreadsheet** with **four tabs** — routed by where the user came from:

| Tab | When it's used |
|-----|----------------|
| **Contact** | Home, About, or direct visit to Contact page |
| **Apps** | User clicked from Apps page (`?from=apps`) |
| **Services** | User clicked from Services page (`?from=services`) |
| **Education** | User clicked from Education page (`?from=education`) |

### 1. Create the spreadsheet

1. In [Google Drive](https://drive.google.com), create a new **Google Sheet**.
2. (Optional) Create tabs named `Contact`, `Apps`, `Services`, `Education` — or let the Apps Script create them on first submission.
3. Each tab uses these column headers (added automatically if missing):

   `Timestamp` | `Source` | `Full Name` | `Work Email` | `Company` | `Phone` | `Areas of Interest` | `Project Brief` | `Budget Range` | `Timeline`

### 2. Add the Apps Script

1. In the sheet: **Extensions → Apps Script**.
2. Delete any default code and paste the contents of [`google-apps-script/contact-form.gs`](google-apps-script/contact-form.gs).
3. Click **Save**, then **Deploy → New deployment**.
4. Type: **Web app**
5. **Execute as:** Me · **Who has access:** Anyone
6. Click **Deploy** and copy the **Web app URL** (ends in `/exec`).

### 3. Configure Vercel

In your Vercel project → **Settings → Environment Variables**, add:

| Name | Value |
|------|--------|
| `GOOGLE_SCRIPT_URL` | The Web app URL from step 2 |
| `HACKATHON_SCRIPT_URL` | Web app URL of the hackathon sheet's script (see below) |

Redeploy the site after saving the variable.

### Hackathon registrations → their own Google Sheet

[`hackathon.html`](hackathon.html) posts to `/api/hackathon` ([`api/hackathon.js`](api/hackathon.js)), which sends each registration to a **separate Google Sheet** via [`google-apps-script/hackathon-form.gs`](google-apps-script/hackathon-form.gs). Each registration is one row in its **Registrations** tab, one column per question. The tab and headers are created on the first registration.

1. In [Google Drive](https://drive.google.com), create a new Google Sheet, e.g. **SVC AIML Hackathon Registrations**.
2. **Extensions → Apps Script**, delete the default code, paste [`hackathon-form.gs`](google-apps-script/hackathon-form.gs), **Save**.
3. **Deploy → New deployment → Web app** · Execute as: **Me** · Who has access: **Anyone** → **Deploy**, authorise, and copy the **Web app URL** (ends in `/exec`).
4. In Vercel → **Settings → Environment Variables**, add `HACKATHON_SCRIPT_URL` = that URL, then **redeploy** the site.
5. Submit a test registration on `/hackathon.html` and check the new row in the sheet.

If `HACKATHON_SCRIPT_URL` is not set, registrations fall back to `GOOGLE_SCRIPT_URL` (the contact form's sheet, **Hackathon** tab, handled by `contact-form.gs`).

After editing an Apps Script later: **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy**. This keeps the same URL, so nothing changes in Vercel.

### Flow

```
User on Apps → contact.html?from=apps → form submits with source=apps
  → /api/contact (Vercel) → Google Apps Script → new row in "Apps" tab
```

The script URL stays server-side only; it is not exposed in the website code.

## Buildathon 2026 submission portal

Teams submit a simple one-page form at `/buildathon.html`: leader name, email, phone, city and state, every team member's name, email and phone (all get certificates), problem statement, project title, a **public GitHub repository link**, the project documentation (PDF/DOCX) and screenshots. No logins. Each submission becomes a row in a **Google Sheet** (plus one row per person in the **Participants** tab), and its files go into a per-team folder in **Google Drive**, through the Apps Script in [`google-apps-script/buildathon.gs`](google-apps-script/buildathon.gs).

Setup, how it works and the test checklist: **[docs/BUILDATHON.md](docs/BUILDATHON.md)**.

## Internship applications

Applications from `/internships.html` go to the **Internship Applications** tab of the Buildathon Sheet, with resumes in a private Drive folder. Setup: **[docs/INTERNSHIPS.md](docs/INTERNSHIPS.md)**.

## Project structure

```
.
├── index.html / apps.html / services.html / education.html / about.html / contact.html
├── assets/
│   ├── styles.css       # shared styles, animations
│   ├── site.js          # nav toggle, scroll-reveal, count-up
│   ├── forms.js         # contact form submission
│   ├── hackathon.js     # hackathon registration form (conditional questions + submit)
│   └── buildathon.js    # buildathon submission wizard + chunked uploads
├── api/
│   ├── contact.js       # Vercel serverless → Google Sheets
│   ├── hackathon.js     # Vercel serverless → Google Sheets ("Hackathon" tab)
│   ├── buildathon.js    # buildathon API → Apps Script (Sheet + Drive)
│   ├── internships.js   # internship applications → same Apps Script
│   └── _lib/buildathon/ # shared server code (not deployed as separate functions)
├── docs/
│   └── BUILDATHON.md    # portal setup, security and testing
├── google-apps-script/
│   ├── contact-form.gs  # paste into the contact form's Google Sheet
│   ├── hackathon-form.gs # paste into the hackathon registrations Google Sheet
│   ├── internships.gs   # add to the same Apps Script project as buildathon.gs
│   └── buildathon.gs    # paste into the Buildathon submissions Google Sheet
├── band_assets/         # logo and brand assets
├── serve.mjs            # local static dev server
└── screenshot.mjs       # optional Puppeteer screenshot helper
```

---

© 2026 SVC Tech AI Solutions Private Limited. All rights reserved.

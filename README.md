# The Flat Bar: Shake & Tell

A one-page site where guests pick the drink they will teach on Saturday 23 January 2027. Plain HTML, CSS and JavaScript, hosted on GitHub Pages. A Google Sheet stores the drinks through Google Apps Script.

## Files

| File | What it is |
|---|---|
| `index.html`, `styles.css`, `app.js` | The site |
| `config.js` | Holds the Apps Script URL |
| `apps-script.gs` | The backend. Paste it into the Google Sheet |
| `PLAN.md`, `INVITATION.md` | Event plan and invitation. Keep them out of the public repo (see step 4) |
| `mockup.html`, `fonts.html` | Design references. Not needed on the site |

## Try it locally

```bash
python3 -m http.server 8000
```

Open http://localhost:8000. With `apiUrl` empty in `config.js`, the site runs in **demo mode**: three sample drinks, and anything you add is kept only in your browser. To reset the demo, clear the site's local storage.

## 1. Set up the Google Sheet

1. Create a new Google Sheet. Name it something like "Shake & Tell".
2. **File > Settings**: set the time zone to **(GMT+00:00) London**. The deadline uses it.
3. **Extensions > Apps Script**. Delete the sample code and paste all of [apps-script.gs](apps-script.gs). Save.
4. Reload the sheet. A **Shake & Tell** menu appears. Choose **Set up sheets** and accept the permission prompts.

This makes three tabs:

- **Drinks**: one row per guest. You can edit or delete rows here. Deleting a row removes that drink from the site.
- **Settings**: `glass_limit` (starts at 4) and `deadline` (starts at 10 January 2027, 23:59). Change column B any time.
- **Tokens**: hidden. Each guest's private edit key. Leave it alone.

Allergies are stored in the Drinks tab and are never sent to the site. Only you see them.

## 2. Deploy the backend

1. In Apps Script: **Deploy > New deployment**, type **Web app**.
2. **Execute as: Me**. **Who has access: Anyone**.
3. Deploy, then copy the URL ending in `/exec`.
4. Paste it into `config.js` as `apiUrl`.

When you change the script later, use **Deploy > Manage deployments > Edit > Version: New version**, so the URL stays the same.

## 3. Test it

Run the site locally again. The carousel should say "No drinks yet". Add a test drink, check the row appears in the Drinks tab, then delete the row.

## 4. Publish on GitHub Pages

The repo will be public, so keep your address and plans out of it. Commit only the site files:

```bash
git init
printf "PLAN.md\nINVITATION.md\n.DS_Store\n" > .gitignore
git add index.html styles.css app.js config.js apps-script.gs README.md .gitignore
git commit -m "Shake & Tell site"
```

Create an empty repo on GitHub, push to it, then turn on **Settings > Pages**, deploying from the `main` branch. Send the Pages link to guests on 20 December.

The Apps Script URL in `config.js` will be public. That's fine: it only accepts drink entries, refuses them after the deadline, and never returns allergies or edit keys.

## How editing works

There is no login. When a guest saves, their browser keeps a private key, and the card shows **Edit my drink**. On another phone or browser they can't edit it, so they'd ask you to change their row in the sheet.

## Rules the backend enforces

- One drink name per menu. "Paloma" and "palomas" count as the same.
- Each glass type fills up at `glass_limit`.
- Spirits and liqueurs are saved as a 12.5ml pour.
- No new drinks or edits after `deadline`.

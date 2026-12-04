# uFlow website

Plain HTML, CSS and JavaScript. No frameworks, no build step, no `npm`.

## What's in this folder

| File | What it is |
|---|---|
| `index.html` | Homepage |
| `features.html` | Features page |
| `beta.html` | Beta page with the registration form |
| `about.html`, `support.html` | About and Support |
| `privacy.html`, `terms.html` | Privacy Policy and Terms (App Store needs `/privacy` and `/support`) |
| `style.css` | All the styling. Colours are at the top. |
| `script.js` | Language switch, mobile menu, beta form |
| `*.webp`, `*.png` | Phone mockups, logo, icons, share image |
| `geist.woff2`, `geist-mono.woff2` | The fonts |
| `_redirects` | Keeps old Dutch links (`/nl/...`) working on Netlify |

## Changing text

Every text is written twice, English and Dutch, right next to each other:

```html
<h1><span lang="en">Become a founding tester.</span><span lang="nl">Word founding tester.</span></h1>
```

Change the English between `lang="en"` tags and the Dutch between `lang="nl"` tags. The language button decides which one shows.

**Header and footer:** these are copied into every page. If you change a menu link, change it in all 7 HTML files. In VS Code, **⌘ + Shift + H** (Find and Replace in all files) does it in one go.

## Changing images

- **Phone mockups:** replace `phone-today.webp` and the others with real screenshots of the app, keeping the same file names. Then delete the `<span class="concept">…</span>` label next to each one.
- **Logo:** `logo.webp`, `favicon.png`, `apple-touch-icon.png`.

## Previewing

Double-click `index.html` to open it in your browser. Everything works locally except sending the form. That only works on Netlify.

For live reload while editing, use VS Code's **Live Server** extension: right-click `index.html` → *Open with Live Server*.

## Putting it online (Netlify)

**One-time: change the Netlify settings.** The old site needed a build step and this one doesn't.

1. Netlify → your site → **Site configuration → Build & deploy → Build settings → Configure**.
2. **Build command:** leave it empty.
3. **Publish directory:** `.` if these files are at the top level of your repo. Otherwise, the name of this folder.
4. Save.
5. If there's a Next.js plugin listed under **Plugins**, remove it.

**Every update:** commit and push in VS Code. Netlify puts it online in about a minute.

## Beta registrations

The form uses **Netlify Forms**. It's included in Netlify's free plan, which has a monthly submission limit; check your plan for the exact number.

- **Turn it on once:** Netlify → your site → **Forms → Enable form detection**, then deploy again.
- **See registrations:** Netlify → your site → **Forms → beta**.
- **Download as a spreadsheet:** on that page, click **Download as CSV**.
- **Get an email for each registration:** Forms → **Form notifications → Add notification → Email notification**.
- **Spam:** Netlify filters it automatically, and the form has a hidden trap field for bots.
- **Duplicates:** the form blocks the same email twice from the same browser. Someone using two devices could still register twice, so remove the duplicate in the CSV.

**Inviting testers:**
1. Download the CSV.
2. In App Store Connect, go to **TestFlight → your external group → Invite Testers**.
3. Add the emails one by one, or import a CSV with these columns: first name, last name, email.

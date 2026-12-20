# IIL Cloudflare v9.4

This is a complete source package for Workers. The same database binding and migration remain in place. Do not replace your production Worker name or account with a new one when upgrading. Login secrets and live student records are not in this archive.

## Version 9.4

- Added the public /privacy-policy page, footer link and short data-use notice beside the demo form. No new cookies or tracking were added. The existing enquiry workflow and admin functions remain unchanged.
- Before publication, the institute should confirm the legal operator and privacy contact, review the notice and establish a retention/deletion process. There is no automatic lead-expiry job. Review parent/guardian enquiry handling, third-party embeds and any offline data practices separately. The notice describes this website's current functionality and does not constitute legal advice.
- The ELE USAL Indonesia policy was a structural reference. The wording is specific to IIL and its own site data and providers.

## Version 9

- The public accent is #d22020. The staff area also uses #99042f.
- The public WhatsApp shortcut reads the number in Office details. Enter digits including country code. Clearing the number removes the shortcut. It stays visible while scrolling and hides when the mobile menu opens.
- Headings, photos and text enter from the sides or below on scroll. Reduced motion disables these reveals. Course stacking remains separate.
- Visit /job-opportunities or open Job Opportunities in the navigation. In Admin → Job opportunities, edit each role, employer and optional HTTPS careers URL. Save at the bottom. Clearing all three fields removes a row without affecting its course. Rows follow course order and visibility. Enter a native name in a new language course to include it in the editor.
- Employer pages are examples for career research. Check job availability, location and eligibility on company sites. No vacancy, partnership or placement is promised. Examples were drawn from employer listings including [Concentrix](https://jobs.concentrix.com/job/?id=R1690402), [Amazon](https://amazon.jobs/zh/jobs/10468532/language-specialist-japanese-english-12-month-contract-prime-video-japan-localization-operations), [Welo Global](https://jobs.lever.co/weloglobal/b5ea7b0f-006d-4a1e-bd2b-310a6742b95d), [Foundever](https://jobs.foundever.com/go/Customer-Service/9562200/) and [Propio](https://propio.com/careers/). Public links use careers directories because individual ads can expire.
- The existing Cloudflare binding, schema and migration tag are unchanged. Confirm the Worker name matches your current production configuration before deploying.

## Version 8

The header Free demo button is white with red text. Course images and spacing are smaller on phones and desktops. The map appears automatically. Instagram players load near the Reels section, so visitors can tap the player's Play control directly. This connects to Instagram before a click. If a Reel is unavailable or requires sign-in, use Open on Instagram. Existing links and cover images are preserved.

### Optional inline MP4 playback

The package has six Reel links and covers. It does not include Instagram video files. For direct playback under your control, add an authorized H.264/AAC MP4 to public/reels/ using the case-sensitive Reel code as its name. For example, the first default Reel uses public/reels/DfFQxJwzTeB.mp4. Keep its public Reel URL in the admin panel. npm run dev and npm run deploy automatically index these files. Run node prepare-reels.mjs yourself first if using Wrangler directly. The regular Instagram player is the fallback. Files under public are accessible by URL, so delete unwanted files before redeploying. Removing a Reel link only removes it from the page.

## Admin tools

- Courses → open a course and select Edit image. New courses open after creation with a fallback photo. Use Restore default to remove a custom photo. Drag one course heading over the top or bottom half of another heading on desktop or use the Move course selectors on any device. Changes affect the catalogue, language shortcuts and enquiry dropdown.
- Photos → edit the classroom slides, website logo, watermark, language section background or saved Reel covers. Save new Reel links first. The controls for photo opacity and red overlay appear when editing the language section. Check white text contrast before publishing.
- Choose Desktop and Mobile to adjust each crop. Drag the image or use the position sliders, rotate and zoom. Reset crop resets the selected view. Save publishes both views. The previews use representative frame sizes. Actual framing changes with screen dimensions and page content. Images are saved as two optimized WebP sizes. Crops are stored separately so adjusting them again does not recompress the photo. Keep full-resolution originals yourself.
- Save any other pending edits before uploading a photo or moving a course. An update creates a new image URL. Replacements remove both previous upload sizes from storage. Default packaged files remain in the project. Browser caches can retain previously downloaded files.
- Course images beyond the initial set wait until displayed. The Google Maps iframe loads automatically near the footer. The public page uses an ETag to revalidate content. Admin pages and personal responses remain no-store. Increment asset versions or rename changed files when updating long-cached bundled assets.

# Update an existing deployment

Unzip into a fresh folder. Compare wrangler.jsonc with the version used to deploy your live Worker. Use the original Worker name and account, including any existing custom name or binding settings. The package defaults to iil-okhla. For example, a live Worker at iil.iildelhi.workers.dev uses the name iil. Keep the Office class, OFFICE binding, migration tag and object name. A different Worker may start with empty data. Run npm run deploy from the new iil directory. Sign in again after deployment.

## Manage classroom photos

Open /admin#photos and use Add photo or Edit. Select Show first to change the cover. The slideshow supports up to ten photographs. Use Chrome or Edge for browser-side WebP encoding. Only use images with permission to publish. Keep the originals separately. Uploaded photos are public. Uploads are resized in the browser before transfer and stored as two WebPs in the existing database. Replacing or removing an upload deletes both stored copies. Browser caches may retain copies for 24 hours. Removing a bundled default hides it from the slideshow but does not remove its original static file from public/hero. Delete those files from your deployment too if you need to revoke public access.

Default course photos are local assets. Retain the photo credits page and credits.json. The English photo was supplied for this project. Verify publication rights before commercial use.

# Indian Institute of Languages • Cloudflare Workers

## One-time installation

1. Unzip this project in a fresh folder. Use Node.js 24 and open Terminal in iil beside package.json. For an upgrade use the same Cloudflare account and Worker name as before to keep the database. Do not copy staff.json. For a new installation check that iil-okhla is not an unrelated Worker in the account.
2. Run npm run deploy and approve Wrangler login in the browser. Choose a workers.dev subdomain if prompted. Do not upload just public to Pages.
3. In Cloudflare open Workers & Pages → your Worker → Settings → Variables and Secrets. Add both entries and click Deploy.
   - ADMIN_USERNAME — Text. Choose one office username.
   - ADMIN_PASSWORD — Secret. Use a long unique password from a password manager. Store it there before deploying. Never put it in the source code or a Text variable.
4. Open your workers.dev URL and visit /admin. Check /healthz returns ok. Try an enquiry using sample information and confirm it appears in the office.

## Changes and recovery

Edit either value in the same dashboard and click Deploy. Replace a forgotten password with a new Secret. No new ZIP or terminal needed. Each new Worker version signs out staff. Dashboard settings are preserved on normal code updates. This version supports one admin login and ignores old staff files. Missing or blank credentials disable sign-in while the public site stays available.

For local development only, put the two variable names and disposable values in an untracked .dev.vars file, one NAME=value per line. Never share that file.

## Data and limits

One SQLite Durable Object stores enquiries, courses, settings, sessions and brochures. Keep the Worker, namespace and object name unchanged. Redeployment preserves content. The data directory seeds a fresh database only. No previous live records, uploads or staff accounts are migrated. Keep any previous database separately. Cloudflare offers SQLite Time Travel for recent recovery. No independent scheduled backup is included. Keep copies of brochure PDFs and course material. Free quotas apply. If exceeded, some requests may fail until limits reset. Check usage in Cloudflare.

## Local checks

npm test uses Node SQLite and a simulated storage interface. npm run dev starts Wrangler with separate local data. Use the hosted URL for final checks of admin login, gallery, PDF upload and mobile navigation. Avoid real student information until those pass.

## Version 4
In Admin → Photos, press Show first directly on a photo, or select Show first in Edit and save. Refresh an already open homepage to see the new order.

In Admin → Reels & reviews, paste up to six public Instagram Reel URLs. Enter up to six genuine Google reviews with name, number of stars and original wording. Only publish content approved for use. Click Save Reels and reviews. Clear entries and save to remove them. Content is curated manually. 

## Version 5
The source is https://misty-morning-0cf2.fncs68.workers.dev/ . The first six Reels were matched to @iil_delhi. Review excerpts are from the supplied website. Three link to specific reviews and the other three link to the institute listing. Individual ratings were not published there. Verify excerpts and permissions before publishing.

Existing saved selections take priority. To import the defaults into a previously edited site, open Admin → Reels & reviews → Load IIL selections. Check the form, then save.

## Version 6
All course photos are full-colour, with details beneath. Six Instagram covers from the supplied IIL reference site are included in public/reel-covers. Matching covers follow the original Reel IDs even when reordered. New links get a generic IIL cover. Pressing play loads Instagram's player. Playback can require another tap or opening Instagram. Review cards show the actual rating entered by staff. Default excerpts have no individual score.

For an upgrade, keep the live Worker name and binding settings. The default name in this archive is iil-okhla. Confirm it matches your existing deployment before running npm run deploy.

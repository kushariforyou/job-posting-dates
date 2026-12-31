# Job Posting Dates

"Posted 30+ days ago" or no date at all isn't much help when you're deciding whether a job is still worth applying to. Most applicant tracking systems (ATS) know the exact date a job was published, edited and set to close. They just don't show it.

This userscript reads that data and shows it in a small box at the bottom-left of the job page.

## What it reads

| System | Source | What you see |
|---|---|---|
| Greenhouse (also company sites with `?gh_jid=` in the link) | Public job board API | First published, last updated |
| Lever | Public postings API | Created |
| Ashby | Public job board API | Published (with exact time) |
| Workday | The JSON behind every job page | Posted, posting ends, Workday's "Posted X days ago" |
| Phenom (many large employers) | Data built into the page | Posted, created, updated, recruiting approved, target hire, target close |
| Eightfold (Netflix and other large employers) | The site's own job API | Created, updated, the ATS req ID |
| UKG Pro / UltiPro Recruiting (incl. company boards on rec.pro.ukg.net) | Data built into the page | Posted, last updated (exact time), req ID |
| Quarksup (candidate.quarksup.net) | Job data the page loads | Published, job start date, posting end date (if set) |
| Gem (jobs.gem.com) | Public job board API | First published, last updated, created, req ID |
| BambooHR, SmartRecruiters, Workable | Their public APIs | Posted, released, created, updated |
| Any other site (iCIMS, Manatal, Taleo, SuccessFactors…) | schema.org `JobPosting` data most job pages provide for Google | Posted, closes |
| Anything else | Text on the page like "Date posted", "Apply by", "Closing date" | Whatever it finds |

The box also names the **ATS** whenever it can tell, under the dates. Some big employers put a careers site such as Phenom or Eightfold in front of their real ATS; for those you get a **Careers site** line and an **ATS** line (for example Phenom on SuccessFactors). Your application, account and emails come from the ATS.

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/) (Chrome, Brave, Edge, Firefox, Safari).
2. Click **[Install job-post-dates.user.js](https://raw.githubusercontent.com/kushariforyou/job-posting-dates/main/job-post-dates.user.js)**. Tampermonkey opens and offers to install it, and will offer updates when this repo changes.
3. The first time it fetches from Greenhouse, Lever, Ashby or SmartRecruiters, Tampermonkey asks permission to connect. Choose **Always allow domain**.

## Use

Open any job posting. If the page has date data, the **📅 Job dates** box appears at the bottom-left.

- Each date shows how long ago it was, e.g. "(3.5 months ago)".
- Times are shown in **your** timezone with the zone written next to them (e.g. "01:24 AM GMT+2"). Date-only values are shown as the employer listed them. Hover a row to see the raw value and UTC.
- **Copy** copies the job title, link and all dates.
- **–** minimises the box, **✕** closes it.
- Tampermonkey menu → **Show job dates** forces a check on any page.

## Reading the dates

- A job open for months, or refreshed recently, is often unfilled and the team is motivated: a good time to apply and message the hiring manager.
- Phenom's **target hire** date passing long ago usually means the role is overdue.
- A big gap between first published and last updated often means a repost.

## Privacy

The script only reads job pages you open and the employer's own public job data. It sends nothing about you anywhere and stores nothing.

## Limits

- Doesn't run on LinkedIn, which shows the posting age itself.
- Oracle Recruiting Cloud and some custom career sites keep dates where the script can't see them.
- The page-text fallback can occasionally pick up a date that isn't the posting date. It's labelled **Page text** so you can tell.

Found a site it misses? Open an issue with the link.

## Changelog

**1.18**
- Quarksup: the end date is the posting's closing date (seen on a live fixed-term job whose end date was days away while it was still open to applicants), so it's labelled "Posting ends".

**1.17**
- Quarksup: label the end date simply "End date", since it isn't clear whether it is the posting's or the role's.

**1.16**
- Quarksup: clear labels (Published, Job start date, End date) and shown as calendar days instead of 1:00 AM times.

**1.15**
- Quarksup: wait for the job listings (they arrive after the site's settings) instead of giving up after the first response.

**1.14**
- Quarksup: looser matching of the posting in the job data, and a console line describing what was caught (field names only) to help with fixes.

**1.13**
- Quarksup: also catch the job data when the page loads it with XMLHttpRequest (it does on most loads), so the dates now show.

**1.12**
- Added Quarksup job boards (candidate.quarksup.net). Quarksup's job data can't be fetched directly, so the script keeps a copy of what the page loads; to make that possible it now starts as the page begins loading (the box still appears once the page is ready).

**1.11**
- UKG Pro job boards on the newer rec.pro.ukg.net addresses now show their posted and updated dates, plus the req ID.

**1.10**
- Added Gem job boards (jobs.gem.com): first published, last updated and created dates from Gem's public job API, plus the req ID.

**1.9**
- Added Eightfold careers sites (created and updated dates, and the ATS req ID).
- An **ATS** line now shows for every system the box recognises, from its data, the site's address or the page's code. Careers-site front ends (Phenom, Eightfold) also get a **Careers site** line.

**1.8**
- Phenom career sites now also show the ATS behind them when the page says, as an **ATS** line under Updated (for example "ATS: SuccessFactors"). Phenom is the careers website; that ATS is where your application goes and what sends the emails.

**1.7**
- Turned off on LinkedIn. LinkedIn already shows when a job was posted, and its job lists load many jobs at once, which filled the box with dates from other postings.

**1.6**
- Added UKG Pro / UltiPro Recruiting (`recruiting.ultipro.com` and `.ca`): posted and last-updated dates with exact times.

**1.5**
- Timezones shown next to every time, Copy button, and the box built so page styles can't break it.
- Page-text dates only shown on real job postings (pages with an Apply button).

## License

MIT

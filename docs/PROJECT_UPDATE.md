# আমাদের নেত্রকোণা | Our Netrokona: Project description & update

_Last updated: 1 December 2026 · Status: draft for review_

> Items marked **[review]** need a decision or a fact check by the project owner before this document is shared.

---

## 1. What the project is

**Our Netrokona** is a bilingual (বাংলা / English) information portal for Netrokona District, Bangladesh. It collects
in one place what residents, visitors, students and job seekers usually have to look for across many government and
reference websites: the district's places, people, services, history, culture, maps and daily information.

- **Live site:** https://amar-netrokona.vercel.app
- **Languages:** Bangla (default) and English, switched from the site header.
- **Who it is for:**
  - residents looking for services, emergency numbers, prayer times and news;
  - visitors planning a trip (places, transport, hotels, food);
  - students and job candidates preparing for BCS and other exams (district facts, rivers, notable people);
  - people from Netrokona living elsewhere who want to stay connected.

### Principles

- **Verified sources only.** Data comes from official portals (netrokona.gov.bd and the Union Parishad portals),
  Wikipedia/Wikimedia Commons, Banglapedia (facts only), OpenStreetMap, LGED and the 2011 Census. Every section
  names its source.
- **Nothing published without review.** Public submissions and scraped news go through editorial approval.
- **Licences respected.** Photos are used only when openly licensed, with author and licence shown. Wikipedia text is
  credited under CC BY-SA 4.0. Banglapedia prose (all rights reserved) is not copied; only its facts are used.
- **Data never disappears because of one bad run.** If a source fails, the previous data stays live and the error is
  recorded.

---

## 2. What the site contains

| Area | What it offers |
|---|---|
| Home | District overview, live panel (time, weather, prayer times), map showcase, featured places, food, hotels, services |
| About / Facts | District profile, key facts, timeline, notable figures with Wikipedia summaries |
| Upazilas | All 10 upazilas with history, unions and detail pages |
| Map explorer | District → upazila → union maps; union close-up with settlements and village list |
| Places & gallery | Tourist spots with real photos (district administration and Wikimedia Commons) |
| Live | Live clock, weather and air quality (Open-Meteo), today's prayer times, monthly prayer timetable per upazila, Bangla and Hijri dates, moon phase |
| Culture & literature | Folk traditions, plus rivers, poets/writers/Bauls/artists and folk literature from Bangla Wikipedia |
| People | Notable personalities of the district |
| Education, health, services, directory | Institutions, health facilities, citizen services, contacts |
| Agriculture, fisheries, livestock | The district's haor economy |
| Politics | Parliamentary seats and representatives |
| Transport, emergency | Getting there and around; emergency hotlines |
| News & notices | Approved news and government notices |
| Contribute / Track | Public submission of information, corrections and photos, with a tracking code |
| Admin | Content, submissions, members, comments and audit log (role-based access) |
| Sources | Every data source and how it is verified |

---

## 3. Recent update (late November – 1 December 2026)

### 3.1 Rivers, poets and literature from Bangla Wikipedia (new)

The Culture & Literature page now has four new sections, scraped from bn.wikipedia.org:

- **নেত্রকোণার নদ-নদী (Rivers):** 29 rivers from the category "নেত্রকোণা জেলার নদী" plus the main rivers linked from
  the district article. 16 have photos.
- **কবি, সাহিত্যিক ও শিল্পী (Poets, writers & artists):** 28 people from "নেত্রকোণা জেলার ব্যক্তিবর্গের তালিকা",
  filterable as poets & writers, Baul & music, or visual arts. 17 have photos.
- **সাহিত্য ও লোকগানের ধারা (Literature & folk-song traditions):** Maimansingha Gitika, Kajalrekha, Charyapada,
  Jari gaan, Bhatiali.
- **Full articles for exam preparation:** every river, person and topic has a "বিস্তারিত ও তথ্য" button that opens
  the whole article plus a key-facts table:
  - rivers: other names, length, average width, nature, BWDB (পাউবো) river ID, source, mouth, countries, districts;
  - people: birth, birthplace, death, occupation, genre, education, notable works, awards.
- **River comparison table:** all rivers side by side (length, width, BWDB ID, source, mouth) for quick revision.

Coverage: 26 of 28 people and all rivers have key facts; 17 of 29 rivers have a BWDB ID.

### 3.2 Village names on the union map (new)

The union close-up map ("গ্রাম ও বসতির মানচিত্র") previously showed only about 120 village names for the whole
district (OpenStreetMap data is sparse here).

- A new scraper reads the official **Union Parishad portals** (`<union>up.netrokona.gov.bd`) and collects each union's
  village list.
- Result: **1,111 villages in 45 of 85 unions, 639 with 2011 census population.**
- Each union now shows its full village list under the map. Villages whose location is known are highlighted on the
  map when selected.
- The other 40 union portals have no village page, or link to pages that no longer exist. Those unions still show only
  OpenStreetMap names.

### 3.3 Bug fixes

- **Language/translation on the Live page.** Chrome's automatic translation rewrote the page, which garbled the
  ticking clock, prayer countdown and times and could crash the page. Browser auto-translate is now disabled; the
  site's own বাংলা/English switch is the only translation.
- **English mode showed Bangla Wikipedia text.** Wikipedia summaries now come from English Wikipedia when an English
  article exists, and are labelled when only the Bangla version exists.
- **Village map stuck on "লোড হচ্ছে…".** A failed load now shows an error with a Retry button. Unions without
  settlement data show a clear message instead of an empty map.
- **Wrong photo for Someshwari River.** The place page used a generic stock photo (not Netrokona) that was wrongly
  credited to Wikimedia Commons. It now uses a real photo of the Someshwari at Durgapur. **[review: add photographer
  credit for this photo]**

### 3.4 One backend, one database

The project used to have two server-side parts: the CMS API with its own database, and a separate "shared identity"
project with a second database built to serve several applications. Since this project is the only user, both are now
one backend:

- Staff accounts, roles and permissions now live in the same database as the content (`netrokona_cms`). The
  `identity/` project, the second database, the multi-application tables and the unused single-sign-on (JWT) path are
  removed.
- **Staff accounts are managed in the admin panel** (Admin → Members): create an account with roles, deactivate and
  re-activate it, reset its password, and edit what each role may do. The first SuperAdmin is created from the command
  line (`dotnet run -- create-user … --role SuperAdmin`).
- Roles and permissions are unchanged (SuperAdmin, Admin, Editor, Moderator), so existing admin pages work as before.
- **Existing data is kept:** the database change only adds tables, and a one-time script copies accounts from the old
  database with the same IDs and passwords.
- All 27 backend tests pass (the 2 tests that only checked separation between applications were removed; 4 new account
  tests were added).

### 3.5 Performance

- The new Wikipedia data (about 93 KB compressed) loads only when the Culture page is opened, so other pages do not
  get slower.

---

## 4. How the data stays current

A GitHub Actions workflow (`.github/workflows/scrape.yml`) runs on a schedule **[review: confirm schedule]**:

1. News and government notices (Python scraper) → pending editorial review.
2. District sources (`scraper/node/district_sources.mjs`): netrokona.gov.bd tourist spots and photo gallery, Bangla
   Wikipedia district article and Commons photos, people/place profiles, **rivers/people/literature (new)**,
   Banglapedia facts.
3. **Union village lists (new)** (`scraper/node/union_villages.mjs`).
4. Build check, then commit of changed data only.

All scrapers are polite (one request at a time with a 1.5-second gap, an identifying User-Agent, TLS verification on).

---

## 5. Technology

| Part | Technology |
|---|---|
| Website | React 19, TypeScript, Vite, Tailwind CSS, React Router, Leaflet and custom SVG maps |
| Hosting | Vercel (static site) |
| Scrapers | Node.js (district sources, villages, map data) and Python (news and notices pipeline with review) |
| Backend API | ASP.NET Core 8, EF Core, MySQL (one database `netrokona_cms`): content, public submissions, moderation, comments, audit log, staff accounts with role-based permissions |

---

## 6. Known gaps

- **Village locations:** government pages give village names but no coordinates, so most villages appear in the list
  rather than as points on the map.
- **Village coverage:** 40 of 85 unions have no village list on their portal yet.
- **English text:** many rivers and some people have no English Wikipedia article; for those, English mode shows the
  Bangla text with a label.
- **Bundle size:** the main JavaScript bundle is about 1.7 MB (430 KB compressed). Splitting pages into separate
  chunks would speed up first load.

## 7. Suggested next steps **[review: prioritise]**

1. Add village lists for the remaining unions by hand or through the Contribute form (with review).
2. Place more villages on the map, e.g. by matching names to settlement footprints or local knowledge.
3. Load each page on demand (code splitting) to cut first-load size.
4. Add an "exam practice" view (quiz from the key-facts tables).
5. Write English summaries for important rivers and people that lack an English Wikipedia article.
6. Replace the template README with a proper project README (setup, scripts, deployment).

---

## 8. Sources and licences

| Source | Used for | Licence / terms |
|---|---|---|
| netrokona.gov.bd and Union Parishad portals | Tourist spots, photos, gallery, village lists | Government of Bangladesh public information |
| Bangla & English Wikipedia | District, people, rivers, literature text | CC BY-SA 4.0 (credited) |
| Wikimedia Commons | Photos | Each photo's own open licence (author shown) |
| Banglapedia | Facts only (no prose copied) | All rights reserved |
| OpenStreetMap | Village locations, institutions | ODbL |
| LGED (HDX "Bangladesh - Settlements") | Settlement footprints | **[review: confirm licence]** |
| Bangladesh Population Census 2011 | Union and village population | Public data |
| Open-Meteo | Live weather and air quality | CC BY 4.0 |

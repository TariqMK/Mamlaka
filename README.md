![Mamlaka. Draw the empires of the world.](assets/banner.png)

Draw the borders of empires on a world map, then save the map as a picture or a video. Works offline. No account, no tracking.

See it work on the [Mamlaka website](https://tariqmk.github.io/Mamlaka/).

**Contents:** [What it does](#what-it-does) · [Privacy](#privacy) · [Download](#download) · [How to use](#how-to-use) · [Report a problem](#report-a-problem) · [For developers](#for-developers)

![The Mamlaka window with three invented empires on a dark map](assets/screenshots/empires.png)

## What it does

Mamlaka is for history maps, lessons, videos and invented worlds. You draw the land, and Mamlaka keeps the borders clean.

### Borders that always fit

Neighbours share one border, so there are no gaps between them. Move a shared border and both empires change. Land can be core, vassal, uncertain or disputed, and each kind looks different.

### A finished map, not only shapes

![The same map in the Parchment theme, with a title and a legend](assets/screenshots/finished-map.png)

Choose a theme, add a title, and crop the map to the shape that you need. The legend makes itself. Save the map as a PNG picture, or as an SVG file that stays sharp at every size.

### Borders that change over time

![The map in 1575, with the strip of four dates below it](assets/screenshots/dates.png)

Add a date for each year that matters, and change the borders on it. Each date has a card below the map. The card has a small map, and shows which empires gained or lost the most land since the date before. Select a card to open its map.

### Play it, or save it as a video

![The land of three invented empires spreads and shrinks from 1480 to 1610](assets/gifs/play.gif)

Select **Play**, and the land spreads from the first date to the last without a stop. Names move with it. Save the same movement as an MP4 video for a lesson, a slide or a post.

### From the whole world to one region

![The same map cropped to the Aegean Sea, with detailed coasts and small islands](assets/screenshots/detailed-map.png)

Zoom in, or crop to a small area, and Mamlaka changes to a more detailed map by itself. Small islands, bays and rivers appear. The export has the same detail. It works best for regions and countries. A single city still looks simple.

### Four ways to show the world

Choose the projection at the top of the **Map** tab: Equal Earth, Natural Earth, Mercator or Globe. Empires stay on the same land when you change it.

- **Equal Earth** shows the true size of each land. New maps start with it.
- **Mercator** stops at 60° south, so it does not show Antarctica. Land that you draw there stays in the project, and the other projections show it.
- **Globe** turns when you drag it with the **Select** tool. With another tool, hold Space and drag. Let go during the drag, and the globe spins on for a moment. Drag the empty space beside the globe to move the whole globe.

### Urdu and Arabic

![The same map with Urdu names, title and legend](assets/screenshots/urdu-map.png)

Names and titles in Urdu and Arabic have the correct joined letters. The legend can be in Urdu or Arabic and then reads from the right.

## Privacy

- Your maps never leave your computer. Pictures and videos are made on it too.
- No account, no tracking, no adverts.
- All features for maps work without the internet.
- Your maps and settings are in the `Mamlaka-data` folder, next to the app.
- When you select the version number, the app asks GitHub (api.github.com) for the latest release. It sends only the name and version of the app. Nothing is downloaded.
- **Report a Problem…** opens a form on GitHub in your browser. The app fills in its version and the name of your system. Nothing is sent until you send the form.
- The app keeps a log file, `Mamlaka.log`, in the `Mamlaka-data` folder. It records what the app does and any errors, including file names, to help fix problems. It never leaves your computer unless you send it. To find it, select **Help**, then **View Logs**.

## Download

Mamlaka is for Windows 10 or later, macOS 13 or later on a Mac with Apple Silicon, and Linux on a 64-bit Intel or AMD computer.

1. Open the [Releases page](https://github.com/TariqMK/Mamlaka/releases).
2. Download the file for your system: `windows-x64.exe`, `macos-arm64.zip` or `linux-x64.tar.gz`.
3. On macOS and Linux, unpack the file.
4. Move the app to a folder that you own. The app makes its `Mamlaka-data` folder there.
5. Open the app. Windows and macOS show a warning the first time. See the steps for your system.

### Opening on Windows

Mamlaka isn't signed with a certificate, so Windows can show a blue "Windows protected your PC" window the first time you open it. This is expected and doesn't mean the app is harmful.

1. Click **More info**.
2. Click **Run anyway**. You only need to do this once for each version.

### Opening on macOS

Mamlaka isn't notarised by Apple, so macOS shows a warning the first time you open it. This is expected and doesn't mean the app is harmful.

1. Open Mamlaka and click **Done** on the warning.
2. Open **System Settings → Privacy & Security**, scroll down to the message saying "Mamlaka" was blocked, and click **Open Anyway**.
3. Enter your password, then click **Open** on the next prompt. You only need to do this once.

<details>
<summary>If you use Terminal</summary>

You can run this instead:

    xattr -dr com.apple.quarantine "/Applications/Mamlaka.app"

</details>

### Removing it

> [!WARNING]
> The `Mamlaka-data` folder contains your maps. Copy the maps that you want to keep before you delete it.

1. Delete the app.
2. Delete the `Mamlaka-data` folder.
3. On macOS, the system also keeps a small cache for the app. To remove it, delete the `io.github.tariqmk.mamlaka` folders in `~/Library/Caches` and `~/Library/WebKit`.

## How to use

### Draw an empire

1. Select **New empire** and type its name.
2. Select a tool. **Pen** draws from point to point. **Freehand** follows the pointer. **Country** adds the shape of a modern country.
3. Draw on the map. With **Pen**, press Enter to close the shape.
4. To remove land, select **Cut** and draw over it.
5. To divide a region, select **Split** and draw a line across it.

Select **Take**, **Dispute** or **Only empty land** to choose what happens when you draw over the land of another empire.

### Finish and save the map

1. Select **Map** in the side panel. Choose a theme and type a title.
2. To move the name of an empire, select **Select** and drag the name on the map. To change its size, angle or curve, select **Empires**, then **Label**.
3. Select **Crop** and choose the part of the map to show.
4. Select **Export**, then **Save PNG** or **Save SVG**. If the project has two or more dates, the picture shows the open date.

Mamlaka saves your project after each change. Select **Projects** to open another one. Select **Help**, then **Keyboard shortcuts**, to see all keys.

> [!NOTE]
> Coasts, rivers and lakes are as they are today. To draw an empire past the modern coast, turn off **Trim to the coast**.

### Show how borders change

1. Draw the map for the first date.
2. Select **Add date** below the map. Type the year of this map, and select **CE** or **BCE**. You can also type a label, such as "699 AH". The card and the video then show the label in place of the year.
3. Select **Add date** again and type the next year. The new date starts as a copy of the land on the open date.
4. Change the borders. The other dates stay as they are.
5. To open a different date, select its card. To change or delete the open date, select its card again.
6. To see all changes of a date, hold the pointer over its card. The card itself shows the two largest.
7. Select **Play** to see all changes from the open date. To stop, press Esc.

Each date has its own land and its own places for names. All dates share the list of empires, their names and colours, the theme, the title and the crop.

> [!NOTE]
> Version 1.2.1 and earlier cannot open a project with two or more dates.

### Save a video

You need a project with two or more dates.

1. Select **Export**, then **Video of all dates**.
2. Choose the **Size**: 1080p or 4K. The video has the shape of the crop.
3. Choose the **Speed**: 1 to 8 seconds for each change.
4. To leave the year or label out of the video, turn off **Show the date on the map**.
5. Select **Save video** and choose a place for the file. To stop, select **Cancel**. Mamlaka then removes the unfinished file.

The video is an MP4 file without sound. Only the first and the last date stand still.

> [!NOTE]
> A video of the **Globe** shows one side of it, and the globe does not turn. Changes on the far side do not show. Turn the globe to the correct side before you export, or use a different projection.

### Check for updates

Select the version number next to the name Mamlaka. If there is a newer version, select **Open release page** to download it.

## Report a problem

1. Select **Help**, then **Report a Problem…**. A form opens in your browser.
2. Tell us what happened. A screenshot helps a lot.
3. Send the form. You need a free GitHub account.

You can also [report a problem](https://github.com/TariqMK/Mamlaka/issues/new?template=bug.yml) or [suggest an idea](https://github.com/TariqMK/Mamlaka/issues/new?template=idea.yml) from here.

## For developers

Building the app yourself or changing it? Everything you need is below.

<details>
<summary><strong>Run from source</strong></summary>

You need Python 3.9 or later.

1. Make an environment: `python3 -m venv .venv`
2. Install the requirements: `.venv/bin/python -m pip install -e .`
3. Start the app: `.venv/bin/python -m mamlaka`

On Windows, use `.venv\Scripts\python` in place of `.venv/bin/python`. The data folder is then `Mamlaka-data` in the project folder.

</details>

<details>
<summary><strong>Run the tests</strong></summary>

1. Install the tools: `npm ci` and `.venv/bin/python -m pip install pytest`. The tests of the map code need Node.js 20 or later.
2. Test the map code: `npm test`
3. Test the Python code: `.venv/bin/python -m pytest`
4. Check the whole app in its window: `.venv/bin/python scripts/check_e2e.py <output folder>`

`python -m mamlaka --self-test` starts the app in a hidden window, draws a picture, makes a short video and prints the version. The release workflow does this with each finished build.

</details>

<details>
<summary><strong>Update the website</strong></summary>

The website is in `docs`. GitHub Pages shows it from the `main` branch.

1. Change the text in `docs/index.html`. Do not change the parts between the `map:` comments by hand.
2. After a change to the themes, the base map or the lettering, run `npm ci`, then `node scripts/build_site_map.mjs`. It draws the maps on the page again with the map code of the app.
3. If the colours of a theme changed, change them in `docs/style.css` too.
4. If the icon or the social card changed, copy `assets/icon/mamlaka.svg` to `docs/icon.svg` and `assets/social-card.png` to `docs/social-card.png`. Make `docs/apple-touch-icon.png` again at 180 x 180 px.
5. `docs/play.mp4` and `docs/play.jpg` come from the screenshot command below. The app makes the video.
6. To see the page, run `python3 -m http.server 8765 --bind 127.0.0.1 --directory docs` and open `http://127.0.0.1:8765`.

</details>

<details>
<summary><strong>Update the icon and the banner</strong></summary>

1. Change the drawings in `assets/icon`: `mamlaka.svg`, and `mamlaka-small.svg` for sizes up to 32 pixels.
2. Run `uv run --no-project --with pyside6 --with pillow python assets/make_assets.py`. It makes every icon file, the banner and the social card. Use macOS, so that the fonts stay the same.

</details>

<details>
<summary><strong>Update the screenshots</strong></summary>

1. Get the release tags with `git fetch --tags`. The pictures show the version of the newest release. Before the first release they show no version.
2. Run this command. It opens the real app out of sight, draws three invented empires and replaces the pictures in `assets/screenshots`. It also saves a video with the app. From it, it makes `assets/gifs/play.gif`, and `play.mp4` and `play.jpg` in `docs`.

   ```bash
   uv run --python 3.12 --no-project --with "pywebview[pyside6]" --with flask --with send2trash --with truststore --with "av>=15.1,<16" --with pillow python assets/make_screenshots.py
   ```

3. Look at each picture before you commit it.

</details>

<details>
<summary><strong>Creating a Release</strong></summary>

1. On GitHub, open **Actions**, then **Release**, then **Run workflow**.
2. Choose the branch and the release type:
   - **test** builds and checks all three systems. It makes no version and no release. Use it after each change to the workflow.
   - **draft** makes a release that only you can see.
   - **public** makes a release that everyone can see.
3. Choose **patch**, **minor** or **major**. The next version comes from the highest version so far, drafts included.

The workflow runs the tests, builds the three apps and runs the self-test of each one. It makes the tag and the release only if everything succeeds. It never changes a branch, and it needs no secrets.

A branch other than `main` gets a version such as `v1.5.0-new-sync.1`. Its public release is marked as a pre-release and is never offered as the latest version.

</details>

Mamlaka is free software under the [GNU General Public License v3 or later](LICENSE). The base map is from [Natural Earth](https://www.naturalearthdata.com).

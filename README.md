# Scratch3-AI-Edu

English | [繁體中文](README.zh-TW.md)

Scratch3-AI-Edu is an offline, portable Windows build of the Scratch 3 editor with three camera-based
AI extensions (ML2Scratch, Facemesh2Scratch, Handpose2Scratch) built in. It runs from a single `.exe`
without installation and without a network connection, so it can be used in school computer labs and
in programming contests where machines are offline.

This repository holds the source needed to produce those executables: the Electron shell, the patch
scripts that generate the release bundle, the tests, and the notices required by the licenses.

The current release is 1.7.7. From 1.7.0 on, the executables are built from this tree.

## Unofficial build

This is an unofficial, modified version of Scratch 3 and Stretch3. It is not affiliated with, sponsored
by, or endorsed by the Scratch Foundation, MIT, or the authors of Stretch3 and its extensions.
See [TRADEMARK.md](TRADEMARK.md).

## Who it is for

- Teachers who want to teach image, face and hand recognition with Scratch on classroom PCs that
  have no reliable internet access.
- Contest organisers who need every participant to run the same offline editor under the same
  hardware rules.
- Developers who want to see how the build is put together or to build a modified version.

## Features

Numbers below come from the release notes shipped with the executables (not in this repository) and were measured on one 16 GB
laptop with a simulated camera. They are not guarantees for other hardware.

### Three AI modules

- **ML2Scratch**: train an image classifier from the camera inside the editor, save and load the
  training data as a `.json` file.
- **Facemesh2Scratch**: face landmark coordinates as blocks.
- **Handpose2Scratch**: hand landmark coordinates as blocks. Since 1.6.7 hand recognition runs in a
  background worker so it does not slow the stage down.
- With all three modules on: about 62 frames per second on the stage, about 11 hand detections and
  about 8.5 face detections per second (1.6.8 notes). With the CPU throttled to one quarter speed, all
  three modules still gave about 17 frames per second.
- Repeating the "turn video on" block in a project no longer makes it progressively slower.
- Memory stays level in long sessions: about 1.06 GB after 8 minutes with three modules on; 1.33 GB to
  1.41 GB across 8 consecutive project loads (1.6.8 notes).
- TM2Scratch and TMPose2Scratch (Teachable Machine models) are also compiled in; models can be placed
  in a `user-models` folder, see `app/user-models/README.txt`.

### Competition edition and teaching edition

The two editions are built from the same source; only `package.json` differs.

| | Competition edition | Teaching edition |
|---|---|---|
| Discrete GPU | Not used (integrated graphics if present, otherwise CPU rendering) | May be used |
| Memory limit | 16 GB | None |
| Window title | No mark | Prefixed with 【教學版】 |
| Blocks, recognition engines, file formats | Same | Same |

In the competition edition the discrete-GPU rule cannot be switched off from the command line.

### F2 performance check

Pressing F2 runs a benchmark and shows a report with an availability grade (A to D), a performance
index (0 to 100), the program version, and a "competition compliance" section.

### Autosave (1.6.9)

- Every 3 minutes a changed project and changed ML2Scratch training data are saved as separate copies;
  about every 6 minutes while a project is running. Nothing is saved if nothing changed.
- Files go to `Scratch3-AI-Edu-autosave\<computer name>\` next to the program: `autosave.sb3` and
  `autosave-ml2.json`. On each start the previous files are renamed to `autosave-prev-<date>-<time>.*`;
  3 sets are kept: the one just renamed and the 2 most recent older ones. Since 1.7.0 the set just renamed
  is kept even if the computer clock was set back, and an existing set with the same time is never
  overwritten (the new one gets a number after the time).
- The program never loads an autosave file by itself. To recover, open it with "File > Load from your
  computer" (project) or "upload learning data" (ML2Scratch).
- When something goes wrong a line is written to `crash-log.txt` in the autosave folder; no window pops up.

### Saving

- "Save to your computer" immediately shows a waiting window and cannot be pressed twice; when the file
  has been written the screen shows the saved file name.
- Closing the program while a save is in progress waits until the file is written.
- Closing the program asks first, reminding the user to save the project and the training data.
  Deleting a sprite asks first.
- Opening a project whose extension is upper case (`.SB3`) keeps the project title (1.6.9).

### Other

- Project files (`.sb3`) can be exchanged between versions 1.5.2 and later and between the two editions;
  ML2Scratch training data (`.json`) between all 1.6.x versions and both editions. A project file does
  not contain the training data; both have to be saved.
- F1 opens the license and credits page.
- No network access is needed. Libraries and models that the extensions normally download are served
  from local copies.

## System requirements

- Windows 10 or 11, 64-bit.
- A webcam for the AI modules.
- About 2 GB of free space on the drive that holds the temporary folder (the portable executable
  unpacks itself there on start).
- Suggested contest machine, as checked by the F2 report: i5 to i7 class CPU, 16 GB of memory,
  availability grade A (performance index 85 or higher).

## Building from source

Read [SOURCE.md](SOURCE.md) first. In particular, `app/cdn/` and `app/static/` (runtime libraries,
models and the Scratch asset library) are not in this repository and must be supplied before the
application can run or be packaged.

Requirements: Windows, Node.js 22, and `npm install`.

1. Generate the release bundle:
   ```
   node patch-178.js app\lib.min.js
   ```
   The result must have MD5 `48f79e3c4a108c034c90edbb827a9a53`. `patch-178.js` runs `patch-177.js` (the bundle of the first 1.7.7 build, which did not have this fix; MD5 `195c0ca351cd27f0ff876352d3d0b55a`) and fixes ML2Scratch continuous learning exhausting graphics memory: the bundled TensorFlow.js 1.7.4 keeps every released WebGL texture in a pool and never deletes it, and each new sample needs a texture of a new size, so after a few thousand samples the graphics context was lost, the video turned grey and learning data saved afterwards was all zeros. Idle textures above a limit are now returned to the graphics card, the feature tensor of each sample is released, and when the graphics context is lost a hint is shown and learning, downloading and classifying stop. `patch-177.js` runs `patch-176.js` (the 1.7.6 bundle, MD5 `043d8d06bb0b0d22721e447ce0d5ecf5`) and adds two hints and one fix: when the camera cannot be obtained a hint says it may be in use by another program or window (or that no camera was found), and the next attempt to turn video on requests the camera again; when a loaded project uses ML2Scratch blocks a hint says there is no learning data yet; several hints shown at once are stacked instead of overlapping. Together with a change in `main.js`, the window no longer slows down while it is minimized or in the background. `patch-176.js` runs `patch-175.js` (the 1.7.5 bundle, MD5 `bfc99b2fbcc929d6171676532b547dd6`) and adds two safeguards against projects that
   cannot be opened after saving: empty values (null, undefined) in variables and lists are saved as empty strings, and null values in the
   variables and lists of a project file are replaced by empty strings before the file is validated. `patch-175.js` runs `patch-174.js` (the 1.7.4 bundle, MD5 `627861c7cdb72caa1ae8672de2ae9bcb`) and fixes one error: the ML2Scratch
   "reset [label]" block no longer throws when there is no learning data yet. `patch-174.js` runs `patch-173.js` (the 1.7.3 bundle, MD5 `bdd3b579c42a1fb525643b4e705ca7bf`) and changes how ML2Scratch picks
   the label: the label with the most votes among the 3 nearest examples wins, a tie goes to the label of the nearest
   example (before 1.7.4 the last label that had any vote won), and the "label" block reports an empty string when
   there is no result yet. Recognition results can differ from earlier versions. `patch-173.js` runs `patch-172.js` (the 1.7.2 bundle, MD5 `dac88f3394f6c4d223ff80958ef3c980`) and adds:
   the "count of label 1–10" blocks report 0 when the label has no examples; changing the classification interval no longer
   restarts classification that was turned off; loading or creating a project resets the ML2Scratch settings and clears its
   learning data; the "label" monitor shows blank when there is no result; the File menu items read 載入專案 / 儲存專案;
   and the page accepts a project file handed over by the main process.
   1.7.3 also changes the main process (`main.js`, `open-project.js`): starting the program with an .sb3 file loads it
   (the competition edition loads it into the running window; the teaching edition may run several windows), and the
   portable build unpacks into a per-launch folder (`portable.unpackDirName: true`), so a second launch no longer deletes
   the files of the running copy.
   `patch-172.js` runs `patch-171.js` (the 1.7.1 bundle, MD5 `49ff00c4dca0cca7ff095dd09438d3b6`:
   the 1.6.9／1.7.0 bundle from `patch-169.js`, MD5 `650aa14e84ec99adfc9cb289ced92564`, plus the ML2Scratch fix that treats a label given
   as a number as the same label as its text form) and adds two more ML2Scratch fixes: the "count of label [ ]" block
   no longer throws before any example exists, and only one classification timer runs at a time, so turning
   classification off really stops it.
   1.7.2 also changes the main process: F12 no longer opens DevTools in either edition, and the portable build sets
   the dates of its unpacked files to the start time (`unpacked-files.js`).
   The changes in 1.7.0 are in the main process (`main.js`, `autosave-store.js`, `crash-log.js`, `competition-guard.js`), the packaging hook `tools/flip-fuses.js`, the license page and the icon.
2. Edit `package.json`: set `version`, add `displayVersion`, set the two `artifactName`
   entries, and for the teaching edition add `"teachingEdition": true`. The exact fields are listed in
   SOURCE.md, section 7.
3. Package:
   ```
   npm run dist
   ```
   The executable is written to `dist/`.
4. Restore the working tree:
   ```
   copy /Y backups\lib.min.js.bak-147-micfix app\lib.min.js
   ```
   and revert `package.json` (`git diff package.json` must be empty).

`app/lib.min.js` is a 22 MB minified bundle. Do not edit it by hand; put changes in a patch script.
Every anchor in a patch script must match exactly once, otherwise the script aborts.

To run from the source tree without packaging: `npm start`. The GPU rule only applies to packaged builds.

## Tests

Unit tests (no executable needed, 196 tests):

```
node --test test/*.test.js
```

The `patch-*.test.js` files run the patch scripts, so they need the three files in `backups/`.

The end-to-end acceptance scripts that drive a built executable are not part of this repository.

## Repository layout

| Path | Contents |
|---|---|
| `main.js`, `preload.js`, `update-check.js`, `autosave-store.js`, `crash-log.js`, `competition-guard.js`, `unpacked-files.js` | Electron main process: local static server, GPU rule, memory limit, F2 report window, autosave, optional update check |
| `app/` | Web application: `lib.min.js` (bundle), HTML pages, benchmark (`benchmark-*.js`), `hand-worker.js`, `update-overlay.js`, bundled models, license page |
| `patch-*.js` | Scripts that generate release bundles from the base bundles |
| `backups/` | Base bundles used as patch input |
| `upstream-src/` | Upstream source files modified by this project, with diffs |
| `test/` | Unit tests (`node --test`) |
| `tools/` | Packaging hook `flip-fuses.js` (sets the Electron fuses) |
| `licenses/`, `LICENSE`, `THIRD-PARTY-NOTICES.md`, `TRADEMARK.md`, `SOURCE.md` | License texts and notices |

## License and corresponding source

This repository is licensed under the GNU Affero General Public License v3.0 only (AGPL-3.0-only);
see [LICENSE](LICENSE). The AI extensions compiled into the bundle are AGPL-3.0, so the combined work,
including the distributed executables, is distributed under AGPL-3.0.

The corresponding source for the executables is this repository together with the upstream
repositories at the commits listed in [SOURCE.md](SOURCE.md). SOURCE.md also states what has not been
confirmed, including whether the base bundles can be rebuilt byte-for-byte from the source tree.

Third-party components keep their own licenses: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## Acknowledgements

- Scratch (scratch-gui, scratch-vm and related packages): Massachusetts Institute of Technology and
  the Scratch Foundation, BSD-3-Clause; scratch-blocks, Apache-2.0.
- Stretch3 and the extensions ML2Scratch, Facemesh2Scratch, Handpose2Scratch, TM2Scratch and
  TMPose2Scratch by champierre, AGPL-3.0.
- ml5.js, ml5.js License v1.0 (https://ml5js.org/license).
- TensorFlow.js and the tfjs-models, Google, Apache-2.0.
- MediaPipe, Google, Apache-2.0.
- Electron, MIT.

## Scratch assets

The sample sprites, costumes, backdrops and sounds come from Scratch and are licensed under
Creative Commons Attribution-ShareAlike 2.0 (https://creativecommons.org/licenses/by-sa/2.0/).
They are repackaged for offline use without modification and remain under CC BY-SA 2.0.

> Scratch is developed by the Lifelong Kindergarten Group at the MIT Media Lab. See http://scratch.mit.edu.

## Trademarks

"Scratch", the Scratch logo and the Scratch Cat are trademarks of the Scratch Foundation. This project
is not authorised or endorsed by the trademark owner. See [TRADEMARK.md](TRADEMARK.md).

## Projects made with this program and scratch.mit.edu

Under section 4.4 of the Scratch Terms of Use, projects created with a modified version of the Scratch
editor may not be uploaded to scratch.mit.edu. Projects made with this program are therefore not for
upload to that site. This rule binds the person who uploads; please tell students.

## Known limitations

- Windows only in practice.
- Measurements in the release notes were made on one 16 GB laptop with a simulated camera. Real cameras,
  long sessions with real users, classroom PCs with integrated graphics only, network shares and
  restore-on-reboot systems have not been measured.
- Autosave is a backup, not a replacement for saving. Up to the last 3 minutes (about 6 minutes while a
  project keeps running) can be lost. Autosave files are not removed automatically; clear the autosave
  folder when the computer changes hands.
- After the page crashes it stays as it is; F5 does not bring it back. Close the program and start it again.
- ML2Scratch training data saved by the old experimental 1.5.x versions (512-dimensional) cannot be
  loaded in 1.6.x (256-dimensional); the program shows a message and cancels the load.
- If the temporary folder cannot be written at all, the unpack step of the portable executable may
  still fail, and the 16 GB memory limit of the competition edition may not be applied.
- When switching to another camera extension inside one project, reload the page (Ctrl+R) first; see
  `app/user-models/README.txt`.
- Models placed in a `user-models` folder next to the executable may not override the built-in ones on
  Windows (found by reading the code, not tested).
- The causes of two reported problems (the program closing suddenly, the page turning white) are not
  known. Autosave and the crash log were added to limit the loss and to collect evidence.
- Items listed as unconfirmed in SOURCE.md and THIRD-PARTY-NOTICES.md.

## No warranty

This program is provided without warranty of any kind, to the extent permitted by applicable law.
See sections 15 and 16 of the [LICENSE](LICENSE).

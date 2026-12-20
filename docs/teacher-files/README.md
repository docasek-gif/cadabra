# Teacher files

A teacher file is a normal Cadabra project (`.cadabra`) with written steps inside. Students open it
with **Open** on the home screen. The steps show up in a small card in the workspace, one at a
time, just like the built-in lessons.

## Make one in the app (easiest)

1. Open **Settings** (the gear on the home screen) and scroll to **Grown-up**.
2. Tap **Make a teacher file**.
3. Type a title and one short sentence per step (up to 12 steps, 140 letters each).
4. Pick a build to start from (or an empty floor) and tap **Save the file**.
5. Give the file to your students (email, school drive, USB stick). It works without internet.

Steps made this way are "I did it" steps: the student taps a button when they finish.

## What a student sees

- Step number, a short title, your sentence, and a progress bar.
- **Start this step over** puts the build back the way it was when the step began (it can be undone).
- **Skip** moves on if a student is stuck. The last step can't be skipped.
- Text is shown as plain text only. Nothing in the file can run code or show web pages.

## Make steps that check themselves (advanced)

Open the `.cadabra` file in a text editor (it is JSON). In `"teacher"` each step can have a `"check"`.
When the build matches, the step is done by itself. All sizes are in **millimeters** (1 in = 25.4 mm).
Sizes may be 1 mm short and still count.

| check | what it means | example |
| ----- | ------------- | ------- |
| `{"type":"confirm"}` | the student taps "I did it" (also what you get if a check can't be read) | |
| `{"type":"has", ...}` | the build has a shape like this | `{"type":"has","kind":"cylinder","mode":"solid","minHeight":76.2}` |
| `{"type":"holeIn", ...}` | a hole sits inside a solid | `{"type":"holeIn","fit":"whole","opensTop":true}` |
| `{"type":"joined"}` | all solids overlap, so it prints as one piece | `{"type":"joined","min":3}` |
| `{"type":"measure"}` | the student sets a measurement (used by `overMeasured`) | |

`has` can use: `kind` (`box`, `cylinder`, `sphere`, `cone`, `text`, `outline`), `mode` (`solid`, `hole`),
`count`, `minWidth`, `maxWidth`, `minHeight`, `maxHeight`, `minSpan`, `cube`, `overMeasured`.

`holeIn` needs `fit` (`"center"` = the middle of the hole is inside, `"whole"` = all of it is) and can use
`holeKind`, `solidKind`, `through`, `opensTop`, `leaveFloor`, `dent`, `maxHoleWidth`, `count`.

Optional per step: `"title"` (a few words) and `"icon"` (`tube`, `box`, `ball`, `cone`, `hole`, `tall`,
`wide`, `small`, `move`, `lift`, `draw`, `pull`, `copy`, `ruler`, `join`, `letters`, `print`, `star`).

## Good to know

- Old versions of Cadabra open the file too. They just don't show the steps.
- A damaged step is left out and the student gets a friendly note. The build always opens.
- Opening a file always makes a new build, so the original file is never changed.
- `name-tag.cadabra` in this folder is an example: three steps that check themselves and a last one that doesn't.

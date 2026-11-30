# Appception

Appception assembles answers to application questions (residencies, grants, jobs) from
writing you have already done. You keep a library of past statements, proposals and
answers. For a new prompt, it selects, cuts and reorders passages from that library,
colours each one by the document it came from, and may add a sentence or two to state a
thesis or bridge a seam, never new facts. Where the library has nothing to say, it tells
you so and interviews you instead of inventing something.

![An assembled answer, coloured by source](docs/screenshots/answer.png)

## Features

- **Library** of past writing, tagged by project, type, audience, date and outcome.
  Paste documents one at a time, in bulk, or import a whole past application and let it
  split the questions from the answers.
- **New application**: name it, pick the project you're applying with, paste the prompts
  and word limits. "Paste all the questions at once" splits a pasted form into prompts.
- **Joint generation**: all prompts of an application are written in one pass, so the
  library is shared out between answers instead of the same paragraph turning up twice.
- **Source colouring**: every passage is coloured by the document it came from. Verbatim
  text is checked against the source by the app, not taken on trust, and the verbatim
  percentage and word count are recomputed locally.
- **Capped new text**: at most two sentences, 35 words and 15% of an answer, only for a
  thesis or a transition, highlighted in purple. CVs never get new text.
- **Interview for missing content**: when an answer needs something the library lacks,
  Appception asks a few specific questions. You type or dictate the answers, they are
  saved to the library as `interview` documents, and the application is rewritten.
- **Project versions**: link a project to the one it grew out of, and applications for
  the newer project reuse the older writing under the current name.
- **CVs** as a separate kind, assembled from CV entries only.
- **Export backup** as JSON.

![The library](docs/screenshots/library.png)

![Starting a new application](docs/screenshots/new-application.png)

## How it works

- **The model arranges; the app checks.** The model returns structured segments (text,
  source document, and whether it is verbatim, edited or new). The server verifies every
  "verbatim" claim against the source body and downgrades any that don't match, so the
  colours and the verbatim percentage can be trusted.
- **Project scoping.** When an application is tied to a project, the model sees the whole
  library but is told to prefer that project's writing (and its earlier versions), and to
  use other projects only for general material such as background or teaching.
- **Interviews become library.** Answers to the interview are stored like any other
  document, so they are reused in later applications. Their wording is allowed to be
  tidied, their facts are not.
- **An optional voice skill.** The few new sentences can be steered by a `SKILL.md` that
  describes how you write. None ships with the app. `skills/example-voice/SKILL.md` is a
  template explaining how to write your own from your past applications; copy it to
  `skills/voice/SKILL.md` (gitignored) or point `APPCEPTION_VOICE_SKILL` at it.
- **The model runs only when you click Generate**, with a JSON schema and no tools.
  Nothing else leaves your machine (see [AI features](#ai-features)).

Stack: Express and `node:sqlite` on the server, React and Vite in the browser, TypeScript
throughout.

## Run it

Needs Node 22.13 or later (24 recommended).

```bash
npm install
cp .env.example .env
npm run seed      # an invented printmaker's library and one assembled answer
npm run dev       # web on port 5173, API on port 4478
```

`npm start` builds and serves the production app on http://127.0.0.1:4477.
`API_PORT` and `WEB_PORT` change the dev ports. Data lives in `./data` (gitignored);
set `APPCEPTION_DATA` to keep it elsewhere. `npm run seed` only runs on an empty library.

## AI features

Generating, importing, splitting questions and interviews call the
[Claude Code](https://docs.claude.com/en/docs/claude-code) CLI. You need either:

- Claude Code installed and signed in (it uses that subscription), or
- `ANTHROPIC_API_KEY` set in `.env`, which the CLI then uses instead.

Appception looks for `claude` on `PATH` and in the usual install locations. If it isn't
found, set `CLAUDE_BIN` to its full path. `CLAUDE_MODEL` picks a model. Browsing the
library and the seeded answer work without it.

## Tests

```bash
npm run typecheck
npm test
```

The tests cover verbatim verification, question splitting, application import, joint
prompts, project lineage, the new-text cap and the interview prompt. They don't call
an AI model.

## License

MIT

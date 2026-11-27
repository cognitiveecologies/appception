---
name: example-voice
description: Template for a voice skill. Copy it to skills/voice/SKILL.md and replace every section with observations from your own past applications. Appception adds the copy to Claude's instructions whenever it writes a thesis sentence or a transition, so the few new words it writes sound like you.
---

# Application voice (template)

This file is a template, not a voice. Appception does not read it. To use your own:

1. Copy this file to `skills/voice/SKILL.md` (that folder is gitignored, so your analysis
   stays on your machine), or put it anywhere and set `APPCEPTION_VOICE_SKILL` to its path.
2. Read ten or more of your own past applications side by side. Successful ones are the
   best evidence, but anything you'd sign again will do.
3. Replace each section below with what you actually find. Describe patterns, and give
   short examples you invented that show the pattern. Don't paste whole passages: the
   library already holds your real text, and the skill only needs to describe it.
4. Restart Appception. The guide is read once at start-up.

Keep it under about 1,500 words. Claude only uses it for a sentence or two per answer, so
precise, checkable rules beat long description.

## How answers open

What does the first sentence usually do? A scene, a claim, a question, a definition, a
plain statement of what the project is? How long is it?

> Example rule: "Opens on a concrete object or place, then names the project in the second
> sentence."

## Sentence shape

Typical length and rhythm. Do you stack short sentences, or build long ones with
subordinate clauses? Semicolons, dashes, colons, lists of three?

## Word choice

Words and constructions you use often, and ones you never use. Note register: where you
are plain, where you are technical, where you allow yourself a figure of speech.

> Example rule: "Prefers 'make' and 'build' to 'create'. Never uses 'passionate',
> 'journey' or 'leverage'."

## How claims are made

Do you hedge or state? Do you put evidence before the claim or after? How do you talk
about results, numbers, credentials?

## How you talk about yourself

First person or not, how often, and in which sections. How you name collaborators,
communities and places.

## Transitions

How one idea hands over to the next. This matters most, because transitions are most of
what Appception is allowed to write.

> Example rule: "Joins paragraphs by repeating a noun from the previous one, not with
> 'Furthermore' or 'Additionally'."

## Endings

How answers close: a return to the opening image, a forward look, a plain last fact?

## Checklist

A short list Claude can test a new sentence against, for example:

- No word here that never appears in the library.
- Same tense and person as the passage before it.
- No new fact, name, number or claim.

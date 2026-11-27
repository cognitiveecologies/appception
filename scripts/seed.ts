/**
 * Fills an empty library with invented writing by an invented printmaker, plus one
 * application with a hand-assembled answer, so every screen has something on it
 * without calling Claude. Refuses to touch a library that already has documents.
 */
import '../server/env.ts';
import { db } from '../server/db.ts';
import { DATA_DIR } from '../server/paths.ts';
import { countWords, joinSegments, verbatimPct } from '../server/verify.ts';
import type { Segment } from '../shared/types.ts';

const { n } = db.prepare('SELECT COUNT(*) AS n FROM documents').get() as { n: number };
if (n > 0) {
  console.log(`The library in ${DATA_DIR} already has ${n} documents. Seed only runs on an empty library.`);
  process.exit(0);
}

type SeedDoc = {
  title: string;
  project: string;
  type: string;
  audience: string;
  written_at: string;
  outcome: string;
  source_prompt?: string;
  source_word_limit?: number;
  body: string;
  kind?: 'writing' | 'cv';
};

const docs: SeedDoc[] = [
  {
    title: 'Saltgrass Print Studio, artist statement',
    project: 'Salt Marsh',
    type: 'artist statement',
    audience: 'residency',
    written_at: '2023-02',
    outcome: 'accepted',
    source_prompt: 'Describe your practice.',
    source_word_limit: 200,
    body: `I make relief prints from things the tide leaves behind. A length of rope, a crab's moult, a plank worn soft by sand: each is inked and pressed straight onto paper, so the print is a record of the object's surface and not my drawing of it.

The marsh behind my studio floods twice a day. Over three years I have printed what it returns, in order, and the prints now fill eleven boxes. I think of them as a slow diary kept by the water.

I work small, in editions of five, with oil-based inks on thin Japanese paper that lets the grain of the object show through.`,
  },
  {
    title: 'Coastal Futures grant, project description',
    project: 'Salt Marsh',
    type: 'project description',
    audience: 'grant',
    written_at: '2023-09',
    outcome: 'declined',
    source_prompt: 'Describe the project you will carry out with this funding.',
    source_word_limit: 250,
    body: `Salt Marsh is a year of prints made only from the marsh's own debris, collected at low water on the first day of each month.

The funding would buy a second-hand etching press, so that I can print larger objects than my hand press allows, and twelve weeks of studio rent.

At the end of the year the prints will be shown in the village hall that sits on the old sea wall, hung in the order they were made, with the date and the height of the tide beside each one.`,
  },
  {
    title: 'Teaching statement',
    project: '',
    type: 'teaching statement',
    audience: 'job',
    written_at: '2024-04',
    outcome: '',
    body: `For six years I have run Saturday printmaking classes for adults who have never made a print. Most arrive expecting to draw. I start them instead with a leaf and a roller, because the first print should surprise you.

I teach the press as a tool for paying attention. A student who has inked a feather learns more about feathers than one who has drawn ten.

My classes are cheap, short and repeatable. I keep the materials simple so that people can keep going at their kitchen table once the course ends.`,
  },
  {
    title: 'Tide Tables, short proposal',
    project: 'Tide Tables',
    type: 'proposal',
    audience: 'residency',
    written_at: '2025-03',
    outcome: 'shortlisted',
    source_prompt: 'What will you make during the residency?',
    source_word_limit: 150,
    body: `Tide Tables grew out of Salt Marsh. Where the earlier work printed what the water left, this one prints the water's timing.

Each sheet is a single tide. I lay the objects found at one low water along a line that follows the published tide heights for that day, so the print becomes a chart you can read in two ways: as a list of things and as a curve.

I want to make the first full lunar month of these, twenty-eight sheets, somewhere with a large tidal range.`,
  },
  {
    title: 'Interview: why a residency now',
    project: 'Tide Tables',
    type: 'interview',
    audience: '',
    written_at: '2025-06',
    outcome: '',
    body: `so the honest answer is the press at home is too small now, the tide sheets are almost a metre long and I'm printing them in halves and the join shows. a residency with a bigger press would let me print a whole tide on one sheet. and I want to be somewhere the water moves more, here the range is under two metres, a coast with seven or eight metres would make the curve actually dramatic`,
  },
  {
    kind: 'cv',
    title: 'CV: exhibitions and teaching',
    project: '',
    type: 'cv',
    audience: 'residency',
    written_at: '2025-05',
    outcome: '',
    body: `Exhibitions
2025  Tide Tables (work in progress), Old Sea Wall Hall
2024  Salt Marsh, Harbour Library, solo
2022  Small Prints, Small Rooms, group show, Quay Gallery

Teaching
2019–  Saturday printmaking for beginners, community art centre

Residencies
2023  Saltgrass Print Studio, four weeks`,
  },
];

const insDoc = db.prepare(
  'INSERT INTO documents (title,application,project,type,audience,written_at,outcome,source_prompt,source_word_limit,body,kind) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
);
const ids: number[] = [];
for (const d of docs) {
  const r = insDoc.run(d.title, '', d.project, d.type, d.audience, d.written_at, d.outcome, d.source_prompt ?? '', d.source_word_limit ?? null, d.body, d.kind ?? 'writing');
  ids.push(Number(r.lastInsertRowid));
}
const [statement, , , proposal, interview] = ids;

db.prepare('INSERT INTO project_links (project, predecessor) VALUES (?, ?)').run('Tide Tables', 'Salt Marsh');

const appRow = db
  .prepare('INSERT INTO applications (name,org,deadline,vibe_notes,project,kind) VALUES (?,?,?,?,?,?)')
  .run(
    'Northshore Print Residency 2027',
    'Northshore Print Workshop',
    '2027-01-15',
    'A working print shop on a coast with a big tidal range. Practical and plain; lean on the press and the tides.',
    'Tide Tables',
    'writing',
  );
const appId = Number(appRow.lastInsertRowid);
const insPrompt = db.prepare('INSERT INTO prompts (application_id,prompt_text,word_limit,limit_kind) VALUES (?,?,?,?)');
const p1 = Number(insPrompt.run(appId, 'Describe the project you would work on during the residency.', 150, 'max').lastInsertRowid);
insPrompt.run(appId, 'How will you share your work with the local community?', 100, 'max');

// A hand-assembled answer of the kind Claude returns: mostly verbatim passages, one transition.
const seg = (text: string, source_doc_id: number | null, kind: Segment['kind'], new_paragraph = false): Segment => ({
  text,
  source_doc_id,
  kind,
  new_paragraph,
});
const segments: Segment[] = [
  seg('Each sheet is a single tide.', proposal, 'verbatim'),
  seg(
    'I lay the objects found at one low water along a line that follows the published tide heights for that day, so the print becomes a chart you can read in two ways: as a list of things and as a curve.',
    proposal,
    'verbatim',
  ),
  seg('The tide sheets are almost a metre long, and at home I print them in halves, so the join shows.', interview, 'glue', true),
  seg('A residency with a bigger press would let me print a whole tide on one sheet.', interview, 'glue'),
  seg('Northshore offers both things the work now needs: room to print at full size, and water that moves.', null, 'new'),
  seg('I want to make the first full lunar month of these, twenty-eight sheets, somewhere with a large tidal range.', proposal, 'verbatim', true),
  seg('I work small, in editions of five, with oil-based inks on thin Japanese paper that lets the grain of the object show through.', statement, 'verbatim'),
];
const output = {
  segments,
  gaps: [],
  notes: 'Built mainly from the Tide Tables proposal, with the practical reasons taken from your interview answers. One transition is new.',
  missing_content: false,
};
const text = joinSegments(segments);
db.prepare('INSERT INTO generations (prompt_id,output_json,text,word_count,verbatim_pct,instruction) VALUES (?,?,?,?,?,?)').run(
  p1,
  JSON.stringify(output),
  text,
  countWords(text),
  verbatimPct(segments),
  '',
);

console.log(`Seeded ${docs.length} documents, 1 project link and 1 application into ${DATA_DIR}.`);

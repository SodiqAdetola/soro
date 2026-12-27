# Curriculum licence audit (R-19, language-independent part; T210)

Checked 2026-11-29 against the Council of Europe's own publications (rm.coe.int). Not legal advice.

## CEFR Companion Volume (2020) and the CEFR descriptors

**Status: NOT CLEARED for copying descriptor text into Soro.** Permission is required.

What the Council of Europe's own pages say:

- The English Companion Volume (2020) states that no part of it may be reproduced or transmitted
  without prior written permission from the Directorate of Communication (© Council of Europe,
  April 2020).
  <https://rm.coe.int/common-european-framework-of-reference-for-languages-learning-teaching/16809ea0d4>
- Related Council of Europe CEFR publications allow extracts of up to 500 words **except for
  commercial purposes**, keeping the text's integrity and crediting "© Council of Europe, <year>".
  Soro is a commercial app, so this allowance does not cover it, and it is not confirmed to apply to
  the Companion Volume itself.
  <https://rm.coe.int/enriching-21st-century-language-education-the-cefr-companion-volume-in/1680a68ed0>,
  <https://rm.coe.int/a-guide-to-action-oriented-plurilingual-and-intercultural-education-en/1680b52354>
- The earlier CEFR text states that copyright in the descriptive and illustrative scales belongs to
  the Council of Europe, and publishers should ask permission before using them, citing the
  copyright. <https://rm.coe.int/168045b15e>

## British Council–EAQUALS Core Inventory for General English (T265)

**Status: NOT CLEARED for copying.** Checked 2026-12-04 against the official pages.

- The Eaquals resource page (<https://www.eaquals.org/resources/the-core-inventory-for-general-english/>)
  says only that it is "Published with the British Council" and states no licence for the
  Inventory itself.
- Eaquals' copyright notice (<https://www.eaquals.org/copyright-disclaimer/>): "Copyright © Eaquals.
  All Rights Reserved." Materials on the site "may not be reproduced, distributed, modified or
  reposted to other websites without the express written permission of Eaquals." It says nothing
  specific about the downloadable publications or about commercial use.
- No printed copyright notice could be read from the 2011 PDF, and the British Council's terms page
  (<https://www.britishcouncil.org/terms>) did not load (timed out twice). So the publication's own
  terms are unconfirmed: treated as all rights reserved.

## NCSSFL-ACTFL Can-Do Statements (T265)

**Status: NOT CLEARED for copying; commercial use prohibited.** Checked 2026-12-04.

- ACTFL's page (<https://www.actfl.org/educator-resources/ncssfl-actfl-can-do-statements>), which now
  presents the 2026 revision: "The NCSSFL-ACTFL Can-Do Statements are provided for educational and
  non-profit use only." "Commercial use or sale is prohibited." "When using the NCSSFL-ACTFL Can-Do
  Statements, please provide attribution to both NCSSFL and ACTFL." Footer: "Copyright © 2026 ACTFL".
- The page says nothing separate about the 2017 statements, and ACTFL's terms-of-use page returned 404. Soro is commercial, so no wording from either version is used.

## How Soro uses all three: for reference only

Whatever their terms, the CEFR Companion Volume, the Core Inventory and the Can-Do Statements are
used only to check that the spine covers the usual topics and functions in a sensible order. A
spine unit's `benchmarks` **name** a source and a scale or heading (at most 120 characters), never
its text. Can-do goals and scenario briefs are written in Soro's own words, and no descriptor,
statement, example or list is copied or closely paraphrased. The rule for authors is in
[authoring.md](./authoring.md#benchmarks-reference-only).

## What Soro does until permission is granted

- `Unit.cefrRef` may **name** a Companion Volume scale (for example
  `"CV2020 Overall spoken interaction A1"`) for authors and reviewers. It never contains descriptor
  text, and it is never shipped to learners (the outline leaves it out).
- Can-do statements are written by Soro in the CEFR style, as original approved content items,
  never copied or closely paraphrased from descriptors.
- The level codes A1–C2 and the generic level names in the locale files ("Beginner",
  "Elementary", …) are not descriptor text.

## Next step (maintainer)

To quote or adapt descriptors in the app, request written permission from the Council of Europe
Directorate of Communications (publishing@coe.int), stating the commercial use, and record the
answer and any required attribution here. FSRS and half-life regression are audited by the future
spaced-repetition spec, not here.

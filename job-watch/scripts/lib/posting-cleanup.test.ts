import test from 'node:test';
import assert from 'node:assert/strict';

import { buildCleanedPostingView } from './posting-cleanup.js';

test('buildCleanedPostingView extracts structured sections and strips legal noise', () => {
  const view = buildCleanedPostingView(`
About the role
Vannevar's Frontend Platform team builds the frontend foundation for the platform.
We're looking for a senior frontend engineer to join the team.

What you'll do
Own and evolve core frontend libraries and the application platform.
Design and implement shared infrastructure.
Improve developer experience.

What we look for
7+ years of professional experience in frontend software development.
Deep expertise in TypeScript and React.
Experience with platform or design-system work.

Nice to have
Experience with module federation.
Familiarity with Node.js, Postgres, and OpenFGA.

Competitive Salary
$170,000 - $225,000 + equity.

Top skills
Node.js, OpenFGA, Postgres, React, TypeScript

Active Security clearance (or ability to obtain) and willingness to travel onsite at least quarterly.

Vannevar is an equal opportunity employer, and qualified applicants will receive consideration without regard to race.
IMPORTANT NOTICE Official emails from the company will come from an @vannevarlabs.com domain.
`);

  assert.match(view.cleanedText, /Frontend Platform team/i);
  assert.equal(view.roleSummary.length > 0, true);
  assert.deepEqual(view.topSkills, ['Node.js', 'OpenFGA', 'Postgres', 'React', 'TypeScript']);
  assert.ok(view.constraints.includes('Security clearance required or obtainable'));
  assert.ok(view.constraints.includes('Travel required'));
  assert.ok(!/equal opportunity employer/i.test(view.cleanedText));
  assert.ok(!/important notice/i.test(view.cleanedText));
});

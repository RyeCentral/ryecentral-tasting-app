/** Wrong notes must be clearly wrong for the bottle. Run: npm test (in server/) */
const test = require('node:test');
const assert = require('node:assert');
const { WRONG_NOTES, familiesIn, namedIn, outside } = require('../services/fairNotes');
const { pickWrongNotes, ensureBottlePills } = require('../services/pillService');

const familyOf = (note) => Object.keys(WRONG_NOTES).find((f) => WRONG_NOTES[f].includes(note));
const sazerac = {
  handle: 'sazerac-straight-rye-whiskey-review',
  community: {
    noseNotes: ['Vanilla', 'Citrus', 'Clove', 'Oak', 'Caramel', 'Apple'],
    palateNotes: ['Oak', 'Cinnamon', 'Black Pepper', 'Vanilla', 'Caramel', 'Rye Spice'],
    noseFromMetafield: true,
    palateFromMetafield: true,
  },
};

test('no wrong note is a near match of one of the bottle\'s own notes, on either screen', () => {
  const own = new Set([...sazerac.community.noseNotes, ...sazerac.community.palateNotes].flatMap(familiesIn));
  for (let i = 0; i < 500; i++) {
    for (const n of pickWrongNotes(sazerac)) assert.ok(!own.has(familyOf(n)), n);
  }
});

test('no wrong note is named by the review or a published source', () => {
  const community = { ...sazerac.community, reviewFamilies: ['tea', 'tropical'], reviewNamed: namedIn('black tea and banana') };
  for (const handle of Object.keys(outside)) {
    for (let i = 0; i < 20; i++) {
      const picked = pickWrongNotes({ handle, community });
      assert.strictEqual(new Set(picked.map(familyOf)).size, picked.length);
      for (const n of picked) {
        assert.ok(!outside[handle].named.includes(n), `${handle}: ${n}`);
        assert.ok(!['Black Tea', 'Banana', 'Tropical Fruit'].includes(n), n);
      }
    }
  }
});

test('a bottle keeps the same boxes once they are made', () => {
  const bottle = { product: { ...sazerac, handle: 'a-new-bottle' } };
  ensureBottlePills(bottle);
  const first = JSON.stringify(bottle._cachedPills);
  ensureBottlePills(bottle);
  assert.strictEqual(JSON.stringify(bottle._cachedPills), first);
  assert.strictEqual(bottle._cachedPills.noseNotePills.length, 11);
});

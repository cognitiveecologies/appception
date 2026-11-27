import test from 'node:test';
import assert from 'node:assert/strict';
import { earlierVersions, linkProblem } from './lineage.ts';

test('earlierVersions walks the chain nearest first and survives loops', () => {
  const links = { 'Tide Tables': 'Salt Marsh', 'Salt Marsh': 'Shoreline' };
  assert.deepEqual(earlierVersions('Tide Tables', links), ['Salt Marsh', 'Shoreline']);
  assert.deepEqual(earlierVersions('Shoreline', links), []);
  assert.deepEqual(earlierVersions('A', { A: 'B', B: 'A' }), ['B']);
});

test('linkProblem rejects self links and cycles', () => {
  const links = { 'Tide Tables': 'Salt Marsh' };
  assert.equal(linkProblem('Tide Tables', 'Salt Marsh', links), '');
  assert.match(linkProblem('Salt Marsh', 'Salt Marsh', links), /itself/);
  assert.match(linkProblem('Salt Marsh', 'Tide Tables', links), /already a newer version/);
  assert.match(linkProblem('', 'x', links), /name/);
});

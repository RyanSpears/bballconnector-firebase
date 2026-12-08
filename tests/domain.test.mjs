import test from 'node:test';
import assert from 'node:assert/strict';
import { adelaideGameDate, date, imageBytes, IMAGE_LIMIT, statistics } from '../functions/src/domain.js';
import { adelaideInstant, localInput } from '../src/teamDates.js';

test('dates use Adelaide game day and account for daylight saving', () => {
  assert.equal(adelaideInstant('2026-12-08T19:00'), '2026-12-08T08:30:00.000Z');
  assert.equal(localInput('2026-07-08T09:30:00.000Z'), '2026-07-08T19:00');
  assert.equal(adelaideGameDate('2026-12-07T14:30:00.000Z'), '2026-12-08');
  assert.throws(() => adelaideInstant('2026-10-04T02:30'), /valid Adelaide/);
  assert.throws(() => date('2026-02-30'), /valid date/);
});

test('stat lines reject negative, fractional and impossible totals', () => {
  const line = { fgm: 4, fga: 8, ftm: 2, fta: 3, assists: 1, rebounds: 6, fouls: 2, turnovers: 1 };
  assert.deepEqual(statistics(line), line);
  assert.throws(() => statistics({ ...line, fgm: 9 }), /exceed/);
  assert.throws(() => statistics({ ...line, ftm: 4 }), /exceed/);
  assert.throws(() => statistics({ ...line, turnovers: -1 }), /whole numbers/);
  assert.throws(() => statistics({ ...line, assists: 2.5 }), /whole numbers/);
});

test('image limit is enforced on decoded bytes', () => {
  function sample(size) {
    const bytes = Buffer.alloc(size);
    bytes.set([255, 216, 255], 0);
    bytes.set([255, 217], size - 2);
    return bytes.toString('base64');
  }
  assert.equal(imageBytes(sample(IMAGE_LIMIT)).length, IMAGE_LIMIT);
  assert.throws(() => imageBytes(sample(IMAGE_LIMIT + 1)), /2 MB/);
  assert.throws(() => imageBytes('SGVsbG8='), /JPEG/);
});

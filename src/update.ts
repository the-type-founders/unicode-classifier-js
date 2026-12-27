import { writeFile } from 'fs/promises';
import fetch from 'node-fetch';
import CharacterSet from 'characterset';

const UNICODE_VERSION = '16.0.0';

async function unicode() {
  const response = await fetch(
    `https://www.unicode.org/Public/${UNICODE_VERSION}/ucd/UnicodeData.txt`
  );

  return parse(await response.text());
}

// A large block is given by two rows, which are its first and last codepoints
// with names ending in "First>" and "Last>", and all codepoints in between have
// the same category. Such a block is kept as the two codepoints.
function parse(text: string) {
  const records: { codepoint: number | [number, number]; category: string }[] =
    [];
  let first: number | undefined;

  for (const row of text.split('\n')) {
    const [value, name, category] = row.split(';');
    const last = parseInt(value, 16);

    if (name?.endsWith(', First>')) {
      first = last;
      continue;
    }

    records.push({
      codepoint: first === undefined ? last : [first, last],
      category: (category || '').trim(),
    });
    first = undefined;
  }

  return records;
}

async function scripts() {
  const response = await fetch(
    `https://www.unicode.org/Public/${UNICODE_VERSION}/ucd/Scripts.txt`
  );

  const text = await response.text();
  const lines = text.split('\n');

  const data = lines
    .filter(function (line) {
      return line.charAt(0) !== '#' && line.trim().length !== 0;
    })
    .map(function (line) {
      const data =
        /([0-9A-F]{4,6})(?:(?:..)([0-9A-F]{4,6}))?\s*;\s*([^#]+)/i.exec(line);
      const result = {
        codepoints: null,
        name: 'Unknown',
      };

      if (data[1] !== undefined && data[2] !== undefined) {
        result.codepoints = new CharacterSet([
          [parseInt(data[1], 16), parseInt(data[2], 16)],
        ]);
      } else if (data[1] !== undefined) {
        result.codepoints = new CharacterSet([parseInt(data[1], 16)]);
      }

      if (data[3]) {
        result.name = data[3].trim();
      }

      return result;
    });

  const map = new Map<number, string>();

  for (const { name, codepoints } of data) {
    for (const codepoint of codepoints.toArray()) {
      map.set(codepoint, name);
    }
  }

  return map;
}

// The data are the points, which are the codepoints given one by one, and the
// ranges, which are the blocks given by their first and last codepoints.
async function main() {
  const unicodeData = await unicode();
  const scriptsData = await scripts();
  const points = [];
  const ranges = [];

  for (const { codepoint, category } of unicodeData) {
    const [first, last] = [codepoint].flat();
    const script = scriptsData.get(first);

    if (script === undefined) continue;

    // A block is of one script.
    for (let other = first; other <= (last ?? first); other++) {
      if (scriptsData.get(other) !== script) {
        throw new Error(`the block at ${first} has more than one script`);
      }
    }

    (last === undefined ? points : ranges).push([
      codepoint,
      { category, script },
    ]);
  }

  await writeFile(
    './data.js',
    `export const points = new Map(${JSON.stringify(points, null, 2)});
export const ranges = ${JSON.stringify(ranges, null, 2)};`
  );
}

main();

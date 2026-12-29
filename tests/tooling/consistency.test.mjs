import {expect, test} from 'vitest';
import {checkMetadata,documentProblems} from '../../scripts/check-consistency.mjs';

const metadata=()=>{
  const pkg={name:'media-controls',version:'1.0.0',license:'(MIT OR Apache-2.0)',engines:{node:'>=26.0.0'},volta:{node:'26.1.0'},dependencies:{runtime:'^1.0.0'}};
  return [pkg,{name:pkg.name,version:pkg.version,packages:{'':structuredClone(pkg)}},
    {Version:'1.0.0.0',Author:'Maker',Nodejs:{Version:'26'}},{version:'1.0.0'},{version:'1.0.0',makerOrganization:'Maker'}];
};

test('shared release metadata rejects drift across lockfile, manifests and review record',()=>{
  expect(()=>checkMetadata(...metadata())).not.toThrow();
  for(const change of [
    values=>{values[1].version='0.9.0';},
    values=>{values[1].packages[''].dependencies.runtime='^2.0.0';},
    values=>{values[1].packages[''].license='MIT';},
    values=>{values[2].Version='0.9.0.0';},
    values=>{values[3].version='0.9.0';},
    values=>{values[4].version='0.9.0';},
    values=>{values[4].makerOrganization='Other';},
    values=>{values[2].Nodejs.Version='24';},
    values=>{delete values[0].volta;},
    values=>{values[0].volta.node='26';},
    values=>{values[0].volta.node='24.1.0';}
  ]) {
    const values=metadata();change(values);
    expect(()=>checkMetadata(...values)).toThrow();
  }
});

test('document references report broken local links and unknown npm commands',()=>{
  const source='[Guide](guide.md#setup) [Missing](missing.md) [Space](a%20b.md) [Web](https://example.test/) [Anchor](#setup)\n`npm run check` `npm run typo`';
  const problems=documentProblems('/repo/README.md',source,{check:'node check.mjs'},path=>!path.endsWith('missing.md'));
  expect(problems.length).toBe(2);
  expect(problems[0]).toMatch(/Missing document link: .*missing\.md/);
  expect(problems[1]).toMatch(/Unknown npm script: .*typo/);
  expect(documentProblems('/repo/README.md','```markdown\n[Example](not-a-real-file.md)\n```',{},()=>false)).toStrictEqual([]);
  expect(documentProblems('/repo/README.md','```sh\nnpm run missing\n```',{})[0]).toMatch(/Unknown npm script/);
});

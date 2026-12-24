import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import sharp from 'sharp';
import {checkChromeSecurity,readChromePackage} from './check-chrome-security.mjs';

const root=resolve('app/chrome-extension');
const read=path=>readFile(path,'utf8');
const manifest=JSON.parse(await read(join(root,'manifest.json')));
const {files}=await readChromePackage(root);
checkChromeSecurity(manifest,files);
assert.equal(manifest.manifest_version,3);
assert.equal(manifest.version,JSON.parse(await read('package.json')).version);
assert.deepEqual([...manifest.permissions].sort(),['nativeMessaging','storage']);
assert.deepEqual(manifest.host_permissions,['https://*/*']);
assert.equal(manifest.default_locale,'en');
assert.equal(manifest.incognito??'spanning','spanning');
for(const field of ['web_accessible_resources','externally_connectable','update_url']) assert.equal(manifest[field],undefined,`${field} needs a fresh publication review`);
const csp=manifest.content_security_policy.extension_pages;
for(const directive of ["script-src 'self'","object-src 'none'","base-uri 'none'","form-action 'none'","connect-src https:"]) assert.ok(csp.split(';').map(x=>x.trim()).includes(directive));
assert.equal(/unsafe-inline|unsafe-eval|http:|\*/.test(csp),false);
for(const size of [16,32,48,128]) {
  const icon=join(root,manifest.icons[size]),meta=await sharp(icon).metadata();
  assert.equal(meta.format,'png');assert.equal(meta.width,size);assert.equal(meta.height,size);assert.equal(meta.hasAlpha,true);
}
// Catch accidental inclusion of archives, credentials, dependencies or native
// executables in the extension ZIP. A changed package layout requires review.
const allowed=/^(?:manifest\.json|(?:background|bridge-isolated|page-main|options|localization|privacy)\.js|(?:options|privacy)\.html|options\.css|icons\/icon-(?:16|32|48|128)\.png|_locales\/[a-zA-Z_]+\/messages\.json)$/;
for(const path of await readdir(root,{recursive:true,withFileTypes:true})) {
  if(!path.isFile()) continue;
  const relative=join(path.parentPath,path.name).slice(root.length+1).replaceAll('\\','/');
  assert.ok(allowed.test(relative),`Unexpected extension package file: ${relative}`);
  if(!relative.endsWith('.png')) {
    assert.doesNotMatch(await read(join(root,relative)),/icue|xeneon/i,`Unexpected integration content in ${relative}`);
  }
}
for(const file of ['options.html','privacy.html']) {
  const html=await read(join(root,file));
  assert.equal(/<script\b(?![^>]*\bsrc=)|<script[^>]+src=["']https?:|\son\w+=/i.test(html),false,`${file}: packaged external JS only`);
}
for(const file of ['page-main.js','bridge-isolated.js']) {
  const source=await read(join(root,file));
  assert.equal(/\bunload\b|\b(?:WebSocket|RTCPeerConnection)\s*\(/.test(source),false,`${file}: avoid known bfcache blockers`);
}
const pending=new Set();
const publicPolicy=await read('docs/marketplace/privacy.md');
assert.match(publicPolicy,/adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements/,'Public policy must affirm Limited Use compliance');
assert.match(await read('README.md'),/\]\(docs\/marketplace\/privacy\.md\)/,'Privacy policy must be one click from the project homepage');
const privacyPage=await read(join(root,'privacy.html'));
assert.ok(privacyPage.includes('data-i18n="extension.policy.limitedUse"'),'Packaged privacy page must expose the Limited Use statement');
let publicationMetadata;
for(const [path,width,height] of [['assets/chrome-web-store/promo-small.png',440,280],['assets/chrome-web-store/promo-marquee.png',1400,560]]) {
  const meta=await sharp(path).metadata();
  assert.equal(meta.format,'png');assert.equal(meta.width,width);assert.equal(meta.height,height);
  assert.equal(meta.hasAlpha,false,'Promotional images must fill the entire canvas');
}
for(const language of ['en','ja']) {
  const listing=JSON.parse(await read(`docs/chrome-web-store/listing.${language}.json`));
  const messages=JSON.parse(await read(join(root,`_locales/${language}/messages.json`)));
  const catalog=JSON.parse(await read(`app/locales/${language}.json`));
  assert.match(catalog['extension.policy.limitedUse'],/Chrome Web Store User Data Policy/);
  assert.match(catalog['extension.policy.limitedUse'],/Limited Use/);
  const metadata={privacyPolicyUrl:listing.privacyPolicyUrl,supportUrl:listing.supportUrl};
  if(publicationMetadata) assert.deepEqual(metadata,publicationMetadata,'Localized listings must use the same policy URL and support URL');
  publicationMetadata=metadata;
  assert.equal(listing.name,messages.extensionName.message);
  assert.equal(listing.summary,messages.extensionDescription.message);
  assert.ok(listing.name.length<=75&&listing.summary.length<=132&&listing.description.length<=16000);
  assert.ok(listing.name.trim()&&listing.summary.trim()&&listing.description.trim(),'Listing text must not be empty');
  assert.equal((await read(`docs/chrome-web-store/description.${language}.txt`)).replaceAll('\r\n','\n'),listing.description+'\n','Plain-text description must match the listing');
  assert.equal(listing.storeIcon,'app/chrome-extension/icons/icon-128.png');
  assert.equal(listing.promoTile,'assets/chrome-web-store/promo-small.png');
  assert.equal(listing.marquee,'assets/chrome-web-store/promo-marquee.png');
  assert.equal(listing.category,'Tools');
  for(const field of ['supportUrl','homepageUrl']) assert.equal(new URL(listing[field]).protocol,'https:');
  if(!listing.privacyPolicyUrl) pending.add('Public HTTPS privacy policy URL');
  else assert.equal(new URL(listing.privacyPolicyUrl).protocol,'https:');
  assert.ok(listing.screenshots.length>=1&&listing.screenshots.length<=5);
  for(const path of listing.screenshots) {
    const meta=await sharp(path).metadata();
    assert.equal(meta.format,'png');assert.equal(meta.width,1280);assert.equal(meta.height,800);
  }
}
console.log('Chrome Web Store: local manifest, permissions, CSP, locales, package files, icons, privacy disclosures, descriptions, screenshots and promotional assets OK.');
if(pending.size) console.log('Publication pending: '+[...pending].join('; ')+'. See docs/chrome-web-store.md for manual acceptance checks.');
if(process.argv.includes('--release')) assert.equal(pending.size,0,'Finish publication metadata before release; device tests and dashboard review are also required.');

// 실행: node test/icon.js  (Playwright 필요. icon.svg를 512px icon.png로 바꿉니다. 테스트가 아니라 도구입니다)
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const file = n => path.join(__dirname, '..', n);
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 512, height: 512 } });
  await p.setContent('<style>body{margin:0}svg{display:block}</style>' + fs.readFileSync(file('icon.svg'), 'utf8'));
  await p.screenshot({ path: file('icon.png'), omitBackground: true });
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });

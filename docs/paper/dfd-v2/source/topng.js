const { chromium } = require('playwright');
(async () => {
  const [,, svgPath, pngPath, scale] = process.argv;
  const fs = require('fs');
  const svg = fs.readFileSync(svgPath, 'utf8');
  const m = svg.match(/viewBox="(-?[\d.]+) (-?[\d.]+) ([\d.]+) ([\d.]+)"/);
  const w = parseFloat(m[3]), h = parseFloat(m[4]);
  const s = parseFloat(scale || '4.1667');
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: Math.ceil(w), height: Math.ceil(h) }, deviceScaleFactor: s });
  await p.setContent(`<html><body style="margin:0;background:#fff">${svg.replace(/width="[\d.]+pt" height="[\d.]+pt"/, `width="${w}" height="${h}"`)}</body></html>`);
  await p.screenshot({ path: pngPath, clip: { x: 0, y: 0, width: w, height: h } });
  await b.close();
})();

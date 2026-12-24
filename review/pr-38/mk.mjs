import {copyFileSync} from 'node:fs'; const D=await import(`${process.env.TREE}/app/e2e/driver.mjs`);
await D.check('mk',async t=>{ await t.tech('cv'); await t.demo(); await t.p.click('#tab-cv-cycles'); await t.run(); await t.p.locator('#datasets li').first().locator('.eye').click(); await t.p.click('#compare'); await t.tick(); await t.save('#save','cmp-view.json'); });

const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');

const directory = path.resolve(__dirname, '../prototipos/entrenador');
const url = pathToFileURL(path.join(directory, 'index.html')).href;

test('Las tres direcciones del perfil funcionan sin conexión', async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH});
  try {
    const page = await browser.newPage({offline: true, reducedMotion: 'reduce'});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({width, height: width === 390 ? 844 : 900});
      for (const theme of ['light', 'dark']) {
        await page.emulateMedia({colorScheme: theme});
        for (const view of ['hub', 'passport', 'league']) {
          await page.goto(url + '#' + view);
          await page.reload();
          await page.locator('#view-' + view).waitFor();
          assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
          assert.ok(await page.evaluate(() => document.querySelector('.brand img').src === document.querySelector('link[rel="icon"]').href));
          assert.ok(await page.locator('#view-' + view + ' .trainer-title').isVisible());
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          assert.ok(await page.evaluate(() => [...document.images].filter(img => img.offsetWidth).every(img => img.naturalWidth)));
          if (process.env.TRAINER_CAPTURES && theme === 'light' && width !== 768) {
            await page.evaluate(() => document.fonts.ready);
            await page.screenshot({path: path.join(process.env.TRAINER_CAPTURES, view + '-' + width + '.png'), fullPage: true});
          }
        }
      }
    }
    await page.locator('a[href="#hub"]').click();
    await page.locator('#choose-avatar').click();
    assert.equal(await page.locator('.avatar-option').count(), 40);
    for (const img of await page.locator('.avatar-option img').all()) {
      assert.deepEqual(await img.evaluate(async el => {
        await el.decode();
        return [el.naturalWidth, el.naturalHeight];
      }), [80,80]);
    }
    await page.locator('#region').selectOption('Galar');
    await page.locator('#generation').selectOption('7');
    assert.equal(await page.locator('.avatar-option').count(), 0);
    await page.locator('#generation').selectOption('8');
    await page.getByRole('button', {name: /Lionel/}).click();
    assert.ok(await page.locator('[data-avatar]').evaluateAll(images =>
      images.length === 5 && images.every(img => img.src.endsWith('/leon-tower.png'))));
    await page.locator('.framing summary').click();
    await page.locator('#position').selectOption('start');
    await page.locator('#trainer-scale').selectOption('1');
    assert.equal(await page.locator('.trainer').evaluate(img => img.getBoundingClientRect().width), 80);
    await page.getByRole('button', {name: /Squirtle/}).focus();
    await page.keyboard.press('Enter');
    assert.match(await page.locator('.partner').getAttribute('alt'), /Squirtle/);
    await page.locator('a[href="#passport"]').click();
    await page.getByRole('button', {name: 'Sello anterior'}).click();
    assert.equal(await page.locator('#island-name').innerText(), 'Isla Poni');
    await page.getByRole('button', {name: /Akala/}).click();
    await page.getByRole('button', {name: 'Sello siguiente'}).click();
    assert.equal(await page.locator('#island-name').innerText(), 'Isla Poni');
    await page.locator('a[href="#league"]').click();
    const flip = page.getByRole('button', {name: /Girar tarjeta/});
    await flip.click();
    assert.ok(await page.locator('#league-back').isVisible());
    await flip.click();
    assert.ok(await page.locator('#league-front').isVisible());
    await page.getByRole('button', {name: /Pikachu/}).click();
    assert.equal(await page.getByRole('dialog').getByRole('heading').innerText(), 'Pikachu');
    await page.keyboard.press('Escape');
    assert.ok(await page.getByRole('dialog').isHidden());
    await page.goBack();
    assert.ok(await page.locator('#view-passport').isVisible());
    await page.locator('#theme').click();
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

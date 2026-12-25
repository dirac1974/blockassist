const WORDS = {
  en: { phone: 'Cell phone number', next: 'Continue', code: 'Your code' },
  es: { phone: 'Número de celular', next: 'Continuar', code: 'Su código' },
};

/** After the language: a made-up number, and the code that practice shows on the page. */
export async function signIn(page, lang = 'en') {
  const w = WORDS[lang];
  const next = page.getByRole('button', { name: w.next }).filter({ visible: true });
  await page.getByRole('textbox', { name: w.phone }).fill('702 555 0134');
  await next.click();
  const said = await page.getByRole('img', { name: `${w.code}: ` }).filter({ visible: true }).getAttribute('aria-label');
  await page.getByRole('textbox', { name: w.code }).fill(said.match(/\d/g).join(''));
  await next.click();
}

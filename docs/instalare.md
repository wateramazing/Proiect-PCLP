# Instalare, actualizare și publicare

## Actualizarea reducerilor

Dublu click pe `actualizeaza.bat` (sau `npm run sync`). Descarcă reducerile, actualizează baza de date, păstrează istoricul prețurilor și scoate ofertele expirate. Dacă un magazin nu răspunde, rămân datele lui vechi. Pentru anumite magazine: `node src/sync.js reserved tefal`.

## Emailuri

Fără configurare, textul și linkul apar în consola serverului. Pentru emailuri reale completează variabilele `SMTP_*` din `.env` (vezi `.env.example`). Cu Gmail: `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587` și o [parolă de aplicație](https://myaccount.google.com/apppasswords). Linkul de confirmare este valabil 24 de ore, cel de resetare 30 de minute.

## Publicare gratuită pe Render

Configurația este în [render.yaml](../render.yaml). Emailurile merg prin [Brevo](https://www.brevo.com), pe portul 2525, pentru că Render blochează porturile 465 și 587 pe planul gratuit.

1. În Brevo: confirmă adresa expeditorului și generează o cheie SMTP.
2. În Render: *New > Blueprint* și alege repository-ul.
3. Completează `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` și `MAIL_FROM`.
4. Opțional, pentru republicare zilnică: pune *Deploy Hook*-ul din Render în secretul GitHub `RENDER_DEPLOY_HOOK`.

Limitele planului gratuit: conturile, favoritele, coșul și istoricul de preț se pierd la repornire, iar serverul adoarme după 15 minute fără vizitatori.

## Magazinele care refuză serverul

Zara, Bershka, Pull&Bear, Stradivarius, Massimo Dutti, Office Shoes, Douglas și Yves Rocher nu răspund serverului Render. Calculatorul de acasă le descarcă și le publică pe ramura `catalog`, de unde le ia site-ul.

În `.env`, pe acel calculator:

```sh
CATALOG_PUBLISH=1
RENDER_DEPLOY_HOOK=   # linkul din Render > Settings > Deploy Hook
```

Apoi dublu click pe `actualizeaza.bat`. Fără `RENDER_DEPLOY_HOOK`, apasă în Render *Manual Deploy*. Dacă trec mai mult de 14 zile fără actualizare, magazinele acestea apar fără produse, ca să nu arate prețuri vechi.

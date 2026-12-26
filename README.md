# MiniMall Reduceri

[![Teste](https://github.com/wateramazing/Proiect-PCLP/actions/workflows/teste.yml/badge.svg)](https://github.com/wateramazing/Proiect-PCLP/actions/workflows/teste.yml)

Reducerile din magazinele de mall, într-un singur loc: haine și încălțăminte, tehnologie, cosmetice și mâncare. Poți căuta în toate magazinele, filtra și sorta produsele, vedea istoricul de preț și, cu un cont, salva favorite și un coș orientativ. Nu se fac comenzi sau plăți: fiecare produs duce la site-ul magazinului.

Tehnologii: Node.js, Express 5, SQLite (`node:sqlite`) și JavaScript simplu în browser, fără pas de build. Specificația completă este în [SPEC.md](SPEC.md).

## Capturi de ecran

| Prima pagină | Pagina unui magazin |
| --- | --- |
| ![Prima pagină](docs/capturi/acasa.png) | ![Magazin](docs/capturi/magazin.png) |

| Oferte de mâncare | Autentificare | Pe telefon |
| --- | --- | --- |
| ![Mâncare](docs/capturi/mancare.png) | ![Cont](docs/capturi/cont.png) | ![Mobil](docs/capturi/mobil.png) |

## Rulare locală

Este nevoie de Node.js 22.13 sau mai nou.

```sh
npm install
cp .env.example .env   # apoi schimbă JWT_SECRET
npm run sync           # descarcă reducerile (are nevoie de internet)
npm start              # http://localhost:3000
npm test
```

Fără internet, `npm run seed` umple baza cu date demonstrative.

## Actualizarea zilnică a reducerilor

```sh
npm run sync
```

Adaugă produsele noi, schimbă prețurile, păstrează istoricul lor și scoate din catalog ofertele expirate (la favorite și în coș rămân marcate „Ofertă expirată”). Dacă un magazin nu răspunde, rămân datele lui vechi, iar numele lui apare la final. Pentru anumite magazine: `node src/sync.js reserved tefal`.

Rulare automată pe Windows, în fiecare zi la 08:00 (o singură dată, în Command Prompt, din folderul proiectului):

```bat
schtasks /Create /SC DAILY /ST 08:00 /TN "MiniMall sync" /TR "cmd /c cd /d \"%CD%\" && npm run sync"
```

## Emailuri (confirmarea contului și resetarea parolei)

Fără configurare, emailurile nu pleacă: textul și linkul apar în consola serverului, suficient pentru dezvoltare. Pentru emailuri reale, completează în `.env` variabilele `SMTP_*` din `.env.example`.

Cu Gmail: activează verificarea în doi pași, creează o parolă de aplicație la https://myaccount.google.com/apppasswords, apoi:

```sh
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=adresa.ta@gmail.com
SMTP_PASS=parola-de-aplicatie
```

Linkul de confirmare este valabil 24 de ore, cel de resetare 30 de minute. Conturile create înainte de această funcție rămân active.

## Publicare gratuită pe Render

Configurația este în [render.yaml](render.yaml). Pentru emailuri se folosește [Brevo](https://www.brevo.com) (gratuit, 300 pe zi), pe portul 2525, pentru că Render blochează porturile 465 și 587 pe planul gratuit.

1. În Brevo: creează cont, confirmă adresa expeditorului (*Senders*), apoi generează o cheie SMTP (*SMTP & API > SMTP*).
2. În [Render](https://dashboard.render.com): *New > Blueprint* și alege acest repository.
3. Completează `SMTP_HOST` (`smtp-relay.brevo.com`), `SMTP_USER` (utilizatorul SMTP afișat de Brevo), `SMTP_PASS` (cheia SMTP) și `MAIL_FROM` (expeditorul confirmat). `JWT_SECRET` se generează singur, iar adresa site-ului vine de la Render.
4. Pentru actualizarea zilnică: copiază *Settings > Deploy Hook* din Render și pune-l în GitHub la *Settings > Secrets and variables > Actions*, cu numele `RENDER_DEPLOY_HOOK`.

Limitele planului gratuit:

- Nu are disc persistent. **Conturile, favoritele, coșul și istoricul de preț se pierd** la fiecare repornire sau publicare, iar catalogul revine la cel descărcat la ultima publicare.
- Serverul adoarme după 15 minute fără vizitatori. Prima pagină se încarcă apoi în aproximativ un minut, iar linkul de confirmare trebuie deschis înainte de repornire.
- Unele magazine (Zara, Bershka, Pull&Bear, Stradivarius, Massimo Dutti, Office Shoes, Douglas, Yves Rocher) refuză cererile venite de la Render. Pentru ele vezi mai jos.

### Magazinele care refuză serverul

Un calculator de acasă descarcă reducerile și le publică pe ramura `catalog`, iar Render le preia la publicare pentru magazinele pe care nu le-a putut citi.

1. Pe acel calculator, pune `CATALOG_PUBLISH=1` în `.env`. Trebuie să poată face `git push` fără să ceară parola.
2. Programează `npm run sync` zilnic (vezi mai sus). Republicarea de pe Render este la 07:00 UTC, deci după.
3. Dacă acel calculator stă închis mai mult de 7 zile, magazinele respective apar fără produse.

Pentru o publicare care păstrează datele este nevoie de un disc persistent: `DB_PATH` pe acel disc, `APP_URL` cu adresa https și `npm run sync` programat zilnic pe același server.

## Sursa, data și licența datelor

| Date | Sursă | Când |
| --- | --- | --- |
| Produse reduse și oferte de mâncare | site-urile și API-urile publice ale magazinelor, prin `src/sync.js` | la fiecare `npm run sync`; data apare pe site lângă „Actualizat”. Ultima verificare a tuturor celor 26 de magazine: 26.12.2026 |
| Date demonstrative (`npm run seed`) | [DummyJSON](https://dummyjson.com), salvate în `date/dummyjson_snapshot.json`; ofertele de mâncare sunt inventate în `src/seed.js` | doar pentru dezvoltare |

Numele, siglele, fotografiile și prețurile aparțin magazinelor respective. Nu avem de la ele o licență de redistribuire și proiectul nu este afiliat cu niciunul: este un proiect de facultate, necomercial. Prețul vechi afișat este un preț practicat de magazin, nu prețul recomandat de producător (PRP). Prețurile pot fi depășite; cel corect este cel de pe site-ul magazinului.

## Plan de testare manuală

| # | Pași | Rezultat așteptat |
| --- | --- | --- |
| 1 | Deschide prima pagină | Apar 4 categorii și „Cele mai mari reduceri” |
| 2 | Categorie → magazin → *Filtre*: gen, preț, sortare | Lista se schimbă, iar filtrele rămân după reîncărcare |
| 3 | Caută „geaca” fără diacritice | Apar și rezultatele cu „geacă” |
| 4 | Apasă *Vezi produsul* | Se deschide produsul pe site-ul magazinului |
| 5 | Fără cont, apasă inima sau *Adaugă în coș* | Ți se cere să te autentifici |
| 6 | Creează cont, deschide linkul din email, introdu parola | Contul se activează și ești autentificat |
| 7 | Adaugă la favorite un produs, un magazin și o ofertă de mâncare | Apar la *Favorite* |
| 8 | Adaugă în coș, schimbă cantitatea, șterge | Totalul și economia se actualizează |
| 9 | Deconectează-te, apoi *Ai uitat parola?* | Primești un link și poți alege altă parolă |
| 10 | Deschide site-ul pe telefon | Nimic nu iese din ecran |

Testarea cu persoane care nu cunosc aplicația: [docs/testare.md](docs/testare.md).

Testele automate (`npm test`) acoperă filtrarea, sortarea, validarea, contul, favoritele, coșul și citirea datelor din magazine. Rulează și în GitHub Actions la fiecare push și pull request.

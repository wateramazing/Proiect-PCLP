# Proiect-PCLP

## Actualizarea zilnică a reducerilor

```sh
npm run sync
```

Descarcă reducerile live de pe site-urile magazinelor și actualizează baza de date: adaugă produsele noi, schimbă prețurile, păstrează istoricul lor și scoate din catalog ofertele expirate (la favorite și în coș rămân marcate „Ofertă expirată”). Dacă un magazin nu răspunde, rămân datele lui vechi, iar numele lui apare la final. Pentru anumite magazine: `node src/sync.js reserved tefal`.

Rulare automată pe Windows, în fiecare zi la 08:00 (o singură dată, în Command Prompt, din folderul proiectului):

```bat
schtasks /Create /SC DAILY /ST 08:00 /TN "MiniMall sync" /TR "cmd /c cd /d \"%CD%\" && npm run sync"
```

Prețul vechi afișat este un preț practicat de magazin, nu prețul recomandat de producător (PRP).

## Pornire

Este nevoie de Node.js 22.13 sau mai nou.

```sh
npm install
cp .env.example .env   # apoi schimbă JWT_SECRET
npm run sync
npm start              # http://localhost:3000
npm test
```

## Publicare online

Aplicația ține datele într-un fișier SQLite, deci are nevoie de un serviciu cu **disc persistent**. Fără el, conturile și favoritele se pierd la fiecare repornire.

- Variabile de mediu: `NODE_ENV=production`, `JWT_SECRET` (un text lung, aleatoriu) și `DB_PATH` (un fișier de pe discul persistent).
- Comanda de pornire: `npm start`. Serviciul trebuie să ofere HTTPS, altfel autentificarea nu funcționează în producție.
- `npm run sync` trebuie programat zilnic **pe același server**, ca să scrie în același fișier. Unele magazine pot refuza cererile venite din centre de date; pentru ele rămân datele vechi.

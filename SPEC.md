# MiniMall Reduceri

## Problema
Când merg în mall nu vreau să stau să intru în fiecare magazin ca să văd unde sunt oferte bune și reduceri. Site-urile și aplicațiile de reduceri sunt adesea aglomerate cu bannere, pop-up-uri și informații inutile. Utilizatorul vrea să vadă rapid, într-un singur loc și cu o interfață minimalistă, produsele reduse de la magazinele populare dintr-un mall.

## Utilizatori
Eu, colegii de facultate și oricine vrea să verifice rapid reducerile și ofertele din magazinele mari de mall, direct de pe laptop sau telefon.

## Categorii și magazine (v1)
- **Haine si incaltaminte:** Zara, H&M, Pull&Bear, Bershka, Nike, Reserved, Cropp, House, Mohito, Stradivarius, Massimo Dutti, Office Shoes
- **Tehnologie:** iStyle, Altex, Tefal Home & Cook, Dreame, Roborock
- **Cosmetice si ingrijire:** Douglas, DM, Bath & Body Works, Yves Rocher, Flormar, L'Occitane
- **Mancare (oferte valabile):** KFC, Burger King, Taco Bell (5–8 oferte active / magazin: 1+1, combo, voucher, meniu promotional)

## Funcționalități
### Obligatoriu (v1)
- [obligatoriu] Pagina principala cu alegerea categoriei (Haine, Tehnologie, Cosmetice, Mancare).
- [obligatoriu] Lista de magazine din fiecare categorie (utilizatorii logati vad magazinele favorite primele).
- [obligatoriu] La click pe un magazin se afiseaza **direct** toate reducerile / ofertele (fara filtre obligatorii inainte).
- [obligatoriu] Card minimalist pentru produse (Haine, Tehnologie, Cosmetice): imagine, nume, pret vechi taiat (RON), pret nou (RON), eticheta `-XX%`, buton „Vezi produsul” (duce spre pagina oficiala a magazinului cat timp datele sunt demo) si buton de adaugare la favorite.
- [obligatoriu] Card minimalist pentru oferte **Mancare**: eticheta oferta (`1+1`, `Combo`, `Voucher`, `-XX%`), titlu, descriere scurta, pret oferta (daca exista, in RON), data expirarii, buton spre site-ul oficial si buton de favorite.
- [obligatoriu] Caseta optionala de **Filtre** (se deschide/inchide la nevoie), adaptata tipului de magazin:
  - **Produse (Haine, Tehnologie, Cosmetice):** cautare dupa nume, subcategorie/tip produs (ex. tricouri, pantaloni, incaltaminte / telefoane, laptopuri, accesorii / parfumuri, skincare, machiaj), sectiune/gen pentru Haine (Toate / Femei / Barbati), pret minim si pret maxim (RON), reducere minima (Toate / ≥20% / ≥30% / ≥50%), sortare (reducere maxima, pret crescator, pret descrescator, nume A–Z) si buton de resetare filtre.
  - **Oferte Mancare:** cautare dupa text (ex. burger, meniu, cafea), tip oferta (`1+1`, `Combo`, `Voucher`, `Sub 25 RON`), sortare (expira cel mai curand, pret crescator, cele mai noi) si buton de resetare filtre.
- [obligatoriu] **Cont si autentificare:** inregistrare (email, nume de utilizator, parola), autentificare, delogare si pagina „Favorite” (magazine favorite + produse/oferte favorite salvate in baza de date).
- [obligatoriu] **Backend REST API + baza de date:** serveste categoriile, magazinele, produsele/ofertele, autentificarea si lista de favorite.
- [obligatoriu] Mesaje clare pentru cazuri limita: niciun rezultat dupa filtrare (cu buton de resetare), eroare de retea/server, date lipsa, credentiale gresite sau email deja folosit.
- [obligatoriu] Interfata in limba romana (text clar si consistent), adaptata pentru telefon si laptop.
- [obligatoriu] Teste automate pentru logica de filtrare/sortare, validarea datelor si rutele principale de backend/auth (rulate prin GitHub Actions).

### Etapa urmatoare / Poate mai tarziu (v2)
- [facut] Inlocuirea datelor demonstrative cu **date reale**, actualizate zilnic prin `npm run sync`.
- [facut] Link direct catre pagina exacta a fiecarui produs real.
- [facut] Cautare in toate magazinele, fara diacritice, si toate produsele unei categorii intr-un singur loc.
- [facut] „Cele mai mari reduceri”, produse noi azi, ora actualizarii si istoric de pret.
- [facut] Ofertele expirate raman marcate la favorite si in cos.
- [facut] Schimbarea parolei, stergerea contului si limita la incercarile de autentificare.
- [facut] Confirmarea adresei de email la inregistrare si resetarea parolei prin email.
- [poate] Selectare mall specific / filtru pe oras.
- [poate] Notificari pentru reduceri mari la magazinele favorite.
- [poate] Adaugarea a mai multe magazine.

## Date
- **Etapa 1 (v1 – demo):** Produsele pentru Haine, Tehnologie si Cosmetice sunt preluate initial din API-ul public **DummyJSON** (inclusiv URL-urile imaginilor demonstrative), convertite in **RON** la un curs fix documentat si salvate local in baza de date printr-un script de populare (seed). Ofertele din categoria Mancare sunt date demonstrative realiste create in acelasi script de populare.
- **Etapa 2 (ulterior – date reale):** Backend-ul va pastra aceeasi structura a datelor (`produse`, `oferte`), astfel incat sursa de date sa poata fi schimbata ulterior cu feed-uri oficiale/reale fara a rescrie frontendul.
- **Transparență:** In `README.md` se mentioneaza sursa exacta a datelor, data popularii si conditiile de utilizare.

## Tehnologie si arhitectura
- **Frontend:** HTML, CSS, JavaScript simplu (responsive pentru telefon si desktop).
- **Backend:** Node.js + Express (API REST).
- **Baza de date:** SQLite (fisier local, simplu de rulat si explicat; configurat pentru seed automat la pornire).
- **Deploy gratuit:** serviciu web care suporta Node.js (ex. Render free tier). Alternativ, demo video de 2 minute daca apar limitari de hosting.

## Securitate si confidentialitate
- Parolele utilizatorilor sunt salvate exclusiv ca hash criptografic (niciodata in text clar).
- Linkurile din emailuri au tokenuri aleatorii, cu expirare si de unica folosinta; in baza de date se pastreaza doar hash-ul lor.
- Cheile secrete (ex. cheia pentru sesiuni/tokenuri JWT) se pastreaza doar in fisierul `.env` (ignorat de Git) sau in variabilele de mediu ale serverului.
- Nu se colecteaza date personale inutile (fara adresa, telefon sau date bancare).

## Nu face
- Nu are checkout sau plati online.
- Nu este aplicatie nativa de mobil (Android/iOS).
- Nu face *web scraping* agresiv sau live asupra site-urilor magazinelor.
- Nu afiseaza reclame, bannere promotionale sau pop-up-uri.

## Gata inseamna
- Pe telefon sau laptop pot alege o categorie si un magazin in 2 click-uri si vad direct produsele/ofertele (in RON).
- Filtrele opționale si sortarea functioneaza corect atat pentru produse, cat si pentru ofertele de mancare, iar butonul de resetare readuce lista completa.
- Imi pot crea cont, ma pot loga/deloga, iar magazinele si produsele/ofertele favorite raman salvate dupa refresh.
- Parolele nu sunt salvate in clar si nicio cheie secreta nu este urcata pe GitHub.
- Testele automate ruleaza si trec (verde) in GitHub Actions.
- Doua persoane diferite au testat aplicatia fara explicatii si s-au descurcat sa gaseasca un produs, sa filtreze si sa salveze la favorite.
# MiniMall Reduceri

**Toate reducerile din mall, într-un singur loc.**

[Deschide aplicația](https://minimall-reduceri.onrender.com) · [![Teste](https://github.com/wateramazing/Proiect-PCLP/actions/workflows/teste.yml/badge.svg)](https://github.com/wateramazing/Proiect-PCLP/actions/workflows/teste.yml)

*Găzduită gratuit: prima încărcare poate dura un minut.*

![Prima pagină](docs/capturi/acasa.png)

## Ideea

Ca să afli ce e redus într-un mall, trebuie să iei pe rând site-ul fiecărui magazin. MiniMall le adună: haine și încălțăminte, tehnologie, cosmetice și mâncare, din 26 de magazine. Cauți o dată, compari, apoi cumperi direct de la magazin.

Prețul vechi afișat este unul practicat de magazin, nu prețul recomandat de producător, deci reducerile sunt cele reale.

## Ce poți face

- căuta în toate magazinele deodată, cu sau fără diacritice;
- filtra și sorta după preț, reducere, gen sau tip de produs;
- vedea cele mai mari reduceri, noutățile și istoricul de preț;
- salva favorite și aduna un coș orientativ, care îți arată cât economisești, cu un cont confirmat pe email.

![Pagina unui magazin](docs/capturi/magazin.png)

![Oferte de mâncare](docs/capturi/mancare.png)

| Autentificare | Pe telefon |
| --- | --- |
| ![Cont](docs/capturi/cont.png) | ![Mobil](docs/capturi/mobil.png) |

## Tehnologii

Node.js, Express 5, SQLite și JavaScript simplu în browser. Testele automate rulează în GitHub Actions.

## Rulare locală

Cu Node.js 22.13 sau mai nou:

```sh
npm install
cp .env.example .env   # schimbă JWT_SECRET
npm run sync
npm start              # http://localhost:3000
```

Restul (actualizare, emailuri, publicare): [docs/instalare.md](docs/instalare.md). Specificația: [SPEC.md](SPEC.md). Cum am folosit AI: [JURNAL_AI.md](JURNAL_AI.md).

## Date și drepturi

Produsele și ofertele vin de pe site-urile și API-urile publice ale magazinelor (ultima verificare completă: 26.12.2026; data actualizării apare și în aplicație). Datele demonstrative pentru dezvoltare vin din [DummyJSON](https://dummyjson.com).

Numele, siglele, fotografiile și prețurile aparțin magazinelor. Nu avem o licență de redistribuire și nu suntem afiliați cu ele: este un proiect de facultate, necomercial.

## Testare manuală

| Pași | Rezultat așteptat |
| --- | --- |
| Categorie → magazin → *Filtre* | Lista se schimbă și filtrele rămân după reîncărcare |
| Caută „geaca” | Apar și rezultatele cu „geacă” |
| *Vezi produsul* | Se deschide produsul pe site-ul magazinului |
| Creează cont și deschide linkul din email | Contul se activează |
| Salvează la favorite și adaugă în coș | Apar în pagini, iar totalul se actualizează |
| *Ai uitat parola?* | Primești un link și alegi altă parolă |
| Deschide pe telefon | Nimic nu iese din ecran |

Am testat aplicația și cu 2 persoane, fără explicații. Ce au observat și ce am schimbat: [docs/testare.md](docs/testare.md).

# Jurnal AI

Cum am folosit instrumentele de inteligență artificială la acest proiect. Jurnalul a fost redactat cu Claude Code, la cererea mea, din conversații și din istoricul Git.

## 21–25.12.2026: specificație, backend, interfață, primele date reale

Specificația, serverul, conturile, favoritele, coșul, interfața și prima sincronizare cu magazinele, pe tichete (#1–#8) și pull request-uri. Cererile și instrumentele din aceste zile nu au fost notate atunci, iar istoricul Git arată doar pașii.

## 26.12.2026: curățare și date corecte

- **Cum a apărut:** unele reduceri erau false, pozele erau neclare, iar la mâncare erau date inventate.
- **Rezultat:** magazine curățate, reduceri reale, filtre și poze mai bune.
- **Ce am învățat:** datele trebuie verificate la sursă; un preț „tăiat” nu înseamnă mereu o reducere reală.

## 26.12.2026: magazine noi și îmbunătățiri (Claude Code)

- **Ce am cerut:** mai multe magazine, reduceri fără PRP, link direct la produs, script zilnic, apoi idei de îmbunătățire.
- **Ce a făcut:** 14 magazine noi, căutare în toate magazinele, subcategorii comune, istoric de preț, noutăți, oferte expirate, securitate mai bună la cont și teste.
- **Verificare:** teste automate, sincronizarea celor 26 de magazine și parcurgerea site-ului în browser. Linkurile Massimo Dutti nu au putut fi verificate automat.
- **Ce am respins:** coșul și favoritele fără cont.

## 26.12.2026: confirmare email, teste și publicare (Claude Code)

- **Ce am cerut:** verificare prin email, resetarea parolei, terminarea issue-urilor #9 și #10 și publicare online gratuită.
- **Ce a făcut:** emailuri cu linkuri de unică folosință, teste pentru sortare, favorite și coș, configurația Render, documentație și capturi.
- **Verificare:** am publicat pe Render și am confirmat că site-ul și emailurile funcționează.
- **Ce am schimbat:** am ales publicarea online în locul unui video.
- **Ce am învățat:** serviciile gratuite au limite care schimbă soluția: fără disc persistent și cu porturile obișnuite de email blocate.

## 26.12.2026: magazine goale pe site (Claude Code)

- **Ce nu a mers:** după publicare, mai multe magazine apăreau cu zero produse, deși pe calculatorul meu sincronizarea mergea. Testele locale nu puteau prinde asta.
- **Corecție:** calculatorul de acasă publică reducerile, iar site-ul le preia pentru magazinele care refuză serverul. Am ales actualizarea manuală, nu programată, pentru că laptopul nu e pornit mereu.
- **Ce am învățat:** „merge la mine” nu înseamnă că merge și pe server; aplicația trebuie verificată acolo unde rulează.

## 26.12.2026: testarea cu 2 persoane (Claude Code)

- **Ce am cerut:** rezolvarea problemelor observate de cele două persoane și o casetă de filtrare mai ușor de înțeles.
- **Ce a făcut:** buton de afișare a parolei, economia totală în coș, retrimiterea emailului după 30 de secunde, sortare separată de filtre, poze la Taco Bell.
- **Verificare:** teste automate și parcurgerea acelorași pași într-un browser. Verificarea a găsit și o eroare în codul nou, la resetarea parolei imediat după delogare, corectată înainte de publicare.
- **Ce am învățat:** două persoane care nu cunosc aplicația găsesc probleme pe care testele automate nu le văd. Detalii: [docs/testare.md](docs/testare.md).
